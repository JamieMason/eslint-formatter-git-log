import { execFileSync } from 'node:child_process';
import { log } from 'node:console';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const build = resolve(process.argv[2] ?? 'dist');
const { default: format } = await import(
  pathToFileURL(
    statSync(build).isDirectory() ? resolve(build, 'index.js') : build,
  )
);
const context = { cwd: process.cwd(), color: false };
const paths = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter((file) => !file.startsWith('static/') && existsSync(file))
  .slice(0, 20);

function file(path, count, step = 1) {
  const messages = Array.from({ length: count }, (_, i) => ({
    line: i * step + 1,
    column: 12,
    ruleId: 'no-debugger',
    message: 'Unexpected debugger statement.',
    severity: 1,
  }));
  return { filePath: resolve(path), messages };
}

const scenarios = {
  single: [file('README.md', 1)],
  repeated: [file('README.md', 100, 0)],
  adjacent: [file('README.md', 200)],
  sparse: [file('pnpm-lock.yaml', 80, 7)],
  scattered: paths.map((path) => file(path, 1)),
  mixed: [
    'README.md',
    'pnpm-lock.yaml',
    'src/formatters/git-log.ts',
    'CHANGELOG.md',
    'package.json',
  ].map((path) => file(path, 40)),
};

for (const [name, results] of Object.entries(scenarios)) {
  const messages = results.reduce((n, result) => n + result.messages.length, 0);
  const samples = [];
  await format(results, context);
  for (let i = 0; i < 7; i++) {
    const start = performance.now();
    const output = await format(results, context);
    samples.push(performance.now() - start);
    if (
      output.split('Unexpected debugger statement.').length - 1 !==
      messages
    ) {
      throw new Error(`Incorrect message count for ${name}`);
    }
  }
  samples.sort((a, b) => a - b);
  log(
    `${name.padEnd(10)} ${messages} messages in ${results.length} file(s), median ${samples[3].toFixed(2)} ms`,
  );
}
