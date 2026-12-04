#!/bin/bash
# Render each beach with the app's own engine as short videos for the site: for every hour from 6 AM to 10 PM,
# a minute from the top of the hour at its real pace (site/worlds/<id>/<HH>.mp4, one engine step per frame at
# 12 fps). The site plays the clip for the hour it is in Hawaiʻi now, so what you see is the beach as it is at
# that time, light, crowd and all.
#   tools/site/build.sh              every beach
#   tools/site/build.sh waikiki maui just these
# The day is a Friday, so the nine o'clock clip has the fireworks.
#
# The clips (~400 MB in all) aren't kept in git: they're rebuilt here and deployed from site/worlds.
set -euo pipefail
cd "$(dirname "$0")/../.."

PLACES=(waikiki hanauma lanikai makapuu waimea pipeline laniakea mokuleia kaanapali napili makena hookipa waianapanapa)
[ $# -gt 0 ] && PLACES=("$@")
DATE=2026-12-04
FIRST=6 LAST=22
CLIP=60                          # seconds of each hour
STEP=$(echo "1/12/3600" | bc -l) # hours per frame: real time at 12 fps
SPAN=$(echo "$CLIP/3600" | bc -l)
SIZE=640x400

# the snapshot tool, built from the app's engine
mkdir -p build/snapshot/resources build/site site/worlds site/previews
cp macos/Windward/Engine/Windward.metal build/snapshot/resources/
cp -R macos/Windward/Data build/snapshot/resources/
swiftc -O -swift-version 5 macos/Windward/Engine/*.swift tools/snapshot/main.swift -o build/snapshot/snapshot -framework Metal -framework QuartzCore
swiftc -O tools/site/video.swift -o build/site/video

for id in "${PLACES[@]}"; do
  mkdir -p "site/worlds/$id"
  for h in $(seq $FIRST $LAST); do
    hh=$(printf %02d "$h"); dir="build/site/frames/$id/$hh"
    rm -rf "$dir"; mkdir -p "$dir"
    build/snapshot/snapshot build/snapshot/resources --coast "$id" --date "$DATE" --hours "$h:$(echo "$h+$SPAN" | bc -l):$STEP" \
      --step-ms 83 --settle 0 --sleep-ms 2 --size "$SIZE" --out "$dir/" > /dev/null
    # played straight through, never sought: a keyframe every ten seconds keeps each clip to a couple of MB
    KEYFRAME_S=10 QUALITY=0.5 build/site/video "$dir" "site/worlds/$id/$hh.mp4" 12
    rm -rf "$dir"
  done
  cp "macos/Previews/$id.png" site/previews/
done
