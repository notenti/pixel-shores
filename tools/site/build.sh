#!/bin/bash
# Render each beach's day with the app's own engine as a video for the site (site/worlds/<id>.mp4): one engine
# step (1/12 s) per frame and 2.4 minutes of daylight, so at 12 fps things move at their real pace and the day takes ~33 s.
#   tools/site/build.sh              every beach
#   tools/site/build.sh waikiki maui just these
# The day is a Friday, so it ends with the fireworks at nine.
set -euo pipefail
cd "$(dirname "$0")/../.."

PLACES=(waikiki hanauma lanikai makapuu waimea pipeline laniakea mokuleia kaanapali napili makena hookipa waianapanapa)
[ $# -gt 0 ] && PLACES=("$@")
DATE=2026-12-04
HOURS=6:21.75:0.04   # 394 frames
SIZE=640x400

# the snapshot tool, built from the app's engine
mkdir -p build/snapshot/resources build/site site/worlds site/previews
cp macos/Windward/Engine/Windward.metal build/snapshot/resources/
cp -R macos/Windward/Data build/snapshot/resources/
swiftc -O -swift-version 5 macos/Windward/Engine/*.swift tools/snapshot/main.swift -o build/snapshot/snapshot -framework Metal -framework QuartzCore
swiftc -O tools/site/video.swift -o build/site/video

for id in "${PLACES[@]}"; do
  rm -rf "build/site/frames/$id"; mkdir -p "build/site/frames/$id"
  build/snapshot/snapshot build/snapshot/resources --coast "$id" --date "$DATE" --hours "$HOURS" --step-ms 83 --settle 0 --size "$SIZE" --out "build/site/frames/$id/" > /dev/null
  build/site/video "build/site/frames/$id" "site/worlds/$id.mp4" 12
  cp "macos/Previews/$id.png" site/previews/
done
