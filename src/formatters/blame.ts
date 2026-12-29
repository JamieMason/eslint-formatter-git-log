import { execFile, execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { promisify } from 'node:util';
import type { ESLint } from 'eslint';

const run = promisify(execFile);
const options = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 } as const;
const blame = [
  '-c',
  'blame.coloring=none',
  'blame',
  '--date=relative',
  '--show-email',
];

// Keep sparse reports below the command line length limit, even on Windows.
const maxRanges = process.platform === 'win32' ? 1024 : 4096;

interface Attribution {
  commit: string;
  date: string;
  email: string;
}

type Lines = Map<number, Attribution | undefined>;
export type Blame = Map<string, Lines>;

function collectLines(results: ESLint.LintResult[]): Blame {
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
    const sorted = [...lines.keys()].sort((a, b) => a - b);
    let ranges: string[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const start = sorted[i];
      while (sorted[i + 1] === sorted[i] + 1) i++;
      ranges.push('-L', `${start},${sorted[i]}`);
      if (ranges.length === maxRanges * 2 || i === sorted.length - 1) {
        yield { lines, args: [...blame, ...ranges, '--', filePath] };
        ranges = [];
      }
    }
  }
}

function parse(output: string, lines: Lines) {
  // A leading ^ on a boundary commit widens other abbreviations by one.
  // Full hashes cannot be widened, so leave shorter fields intact.
  const boundaryWidth = /(?:^|\n)(\^\S+) /.exec(output)?.[1].length;
  // Renames can insert a path before the email. Stop at the final line number
  // so the source text can never become part of the relative date.
  const header = /(?:^|\n)(\S*) [^\n]*?\(<([^>\n]*)> +(.+?) +(\d+)\) /g;
  for (const [, hash, email, date, line] of output.matchAll(header)) {
    const commit =
      hash.length === boundaryWidth && !hash.startsWith('^')
        ? hash.slice(0, -1)
        : hash;
    lines.set(Number(line), { commit, date, email });
  }
}

export function blameSync(results: ESLint.LintResult[]) {
  const files = collectLines(results);
  for (const { args, lines } of commands(files)) {
    parse(execFileSync('git', args, options), lines);
  }
  return files;
}

export async function blameAsync(results: ESLint.LintResult[], cwd: string) {
  const files = collectLines(results);
  const queue = commands(files);
  async function worker() {
    for (const { args, lines } of queue) {
      const { stdout } = await run('git', args, { ...options, cwd });
      parse(stdout, lines);
    }
  }

  const count = Math.min(files.size, availableParallelism?.() ?? 4, 10);
  await Promise.all(Array.from({ length: count }, worker));
  return files;
}
