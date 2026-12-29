import assert from 'node:assert/strict';
import childProcess, { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { ESLint } from 'eslint';
import format from 'eslint-formatter-git-log';

const message = (line) => ({
  column: 2,
  line,
  message: 'Remove this',
  ruleId: 'no-debugger',
  severity: 1,
});

const now = 1_800_000_000;
const first = '1234567'.padEnd(40, '0');
const second = 'abcdef0'.padEnd(40, '1');
const blame = [
  `${second} 6 7 1`,
  'author-mail <b@example.org>',
  `author-time ${now - 90 * 86400}`,
  'filename old path.js',
  `${first} 1 1 1`,
  'author-mail <a@example.org>',
  `author-time ${now - 730 * 86400}`,
  'boundary',
  'filename old path.js',
  `${second} 2 2 1`,
  'filename old path.js',
  '',
].join('\n');

test('skips files without diagnostics', async (t) => {
  const git = t.mock.method(childProcess, 'execFileSync');
  const results = [{ filePath: 'absent.js', messages: [] }];
  assert.equal(format(results), '');
  assert.equal(await format(results, { cwd: process.cwd() }), '');
  assert.equal(git.mock.callCount(), 0);
});

test('batches ranges by path and preserves message order, duplicates and missing locations', (t) => {
  t.mock.method(Date, 'now', () => now * 1000);
  const git = t.mock.method(childProcess, 'execFileSync', () => blame);
  const filePath = 'src/a "$file".js';
  const fatal = Object.freeze({
    message: 'Parse error',
    severity: 2,
    ruleId: null,
  });
  const results = [
    { filePath, messages: [message(7), fatal, message(7)] },
    { filePath, messages: [message(2)] },
  ];
  const report = stripVTControlCharacters(format(results));
  const calls = git.mock.calls.filter((call) =>
    call.arguments[1].includes('blame'),
  );
  assert.equal(calls.length, 1);
  const [command, args] = calls[0].arguments;
  assert.equal(command, 'git');
  assert.ok(args.includes('--incremental'));
  assert.deepEqual(args.slice(-6), ['-L', '1,2', '-L', '7,7', '--', filePath]);
  const warning = (line) =>
    `     ${line}:2  warning  Remove this  no-debugger\n` +
    '          abcdef0 <b@example.org> (3 months ago)\n';
  assert.equal(
    report,
    `\n${filePath}\n` +
      warning(7) +
      '     1:1  error  Parse error  \n' +
      '          ^1234567 <a@example.org> (2 years ago)\n' +
      warning(7) +
      `\n${filePath}\n` +
      warning(2),
  );
});

test('expands a range and ignores metadata inside a commit summary', (t) => {
  t.mock.method(childProcess, 'execFileSync', () =>
    [
      `${first} 20 1 2`,
      'author-mail <a@example.org>',
      'author-time 1',
      'summary misleading\u2028author-mail <fake@example.org>',
      'filename file.js',
      '',
    ].join('\n'),
  );
  const report = format([
    { filePath: 'file.js', messages: [message(1), message(2)] },
  ]);
  assert.equal(report.match(/a@example/g).length, 2);
  assert.doesNotMatch(report, /fake@example/);
});

test('filters before printing headings and honours custom styles for every message', (t) => {
  t.mock.method(childProcess, 'execFileSync', () => blame);
  t.mock.method(Date, 'now', () => now * 1000);
  let calls = 0;
  const custom = format.withConfig({
    emailRegExp: /b@example/g,
    label: { warning: 'warn' },
    gutter: '|',
    locationColumnWidth: 3,
    style: { commit: (hash) => `${++calls}.${hash}` },
  });
  const report = stripVTControlCharacters(
    custom([
      { filePath: 'hidden', messages: [message(1)] },
      { filePath: 'shown', messages: [message(2), message(7)] },
    ]),
  );
  assert.equal(
    report,
    '\nshown\n2:2|warn|Remove this|no-debugger\n' +
      '    1.abcdef0 <b@example.org> (3 months ago)\n' +
      '7:2|warn|Remove this|no-debugger\n' +
      '    2.abcdef0 <b@example.org> (3 months ago)\n',
  );
  assert.equal(custom.getUserEmail, format.getUserEmail);
  assert.equal(custom.defaultConfig, format.defaultConfig);
});

test('matches complete email addresses literally and combines both filters', (t) => {
  const email = 'a.b+dev@example.org';
  t.mock.method(childProcess, 'execFileSync', () =>
    blame.replace('a@example.org', email),
  );
  const results = [{ filePath: 'file.js', messages: [message(1), message(2)] }];
  const report = format.withConfig({ email })(results);
  assert.ok(report.includes(email));
  assert.doesNotMatch(report, /b@example/);
  for (const other of [
    'dev@example.org',
    email.toUpperCase(),
    'a.b+dev@exampleXorg',
    '.*',
    '',
  ]) {
    assert.equal(format.withConfig({ email: other })(results), '');
  }
  assert.equal(
    format.withConfig({ email, emailRegExp: /example/ })(results),
    report,
  );
  assert.equal(format.withConfig({ email, emailRegExp: /^b/ })(results), '');
});

test('splits long argument lists and retains the last sparse diagnostic', (t) => {
  const git = t.mock.method(childProcess, 'execFileSync', (_, args) => {
    if (!args.includes('blame')) return '';
    const ranges = args.slice(args.indexOf('-L'), -2);
    return ranges
      .filter((arg) => arg !== '-L')
      .map((range, i) => {
        const line = range.split(',')[0];
        const metadata = i
          ? ''
          : 'author-mail <b@example.org>\nauthor-time 1\n';
        return `${second} ${line} ${line} 1\n${metadata}filename big.js\n`;
      })
      .join('');
  });
  const messages = Array.from({ length: 4100 }, (_, i) => message(2 * i + 1));
  const report = stripVTControlCharacters(
    format([{ filePath: 'big.js', messages }]),
  );
  const calls = git.mock.calls.filter((call) =>
    call.arguments[1].includes('blame'),
  );
  assert.ok(calls.length > 1 && calls.length <= 5);
  assert.equal(report.match(/no-debugger/g).length, messages.length);
  assert.match(report, /8199:2/);
});

test('loads fresh blame on each call and propagates Git failures', (t) => {
  const git = t.mock.method(childProcess, 'execFileSync', () => blame);
  const results = [{ filePath: 'a.js', messages: [message(1)] }];
  assert.match(format(results), /a@example/);
  git.mock.mockImplementation(() => blame.replace('a@example', 'c@example'));
  assert.match(format(results), /c@example/);
  git.mock.mockImplementation(() => {
    throw new Error('Git failed');
  });
  assert.throws(() => format(results), /Git failed/);
});

function createRepo(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'git-log-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync('git', [
    'clone',
    '--quiet',
    '--shared',
    '--no-checkout',
    '.',
    cwd,
  ]);
  return cwd;
}

