import { execFileSync } from 'node:child_process';
import { log } from 'node:console';
import {
  existsSync,
  statSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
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
  return {
    filePath: resolve(path),
    source: readFileSync(path, 'utf8'),
    messages,
  };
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

async function measure(formatter, results, count) {
  const start = performance.now();
  const report = await formatter(results, context);
  const elapsed = performance.now() - start;
  if (report.split('Unexpected debugger statement.').length - 1 !== count)
    throw new Error('Incorrect diagnostic count');
  return elapsed;
}

function median(samples) {
  return (
    samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)].toFixed(2) +
    ' ms'
  );
}

const directory = mkdtempSync(join(tmpdir(), 'git-log-benchmark-'));
const supportsCache = 'cache' in (format.defaultConfig ?? {});
const uncached = supportsCache ? format.withConfig({ cache: false }) : format;

try {
  for (const [name, results] of Object.entries(scenarios)) {
    const count = results.reduce((n, result) => n + result.messages.length, 0);
    const live = [],
      cold = [],
      warm = [],
      partial = [];
    for (let sample = 0; sample <= 7; sample++) {
      const elapsed = await measure(uncached, results, count);
      if (sample) live.push(elapsed);
      if (!supportsCache) continue;
      const cacheLocation = join(directory, name + sample);
      const cached = format.withConfig({ cache: true, cacheLocation });
      const first = await measure(cached, results, count);
      if (!existsSync(join(cacheLocation, 'blame.json')))
        throw new Error(
          'No committed lines to cache for ' +
            name +
            '. Run in a clean checkout.',
        );
      const repeated = await measure(cached, results, count);
      if (sample) {
        cold.push(first);
        warm.push(repeated);
      }
      if (results.length > 1) {
        const primed = format.withConfig({
          cache: true,
          cacheLocation: cacheLocation + '-partial',
        });
        await primed(results.slice(0, -1), context);
        const miss = await measure(primed, results, count);
        if (sample) partial.push(miss);
      }
    }
    const fields = [
      name.padEnd(10),
      count + ' messages in ' + results.length + ' file(s)',
      'uncached ' + median(live),
    ];
    if (supportsCache)
      fields.push('cold ' + median(cold), 'warm ' + median(warm));
    if (partial.length) fields.push('one file missing ' + median(partial));
    log(fields.join('  '));
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
