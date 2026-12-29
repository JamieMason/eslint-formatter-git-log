import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  statSync,
  utimesSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { pathToFileURL } from 'node:url';
import format from 'eslint-formatter-git-log';
import { original, repository } from '../test-support/repository.mjs';

function checkout(t) {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const cwd = mkdtempSync(join(tmpdir(), 'formatter-cache-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync('git', ['clone', '--quiet', '--no-hardlinks', '.', cwd]);
  return cwd;
}
const file = (filePath, ...lines) => ({
  filePath,
  messages: lines.map((line) => ({
    line,
    column: 1,
    message: 'Private diagnostic',
    severity: 2,
  })),
});
const context = (cwd) => ({ cwd, color: false });

// Count actual Git commands instead of setting timing thresholds in CI.
async function trace(cwd, run) {
  const path = join(cwd, '.git', 'formatter-trace');
  writeFileSync(path, '');
  const previous = process.env.GIT_TRACE2_EVENT;
  process.env.GIT_TRACE2_EVENT = path;
  try {
    const report = await run();
    const commands = readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter((event) => event.event === 'start')
      .map((event) => event.argv.slice(1));
    const blame = commands.filter((args) => args.includes('blame'));
    return { report, commands, blame };
  } finally {
    if (previous === undefined) delete process.env.GIT_TRACE2_EVENT;
    else process.env.GIT_TRACE2_EVENT = previous;
  }
}

test('a second process reuses the cache, including with new labels and colours', async (t) => {
  const cwd = checkout(t);
  const results = [file('README.md', 1, 2, 3), file('package.json', 1)];
  const cold = await trace(cwd, () => format(results, context(cwd)));
  assert.equal(cold.blame.length, 2);
  assert.equal(
    cold.commands.filter((args) => args.includes('status')).length,
    1,
  );
  const path = join(cwd, format.defaultConfig.cacheLocation, 'blame.json');
  const contents = readFileSync(path, 'utf8');
  assert.doesNotMatch(
    contents,
    /Private diagnostic|seconds ago|years ago|# eslint-formatter/,
  );
  if (process.platform !== 'win32')
    assert.equal(statSync(path).mode & 0o077, 0);
  const moduleUrl = pathToFileURL(resolve('dist/index.js')).href;
  const warm = await trace(cwd, () =>
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        'Date.now=()=>Number(process.argv[3]); const {default: format}=await import(process.argv[1]); process.stdout.write(await format(JSON.parse(process.argv[2]),{cwd:process.cwd(),color:false}));',
        moduleUrl,
        JSON.stringify(results),
        String(Date.now()),
      ],
      { cwd, encoding: 'utf8' },
    ),
  );
  assert.equal(warm.report, cold.report);
  assert.equal(warm.blame.length, 0);
  assert.equal(
    warm.commands.filter((args) => args.includes('status')).length,
    1,
  );
  const custom = format.withConfig({
    label: { error: 'oops' },
    style: { commit: (hash) => 'ID ' + hash },
  });
  const styled = await trace(cwd, () => custom(results, { cwd, color: true }));
  assert.match(styled.report, /oops/);
  assert.match(styled.report, /ID /);
  assert.notEqual(styled.report, stripVTControlCharacters(styled.report));
  assert.equal(styled.blame.length, 0);
  const filtered = await trace(cwd, () =>
    format.withConfig({ email: 'absent@invalid' })(results, context(cwd)),
  );
  assert.equal(filtered.report, '');
  assert.equal(filtered.blame.length, 0);
  assert.equal(readFileSync(path, 'utf8'), contents);
});

test('only new lines require blame, with shared sync and async cache entries', async (t) => {
  const cwd = checkout(t);
  const cacheLocation = 'cache with spaces';
  const cached = format.withConfig({ cacheLocation });
  const results = [file('README.md', 1, 3)];
  const first = await cached(results, context(cwd));
  const combined = [file('README.md', 1, 2, 3, 4, 5)];
  const more = await trace(cwd, () => cached(combined, context(cwd)));
  assert.equal(more.blame.length, 1);
  assert.deepEqual(more.blame[0].slice(-6), [
    '-L',
    '2,2',
    '-L',
    '4,5',
    '--',
    'README.md',
  ]);
  assert.equal(
    (await trace(cwd, () => cached(combined, context(cwd)))).blame.length,
    0,
  );
  const original = process.cwd();
  try {
    process.chdir(cwd);
    const sync = await trace(cwd, () => cached(results));
    assert.equal(sync.blame.length, 0);
    assert.equal(stripVTControlCharacters(sync.report), first);
    const next = await trace(cwd, () => cached([file('README.md', 6)]));
    assert.equal(next.blame.length, 1);
    assert.equal(
      (await trace(cwd, () => cached([file('README.md', 6)], context(cwd))))
        .blame.length,
      0,
    );
  } finally {
    process.chdir(original);
  }
  assert.ok(existsSync(join(cwd, cacheLocation, 'blame.json')));
  assert.equal(
    existsSync(join(cwd, format.defaultConfig.cacheLocation, 'blame.json')),
    false,
  );
});

