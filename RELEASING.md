# Releasing eslint-formatter-git-log

Prepare releases on `main` with [release-it](https://github.com/release-it/release-it).
Publishing the GitHub draft starts the npm release.

## Set up npm once

In the package settings on npm, add a [trusted publisher](https://docs.npmjs.com/trusted-publishers/)
for GitHub Actions.

| Field | Value |
| --- | --- |
| Organisation or user | `JamieMason` |
| Repository | `eslint-formatter-git-log` |
| Workflow filename | `release.yaml` |
| Environment | Leave blank |

Allow the workflow to publish. Only the publishing job requests an identity
token. The repository needs no npm token.

## Check the release on dev

Use Node.js 26 and the pnpm version in `package.json`. Start with a clean
checkout and all tags.

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm test
pnpm release:preview
```

The preview prints the proposed version and changelog without creating a
commit, tag or GitHub release. Review the breaking changes and the minimum
supported versions.

For the first ESM release, check both the generated changelog and the GitHub
draft. An earlier commit mentions ESLint 8.4. The final minimum is 8.23.0
for the CLI and 9.0.0 for `ESLint.loadFormatter()`. Keep the note about
awaiting calls that pass a formatter context.

Pushes to `dev` and `main` also run [Test release](.github/workflows/test-release.yaml).
It checks the preview and runs `npm publish --dry-run` on a temporary copy of
the packed files. That copy gets a unique prerelease version because npm
rejects versions already on the registry.

## Publish from main

1. Merge the changes into `main`. Wait for CI and Test release to pass.
2. Start from a clean, up-to-date local `main` tracking `origin/main`.
   Make `GITHUB_TOKEN` available to release-it with permission to create
   a draft release in this repository.
3. Run `pnpm run release`. Check the version and release notes before
   confirming. Release-it updates `package.json` and `CHANGELOG.md`, creates
   a local commit and an annotated tag, then opens a GitHub draft.
4. Review the commit and tag. Release-it leaves the push to you.
   Push the branch and the matching tag together.

   ```sh
   version=$(node --print 'require("./package.json").version')
   git push --atomic origin main "refs/tags/$version"
   ```

5. Once the checks pass, verify the draft points to the pushed tag and
   publish it on GitHub. The tag must match the package version exactly,
   without a `v` prefix.

The [Release workflow](.github/workflows/release.yaml) runs CI for the tag.
It checks the package name and version, then publishes the same tarball
that passed the compatibility tests. Prereleases use npm’s `next` tag.
