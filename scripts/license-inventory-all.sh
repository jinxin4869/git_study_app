#!/bin/sh
# Regenerate every recorded dependency profile and the direct dependency catalog from the current lockfile.
# Run on macOS/ARM; the Linux profiles are collected in node:22-bookworm-slim (needs Docker).
# Every profile installs with npm 10 (the npm of Node 22 used by CI): npm 11 skips some optional wasm packages,
# so mixing npm versions changes the recorded evidence without any lockfile change.
# Upstream evidence for packages without bundled license text stays manual: `licenses:check` names stale entries.
set -eu
cd "$(dirname "$0")/.."
[ "$(node -p 'process.platform + "-" + process.arch')" = darwin-arm64 ] || { echo 'Run on macOS/ARM so the darwin-arm64 profile can be collected.' >&2; exit 1; }
# Check Docker first: failing after the macOS pass would leave the records half updated.
docker info >/dev/null 2>&1 || { echo 'Start Docker first: the Linux profiles are collected in containers.' >&2; exit 1; }

# Installs the lockfile into a scratch copy, so the working node_modules is never touched.
collect='set -eu
src=$1; npm=$2; work=$(mktemp -d)
trap "rm -rf \"$work\"" EXIT
mkdir -p "$work/scripts" "$work/public/licenses"
cp "$src/package.json" "$src/package-lock.json" "$work/"
cp "$src/scripts/license-inventory.mjs" "$work/scripts/"
cp -R "$src/public/licenses/sources.json" "$src/public/licenses/README.md" "$src/public/licenses/packages" "$work/public/licenses/"
cd "$work"
$npm ci --ignore-scripts --no-audit --no-fund --loglevel=error
node scripts/license-inventory.mjs --catalog >/dev/null
node scripts/license-inventory.mjs
cp public/licenses/dependencies/*.json "$src/public/licenses/dependencies/"
cp public/licenses/dependency-texts/*.txt "$src/public/licenses/dependency-texts/"
cp public/licenses/sources.json public/licenses/README.md "$src/public/licenses/"
cp public/licenses/packages/*.txt "$src/public/licenses/packages/"'

sh -c "$collect" collect "$PWD" 'npx --yes npm@10'
for platform in linux/arm64 linux/amd64; do
  docker run --rm --platform "$platform" -v "$PWD:/repo" node:22-bookworm-slim sh -c "$collect" collect /repo npm
done
node scripts/license-inventory.mjs --prune
node scripts/license-inventory.mjs --check
