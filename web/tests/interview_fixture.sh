#!/bin/sh
# Deterministic synthetic 1080p/1 fps video, Opus audio. Supply the same
# jfk.wav used by web/transcription/verify.py. Keep fixtures out of git.
set -eu
if [ "$#" -ne 2 ]; then echo "usage: sh web/tests/interview_fixture.sh jfk.wav two.webm"; exit 1; fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
ffmpeg -v error -f lavfi -i color=c=0x274159:s=1920x1080:r=1:d=120 -an -c:v libvpx-vp9 -cpu-used 7 -row-mt 1 -threads 3 -g 15 -b:v 200k "$tmp/scene.webm"
for i in $(seq 1 60); do echo "file scene.webm"; done > "$tmp/list.txt"
ffmpeg -v error -f concat -i "$tmp/list.txt" -i "$1" -filter_complex \
  '[1:a]aresample=48000,asplit=3[a][b][c];[a]adelay=1200:all=1[p];[b]adelay=3595000:all=1[q];[c]adelay=7188000:all=1[r];[p][q][r]amix=3:normalize=0,apad[s]' \
  -map 0:v -map '[s]' -t 7200 -c:v copy -c:a libopus -b:a 32k -ar 48000 -ac 1 -cluster_time_limit 1000 "$2"
