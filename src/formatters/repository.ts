import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { git, gitSync } from './git.js';

export interface Settings {
  abbrev: number;
  blankBoundary: boolean;
  config: string;
}

const configArgs = [
  'config',
  '--null',
  '--get-regexp',
  '^(core\\.(repositoryformatversion|abbrev|attributesfile|autocrlf|eol)|blame\\..*|mailmap\\..*|diff\\..*|filter\\..*)$',
];

function settings(config: string): Settings {
  let abbrev = 7,
    blankBoundary = false;
  for (const item of config.split('\0')) {
    const [key, value] = item.split('\n');
    if (key === 'core.abbrev') {
      if (value === 'no') abbrev = 64;
      else if (Number(value) >= 4) abbrev = Number(value);
    }
    if (key === 'blame.blankboundary')
      blankBoundary = value === undefined || /^(true|on|yes|1)$/i.test(value);
  }
  return { abbrev, blankBoundary, config };
}

export function settingsSync(cwd: string) {
  try {
    return settings(gitSync(configArgs, cwd));
  } catch {
    return settings('');
  }
}

export async function getSettings(cwd: string) {
  return settings(await git(configArgs, cwd).catch(() => ''));
}

// Git reports porcelain paths relative to the worktree root, even from a
// subdirectory. null means no repository. undefined leaves custom Git
// layouts to Git and disables the file cache.
export function worktree(cwd: string) {
  if (
    process.env.GIT_DIR ||
    process.env.GIT_WORK_TREE ||
    process.env.GIT_COMMON_DIR ||
    process.env.GIT_INDEX_FILE ||
    process.env.GIT_REPLACE_REF_BASE
  )
    return;
  let root = resolve(cwd);
  while (!existsSync(join(root, '.git'))) {
    const parent = dirname(root);
    if (parent === root) return null;
    root = parent;
  }
  return root;
}

export function keyFor(root: string, path: string) {
  return relative(root, path).split(sep).join('/');
}

// The commit alone does not describe mailmap, blame rules or the depth of a
// shallow checkout. Never store the contents of Git configuration in the cache.
export function contextKey(root: string, config: string) {
  if (!config) return;
  try {
    root = realpathSync.native(root);
    const gitDir = join(root, '.git');
    const common = statSync(gitDir).isDirectory()
      ? gitDir
      : resolve(root, gitSync(['rev-parse', '--git-common-dir'], root).trim());
    const inputs = [
      join(root, '.mailmap'),
      join(root, '.gitattributes'),
      join(common, 'shallow'),
      join(common, 'info', 'grafts'),
      join(common, 'info', 'attributes'),
    ];
    for (const item of config.split('\0')) {
      const at = item.indexOf('\n');
      const key = item.slice(0, at);
      const value = item.slice(at + 1);
      if (key === 'mailmap.blob') return;
      if (
        value &&
        [
          'mailmap.file',
          'blame.ignorerevsfile',
          'core.attributesfile',
        ].includes(key)
      ) {
        inputs.push(
          value.startsWith('~/')
            ? resolve(homedir(), value.slice(2))
            : resolve(root, value),
        );
      }
    }
    const hash = createHash('sha256').update(root).update('\0').update(config);
    for (const path of inputs) {
      hash.update('\0' + path + '\0');
      if (existsSync(path)) hash.update(readFileSync(path));
    }
    return hash.digest('hex');
  } catch {
    return;
  }
}
