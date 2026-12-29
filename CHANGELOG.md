# Changelog

## [1.0.0](https://github.com/JamieMason/eslint-formatter-git-log/compare/0.6.4...1.0.0) (2026-12-29)

### ⚠ BREAKING CHANGES

* **format:** ESLint 8.4.0 or later is required because the formatter returns a Promise when passed ESLint’s context. Calls with results alone still return a string.
* **npm:** The formatter is ESM only. Use a default import and ESLint 8.23.0 or later with flat config. The ESLint.loadFormatter() API needs ESLint 9.0.0 or later.

### Features

* **format:** add exact author email matching ([a38f0b0](https://github.com/JamieMason/eslint-formatter-git-log/commit/a38f0b03dabccf877e3b04bc547aa3b42db9454e))
* **format:** cache git blame across reports ([d20d161](https://github.com/JamieMason/eslint-formatter-git-log/commit/d20d1612948434fdebd29cdb9d6c86b11a7f18ba))
* **npm:** add typescript declarations for the formatter ([6c1f722](https://github.com/JamieMason/eslint-formatter-git-log/commit/6c1f7222038d07934d504b070b22f031df360b39))
* **npm:** switch the formatter to native esm ([6b13901](https://github.com/JamieMason/eslint-formatter-git-log/commit/6b139011c92781bfc57875ea0ea828db5cd5d62c))

### Bug Fixes

* **format:** attribute the source text eslint checked ([7bbe551](https://github.com/JamieMason/eslint-formatter-git-log/commit/7bbe551c388537cdfef54adc06a5b0e57617390e))
* **format:** report diagnostics for untracked files ([be42fbf](https://github.com/JamieMason/eslint-formatter-git-log/commit/be42fbfc3a37aa72c499d1eff145eb5865791bfe))
* **format:** validate files before reusing cached blame ([85f29df](https://github.com/JamieMason/eslint-formatter-git-log/commit/85f29dfa7290adc50a74c66b8f4fd9ceca4bfd6f))

### Performance Improvements

* **format:** adapt blame concurrency and overlap status checks ([65a9783](https://github.com/JamieMason/eslint-formatter-git-log/commit/65a9783c556df5cdb5b33424f25e3aa4b1d0f1f3))
* **format:** batch checks for untracked files ([d3c2d5e](https://github.com/JamieMason/eslint-formatter-git-log/commit/d3c2d5ec75d3ab9f2a0b5becb3d4713d39d28775))
* **format:** batch git blame by file and run lookups in parallel ([0c2754d](https://github.com/JamieMason/eslint-formatter-git-log/commit/0c2754db35fa622ca3650f7dce1c9aa717380df9))
* **format:** reuse cached blame across linear commits ([f71a28a](https://github.com/JamieMason/eslint-formatter-git-log/commit/f71a28a5692fcb4a0a947753c3cc2c9c4b60a356))
* **format:** run blame for edited files alongside git status ([81f983f](https://github.com/JamieMason/eslint-formatter-git-log/commit/81f983f8f7fb16636188e49a256a9f67abe3a3d7))
* **format:** run cold blame alongside cache checks ([1c983e9](https://github.com/JamieMason/eslint-formatter-git-log/commit/1c983e91f691cb329c6f87c9515181d81a6a7ebb))
* **format:** use incremental git blame output ([c50bbdf](https://github.com/JamieMason/eslint-formatter-git-log/commit/c50bbdf50aa85efbb3a48d4ab8a1158339deccf3))

## [0.6.4](https://github.com/JamieMason/eslint-formatter-git-log/compare/0.5.4...0.6.4) (2022-05-02)


### Features

* **output:** remove footer containing totals of each type of entry ([9a85f42](https://github.com/JamieMason/eslint-formatter-git-log/commit/9a85f4266962203861c0eb6143f7c7f04af839c9)), closes [#2](https://github.com/JamieMason/eslint-formatter-git-log/issues/2)



## [0.5.4](https://github.com/JamieMason/eslint-formatter-git-log/compare/0.5.3...0.5.4) (2022-05-02)


### Bug Fixes

* **npm:** update dependencies ([036eae2](https://github.com/JamieMason/eslint-formatter-git-log/commit/036eae28146ad0f6216457accd7b09b38485c0eb))



## [0.5.3](https://github.com/JamieMason/eslint-formatter-git-log/compare/0.5.1...0.5.3) (2019-08-28)


### Bug Fixes

* **format:** handle undefined file locations ([860ac92](https://github.com/JamieMason/eslint-formatter-git-log/commit/860ac92de589e7e92830ec059d79d89d0bb9a829))
* **npm:** update dependencies ([e6f3143](https://github.com/JamieMason/eslint-formatter-git-log/commit/e6f3143fa387219912f7dd0a19c6eee04377ec8d))



## [0.5.1](https://github.com/JamieMason/eslint-formatter-git-log/compare/0.3.1...0.5.1) (2019-08-04)


### Features

* **format:** add .getUserEmail() method to aid with filtered reports ([f7e3d87](https://github.com/JamieMason/eslint-formatter-git-log/commit/f7e3d870ec47905084a521c0bc6eaf6fd808e226))
* **format:** expose more configuration ([e985cce](https://github.com/JamieMason/eslint-formatter-git-log/commit/e985ccec0b79767a820449a635e43dcd7c583aa3))



## [0.3.1](https://github.com/JamieMason/eslint-formatter-git-log/compare/0.2.1...0.3.1) (2019-08-03)


### Features

* **format:** add support for personalised reports ([ae941c1](https://github.com/JamieMason/eslint-formatter-git-log/commit/ae941c1cbc9c23f6b779084a8fe02f1dfa0c436c))



## [0.2.1](https://github.com/JamieMason/eslint-formatter-git-log/compare/0.2.0...0.2.1) (2019-08-03)


### Bug Fixes

* **format:** ESLint doesn't always provide an endLine ([5663ee5](https://github.com/JamieMason/eslint-formatter-git-log/commit/5663ee5bf0861afae2538e53ebc99dafa9a65a5e))



# [0.2.0](https://github.com/JamieMason/eslint-formatter-git-log/compare/0.1.0...0.2.0) (2019-08-02)


### Features

* **format:** expose configuration for customisation ([4468586](https://github.com/JamieMason/eslint-formatter-git-log/commit/4468586451d1c14a0d0101eef13c396276dadc87))



# [0.1.0](https://github.com/JamieMason/eslint-formatter-git-log/compare/3aea523e7a910e4d9989e75422a7589e1f486672...0.1.0) (2019-08-02)


### Features

* **format:** include git author, date, and hash ([3aea523](https://github.com/JamieMason/eslint-formatter-git-log/commit/3aea523e7a910e4d9989e75422a7589e1f486672))
