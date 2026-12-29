import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relativeDate } from '../dist/formatters/relative-date.js';

test('rounds elapsed time at Git’s relative date boundaries', () => {
  const day = 86400;
  for (const [seconds, expected] of [
    [-1, 'in the future'],
    [0, '0 seconds ago'],
    [1, '1 second ago'],
    [89, '89 seconds ago'],
    [90, '2 minutes ago'],
    [89 * 60, '89 minutes ago'],
    [90 * 60, '2 hours ago'],
    [36 * 3600, '2 days ago'],
    [14 * day, '2 weeks ago'],
    [70 * day, '2 months ago'],
    [365 * day, '1 year ago'],
    [395 * day, '1 year, 1 month ago'],
    [820 * day, '2 years, 3 months ago'],
    [1825 * day, '5 years ago'],
  ])
    assert.equal(relativeDate(seconds), expected);
});
