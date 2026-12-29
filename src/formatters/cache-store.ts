import { randomBytes } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import type { BigIntStats } from 'node:fs';
import type { Attribution } from './blame.js';

export type Range = [number, number, Attribution];
export type Entries = Map<
  string,
  { stamp: string; digest: string; ranges: Range[] }
>;
export interface Snapshot {
  head: string;
  context: string;
  entries: Entries;
}

const version = 2;
const maxBytes = 8 * 1024 * 1024;
const maxRanges = 40000;
const maxFiles = 4096;

// Editors often format the same project repeatedly. Keep just the last
// decoded file, and still check its identity and Git state on every call.
let last: { path: string; stamp: string; snapshot: Snapshot } | undefined;

export function cacheFile(directory: string) {
  return join(directory, 'blame.json');
}

export function fileStamp(stat: BigIntStats) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');
}

function validRange([start, end, info]: Range) {
  return (
    Number.isSafeInteger(start) &&
    start > 0 &&
    Number.isSafeInteger(end) &&
    end >= start &&
    typeof info.commit === 'string' &&
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(info.commit) &&
    typeof info.email === 'string' &&
    !/[\r\n\0]/.test(info.email) &&
    Number.isSafeInteger(info.timestamp) &&
    typeof info.boundary === 'boolean'
  );
}

export function readCache(path: string): Snapshot | undefined {
  try {
    const stat = statSync(path, { bigint: true });
    if (!stat.isFile() || stat.size > maxBytes) return;
    const stamp = fileStamp(stat);
    if (last?.path === path && last.stamp === stamp) return last.snapshot;
    const data = JSON.parse(readFileSync(path, 'utf8'));
    if (
      data.version !== version ||
      typeof data.context !== 'string' ||
      typeof data.head !== 'string' ||
      !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(data.head) ||
      !Array.isArray(data.entries) ||
      data.entries.length > maxFiles
    )
      return;
    const entries: Entries = new Map();
    for (const [key, { stamp, digest, ranges }] of data.entries) {
      if (
        typeof key !== 'string' ||
        typeof stamp !== 'string' ||
        typeof digest !== 'string' ||
        !Array.isArray(ranges) ||
        !ranges.every(validRange)
      )
        return;
      for (let i = 1; i < ranges.length; i++) {
        if (ranges[i][0] <= ranges[i - 1][1]) return;
      }
      entries.set(key, { stamp, digest, ranges });
    }
    const snapshot = { head: data.head, context: data.context, entries };
    last = { path, stamp, snapshot };
    return snapshot;
  } catch {
    // Missing, damaged and inaccessible caches all behave like a first run.
    return;
  }
}

export function writeCache(path: string, snapshot: Snapshot) {
  // New or updated files are at the end of the map. Evict old entries first.
  let count = 0;
  const entries = [];
  for (const entry of [...snapshot.entries].reverse()) {
    if (entry[1].ranges.length > maxRanges) continue;
    count += entry[1].ranges.length;
    if (count > maxRanges || entries.length === maxFiles) break;
    entries.push(entry);
  }
  const json = JSON.stringify({
    version,
    ...snapshot,
    entries: entries.reverse(),
  });
  if (Buffer.byteLength(json) > maxBytes) return;
  const temp = path + '.' + randomBytes(8).toString('hex');
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(temp, json, { mode: 0o600, flag: 'wx' });
    renameSync(temp, path);
    last = undefined;
  } catch {
    // A read-only checkout or a concurrent writer must never break a report.
    try {
      unlinkSync(temp);
    } catch {
      /* No temporary file to remove. */
    }
  }
}
