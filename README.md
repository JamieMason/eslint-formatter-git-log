# eslint-formatter-git-log

See the author, commit and age of each line ESLint reports.

[![npm version](https://img.shields.io/npm/v/eslint-formatter-git-log.svg?style=flat-square)](https://www.npmjs.com/package/eslint-formatter-git-log)
[![npm downloads](https://img.shields.io/npm/dm/eslint-formatter-git-log.svg?style=flat-square)](https://www.npmjs.com/package/eslint-formatter-git-log)
[![CI](https://github.com/JamieMason/eslint-formatter-git-log/actions/workflows/ci.yml/badge.svg)](https://github.com/JamieMason/eslint-formatter-git-log/actions/workflows/ci.yml)

## Quick start

Use this in a project with an [ESLint flat config](https://eslint.org/docs/latest/use/configure/configuration-files).

```sh
pnpm add -D eslint eslint-formatter-git-log
pnpm exec eslint --format git-log src
```

![ESLint reports two console warnings by Alex and two errors by Sam in cart.js and checkout.js. Each message includes the commit, author email and age.](static/screenshot.png)

The formatter looks up the affected lines with [Git blame](https://git-scm.com/docs/git-blame).
The last person to edit a line may have inherited the problem.

[Filter by author](#filter-by-author) · [Caching](#caching) ·
[Upgrading from 0.6.4](#upgrading-from-064) · [Configuration](#configuration) ·
[Performance](#performance) · [Development](#development)

## Requirements

- Install Git and make sure your shell can find it.
- Use ESLint 8.23.0 or later with flat config. On ESLint 8, name the file
  `eslint.config.js`. The `ESLint.loadFormatter()` API needs ESLint 9 or later.
- Use Node.js 14.x from 14.17.0, or Node.js 16 or later.
  [ESLint may need a newer Node.js version](https://eslint.org/docs/latest/use/getting-started#prerequisites).

## Filter by author

**Filters only change the report.** ESLint can exit with code 1 even when
the filter hides every error and prints nothing.

Save this as `custom-formatter.mjs` to see only lines last changed by Sam.

```js
import gitLogFormatter from 'eslint-formatter-git-log';

export default gitLogFormatter.withConfig({
  email: 'sam@example.org',
});
```

```sh
pnpm exec eslint --format ./custom-formatter.mjs src
```

![The same report filtered to Sam shows an equality check in cart.js and a debugger statement in checkout.js.](static/screenshot-when-filtered.png)

`email` matches a complete, case-sensitive address. Characters such as `+`
and `.` are literal. Use `emailRegExp: /@example\.org$/i` for a pattern.
If you set both filters, the address must match both.

To show each contributor their own lines, use `getUserEmail()`. It reads
`git config user.email` and applies [Git’s mailmap](https://git-scm.com/docs/git-check-mailmap).
This example also accepts an override from the environment.

```js
import gitLogFormatter from 'eslint-formatter-git-log';

export default gitLogFormatter.withConfig({
  email: process.env.GIT_COMMITTER_EMAIL ?? gitLogFormatter.getUserEmail(),
});
```

## Unsaved changes and new files

The formatter uses the text ESLint checked. For editor buffers and
`--fix-dry-run`, it sends any changes to Git over stdin. Unchanged lines
keep their authors. The formatter labels edited lines `<not.committed.yet>`.

Untracked files show `untracked`. Before the first commit, staged files show
`uncommitted`. For anonymous stdin, missing stdin files, empty files and files
outside the repository, you still see diagnostics without commit details.
Author filters hide messages with no matching email.

## Caching

The formatter caches Git attribution by default. Use
[ESLint’s cache](https://eslint.org/docs/latest/use/command-line-interface#--cache)
alongside it to skip linting unchanged files.

```sh
pnpm exec eslint --cache --format git-log src
```

If you edit one of 20 cached files, only that file needs a new blame lookup.
A new diagnostic in an unchanged file needs a lookup only if its line is
missing from the cache.

Each run checks the working tree and Git settings. The formatter skips cached
attribution for staged changes, unstaged changes and unsaved edits. It can
reuse untouched files across up to 32 linear commits. A merge, a change to
the mailmap or an uncertain history triggers fresh lookups.

The cache lives at `node_modules/.cache/eslint-formatter-git-log/blame.json`.
It contains file paths, fingerprints, line ranges, commit IDs, author emails
and timestamps. It excludes source text and lint messages. Dates, filters and
styles apply each time you run the formatter.

Delete `blame.json` to clear it. Set `cache: false` to disable it. If the cache
is damaged or the directory is read-only, the formatter queries Git directly.

## GitHub Actions

A shallow checkout limits the history Git can see. Git may credit the
oldest available commit for lines that predate it. Fetch the full history
with [actions/checkout](https://github.com/actions/checkout#fetch-all-history-for-all-tags-and-branches).

```yaml
- uses: actions/checkout@v7
  with:
    fetch-depth: 0
```

## Upgrading from 0.6.4

The package now uses ES modules. The CLI still accepts `--format git-log`.
If you have a CommonJS wrapper, rename it to `custom-formatter.mjs`, update
the path passed to ESLint and switch to a default import and export.

```diff
-const gitLogFormatter = require('eslint-formatter-git-log');
-module.exports = gitLogFormatter.withConfig({ emailRegExp: /@example\.org$/i });
+import gitLogFormatter from 'eslint-formatter-git-log';
+export default gitLogFormatter.withConfig({ emailRegExp: /@example\.org$/i });
```

Direct calls with results alone still return a string. Pass ESLint’s working
directory for parallel Git lookups and await the result.

```js
import gitLogFormatter from 'eslint-formatter-git-log';

const report = gitLogFormatter(results);
const parallelReport = await gitLogFormatter(results, {
  cwd: process.cwd(),
  color: false,
});
```

## Configuration

Pass only the values you want to change to `withConfig()`. TypeScript users
can import `Config` to check options and infer callback arguments.

```ts
import gitLogFormatter, { type Config } from 'eslint-formatter-git-log';

const config: Config = {
  cacheLocation: '.cache/git-log',
  label: { warning: 'warn' },
  style: { commit: (hash) => hash.toUpperCase() },
};

export default gitLogFormatter.withConfig(config);
```

| Option | Default | Behaviour |
| --- | --- | --- |
| `cache` | `true` | Reuse attribution for committed lines. |
| `cacheLocation` | `node_modules/.cache/eslint-formatter-git-log` | Directory for `blame.json`, absolute or relative to ESLint’s working directory. |
| `email` | `undefined` | Match one author email. |
| `emailRegExp` | `undefined` | Match author emails with a regular expression. |
| `gutter` | Two spaces | Separate columns. |
| `label` | `{ error: 'error', warning: 'warning' }` | Change either label. |
| `locationColumnWidth` | `8` | Set the minimum width of the line and column numbers. |
| `style` | `gitLogFormatter.defaultConfig.style` | Override any of `filePath`, `location`, `error`, `warning`, `rule`, `commit`, `email` and `date`. Each function takes and returns a string. |

## Performance

On this repository, formatting 200 messages across five files took 14.6 ms
with an empty cache and 6.5 ms on the next run. The published
[0.6.4 package](https://www.npmjs.com/package/eslint-formatter-git-log/v/0.6.4)
took 2,885 ms for the same messages.

| Report | 0.6.4 | Cache disabled | Empty cache | Populated cache |
| --- | ---: | ---: | ---: | ---: |
| One message | 18.5 ms | 8.0 ms | 9.1 ms | 5.9 ms |
| 100 messages on one line | 1,516 ms | 8.2 ms | 8.8 ms | 5.8 ms |
| 200 adjacent lines | 2,219 ms | 10.1 ms | 10.7 ms | 6.7 ms |
| 80 lines spread through one file | 1,604 ms | 8.8 ms | 9.7 ms | 6.4 ms |
| 20 messages across 20 files | 411 ms | 31.3 ms | 33.7 ms | 7.3 ms |
| 200 messages across five files | 2,885 ms | 13.8 ms | 14.6 ms | 6.5 ms |

Each figure is the median of seven runs after one warm-up. Both versions
formatted the same results on a clean checkout of `df6eda0` with Node.js
26.13.1 and Git 2.56.1 on an Apple M5 Pro running macOS. The timings exclude
linting. Your repository and Git history will affect the results.

## Development

Use Node.js 26 and the pnpm version pinned in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm test
pnpm benchmark
```

Run the benchmark in a clean checkout. For reports covering several files,
it also measures a cache missing one file. To compare another build on
the same checkout, run `node benchmark.mjs /path/to/other/dist`.

GitHub Actions runs the tests on Linux, macOS and Windows. It checks the
packed formatter with ESLint 8.23, 9.0 and the latest ESLint.
See [Releasing](RELEASING.md) for the preview and publishing steps.

## Getting help

[Report a bug][bug report] or [request a feature][feature request].

[bug report]:
  https://github.com/JamieMason/eslint-formatter-git-log/issues/new?template=bug_report.md
[feature request]:
  https://github.com/JamieMason/eslint-formatter-git-log/issues/new?template=feature_request.md

## Other projects

If you find these projects useful, please share them.

- [**eslint-plugin-move-files**](https://github.com/JamieMason/eslint-plugin-move-files)<br>Move
  and rename files while keeping imports up to date
- [**eslint-plugin-prefer-arrow-functions**](https://github.com/JamieMason/eslint-plugin-prefer-arrow-functions)<br>Convert
  functions to arrow functions
- [**ImageOptim-CLI**](https://github.com/JamieMason/ImageOptim-CLI)<br>Automates
  ImageOptim, ImageAlpha, and JPEGmini for Mac to make batch optimisation of
  images part of your automated build process.
- [**Jasmine-Matchers**](https://github.com/JamieMason/Jasmine-Matchers)<br>Write
  Beautiful Specs with Custom Matchers
- [**karma-benchmark**](https://github.com/JamieMason/karma-benchmark)<br>Run
  Benchmark.js over multiple Browsers, with CI compatible output
- [**self-help**](https://github.com/JamieMason/self-help#readme)<br>Interactive
  Q&A Guides for Web and the Command Line
- [**syncpack**](https://github.com/JamieMason/syncpack#readme)<br>Manage
  multiple package.json files, such as in pnpm workspaces

## Author

<img src="https://www.gravatar.com/avatar/acdf106ce071806278438d8c354adec8?s=100" align="left">

I'm [Jamie Mason] from [Leeds] in England, I began Web Design and Development in
1999 and have been Contracting and offering Consultancy as Fold Left Ltd
since 2012. Who I've worked with includes [Sky Sports], [Sky Bet], [Sky Poker],
The [Premier League], [William Hill], [Shell], [Betfair], and Football Clubs
including [Leeds United], [Spurs], [West Ham], [Arsenal], and more.

<div align="center">

[![Follow JamieMason on GitHub][github badge]][github]      [![Follow fold_left on Twitter][twitter badge]][twitter]

</div>

<!-- images -->

[github badge]:
  https://img.shields.io/github/followers/JamieMason.svg?style=social&label=Follow
[twitter badge]:
  https://img.shields.io/twitter/follow/fold_left.svg?style=social&label=Follow

<!-- links -->

[arsenal]: https://www.arsenal.com
[betfair]: https://www.betfair.com
[github]: https://github.com/JamieMason
[jamie mason]: https://www.linkedin.com/in/jamiemasonleeds
[leeds united]: https://www.leedsunited.com/
[leeds]: https://www.instagram.com/visitleeds
[premier league]: https://www.premierleague.com
[shell]: https://www.shell.com
[sky bet]: https://www.skybet.com
[sky poker]: https://www.skypoker.com
[sky sports]: https://www.skysports.com
[spurs]: https://www.tottenhamhotspur.com
[twitter]: https://twitter.com/fold_left
[west ham]: https://www.whufc.com
[william hill]: https://www.williamhill.com
