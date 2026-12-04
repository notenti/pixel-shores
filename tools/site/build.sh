#!/bin/bash
# Render each beach for the site with the app's own engine: twenty seconds of a Friday afternoon at half past
# four, at its real pace (site/worlds/<id>.mp4, one engine step per frame at 12 fps). The page loops it.
#   tools/site/build.sh              every beach (a few minutes)
#   tools/site/build.sh waikiki maui just these
set -euo pipefail
cd "$(dirname "$0")/../.."

PLACES=(waikiki hanauma lanikai makapuu waimea pipeline laniakea mokuleia kaanapali napili makena hookipa waianapanapa)
[ $# -gt 0 ] && PLACES=("$@")
DATE=2026-12-04
HOUR=16.5
CLIP=20                          # seconds
STEP=$(echo "1/12/3600" | bc -l) # hours per frame: real time at 12 fps
TO=$(echo "$HOUR+$CLIP/3600" | bc -l)
SIZE=640x400

# the snapshot tool, built from the app's engine
mkdir -p build/snapshot/resources build/site site/worlds site/previews
cp macos/Windward/Engine/Windward.metal build/snapshot/resources/
cp -R macos/Windward/Data build/snapshot/resources/
swiftc -O -swift-version 5 macos/Windward/Engine/*.swift tools/snapshot/main.swift -o build/snapshot/snapshot -framework Metal -framework QuartzCore
swiftc -O tools/site/video.swift -o build/site/video

for id in "${PLACES[@]}"; do
  dir="build/site/frames/$id"
  # (the snapshot tool very occasionally crashes, and the same clip renders fine again: a few tries each)
  for try in 1 2 3; do
    rm -rf "$dir"; mkdir -p "$dir"
    build/snapshot/snapshot build/snapshot/resources --coast "$id" --date "$DATE" --hours "$HOUR:$TO:$STEP" \
      --step-ms 83 --settle 0 --sleep-ms 2 --size "$SIZE" --out "$dir/" > /dev/null && break
    echo "$id: the render stopped (try $try)" >&2
    [ "$try" = 3 ] && exit 1
  done
  # each art pixel a 2×2 block, so the video's half-size colour lines up with the art and stays crisp
  KEYFRAME_S=5 QUALITY=0.75 build/site/video "$dir" "site/worlds/$id.mp4" 12 2
  rm -rf "$dir"
  cp "macos/Previews/$id.png" site/previews/
done
# a new render: tell the page, so browsers holding the last clips fetch these
sed -i '' "s/^const WORLDS_V=\".*\";/const WORLDS_V=\"$(date +%Y%m%d-%H%M%S)\";/" site/index.html
