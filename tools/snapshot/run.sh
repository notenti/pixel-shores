#!/bin/bash
# Build the snapshot tool with the app's engine and render a frame (see main.swift for the options).
#   tools/snapshot/run.sh --coast waikiki --hour 16.5 --out waikiki.png
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p build/snapshot/resources
cp macos/PixelShores/Engine/Shores.metal build/snapshot/resources/
cp -R macos/PixelShores/Data build/snapshot/resources/
swiftc -O -swift-version 5 macos/PixelShores/Engine/*.swift tools/snapshot/main.swift -o build/snapshot/snapshot -framework Metal -framework QuartzCore
build/snapshot/snapshot build/snapshot/resources "$@"