test('refreshes only edited paths, including staged changes and subdirectories', async (t) => {
  const cwd = checkout(t);
  const ctx = context(join(cwd, 'src'));
  const path = join(cwd, 'README.md');
  const original = readFileSync(path, 'utf8');
  const results = [file(path, 1), file('../package.json', 1)];
  const first = await format(results, ctx);
  writeFileSync(path, 'Added\n' + original);
  for (const stage of [false, true]) {
    if (stage) execFileSync('git', ['add', '--', 'README.md'], { cwd });
    const changed = await trace(cwd, () => format(results, ctx));
    assert.equal(changed.blame.length, 1);
    assert.equal(changed.blame[0].at(-1), path);
    assert.match(changed.report, /not\.committed\.yet/);
  }
  writeFileSync(path, original);
  execFileSync('git', ['add', '--', 'README.md'], { cwd });
  const clean = await trace(cwd, () => format(results, ctx));
  assert.equal(clean.report, first);
  assert.equal(clean.blame.length, 0);
  rmSync(path);
  await assert.rejects(format(results, ctx), /git/);
});

test('bypasses caching on request and recovers from damaged or inaccessible storage', async (t) => {
  const cwd = checkout(t);
  const results = [file('README.md', 1)];
  const cacheLocation = join(cwd, 'local');
  const disabled = format.withConfig({ cache: false, cacheLocation });
  const ctx = context(cwd);
  const uncached = await trace(cwd, () => disabled(results, ctx));
  assert.ok(!uncached.commands.some((args) => args.includes('status')));
  assert.ok(!existsSync(cacheLocation));
  const cached = format.withConfig({ cacheLocation });
  await cached(results, ctx);
  const path = join(cacheLocation, 'blame.json');
  const valid = JSON.parse(readFileSync(path, 'utf8'));
  for (const data of [
    '{',
    JSON.stringify({ ...valid, version: 0 }),
    JSON.stringify({ ...valid, entries: [['README.md', [[1, 2, {}]]]] }),
  ]) {
    writeFileSync(path, data);
    const repaired = await trace(cwd, () => cached(results, ctx));
    assert.equal(repaired.blame.length, 1);
    assert.equal(repaired.report, uncached.report);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), valid);
  }
  const blocked = format.withConfig({ cacheLocation: 'package.json' });
  assert.equal(await blocked(results, ctx), uncached.report);
  assert.equal(
    (await trace(cwd, () => disabled(results, ctx))).blame.length,
    1,
  );
});

test('honours Git abbreviations and invalidates changes to mailmap and blame settings', async (t) => {
  const cwd = checkout(t);
  const results = [file('README.md', 1)];
  const ctx = context(cwd);
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const full = git(
    'blame',
    '--incremental',
    '-L',
    '1,1',
    '--',
    'README.md',
  ).split(' ')[0];
  const first = await format(results, ctx);
  const email = /<([^>]+)>/.exec(first)[1];
  writeFileSync(join(cwd, '.mailmap'), '<new@example.org> <' + email + '>\n');
  const mapped = await trace(cwd, () => format(results, ctx));
  assert.equal(mapped.blame.length, 1);
  assert.match(mapped.report, /<new@example.org>/);
  git('config', 'core.abbrev', '12');
  assert.ok((await format(results, ctx)).includes(full.slice(0, 12)));
  git('config', 'core.abbrev', 'no');
  assert.ok((await format(results, ctx)).includes(full));
  git('config', 'blame.ignoreRevsFile', 'ignored');
  writeFileSync(join(cwd, 'ignored'), '# no exclusions\n');
  await format(results, ctx);
  writeFileSync(join(cwd, 'ignored'), '# updated\n');
  assert.equal((await trace(cwd, () => format(results, ctx))).blame.length, 1);
});

