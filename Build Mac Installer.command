#!/bin/bash
set -euo pipefail
unset CDPATH
cd -P "$(dirname "$0")"
bash mac/package.sh
open "${TAKE_ONE_OUTPUT:-$PWD/studio/target}"
