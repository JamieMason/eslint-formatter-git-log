import { statSync } from 'node:fs';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { git, gitSync, pathBatches } from './git.js';
import type { Config, LintResult } from './git-log.js';
import { planCache, restore, validate } from './cache.js';
import { settingsSync, getSettings } from './repository.js';

const blame = ['blame', '--incremental'];

// Keep sparse reports below the command line length limit, even on Windows.
const maxRanges = process.platform === 'win32' ? 1024 : 4096;

export interface Attribution {
  commit: string;
  boundary: boolean;
  timestamp: number;
  email: string;
}

type Lines = Map<number, Attribution | undefined>;
// Only files confirmed as untracked by Git have a null entry.
export type Blame = Map<string, Lines | null>;

export interface Report {
  files: Blame;
  abbrev: number;
  blankBoundary: boolean;
}

function collectLines(results: readonly LintResult[]): Blame {
  const files: Blame = new Map();
  for (const { filePath, messages } of results) {
    if (!messages.length) continue;
    let lines = files.get(filePath);
    if (!lines) {
      lines = new Map();
      files.set(filePath, lines);
    }
    for (const { line } of messages) lines.set(line || 1, undefined);
  }
  return files;
}

function* commands(files: Blame) {
  for (const [filePath, lines] of files) {
    if (!lines) continue;
    const sorted = [...lines.keys()]
      .filter((line) => lines.get(line) === undefined)
      .sort((a, b) => a - b);
    let ranges: string[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const start = sorted[i];
      while (sorted[i + 1] === sorted[i] + 1) i++;
      ranges.push('-L', `${start},${sorted[i]}`);
      if (ranges.length === maxRanges * 2 || i === sorted.length - 1) {
        yield { filePath, lines, args: [...blame, ...ranges, '--', filePath] };
        if (files.get(filePath) === null) break;
        ranges = [];
      }
    }
  }
}

// Only pay for this fallback if blame fails. A missing path, a bad line
// number and an untracked file can all cause Git to return status 128.
function checkFailure(error: unknown) {
  const { status, code } = error as { status?: number; code?: number };
  if (status !== 128 && code !== 128) throw error;
}

const others = ['--literal-pathspecs', 'ls-files', '--others', '-z', '--'];

function markUntracked(files: Blame, cwd: string, output: string) {
  const paths = new Set(
    output
      .split('\0')
      .filter(Boolean)
      .map((path) => resolve(cwd, path)),
  );
  for (const filePath of files.keys()) {
    if (paths.has(resolve(cwd, filePath))) files.set(filePath, null);
  }
}

// Incremental blame emits ranges out of order, with metadata only on the
// first occurrence of each commit. The final filename ends every record.
function parse(output: string, lines: Lines) {
  const commits = new Map<string, Attribution>();
  const rows = output.split('\n');
  for (let i = 0; i < rows.length && rows[i]; i++) {
    const [commit, , start, count] = rows[i].split(' ');
    let info = commits.get(commit);
    let email, timestamp;
    let boundary = false;
    while (++i < rows.length) {
      const row = rows[i];
      if (row.startsWith('filename ')) break;
      if (row.startsWith('author-mail <')) email = row.slice(13, -1);
      else if (row.startsWith('author-time '))
        timestamp = Number(row.slice(12));
      else if (row === 'boundary') boundary = true;
    }
    if (!info) {
      if (
        email === undefined ||
        timestamp === undefined ||
        !Number.isSafeInteger(timestamp)
      )
        throw new Error('Missing Git blame metadata for ' + commit);
      info = { commit, email, timestamp, boundary };
      commits.set(commit, info);
    }
    const end = Number(start) + Number(count);
    for (let line = Number(start); line < end; line++) lines.set(line, info);
  }
}

