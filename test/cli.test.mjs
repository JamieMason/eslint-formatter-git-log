import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import format from 'eslint-formatter-git-log';
import { original, repository, tempDir } from '../test-support/repository.mjs';

const formatter = resolve('dist/index.js');
const eslint = resolve('node_modules/eslint/bin/eslint.js');
function lint(cwd, args, { input, env, custom = formatter } = {}) {
  const result = spawnSync(
    process.execPath,
    [
      eslint,
      '--no-config-lookup',
      '--no-color',
      '--format',
      custom,
      '--rule',
      'no-debugger: error',
      ...args,
    ],
    { cwd, input, encoding: 'utf8', env: { ...process.env, ...env } },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr || result.stdout);
  return result.stdout;
}

test('stdin keeps anonymous and missing files readable, and attributes the supplied text', (t) => {
  const { cwd } = repository(t);
  const before = readFileSync(join(cwd, 'app.js'), 'utf8');
  const input = 'debugger;\n';
  const anonymous = lint(cwd, ['--stdin'], { input });
  assert.match(anonymous, /<text>\n +1:1 +error .*no-debugger/);
  assert.doesNotMatch(anonymous, /untracked|example.org|committed/);
  const named = (file, input) =>
    lint(cwd, ['--stdin', '--stdin-filename', file], { input });
  const missing = named('missing.js', input);
  assert.match(missing, /missing\.js\n +1:1 +error .*no-debugger/);
  assert.doesNotMatch(missing, /untracked|example.org|committed/);
  const edited = named(
    'app.js',
    'debugger; // unsaved\n' + '\n'.repeat(50) + input,
  );
  assert.match(edited, /52:1 +error/);
  assert.match(edited, /<not\.committed\.yet>/);
  assert.doesNotMatch(edited, /sam@example.org/);
  assert.equal(readFileSync(join(cwd, 'app.js'), 'utf8'), before);
  assert.equal(
    existsSync(join(cwd, format.defaultConfig.cacheLocation, 'blame.json')),
    false,
  );
});

test('dry-run fixes use the line numbers in ESLint output without editing the file', (t) => {
  const { cwd } = repository(t);
  const path = join(cwd, 'app.js');
  const before = '\n\n' + original;
  writeFileSync(path, before);
  const output = lint(cwd, [
    '--fix-dry-run',
    '--rule',
    'no-multiple-empty-lines: [error, {max: 1, maxBOF: 0}]',
    'app.js',
  ]);
  assert.match(output, /1:1 +error .*no-debugger/);
  assert.match(output, /<alex@example\.org>/);
  assert.doesNotMatch(output, /not\.committed\.yet|no-multiple-empty-lines/);
  assert.equal(readFileSync(path, 'utf8'), before);
});

test('empty tracked files do not suppress other diagnostics', (t) => {
  const { cwd } = repository(t);
  const report = lint(cwd, [
    '--rule',
    'unicode-bom: [error, always]',
    'empty.js',
    'app.js',
  ]);
  assert.match(report, /empty\.js\n +1:1 +error .*unicode-bom/);
  assert.match(report, /no-debugger\n +\^\w+ <alex@example.org>/);
  assert.equal(report.match(/<alex@example.org>/g).length, 2);
});

test('outside a repository and before the first commit diagnostics still reach the CLI', (t) => {
  const cwd = tempDir(t);
  for (const path of ['added.js', 'new.js'])
    writeFileSync(join(cwd, path), 'debugger;\n');
  const plain = lint(cwd, ['added.js']);
  assert.match(plain, /no-debugger/);
  assert.doesNotMatch(plain, /untracked|committed/);
  execFileSync('git', ['init', '--quiet'], { cwd });
  execFileSync('git', ['add', '--', 'added.js'], { cwd });
  const initial = lint(cwd, ['added.js', 'new.js']);
  assert.match(initial, /added\.js\n +1:1 .*no-debugger\n +uncommitted/);
  assert.match(initial, /new\.js\n +1:1 .*no-debugger\n +untracked/);
});

test('both caches work across CLI runs and filtering does not change the exit status', (t) => {
  const { cwd } = repository(t);
  const reports = [];
  for (const n of [1, 2]) {
    const trace = join(cwd, '.git', 'trace-' + n);
    reports.push(
      lint(cwd, ['--cache', '--cache-location', '.eslintcache', 'app.js'], {
        env: { GIT_TRACE2_EVENT: trace },
      }),
    );
    const commands = readFileSync(trace, 'utf8')
      .trim()
      .split('\n')
      .map((row) => JSON.parse(row));
    assert.equal(
      commands.filter(
        ({ event, name }) => event === 'cmd_name' && name === 'blame',
      ).length,
      2 - n,
    );
    assert.ok(existsSync(join(cwd, '.eslintcache')));
    assert.ok(
      existsSync(join(cwd, format.defaultConfig.cacheLocation, 'blame.json')),
    );
  }
  assert.match(reports[0], /<alex@example\.org>/);
  assert.equal(reports[0], reports[1]);
  const custom = join(cwd, 'custom.mjs');
  writeFileSync(
    custom,
    'import format from ' +
      JSON.stringify(pathToFileURL(formatter).href) +
      ';\nexport default format.withConfig({ email: "sam@example.org" });\n',
  );
  assert.equal(lint(cwd, ['app.js'], { custom }).trim(), '');
});
