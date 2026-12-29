import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import format from 'eslint-formatter-git-log';
import { repository } from '../test-support/repository.mjs';

test('complete reports with and without colour', async (t) => {
  const { cwd } = repository(t);
  t.mock.method(Date, 'now', () => (1_700_000_000 + 3 * 86400) * 1000);
  writeFileSync(join(cwd, 'new.js'), 'debugger;\n');
  const error = {
    line: 1,
    column: 1,
    message: "Unexpected 'debugger' statement.",
    ruleId: 'no-debugger',
    severity: 2,
  };
  const warning = {
    line: 2,
    column: 1,
    message: 'Unexpected console statement.',
    ruleId: 'no-console',
    severity: 1,
  };
  const results = [
    { filePath: 'app.js', messages: [error, warning] },
    { filePath: 'new.js', messages: [error] },
    { filePath: '<text>', messages: [{ message: 'Parse error', severity: 2 }] },
  ];
  const plain = await format(results, { cwd, color: false });
  const coloured = await format(results, { cwd, color: true });
  t.assert.snapshot(plain.split('\n'));
  t.assert.snapshot(coloured.split('\n'));
});
