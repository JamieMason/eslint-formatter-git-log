import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function tempDir(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'git-log-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

export const original = 'debugger;\nconsole.log("Ready");\n';

// Build a real Git graph without depending on the project's own history,
// the user's identity or the machine's current clock.
export function repository(t, branches = []) {
  const cwd = tempDir(t);
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '--quiet', '--object-format=sha1');
  git('config', 'core.autocrlf', 'false');
  git('config', 'core.abbrev', '7');
  git('config', 'blame.blankBoundary', 'false');
  const commits = [
    [
      'base',
      'alex',
      [],
      {
        'app.js': 'debugger;\n',
        'empty.js': '',
        'other.js': 'alert("Watch");\n',
      },
    ],
    ['main', 'sam', ['base'], { 'app.js': original }],
    ...branches,
  ];
  const data = (text) => 'data ' + Buffer.byteLength(text) + '\n' + text + '\n';
  let stream = '';
  for (const [i, [name, author, parents, files]] of commits.entries()) {
    stream += 'commit refs/heads/' + name + '\n';
    stream +=
      'committer ' +
      author +
      ' <' +
      author +
      '@example.org> ' +
      (1_700_000_000 + i * 86400) +
      ' +0000\n';
    stream += data(name);
    for (const [index, parent] of parents.entries())
      stream += (index ? 'merge' : 'from') + ' refs/heads/' + parent + '\n';
    for (const [path, text] of Object.entries(files))
      stream +=
        text === null
          ? 'D ' + path + '\n'
          : 'M 100644 inline ' + path + '\n' + data(text);
    stream += '\n';
  }
  execFileSync('git', ['fast-import', '--quiet'], { cwd, input: stream });
  const checkout = (branch) => git('checkout', '--quiet', '--detach', branch);
  checkout('main');
  return { cwd, git, checkout };
}