test('detects untracked files in one status check without issuing blame', async (t) => {
  const cwd = checkout(t);
  const results = Array.from({ length: 20 }, (_, i) => {
    const name = 'new [' + i + '].js';
    writeFileSync(join(cwd, name), 'test\n');
    return file(name, 1);
  });
  const fresh = await trace(cwd, () => format(results, context(cwd)));
  assert.equal(fresh.blame.length, 0);
  assert.equal(
    fresh.commands.filter((args) => args.includes('status')).length,
    1,
  );
  assert.equal(fresh.report.match(/untracked/g).length, 20);
  assert.ok(
    !existsSync(join(cwd, format.defaultConfig.cacheLocation, 'blame.json')),
  );
});

test('cached timestamps are rendered at the time of each report', async (t) => {
  const cwd = checkout(t);
  const ctx = context(cwd);
  const results = [file('README.md', 1)];
  const timestamp = Number(
    execFileSync(
      'git',
      ['blame', '--incremental', '-L', '1,1', '--', 'README.md'],
      { cwd, encoding: 'utf8' },
    ).match(/^author-time (\d+)$/m)[1],
  );
  Date.now.mock.mockImplementation(() => (timestamp + 10) * 1000);
  assert.match(await format(results, ctx), /10 seconds ago/);
  Date.now.mock.mockImplementation(() => (timestamp + 3600 * 3) * 1000);
  const warm = await trace(cwd, () => format(results, ctx));
  assert.equal(warm.blame.length, 0);
  assert.match(warm.report, /3 hours ago/);
});

test('file times can affect scheduling but cannot decide attribution', async (t) => {
  const cwd = checkout(t);
  const path = join(cwd, 'older than the index.js');
  writeFileSync(path, 'test\n');
  utimesSync(path, 1, 1);
  const results = [file(path, 1), file('README.md', 1)];
  const ctx = context(cwd);
  const cold = await format(results, ctx);
  assert.match(cold, /untracked/);
  const warm = await trace(cwd, () => format(results, ctx));
  assert.equal(warm.report, cold);
  assert.equal(warm.blame.length, 0);
  execFileSync('git', ['add', '--', path], { cwd });
  const staged = await format(results, ctx);
  assert.doesNotMatch(staged, /untracked/);
  assert.match(staged, /not\.committed\.yet/);
});

test('detects edits that Git status hides and restores the original attribution', async (t) => {
  const cwd = checkout(t);
  const ctx = context(cwd);
  const name = 'README.md';
  const path = join(cwd, name);
  const contents = readFileSync(path, 'utf8');
  const results = [file(name, 1)];
  const first = await format(results, ctx);
  for (const flag of ['assume-unchanged', 'skip-worktree']) {
    execFileSync('git', ['update-index', '--' + flag, name], { cwd });
    writeFileSync(path, '!' + contents.slice(1));
    const edited = await trace(cwd, () => format(results, ctx));
    assert.match(edited.report, /not\.committed\.yet/);
    assert.equal(edited.blame.length, 1);
    writeFileSync(path, contents);
    execFileSync('git', ['update-index', '--no-' + flag, name], { cwd });
    assert.equal(await format(results, ctx), first);
  }
});

test('concurrent reports in one process keep each other’s ranges', async (t) => {
  const cwd = checkout(t);
  const ctx = context(cwd);
  const numbers = [1, 2, 3, 4, 5, 6, 7, 8];
  await Promise.all(
    numbers.map((line) => format([file('README.md', line)], ctx)),
  );
  const results = [file('README.md', ...numbers)];
  const warm = await trace(cwd, () => format(results, ctx));
  assert.equal(warm.blame.length, 0);
  assert.equal(
    warm.report,
    await format.withConfig({ cache: false })(results, ctx),
  );
});

test('different buffers for the same path neither read nor replace its disk attribution', async (t) => {
  const { cwd } = repository(t);
  const ctx = context(cwd);
  const disk = {
    ...file('app.js', 1, 2),
    source: readFileSync(join(cwd, 'app.js'), 'utf8'),
  };
  const baseline = await format([disk], ctx);
  const path = join(cwd, format.defaultConfig.cacheLocation, 'blame.json');
  const saved = readFileSync(path, 'utf8');
  const source = 'debugger; // unsaved\n' + original;
  const input = [
    { ...file('app.js', 1, 2, 3), source },
    disk,
    { ...file('app.js', 1), source, output: 'console.log("Ready");\n' },
  ];
  const { blame, report } = await trace(cwd, () => format(input, ctx));
  assert.equal(blame.length, 2);
  assert.ok(
    blame.every((args) => args.includes('--contents') && args.includes('-')),
  );
  const authors = (text) => [...text.matchAll(/<([^>]+)>/g)].map((m) => m[1]);
  assert.deepEqual(authors(report), [
    'not.committed.yet',
    'alex@example.org',
    'sam@example.org',
    'alex@example.org',
    'sam@example.org',
    'sam@example.org',
  ]);
  const previous = process.cwd();
  try {
    process.chdir(cwd);
    const sync = stripVTControlCharacters(format(input));
    assert.deepEqual(authors(sync), authors(report));
  } finally {
    process.chdir(previous);
  }
  assert.equal(readFileSync(path, 'utf8'), saved);
  const warm = await trace(cwd, () => format([disk], ctx));
  assert.equal(warm.blame.length, 0);
  assert.equal(warm.report, baseline);
});

