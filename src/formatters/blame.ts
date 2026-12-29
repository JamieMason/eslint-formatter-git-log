import { statSync } from 'node:fs';
import os from 'node:os';
import { resolve } from 'node:path';
import { git, gitSync, pathBatches } from './git.js';
import type { Config, LintResult } from './git-log.js';
import { planCache, restore, validate, lookupOrder } from './cache.js';
import { settingsSync, getSettings } from './repository.js';
import { collectLines, type Blame, type File } from './inputs.js';

const blame = ['blame', '--incremental'];

// Keep sparse reports below the command line length limit, even on Windows.
const maxRanges = process.platform === 'win32' ? 1024 : 4096;

export interface Attribution {
  commit: string;
  boundary: boolean;
  timestamp: number;
  email: string;
}

export interface Report {
  byResult: Map<LintResult, File>;
  abbrev: number;
  blankBoundary: boolean;
}

function* commands(
  files: Blame,
  names: Iterable<string>,
  buffers: File[] = [],
) {
  for (const file of buffers) yield* rangesFor(file);
  for (const name of names) yield* rangesFor(files.get(name)!);
}

function* rangesFor(file: File) {
  if (file.status) return;
  const { filePath, lines, input } = file;
  const sorted = [...lines.keys()]
    .filter((line) => lines.get(line) === undefined)
    .sort((a, b) => a - b);
  let ranges: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (sorted[i + 1] === sorted[i] + 1) i++;
    ranges.push('-L', `${start},${sorted[i]}`);
    if (ranges.length === maxRanges * 2 || i === sorted.length - 1) {
      const source = input === undefined ? [] : ['--contents', '-'];
      yield { file, args: [...blame, ...source, ...ranges, '--', filePath] };
      if (file.status) break;
      ranges = [];
    }
  }
}

// A missing path, a bad line number and an untracked file can all cause
// Git to return status 128. Keep unexpected failures visible.
function checkFailure(error: unknown, file: File, cwd: string) {
  const { status, code } = error as { status?: number; code?: number };
  if (status !== 128 && code !== 128) throw error;
  if (
    file.input === undefined &&
    statSync(resolve(cwd, file.filePath), { throwIfNoEntry: false })?.size === 0
  ) {
    file.lines.clear();
    return true;
  }
  return false;
}

const listFiles = [
  '--literal-pathspecs',
  'ls-files',
  '--others',
  '--cached',
  '-t',
  '-z',
  '--',
];
const branch = [
  '--no-optional-locks',
  '--literal-pathspecs',
  'status',
  '--porcelain=v2',
  '--branch',
  '--no-ahead-behind',
  '--untracked-files=no',
  '-z',
  '--',
];

// Git cannot run blame before the first commit. In that case an index
// entry is uncommitted, while a path outside the index is still untracked.
function fallback(files: Blame, buffers: File[], cwd: string, status: string) {
  const initial = status.startsWith('# branch.oid (initial)');
  const paths = new Map<string, File[]>();
  for (const file of [...files.values(), ...buffers]) {
    const path = resolve(cwd, file.filePath);
    const group = paths.get(path);
    if (group) group.push(file);
    else paths.set(path, [file]);
  }
  function mark(output: string) {
    for (const row of output.split('\0')) {
      if (!row) continue;
      const group = paths.get(resolve(cwd, row.slice(2)));
      if (!group) continue;
      for (const file of group) {
        if (row[0] === '?') file.status = 'untracked';
        else if (initial && row[0] === 'H') file.status = 'uncommitted';
      }
    }
  }
  return { batches: pathBatches(paths.keys()), mark };
}

// Incremental blame emits ranges out of order, with metadata only on the
// first occurrence of each commit. The final filename ends every record.
function parse(output: string, lines: File['lines']) {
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
      if (/^0+$/.test(commit) && email === 'external.file')
        email = 'not.committed.yet';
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
  const cwd = process.cwd();
  const { files, buffers, byResult, root } = collectLines(results, cwd);
  if (!byResult.size) return { byResult, abbrev: 7, blankBoundary: false };
  const { abbrev, blankBoundary, config: raw } = settingsSync(cwd);
  const plan = planCache(files, cwd, config, root);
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
  for (const { file, args } of commands(files, files.keys(), buffers)) {
    try {
      parse(gitSync(args, cwd, file.input), file.lines);
    } catch (error) {
      if (checkFailure(error, file, cwd)) continue;
      if (!checked) {
        try {
          const { batches, mark } = fallback(
            files,
            buffers,
            cwd,
            status || gitSync([...branch, file.filePath], cwd),
          );
          for (const batch of batches)
            mark(gitSync([...listFiles, ...batch], cwd));
        } catch {
          throw error;
        }
        checked = true;
      }
      if (!file.status) throw error;
    }
  }
  save?.();
  return { byResult, abbrev, blankBoundary };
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
  return { abbrev, blankBoundary, save, status };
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
  const { files, buffers, byResult, root } = collectLines(results, cwd);
  if (!byResult.size) return { byResult, abbrev: 7, blankBoundary: false };
  const plan = planCache(files, cwd, config, root);
  const ready = prepare(files, cwd, plan);
  const count = workerLimit(files.size + buffers.length);
  const { early, pending } = lookupOrder(plan, files);
  const immediate = commands(files, early, buffers);
  const deferred = commands(files, pending);
  let checked: Promise<void> | undefined;
  async function checkFiles(file: File, status: string) {
    const { batches, mark } = fallback(
      files,
      buffers,
      cwd,
      status || (await git([...branch, file.filePath], cwd)),
    );
    for (const batch of batches) mark(await git([...listFiles, ...batch], cwd));
  }
  async function processQueue(queue: ReturnType<typeof commands>) {
    for (const { file, args } of queue) {
      try {
        parse(await git(args, cwd, file.input), file.lines);
      } catch (error) {
        if (checkFailure(error, file, cwd)) continue;
        const { status } = await ready;
        if (file.status) continue;
        if (!checked) checked = checkFiles(file, status).catch(() => {});
        await checked;
        if (!file.status) throw error;
      }
    }
  }

  async function worker() {
    await processQueue(immediate);
    if (pending.length) {
      await ready;
      await processQueue(deferred);
    }
  }
  const [{ abbrev, blankBoundary, save }] = await Promise.all([
    ready,
    ...Array.from({ length: count }, worker),
  ]);
  save?.();
  return { byResult, abbrev, blankBoundary };
}
