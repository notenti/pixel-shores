#!/bin/bash
# Render each place's day with the app's own engine and join it into a GIF for the site (site/worlds/<id>.gif).
#   tools/site/build.sh              every place
#   tools/site/build.sh waikiki maui just these
# The day is a Friday, so it ends with the fireworks at nine.
set -euo pipefail
cd "$(dirname "$0")/../.."

PLACES=(waikiki hanauma lanikai makapuu waimea pipeline laniakea mokuleia kaanapali napili makena hookipa waianapanapa maui)
[ $# -gt 0 ] && PLACES=("$@")
DATE=2026-12-04
HOURS=6:21.75:0.25   # 64 frames, a quarter hour apart
SIZE=640x400

# the snapshot tool, built from the app's engine
mkdir -p build/snapshot/resources build/site site/worlds site/previews
cp macos/Windward/Engine/Windward.metal build/snapshot/resources/
cp -R macos/Windward/Data build/snapshot/resources/
swiftc -O -swift-version 5 macos/Windward/Engine/*.swift tools/snapshot/main.swift -o build/snapshot/snapshot -framework Metal -framework QuartzCore
swiftc -O tools/site/gif.swift -o build/site/gif

for id in "${PLACES[@]}"; do
  rm -rf "build/site/frames/$id"; mkdir -p "build/site/frames/$id"
  build/snapshot/snapshot build/snapshot/resources --coast "$id" --date "$DATE" --hours "$HOURS" --size "$SIZE" --out "build/site/frames/$id/" > /dev/null
  build/site/gif "build/site/frames/$id" "site/worlds/$id.gif" 0.125
  cp "macos/Previews/$id.png" site/previews/
done
