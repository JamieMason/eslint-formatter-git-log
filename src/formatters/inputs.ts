import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type { Attribution } from './blame.js';
import type { LintResult } from './git-log.js';
import { keyFor, worktree } from './repository.js';

export interface File {
  filePath: string;
  lines: Map<number, Attribution | undefined>;
  input?: string;
  status?: 'untracked' | 'uncommitted';
}

export type Blame = Map<string, File>;

// ESLint may report a diagnostic at EOF, after Git's last physical line.
function lastLine(text: string, messages: LintResult['messages']) {
  let line = 1,
    start = 0;
  for (const message of messages) {
    const target = message.line || 1;
    while (line < target) {
      const end = text.indexOf('\n', start);
      if (end === -1 || end === text.length - 1) return line;
      start = end + 1;
      line++;
    }
  }
  return line;
}

// Only files matching the working tree can share cached attribution. Two
// results for the same path can describe different in-memory revisions.
export function collectLines(results: readonly LintResult[], cwd: string) {
  const files: Blame = new Map();
  const buffers: File[] = [];
  const byResult = new Map<LintResult, File>();
  const root = results.some(({ messages }) => messages.length)
    ? worktree(cwd)
    : null;
  const inputs = { root, files, buffers, byResult };
  if (root === null) return inputs;
  for (const result of results) {
    const { filePath, messages } = result;
    if (!messages.length || filePath === '<text>') continue;
    const path = resolve(cwd, filePath);
    if (root) {
      const key = keyFor(root, path);
      if (key === '..' || key.startsWith('../') || isAbsolute(key)) continue;
    }
    const text = result.output ?? result.source;
    let file = files.get(filePath);
    if (text !== undefined) {
      if (!text || !statSync(path, { throwIfNoEntry: false })?.isFile())
        continue;
      if (text !== readFileSync(path, 'utf8')) {
        file = { filePath, lines: new Map(), input: text };
        buffers.push(file);
      }
    }
    if (!file) {
      file = { filePath, lines: new Map() };
      files.set(filePath, file);
    }
    byResult.set(result, file);
    const last = text === undefined ? Infinity : lastLine(text, messages);
    for (const { line } of messages) {
      const number = line || 1;
      if (number <= last) file.lines.set(number, undefined);
    }
  }
  return inputs;
}
