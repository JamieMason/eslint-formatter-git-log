# eslint-formatter-git-log

> ESLint Formatter featuring Git Author, Date, and Hash

[![NPM version](http://img.shields.io/npm/v/eslint-formatter-git-log.svg?style=flat-square)](https://www.npmjs.com/package/eslint-formatter-git-log)
[![NPM downloads](http://img.shields.io/npm/dm/eslint-formatter-git-log.svg?style=flat-square)](https://www.npmjs.com/package/eslint-formatter-git-log)
[![CI](https://github.com/JamieMason/eslint-formatter-git-log/actions/workflows/ci.yml/badge.svg)](https://github.com/JamieMason/eslint-formatter-git-log/actions/workflows/ci.yml)

## Table of Contents

- [🌩 Installation](#-installation)
- [🕹 Usage](#-usage)
- [Caching](#caching)
- [👀 Examples](#-examples)
- [⚖️ Configuration](#️-configuration)
- [Development](#development)
- [🙋🏽‍♂️ Getting Help](#♂️-getting-help)
- [👀 Other Projects](#-other-projects)
- [🤓 Author](#-author)

## 🌩 Installation

Use Git and ESLint with [flat config](https://eslint.org/docs/latest/use/configure/configuration-files).
The CLI needs ESLint 8.23.0 or later. On ESLint 8, use `eslint.config.js`.
The `ESLint.loadFormatter()` API needs ESLint 9.0.0 or later.

The formatter supports Node.js 14.x from 14.17.0, and Node.js 16 or later.
Your [version of ESLint](https://eslint.org/docs/latest/use/getting-started#prerequisites)
may require a newer Node.js release.

```bash
pnpm add -D eslint eslint-formatter-git-log
```

## 🕹 Usage

To use the default configuration, set ESLint's
[`--format`](https://eslint.org/docs/latest/use/command-line-interface#-f---format)
option to `git-log` as follows:

```bash
eslint --format git-log './src/**/*.js'
```

The formatter groups messages by file and asks Git for the affected lines.
ESLint runs these lookups in parallel and prints the results in their original
order. Each report reads the current working tree.

Files Git does not track still appear in the report. They show `untracked`
in place of commit details. Reports filtered by author omit these files.

The package is ESM only. Use a default import in custom formatters.

```js
import gitLogFormatter from 'eslint-formatter-git-log';
```

Calling `gitLogFormatter(results)` returns a string. Use
`await gitLogFormatter(results, { cwd: process.cwd() })` for parallel lookups.

TypeScript declarations are included. Use `Config` to check a custom
configuration and infer the argument types of style callbacks.

```ts
import gitLogFormatter, { type Config } from 'eslint-formatter-git-log';

const config: Config = {
  style: { commit: (hash) => hash.toUpperCase() },
};

export default gitLogFormatter.withConfig(config);
```

## Caching

The formatter caches Git attribution by default. This works independently of
[ESLint’s `--cache` option](https://eslint.org/docs/latest/use/command-line-interface#--cache).
You can use both together.

For example, if a report covers 20 unchanged files and you edit one, the
formatter runs `git blame` only for that file. A new diagnostic in an
unchanged file needs a lookup only if its line is missing from the cache.

Each report checks the working tree and Git settings. The formatter skips
cached entries for staged and unstaged changes. It can reuse untouched files
across up to 32 linear commits. After a merge or an uncertain history change,
it starts fresh. Changes to the mailmap or ignored revisions also trigger new
lookups.

The default file is
`node_modules/.cache/eslint-formatter-git-log/blame.json`. It contains file
paths, file fingerprints, line ranges, commit IDs, author email addresses and
timestamps.
It excludes source text and lint messages. The formatter recalculates relative
dates and applies your filters and styles each time.

Set `cacheLocation` to an absolute directory or one relative to ESLint’s
working directory. This `custom-formatter.mjs` uses `.cache/git-log/blame.json`.

```js
import gitLogFormatter from 'eslint-formatter-git-log';

export default gitLogFormatter.withConfig({
  cacheLocation: '.cache/git-log',
});
```

Use `gitLogFormatter.withConfig({ cache: false })` to skip reading and writing
the cache. Delete `blame.json` to clear it. If the file is damaged or the
directory is read-only, the formatter can still get attribution from Git.

## 👀 Examples

### Full Report

By default, a report of every Error or Warning in the Codebase is displayed:

![screenshot](static/screenshot.png)

### Personalised Reports

Use `email` to match a complete address. Matching is case-sensitive, and
characters such as `+` and `.` have their usual meaning in an email address.
Use `emailRegExp` for patterns such as `/@example\.org$/i`. If you set both
filters, the address must match both.

1.  Create `custom-formatter.mjs` in your project.

    ```js
    import gitLogFormatter from 'eslint-formatter-git-log';

    export default gitLogFormatter.withConfig({
      email: 'you+work@example.org',
    });
    ```

2.  Set ESLint's
    [`--format`](https://eslint.org/docs/latest/use/command-line-interface#-f---format)
    option to your customised version instead of `git-log`:

    ```bash
    eslint --format ./custom-formatter.mjs './src/**/*.js'
    ```

![screenshot](static/screenshot-when-filtered.png)

### Contributor Reports

To extend personalised reports to your Team, the Git Committer Email is needed.

#### `gitLogFormatter.getUserEmail()`

An optional helper is available at `gitLogFormatter.getUserEmail()` which reads
`git config user.email` and feeds it through `git check-mailmap`.

```js
import gitLogFormatter from 'eslint-formatter-git-log';

export default gitLogFormatter.withConfig({
  email: gitLogFormatter.getUserEmail(),
});
```

#### `$GIT_COMMITTER_EMAIL`

To prefer the committer address from the environment, fall back to Git when
the variable is unset.

```js
import gitLogFormatter from 'eslint-formatter-git-log';

export default gitLogFormatter.withConfig({
  email: process.env.GIT_COMMITTER_EMAIL ?? gitLogFormatter.getUserEmail(),
});
```

#### References

- [First-time git setup](https://git-scm.com/book/en/v2/Getting-Started-First-Time-Git-Setup)
- [Setting your commit email address](https://help.github.com/en/articles/setting-your-commit-email-address)
- [Configure git to not guess `user.email`](https://stackoverflow.com/questions/19821895/can-i-configure-git-so-it-does-not-guess-user-email-configuration-settings)
- [`git config`](https://git-scm.com/docs/git-config)
- [`git check-mailmap`](https://www.git-scm.com/docs/git-check-mailmap)
- [`$GIT_COMMITTER_EMAIL`](https://git-scm.com/book/en/v2/Git-Internals-Environment-Variables)

## ⚖️ Configuration

This example lists every available option with its corresponding default value.
You don't need to provide a value for every configuration item, just the ones
you want to change.

```js
import gitLogFormatter from 'eslint-formatter-git-log';
const { style } = gitLogFormatter.defaultConfig;

export default gitLogFormatter.withConfig({
  // Reuse Git attribution across reports.
  cache: true,
  // Directory containing blame.json.
  cacheLocation: 'node_modules/.cache/eslint-formatter-git-log',
  // Match a complete author email address.
  email: undefined,
  // Match author email addresses with a regular expression.
  emailRegExp: undefined,
  // Whitespace to insert between items when formatting
  gutter: '  ',
  // Translations for plain text used when formatting
  label: {
    error: 'error',
    warning: 'warning',
  },
  // Increase if you have files with 1000s of lines
  locationColumnWidth: 8,
  // Each function takes a string and returns the text to print.
  style: {
    // eg. "error"
    error: style.error,
    // eg. "/Users/guybrush/Dev/grogrates/src/index.js"
    filePath: style.filePath,
    // eg. "warning"
    warning: style.warning,
    // eg. "161:12"
    location: style.location,
    // eg. "no-process-exit"
    rule: style.rule,
    // eg. "bda304e570"
    commit: style.commit,
    // eg. "(1 year, 2 months ago)"
    date: style.date,
    // eg. "<guybrush@threepwood.grog>"
    email: style.email,
  },
});
```

## Development

Use Node.js 26 and the pnpm version pinned in `package.json`. Run
`pnpm install --frozen-lockfile`, `pnpm lint` and `pnpm test`.

GitHub Actions reads `.node-version` for the build. It tests the packed
formatter with the oldest supported CLI, ESLint 9 and the latest ESLint.

Run `pnpm benchmark` in a clean checkout. It reports the median of seven runs
after a warm-up. It measures formatting with caching disabled, an empty cache
and a populated cache. Reports covering several files also measure the cost
of one missing file. Each case uses a temporary directory.

To compare another build on the same checkout, run
`node benchmark.mjs /path/to/other/dist`.

## 🙋🏽‍♂️ Getting Help

Get help with issues by creating a [Bug Report] or discuss ideas by opening a
[Feature Request].

[bug report]:
  https://github.com/JamieMason/eslint-formatter-git-log/issues/new?template=bug_report.md
[feature request]:
  https://github.com/JamieMason/eslint-formatter-git-log/issues/new?template=feature_request.md

## 👀 Other Projects

If you find my Open Source projects useful, please share them ❤️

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

## 🤓 Author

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
