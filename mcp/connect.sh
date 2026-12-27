#!/bin/bash
# Local, non-interactive registration. No model calls, shell profiles or API keys.
set -euo pipefail
unset CDPATH
umask 077
exec </dev/null

fail() { printf '%s\n' "$*" >&2; exit 1; }
usage() { printf '%s\n' 'Usage: bash mcp/connect.sh (--demo | --project DIR) [--trusted] [--replace]'; }
case "${1:-}" in
    -h|--help) usage; exit 0 ;;
    --demo) mode=demo; shift ;;
    --project)
        [[ $# -ge 2 && -n "$2" && "$2" != --* && "$2" != *[[:cntrl:]]* ]] || fail 'Provide a project directory after --project.'
        mode=project
        project=$(cd -P -- "$2" && pwd -P) || fail 'Project directory not found.'
        shift 2 ;;
    *) usage >&2; exit 1 ;;
esac
trusted=0
replace=0
for option in "$@"; do
    case "$option" in
        --trusted) [[ $trusted == 0 ]] || fail 'Duplicate --trusted.'; trusted=1 ;;
        --replace) [[ $replace == 0 ]] || fail 'Duplicate --replace.'; replace=1 ;;
        *) usage >&2; exit 1 ;;
    esac
done
root=$(cd -P -- "$(dirname "$0")/.." && pwd -P)
out=${TAKE_ONE_TARGET:-"$root/studio/target"}
[[ "$out" == /* && "$out" != *[[:cntrl:]]* ]] || fail 'Use an absolute build directory.'
server="$out/take-one-mcp"
editor="$out/bloodline"
command -v codex >/dev/null || fail 'Install the Codex CLI and put codex on PATH.'
if [[ $trusted == 1 ]]; then
    [[ -f "$editor" && -x "$editor" && ! -L "$editor" ]] || fail 'Trusted mode needs the built Bloodline executable. Run Setup.command first.'
fi
[[ -e "$server" || -L "$server" ]] || bash "$root/mcp/build.sh"
[[ -f "$server" && -x "$server" && ! -L "$server" ]] || fail 'Build the server with bash mcp/build.sh first.'

# Serialize parallel invocations under the same Codex home. Suppress configuration
# output, which can contain credentials. Unknown lookup errors must stop here.
home=${CODEX_HOME:-"$HOME/.codex"}
[[ "$home" == /* ]] || fail 'Use an absolute CODEX_HOME.'
mkdir -p "$home"
lock="$home/.take-one-connect.lock"
mkdir "$lock" 2>/dev/null || fail 'Cannot acquire the Take One connection lock. Check for another running setup.'
trap 'rmdir "$lock"' EXIT
if info=$(codex mcp get take-one --json 2>&1 >/dev/null); then
    [[ $replace == 1 ]] || fail 'Codex already has a take-one server. Inspect it with codex mcp get take-one. Add --replace only to replace this registration.'
else
    case "$info" in
        *"No MCP server named 'take-one' found." ) ;;
        *) fail 'Could not verify existing MCP settings. Run codex mcp get take-one to diagnose.' ;;
    esac
fi

if [[ "$mode" == demo ]]; then
    template="$root/examples/Narrate"
    files=(project.json guide.srt script.txt clips/field.blood clips/status.blood clips/caption.blood)
    for file in "${files[@]}"; do
        [[ -s "$template/$file" && ! -L "$template/$file" ]] || fail "Missing Narrate source $file. Restore the example first."
    done
    [[ ! -L "$root/projects" ]] || fail 'Use an unlinked projects folder.'
    mkdir -p "$root/projects"
    project=$(mktemp -d "$root/projects/Demo.XXXXXX")
    # Only copy declared sample sources. Captures or renders added locally stay put.
    mkdir -p "$project/library" "$project/films" "$project/media" "$project/clips"
    for file in "${files[@]}"; do cp "$template/$file" "$project/$file"; done
fi
args=(--project "$project")
if [[ $trusted == 1 ]]; then
    [[ -w "$project" ]] || fail 'Trusted mode requires a writable project.'
    args+=(--trusted "$editor")
fi

# A clean EOF exercises startup checks without issuing an editor command.
"$server" "${args[@]}" >/dev/null
codex mcp add take-one -- "$server" "${args[@]}"
codex mcp get take-one --json >/dev/null
printf 'Project: %s\n' "$project"
if [[ $trusted == 1 ]]; then
    echo 'Trusted editing and rendering enabled for this project.'
else
    echo 'Read-only inspection enabled.'
fi
echo 'Start a fresh Codex session and ask Take One to list the clips.'
