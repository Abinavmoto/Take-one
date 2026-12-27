#!/bin/bash
# Shared, checksum-pinned Blood sources for the MCP server and portable encoder.
# Caller supplies out, work and an optional BLOOD_SOURCE_ARCHIVE.
rev=f3fc22cb0beab5bef698feaf274a7d472deb61af
digest=c60354962c04f70e8a442c07977edf244d5383e2d626469df023f9e4fc55b4f9
pkg="$out/blood-packages-$rev"
if [[ ! -e "$pkg" ]]; then
    archive=${BLOOD_SOURCE_ARCHIVE:-}
    if [[ -z "$archive" ]]; then
        archive="$work/blood.tar.gz"
        curl -q -fsSL --proto '=https' --proto-redir '=https' --tlsv1.2 -o "$archive" "https://github.com/anomalyco/blood/archive/$rev.tar.gz"
    fi
    printf '%s  %s\n' "$digest" "$archive" | shasum -a 256 -c - >/dev/null
    tar -xzf "$archive" -C "$work" "blood-$rev/pkg/mcp" "blood-$rev/pkg/jsonrpc" "blood-$rev/pkg/image" "blood-$rev/pkg/verify"
    mv "$work/blood-$rev/pkg" "$pkg"
fi
for d in mcp jsonrpc image verify; do
    [[ ! -L "$pkg" && ! -L "$pkg/$d" && -s "$pkg/$d/package.blood" ]] || { echo "Invalid package cache $pkg" >&2; exit 1; }
done
