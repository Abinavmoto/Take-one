#!/bin/bash
# Run on a logged-in Apple Silicon Mac after Setup.command. Only uses a
# temporary test project. No Downloads, user recordings or camera access.
set -euo pipefail
cd -P "$(dirname "$0")"
export PATH=/usr/bin:/bin:/usr/sbin:/sbin BLOOD_CALLS=off
editor="$PWD/target/bloodline"
fail() { printf '%s\n' "$1" >&2; exit 1; }
[[ $(uname -sm) == 'Darwin arm64' && -x "$editor" ]] || fail 'Run Setup.command on an Apple Silicon Mac first.'
work=$(mktemp -d /tmp/take-one.XXXXXX)
trap 'rm -rf "$work"' EXIT
export BLOODLINE_CACHES="$work/cache"
mkdir -p "$work"/{cache,block,clips,films,library,media}

# Reject direct links and check the executed path too, including dynamic
# loads when dyld tracing is available. The compiler has an absolute path.
reject='/(lib)?(cairo|avcodec|avformat|avutil|swscale|avfilter|avdevice|swresample|postproc)([._/-]|$)'
for exe in "$editor" target/clip-host target/TakeOne.app/Contents/MacOS/bloodline; do
    otool -L "$exe" > "$work/linked"
    if grep -Ei "$reject" "$work/linked"; then fail "Unexpected dependency in $exe"; fi
done
for cmd in ffmpeg ffprobe ffplay; do
    cat > "$work/block/$cmd" <<'STOP'
#!/bin/sh
echo "$0" >> "$BLOODLINE_CACHES/blocked"
exit 123
STOP
    chmod +x "$work/block/$cmd"
done
export PATH="$work/block:$PATH"
cd "$work"
run_editor() {
    # macOS includes Perl. Its alarm persists across exec, limiting each call.
    if ! /usr/bin/perl -e 'alarm 180; $ENV{DYLD_PRINT_LIBRARIES}=1; exec @ARGV or die $!' "$editor" "$@" 2> trace; then
        tail -20 trace >&2
        fail "Native test failed at $1"
    fi
    if [[ -f cache/blocked ]]; then cat cache/blocked >&2; fail 'A forbidden external media tool was invoked.'; fi
    if grep -Ei "$reject" trace; then fail 'A forbidden media library loaded during the render.'; fi
}

cat > clips/fixture.blood <<'BLOOD'
namespace fixture
pub fn draw(mut p: bl.Pen) {
    p.fill(if p.t < 0.5 { bl.rgb(0xff593d) } else { bl.rgb(0x102537) })
    p.box(x:50.0 + p.t*380.0, y:90.0, w:170.0, h:175.0, color:bl.WHITE)
}
BLOOD
project() {
    cat > project.json <<JSON
{"version":1,"width":640,"height":360,"fps":30,"tracks":[{"id":"timeline"}],
"clips":[{"id":"probe","track":"timeline","src":"$1","start":0,"length":1}]}
JSON
}
project clips/fixture.blood
run_editor check
run_editor export "$work/media/native.mp4"
[[ -s media/native.mp4 ]] || fail 'No MP4 produced.'
LC_ALL=C grep -aq avc1 media/native.mp4 || fail 'Missing H.264 sample entry.'
afinfo media/native.mp4 > audio-info
grep -Eiq 'aac' audio-info || fail 'Missing AAC audio track.'

# Decode our own MP4 in Bloodline, at both sides of the cut.
project media/native.mp4
run_editor check
run_editor still before.png --at 0.2
run_editor still after.png --at 0.8
for frame in before.png after.png; do
    sips -g pixelWidth -g pixelHeight "$frame" > dimensions
    grep -q 'pixelWidth: 640' dimensions && grep -q 'pixelHeight: 360' dimensions || fail 'Wrong frame size.'
done
if cmp -s before.png after.png; then fail 'The two decoded images were identical.'; fi
echo 'Native test passed. H.264, AAC and two decoded frames at 640 × 360. No external media tools detected.'
