import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Attribution } from './blame.js';
import type { Blame } from './inputs.js';
import type { Config } from './git-log.js';
import type { Entries, Range, Snapshot } from './cache-store.js';
import { cacheFile, readCache, writeCache, fileStamp } from './cache-store.js';
import { pathBatches } from './git.js';
import { historyArgs, retainedEntries } from './history.js';
import { contextKey, keyFor } from './repository.js';

export const defaultLocation = 'node_modules/.cache/eslint-formatter-git-log';

interface Plan {
  root: string;
  path: string;
  keys: Map<string, string>;
  previous?: Snapshot;
  checked: Map<string, Identity>;
  statusArgs: string[];
}

export function planCache(
  files: Blame,
  cwd: string,
  config: Config,
  root: string | undefined | null,
): Plan | undefined {
  if (config.cache === false || !files.size || !root) return;
  const path = cacheFile(resolve(cwd, config.cacheLocation ?? defaultLocation));
  const keys = new Map<string, string>();
  for (const name of files.keys()) {
    const key = keyFor(root, resolve(cwd, name));
    keys.set(name, key);
  }
  // For very large reports ask for all tracked changes instead of spawning
  // multiple status processes. The untracked fallback still handles new files.
  const paths = pathBatches(files.keys()).next().value;
  const args =
    paths && paths.length === files.size
      ? ['--untracked-files=all', '--', ...paths]
      : ['--untracked-files=no'];
  const statusArgs = [
    '--no-optional-locks',
    '--literal-pathspecs',
    'status',
    '--porcelain=v2',
    '--branch',
    '--no-ahead-behind',
    '--no-renames',
    '-z',
    ...args,
  ];
  return {
    root,
    path,
    keys,
    previous: readCache(path),
    statusArgs,
    checked: new Map(),
  };
}

function status(output: string) {
  let head;
  const dirty = new Set<string>(),
    untracked = new Set<string>();
  for (const row of output.split('\0')) {
    if (row.startsWith('# branch.oid ')) head = row.slice(13);
    else if (!row || row.startsWith('# ')) continue;
    else if (row.startsWith('? ')) untracked.add(row.slice(2));
    else if (row.startsWith('1 ')) dirty.add(row.split(' ').slice(8).join(' '));
    else return; // Unmerged entries or a status format we don't understand.
  }
  if (!head || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head)) return;
  return { head, dirty, untracked };
}

type Identity = { stamp: string; digest: string };

// Status deliberately ignores some index flags, including assume-unchanged.
// Check the actual working file too. Avoid re-reading unchanged files, and
// bound how much source we read when a file has been touched or restored.
function identity(path: string, previous?: Identity): Identity | undefined {
  try {
    const stat = lstatSync(path, { bigint: true });
    if (!stat.isFile()) return;
    const stamp = fileStamp(stat);
    if (previous?.stamp === stamp) return { stamp, digest: previous.digest };
    const digest =
      stat.size > 256 * 1024
        ? stamp
        : createHash('sha256').update(readFileSync(path)).digest('hex');
    return { stamp, digest };
  } catch {
    return;
  }
}

// Start known misses while Git checks status. A file older than the index
// is likely tracked. This timing hint only affects the order of lookups.
export function lookupOrder(plan: Plan | undefined, files: Blame) {
  if (!plan) return { early: files.keys(), pending: [] };
  const early: string[] = [],
    pending: string[] = [];
  let indexTime: number | undefined;
  for (const [name, key] of plan.keys) {
    const path = resolve(plan.root, key);
    const prior = plan.previous?.entries.get(key);
    if (prior) {
      const current = identity(path, prior);
      if (current) {
        plan.checked.set(key, current);
        if (current.digest !== prior.digest) {
          early.push(name);
          continue;
        }
      }
    } else if (!plan.previous) {
      try {
        if (indexTime === undefined)
          indexTime = statSync(resolve(plan.root, '.git', 'index')).mtimeMs;
        if (statSync(path).mtimeMs < indexTime) {
          early.push(name);
          continue;
        }
      } catch {
        indexTime = 0;
      }
    }
    pending.push(name);
  }
  return { early, pending };
}

