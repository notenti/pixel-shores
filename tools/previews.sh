#!/bin/bash
# Render the little pictures beside each coast in the menu bar menu, with the app's own engine.
# They're committed (macos/Previews/), so run this again only when a coast's look changes:
#   tools/previews.sh            every coast and beach
#   tools/previews.sh waikiki hanauma
# Each is a 216x140 art grid (the scene is composed for that size, so it reads as a whole place rather
# than a shrunken screen) at half past noon in clear weather, from the same seed every time.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=macos/Previews
mkdir -p "$OUT"
IDS=("$@")
if [ ${#IDS[@]} -eq 0 ]; then
  # every id in the menu: the COASTS and HAWAII lists in main.swift
  IDS=($(sed -n '/^let COASTS/,/^let WEATHERS/p' macos/Windward/main.swift | grep -oE '^\s+\("[a-z]+"' | grep -oE '[a-z]+'))
fi
tools/snapshot/run.sh --coast "${IDS[0]}" --seed 1 --weather clear --hour 12.5 --size 216x140 --out "$OUT/${IDS[0]}.png"
for id in "${IDS[@]:1}"; do
  build/snapshot/snapshot build/snapshot/resources --coast "$id" --seed 1 --weather clear --hour 12.5 --size 216x140 --out "$OUT/$id.png"
done
