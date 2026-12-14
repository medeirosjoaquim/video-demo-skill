#!/usr/bin/env bash
# Make a contact sheet (grid of evenly spaced frames, each stamped with its time) from a video,
# so an agent can LOOK at a take without watching it.  usage: contact-sheet.sh video.mp4 [out.png] [cols] [rows]
set -euo pipefail
in="$1"; out="${2:-${in%.*}.sheet.png}"; cols="${3:-4}"; rows="${4:-4}"
n=$((cols*rows))
dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$in")
step=$(awk -v d="$dur" -v n="$n" 'BEGIN{printf "%.3f", d/n}')
ffmpeg -y -v error -i "$in" -vf "fps=1/${step},scale=480:-1,drawtext=text='%{pts\:hms}':x=8:y=8:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.6,tile=${cols}x${rows}:padding=4:color=black" -frames:v 1 "$out" 2>/dev/null \
 || ffmpeg -y -v error -i "$in" -vf "fps=1/${step},scale=480:-1,tile=${cols}x${rows}:padding=4:color=black" -frames:v 1 "$out"
printf '%s  (%.1fs, one frame every %ss)\n' "$out" "$dur" "$step"