export function blameSync(
  results: readonly LintResult[],
  config: Config,
): Report {
  const files = collectLines(results);
  const cwd = process.cwd();
  if (!files.size) return { files, abbrev: 7, blankBoundary: false };
  const { abbrev, blankBoundary, config: raw } = settingsSync(cwd);
  const plan = planCache(files, cwd, config);
  let status = '';
  if (plan) {
    try {
      status = gitSync(plan.statusArgs, cwd);
    } catch {
      /* Blame handles Git errors. */
    }
  }
  const state = validate(plan, status, raw);
  let history = '';
  if (state?.history) {
    try {
      history = gitSync(state.history, cwd);
    } catch {
      /* Unknown history. */
    }
  }
  const save = restore(state, history, files);
  let checked = false;
  for (const { filePath, args, lines } of commands(files)) {
    try {
      parse(gitSync(args, cwd), lines);
    } catch (error) {
      checkFailure(error);
      if (!checked) {
        try {
          for (const batch of pathBatches(files.keys()))
            markUntracked(files, cwd, gitSync([...others, ...batch], cwd));
        } catch {
          throw error;
        }
        checked = true;
      }
      if (files.get(filePath) !== null) throw error;
    }
  }
  save?.();
  return { files, abbrev, blankBoundary };
}

async function prepare(
  files: Blame,
  cwd: string,
  plan: ReturnType<typeof planCache>,
) {
  const [{ abbrev, blankBoundary, config: raw }, status] = await Promise.all([
    getSettings(cwd),
    plan ? git(plan.statusArgs, cwd).catch(() => '') : '',
  ]);
  const state = validate(plan, status, raw);
  const history = state?.history
    ? await git(state.history, cwd).catch(() => '')
    : '';
  const save = restore(state, history, files);
  return { abbrev, blankBoundary, save };
}

// On a cold run, paths older than the index are likely to be tracked. This
// is only a scheduling hint. Git status still decides what we can reuse.
function waitForStatus(plan: ReturnType<typeof planCache>, cwd: string) {
  if (!plan) return false;
  if (plan.previous) {
    for (const key of plan.keys.values()) {
      if (plan.previous.entries.has(key)) return true;
    }
  }
  const first = plan.keys.keys().next().value;
  if (!first) return true;
  try {
    return (
      statSync(resolve(cwd, first)).mtimeMs >=
      statSync(join(plan.root, '.git', 'index')).mtimeMs
    );
  } catch {
    return true;
  }
}

function workerLimit(files: number) {
  // Larger batches benefit from fewer concurrent Git processes. Keep the
  // limit within the available CPU count on smaller machines as well.
  const cpus = os.availableParallelism?.() ?? 4;
  return Math.min(files, cpus, files > 2 * cpus ? 12 : 16);
}

export async function blameAsync(
  results: readonly LintResult[],
  cwd: string,
  config: Config,
): Promise<Report> {
  const files = collectLines(results);
  if (!files.size) return { files, abbrev: 7, blankBoundary: false };
  const plan = planCache(files, cwd, config);
  const ready = prepare(files, cwd, plan);
  const count = workerLimit(files.size);
  if (waitForStatus(plan, cwd)) await ready;
  const queue = commands(files);
  let checked: Promise<void> | undefined;
  async function checkUntracked() {
    for (const batch of pathBatches(files.keys()))
      markUntracked(files, cwd, await git([...others, ...batch], cwd));
  }
  async function worker() {
    for (const { filePath, args, lines } of queue) {
      try {
        parse(await git(args, cwd), lines);
      } catch (error) {
        checkFailure(error);
        await ready;
        if (files.get(filePath) === null) continue;
        if (!checked) checked = checkUntracked().catch(() => {});
        await checked;
        if (files.get(filePath) !== null) throw error;
      }
    }
  }

  const [{ abbrev, blankBoundary, save }] = await Promise.all([
    ready,
    ...Array.from({ length: count }, worker),
  ]);
  save?.();
  return { files, abbrev, blankBoundary };
}
