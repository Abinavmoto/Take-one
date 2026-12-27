#!/bin/bash
# The Bloodshot bootstrap installs the compiler and a subset of the source tree.
# Extract the MCP packages from the exact same verified Blood source release.
set -euo pipefail
cd -P "$(dirname "$0")/.."
rev=f3fc22cb0beab5bef698feaf274a7d472deb61af
blood=${BLOOD:-"$PWD/studio/vendor/bloodshot/.toolchain/blood-0.0.23-${rev:0:9}/bin/blood"}
out=${TAKE_ONE_TARGET:-"$PWD/studio/target"}
[[ "$out" == /* && "$blood" == /* && -x "$blood" ]] || { echo "Use Setup.command or set BLOOD to an absolute Blood 0.0.23 compiler path." >&2; exit 1; }
export BLOOD_CALLS=off
mkdir -p "$out"
work=$(mktemp -d "$out/.mcp.XXXXXX")
trap 'rm -rf "$work"' EXIT
source scripts/packages.sh
mkdir "$work/pkg"
cp -R "$pkg/mcp" "$pkg/jsonrpc" "$work/pkg/"
cp -R mcp/server "$work/server"
echo 'Workspace { members: ["pkg/jsonrpc", "pkg/mcp", "pkg/mcp/stdio", "server"] }' > "$work/workspace.blood"
(cd "$work" && "$blood" build takeone.main --dev -o "$work/take-one-mcp")
mv "$work/take-one-mcp" "$out/take-one-mcp"
