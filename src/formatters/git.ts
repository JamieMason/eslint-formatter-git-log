import childProcess from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(childProcess.execFile);
const options = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 } as const;

export function gitSync(args: string[], cwd: string, input?: string) {
  return childProcess.execFileSync('git', args, {
    ...options,
    cwd,
    input,
    stdio: 'pipe',
  });
}

export async function git(args: string[], cwd: string, input?: string) {
  const command = run('git', args, { ...options, cwd });
  if (input !== undefined) {
    // Git can reject a path before reading stdin. Report the command's error.
    command.child.stdin?.on('error', () => {}).end(input);
  }
  return (await command).stdout;
}

// Leave room for Git's flags, quoting and the environment.
export function* pathBatches(paths: Iterable<string>) {
  const limit = process.platform === 'win32' ? 24000 : 96000;
  let batch: string[] = [];
  let size = 0;
  for (const path of paths) {
    const length = Buffer.byteLength(path) + 3;
    if (batch.length && size + length > limit) {
      yield batch;
      batch = [];
      size = 0;
    }
    size += length;
    batch.push(path);
  }
  if (batch.length) yield batch;
}