test('reports untracked files alongside tracked files without inventing an author', async (t) => {
  const cwd = createRepo(t);
  const filePath = 'new [file].js';
  writeFileSync(join(cwd, filePath), 'debugger;\n');
  writeFileSync(join(cwd, 'staged.js'), 'debugger;\n');
  execFileSync('git', ['add', '--', 'staged.js'], { cwd });
  const results = [
    { filePath, messages: [message(1), message(1)] },
    { filePath: 'staged.js', messages: [message(1)] },
  ];
  const context = { cwd, color: false };
  const report = await format(results, context);
  assert.ok(report.startsWith(`\n${filePath}\n`));
  assert.equal(report.match(/untracked/g).length, 2);
  assert.equal(report.match(/no-debugger/g).length, 3);
  assert.equal(report.split('<not.committed.yet>').length - 1, 1);
  const filtered = await format.withConfig({ emailRegExp: /.*/ })(
    results,
    context,
  );
  assert.doesNotMatch(filtered, /untracked|new \[file\]/);
  assert.match(filtered, /staged\.js/);
  const exact = await format.withConfig({ email: 'not.committed.yet' })(
    results,
    context,
  );
  assert.doesNotMatch(exact, /untracked|new \[file\]/);
  assert.match(exact, /staged\.js/);
  await assert.rejects(
    format([{ filePath: 'staged.js', messages: [message(3)] }], context),
    /git/,
  );

  const previous = process.cwd();
  try {
    process.chdir(cwd);
    assert.equal(
      stripVTControlCharacters(format([results[0]])),
      report.split('\nstaged.js')[0],
    );
    assert.throws(
      () => format([{ filePath: 'absent.js', messages: [message(1)] }]),
      /git/,
    );
  } finally {
    process.chdir(previous);
  }
});

