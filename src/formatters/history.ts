import type { Entries, Snapshot } from './cache-store.js';

// Comparing just the two trees misses edits that were later reverted. Walk
// a short, linear history and invalidate every path touched along the way.
export function historyArgs(previous: Snapshot, head: string) {
  return [
    'log',
    '--no-color',
    '--no-show-signature',
    '--first-parent',
    '--max-count=32',
    '--format=%x00%P',
    '-z',
    '--name-only',
    '--no-renames',
    previous.head + '..' + head,
    '--',
  ];
}

export function retainedEntries(previous: Snapshot, output: string): Entries {
  const entries = new Map(previous.entries);
  if (!output.startsWith('\0') || !output.endsWith('\0')) return new Map();
  let parent;
  for (const record of output.slice(1, -1).split('\0\0')) {
    const [parents, ...files] = record.split('\0');
    // A merge, shallow boundary or unfamiliar format requires fresh blame.
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(parents)) return new Map();
    parent = parents;
    if (files.length) {
      // Git inserts one newline between the parent and the first filename.
      if (!files[0].startsWith('\n')) return new Map();
      files[0] = files[0].slice(1);
      for (const name of files) entries.delete(name);
    }
  }
  return parent === previous.head ? entries : new Map();
}