// Merge sorted ranges without expanding the cache into individual lines.
function mergeRanges(
  previous: Range[],
  lines: Map<number, Attribution | undefined>,
) {
  const ranges: Range[] = [];
  let index = 0;
  function append([start, end, info]: Range) {
    const last = ranges[ranges.length - 1];
    if (last && last[1] + 1 === start && last[2].commit === info.commit)
      last[1] = end;
    else ranges.push([start, end, info]);
  }
  for (const [number, info] of [...lines].sort(([a], [b]) => a - b)) {
    if (!info || /^0+$/.test(info.commit)) return;
    while (index < previous.length && previous[index][1] < number)
      append(previous[index++]);
    if (index === previous.length || previous[index][0] > number)
      append([number, number, info]);
  }
  while (index < previous.length) append(previous[index++]);
  return ranges;
}

export function validate(
  plan: Plan | undefined,
  output: string,
  config: string,
) {
  if (!plan) return;
  const state = status(output);
  if (!state) return;
  const context = contextKey(plan.root, config);
  const previous =
    plan.previous?.context === context ? plan.previous : undefined;
  const history =
    previous && previous.head !== state.head
      ? historyArgs(previous, state.head)
      : undefined;
  return {
    ...state,
    context,
    previous,
    history,
    checked: plan.checked,
    root: plan.root,
    keys: plan.keys,
    path: plan.path,
  };
}

// Restore only the lines requested by this report. A new diagnostic may be
// inside an otherwise unchanged file. Leave its attribution for Git to fill.
export function restore(
  state: ReturnType<typeof validate>,
  history: string,
  files: Blame,
) {
  if (!state) return;
  const { head, dirty, untracked, keys, previous, path, context } = state;
  let entries: Entries = new Map();
  if (previous)
    entries =
      previous.head === head
        ? new Map(previous.entries)
        : retainedEntries(previous, history);
  const advanced = previous && previous.head !== head && entries.size > 0;
  const missing = new Map<string, Identity & { key: string }>();
  for (const [name, key] of keys) {
    if (dirty.has(key)) continue;
    const file = files.get(name)!;
    if (untracked.has(key)) {
      file.status = 'untracked';
      continue;
    }
    const { lines } = file;
    if (!context) continue;
    const entry = entries.get(key);
    const current =
      state.checked.get(key) ?? identity(resolve(state.root, key), entry);
    if (!current) continue;
    const ranges = entry?.digest === current.digest ? entry.ranges : undefined;
    if (ranges) {
      let index = 0;
      for (const number of [...lines.keys()].sort((a, b) => a - b)) {
        while (index < ranges.length && ranges[index][1] < number) index++;
        if (index === ranges.length) break;
        const [start, , info] = ranges[index];
        if (start <= number) lines.set(number, info);
      }
    }
    // Refresh a changed file stamp even if the contents were restored.
    if (
      !ranges ||
      entry?.stamp !== current.stamp ||
      [...lines.values()].includes(undefined)
    )
      missing.set(name, { key, ...current });
  }
  if (!context || (!missing.size && !advanced)) return;

  return () => {
    let updated = Boolean(advanced);
    // Another report may have filled different ranges while Git was running.
    const latest = readCache(path);
    if (
      latest &&
      latest !== previous &&
      latest.head === head &&
      latest.context === context
    )
      entries = new Map(latest.entries);
    for (const [name, { key, stamp, digest }] of missing) {
      const file = files.get(name);
      if (!file || file.status || !file.lines.size) continue;
      const { lines } = file;
      if (
        identity(resolve(state.root, key), { stamp, digest })?.stamp !== stamp
      )
        continue;
      const prior = entries.get(key);
      const ranges = mergeRanges(
        prior?.digest === digest ? prior.ranges : [],
        lines,
      );
      if (!ranges) continue;
      entries.delete(key);
      entries.set(key, { stamp, digest, ranges });
      updated = true;
    }
    if (updated) writeCache(path, { head, context, entries });
  };
}
