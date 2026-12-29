import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retainedEntries } from '../dist/formatters/history.js';

const head = 'a'.repeat(40);
const parent = 'b'.repeat(40);
const previous = {
  head,
  entries: new Map([
    ['untouched', { ranges: [] }],
    ['a file.js', { ranges: [] }],
    ['reverted.js', { ranges: [] }],
    ['new\nline.js', { ranges: [] }],
  ]),
};

function record(parent, ...names) {
  return '\0' + parent + '\0\n' + names.join('\0') + '\0';
}

test('drops all touched paths even if a later commit reverted an edit', () => {
  const output =
    record(parent, 'reverted.js', 'new\nline.js') +
    record(head, 'a file.js', 'reverted.js');
  assert.deepEqual(
    [...retainedEntries(previous, output).keys()],
    ['untouched'],
  );
  assert.equal(previous.entries.size, 4);
});

test('starts fresh across merges, detached histories, truncated logs and failed queries', () => {
  for (const output of [
    record(parent + ' ' + head, 'a file.js') + record(head, 'b.js'),
    record(parent, 'a file.js'),
    record(head, 'b.js').slice(0, -1),
    'unexpected output',
    '',
  ])
    assert.equal(retainedEntries(previous, output).size, 0);
});