test('ESLint uses its own working directory, tracks edited files and honours colour flags', async (t) => {
  const cwd = createRepo(t);
  const paths = ['a $file.js', 'b.js'];
  for (const path of paths)
    writeFileSync(join(cwd, path), 'debugger;\ndebugger;\n');
  execFileSync('git', ['add', '--', ...paths], { cwd });
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: { rules: { 'no-debugger': 'error' } },
  });
  const formatter = await eslint.loadFormatter(resolve('dist/index.js'));
  const results = await eslint.lintFiles(paths);
  const plain = await formatter.format(results, { color: false });
  assert.equal(stripVTControlCharacters(plain), plain);
  assert.equal(plain.split('<not.committed.yet>').length - 1, 4);
  assert.ok(
    plain.includes(paths[0]) &&
      plain.indexOf(paths[0]) < plain.indexOf(paths[1]),
  );
  const coloured = await formatter.format(results, { color: true });
  assert.ok(coloured.includes('\u001b[31merror'));
  assert.equal(
    stripVTControlCharacters(coloured).split('<not.committed.yet>').length - 1,
    4,
  );
  await assert.rejects(
    format([{ filePath: 'absent.js', messages: [message(1)] }], { cwd }),
    /git/,
  );

  execFileSync(
    'git',
    ['config', '--local', 'user.email', 'alias@example.org'],
    { cwd },
  );
  writeFileSync(
    join(cwd, '.mailmap'),
    '<canonical@example.org> <alias@example.org>\n',
  );
  const email = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      'const { default: format } = await import(process.argv[1]); process.stdout.write(format.getUserEmail())',
      pathToFileURL(resolve('dist/index.js')).href,
    ],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(email, 'canonical@example.org');
});

test('shares one untracked file check and preserves errors in the same batch', async (t) => {
  const cwd = createRepo(t);
  const paths = Array.from({ length: 20 }, (_, i) => `new [${i}] file.js`);
  for (const path of paths) writeFileSync(join(cwd, path), 'debugger;\n');
  const results = paths.map((filePath) => ({
    filePath,
    messages: [message(1)],
  }));
  const uncached = format.withConfig({ cache: false });
  const trace = join(cwd, '.git', 'git-trace');
  const previous = process.env.GIT_TRACE2_EVENT;
  process.env.GIT_TRACE2_EVENT = trace;
  try {
    const report = await uncached(results, { cwd });
    assert.equal(report.match(/untracked/g).length, paths.length);
    const events = readFileSync(trace, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(
      events.filter(
        (event) => event.event === 'cmd_name' && event.name === 'ls-files',
      ).length,
      1,
    );
  } finally {
    if (previous === undefined) delete process.env.GIT_TRACE2_EVENT;
    else process.env.GIT_TRACE2_EVENT = previous;
  }
  await assert.rejects(
    uncached([...results, { filePath: 'missing.js', messages: [message(1)] }], {
      cwd,
    }),
    /git/,
  );
  const oldCwd = process.cwd();
  try {
    process.chdir(cwd);
    const git = t.mock.method(childProcess, 'execFileSync');
    assert.equal(uncached(results).match(/untracked/g).length, paths.length);
    const commands = git.mock.calls.map((call) => call.arguments[1]);
    assert.equal(commands.filter((args) => args.includes('blame')).length, 1);
    assert.equal(
      commands.filter((args) => args.includes('ls-files')).length,
      1,
    );
  } finally {
    process.chdir(oldCwd);
  }
});
