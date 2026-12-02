#!/usr/bin/env bash
# Regenerates every media file the repo ships (developers only; needs ffmpeg
# with libx264/libvpx-vp9/libaom and Python 3 with Pillow). All content is
# made here from scratch (no third-party media), so it is ours to bundle.
#
#   fixtures/maps/        tiny test images/videos for the e2e + unit tests
#   apps/desktop/resources/samples/    sample maps bundled with the app
#   apps/desktop/resources/benchmark/  the fixed 4K benchmark video
set -euo pipefail
cd "$(dirname "$0")/.."
FX=fixtures/maps
SAMPLES=apps/desktop/resources/samples
BENCH=apps/desktop/resources/benchmark
mkdir -p "$FX" "$SAMPLES" "$BENCH"
FF="ffmpeg -hide_banner -loglevel error -y"

# --- Test fixtures: 4 colour quadrants (red TL, green TR, blue BL, yellow BR), 256 × 256.
QUAD="color=c=red:s=128x128[a];color=c=lime:s=128x128[b];color=c=blue:s=128x128[c];color=c=yellow:s=128x128[d];[a][b]hstack[top];[c][d]hstack[bot];[top][bot]vstack"
$FF -f lavfi -i "color=c=black:s=256x256:d=1" -filter_complex "$QUAD,format=rgb24" -frames:v 1 "$FX/quadrants.png"
$FF -i "$FX/quadrants.png" -q:v 2 "$FX/quadrants.jpg"
$FF -i "$FX/quadrants.png" -c:v libwebp -lossless 1 "$FX/quadrants.webp"
# Animated GIF: 10 s of quadrants, then 1 s all magenta (so a screenshot taken
# in the first seconds is deterministic, and the file still animates).
$FF -loop 1 -t 10 -i "$FX/quadrants.png" -f lavfi -i "color=c=magenta:s=256x256:d=1" \
  -filter_complex "[0:v]fps=1[q];[1:v]fps=1[m];[q][m]concat=n=2:v=1,split[s0][s1];[s0]palettegen=reserve_transparent=0[p];[s1][p]paletteuse" \
  -loop 0 "$FX/quadrants.gif"
# 2-second videos of the quadrants (static picture, so any frame is checkable).
$FF -loop 1 -t 2 -r 30 -i "$FX/quadrants.png" -c:v libx264 -pix_fmt yuv420p -crf 12 -movflags +faststart "$FX/quadrants-h264.mp4"
$FF -loop 1 -t 2 -r 30 -i "$FX/quadrants.png" -c:v libvpx-vp9 -pix_fmt yuv420p -crf 10 -b:v 0 "$FX/quadrants-vp9.webm"
# AV1 versions, only for the import warning tests.
$FF -loop 1 -t 1 -r 10 -i "$FX/quadrants.png" -c:v libaom-av1 -cpu-used 8 -crf 40 -pix_fmt yuv420p "$FX/quadrants-av1.mp4"
$FF -loop 1 -t 1 -r 10 -i "$FX/quadrants.png" -c:v libaom-av1 -cpu-used 8 -crf 40 -pix_fmt yuv420p "$FX/quadrants-av1.webm"

# --- Sample image map (procedural dungeon floor, 1920 × 1080).
python3 scripts/make-sample-map.py "$SAMPLES/sample-dungeon.jpg"

# --- Sample looping video map: water caustics, 1920 × 1080, 4 s, VP9 WebM.
# Every term repeats a whole number of times per 4 s, so the last frame flows
# into the first: the loop has no seam.
WATER="geq=lum='128+40*sin(2*PI*(X/160+T/4))+30*sin(2*PI*(Y/120-T/2))+25*sin(2*PI*((X+Y)/220+T/4))':cb='150+8*sin(2*PI*(X/300-T/4))':cr='110'"
$FF -f lavfi -i "color=c=black:s=480x270:r=30:d=4" -vf "$WATER,scale=1920:1080:flags=bicubic,format=yuv420p" \
  -c:v libvpx-vp9 -crf 38 -b:v 0 -row-mt 1 -g 120 "$SAMPLES/sample-water-loop.webm"

# --- Benchmark: fixed 4K (3840 × 2160) 30 fps H.264, 8 s seamless loop.
LAVA="geq=lum='120+45*sin(2*PI*(X/90+T/8))+35*sin(2*PI*(Y/70-T/4))+30*sin(2*PI*((X-Y)/130+T/2))':cb='100+20*sin(2*PI*(X/200+T/8))':cr='170+20*sin(2*PI*(Y/150-T/8))'"
$FF -f lavfi -i "color=c=black:s=960x540:r=30:d=8" -vf "$LAVA,scale=3840:2160:flags=bicubic,format=yuv420p" \
  -c:v libx264 -preset medium -crf 26 -profile:v high -level 5.1 -g 60 -movflags +faststart "$BENCH/benchmark-4k.mp4"

ls -la "$FX" "$SAMPLES" "$BENCH"
