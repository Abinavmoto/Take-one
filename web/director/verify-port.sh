#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"${BLOOD_ANYTHING:-blood-anything}" bridge ../../docs/studio/score.js rankEvidence "$tmp/preview" \
  --types 'i64,i64,i64,i64,i64,i64->i64' --int-range 0 1000 --draft
# The only local additions are the namespace, provenance and export annotation.
sed '1,3d; /^@export("rank_evidence")$/d' src/score.blood > "$tmp/reviewed.blood"
diff -u "$tmp/preview/port.blood" "$tmp/reviewed.blood"
