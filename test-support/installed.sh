#!/usr/bin/env bash
set -euo pipefail

root=$PWD
git clone --quiet --no-hardlinks --no-checkout . "$RUNNER_TEMP/consumer"
cd "$RUNNER_TEMP/consumer"
git checkout HEAD -- benchmark.mjs
echo '{"private":true,"type":"module"}' > package.json
npm install --ignore-scripts --no-audit --no-fund "eslint@$ESLINT_VERSION" "$root"/eslint-formatter-git-log-*.tgz
echo 'export default [{ rules: { "no-debugger": "warn", "no-restricted-syntax": ["warn", "ImportDeclaration"] } }];' > eslint.config.js

lint() {
  node node_modules/eslint/bin/eslint.js --no-color --format git-log "$@"
}

echo 'debugger;' > example.js
git add -- example.js
lint example.js > staged.txt
grep -Fq 'no-debugger' staged.txt
grep -Fq '<not.committed.yet>' staged.txt

echo 'debugger;' | lint --stdin > anonymous.txt
grep -Fq 'no-debugger' anonymous.txt
echo 'debugger;' | lint --stdin --stdin-filename benchmark.mjs > edited.txt
grep -Fq '<not.committed.yet>' edited.txt
echo 'debugger;' | lint --stdin --stdin-filename missing.js > missing.txt
grep -Fq 'no-debugger' missing.txt

: > empty.js
git add -- empty.js
lint --rule 'unicode-bom: [warn, always]' empty.js > empty.txt
grep -Fq 'unicode-bom' empty.txt

for run in 1 2; do
  GIT_TRACE2_EVENT="$PWD/.git/trace-$run" \
    lint --cache --cache-location .eslintcache benchmark.mjs > "report-$run.txt"
  # Relative dates can change between processes.
  sed -E 's/> \([^()]*\)$/>/' "report-$run.txt" > "stable-$run.txt"
done
test -s .eslintcache
test -s node_modules/.cache/eslint-formatter-git-log/blame.json
grep -Fq 'no-restricted-syntax' report-1.txt
cmp stable-1.txt stable-2.txt
grep -Fq '"name":"blame"' .git/trace-1
if grep -Fq '"name":"blame"' .git/trace-2; then
  echo 'Git blame ran again for an unchanged report'
  exit 1
fi