test('an empty file and a diagnostic after the final newline have no invented author', async (t) => {
  const { cwd } = repository(t);
  const input = [
    file('empty.js', 1),
    { ...file('app.js', 3, 1), source: original },
    file('<text>', 1),
  ];
  const report = await format(input, context(cwd));
  assert.equal(report.match(/Private diagnostic/g).length, 4);
  assert.deepEqual(report.match(/<[^>]+@[^>]+>/g), ['<alex@example.org>']);
  const filtered = await format.withConfig({ emailRegExp: /.*/ })(
    input,
    context(cwd),
  );
  assert.equal(filtered.match(/Private diagnostic/g).length, 1);
  assert.doesNotMatch(filtered, /empty.js|<text>|3:1/);
});

test('Git can reject a large unsaved buffer before reading stdin', async (t) => {
  const { cwd } = repository(t);
  writeFileSync(join(cwd, 'new.js'), 'debugger;\n');
  const result = { ...file('new.js', 1), source: 'x'.repeat(1024 * 1024) };
  const report = await format([result], context(cwd));
  assert.match(report, /untracked/);
});

test('Git history invalidates a reverted edit and follows a rename without dropping untouched files', async (t) => {
  const { cwd, checkout: move } = repository(t, [
    [
      'edit',
      'jo',
      ['main'],
      { 'app.js': original.replace('debugger;', 'debugger; // edited') },
    ],
    ['revert', 'lee', ['edit'], { 'app.js': original }],
    ['rename', 'lee', ['revert'], { 'app.js': null, 'moved.js': original }],
  ]);
  const ctx = context(cwd);
  const run = (name) => [file(name, 1, 2), file('other.js', 1)];
  const initial = await format(run('app.js'), ctx);
  assert.match(initial, /alex@example.org/);
  for (const [branch, name] of [
    ['revert', 'app.js'],
    ['rename', 'moved.js'],
  ]) {
    move(branch);
    const results = run(name);
    const { blame, report } = await trace(cwd, () => format(results, ctx));
    assert.deepEqual(
      blame.map((args) => args.at(-1)),
      [name],
    );
    assert.match(report, /lee@example.org/);
    assert.equal(
      report,
      await format.withConfig({ cache: false })(results, ctx),
    );
    assert.equal(
      (await trace(cwd, () => format(results, ctx))).blame.length,
      0,
    );
  }
});

test('a rebase and a merge refresh attribution even when the resulting trees match', async (t) => {
  const patch = {
    'app.js': original.replace('debugger;', 'debugger; // on topic'),
  };
  const {
    cwd,
    git,
    checkout: move,
  } = repository(t, [
    ['topic', 'jo', ['main'], patch],
    ['upstream', 'lee', ['main'], { 'notes.txt': 'Upstream\n' }],
    ['rebased', 'jo', ['upstream'], patch],
    ['merged', 'sam', ['upstream', 'topic'], patch],
  ]);
  const ctx = context(cwd);
  const results = [file('app.js', 1), file('other.js', 1)];
  const hash = (ref) => git('rev-parse', ref).slice(0, 7);
  assert.equal(
    git('rev-parse', 'rebased^{tree}'),
    git('rev-parse', 'merged^{tree}'),
  );
  move('topic');
  const start = await format(results, ctx);
  assert.ok(start.includes(hash('topic')));
  for (const [branch, authorCommit] of [
    ['rebased', 'rebased'],
    ['merged', 'topic'],
  ]) {
    move(branch);
    const { blame, report } = await trace(cwd, () => format(results, ctx));
    assert.equal(blame.length, 2);
    assert.ok(report.includes(hash(authorCommit) + ' <jo@example.org>'));
    assert.equal(
      report,
      await format.withConfig({ cache: false })(results, ctx),
    );
    assert.equal(
      (await trace(cwd, () => format(results, ctx))).blame.length,
      0,
    );
  }
});
