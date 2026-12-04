#!/bin/bash
# Build the size study with the app's engine and run it (see main.swift for the options).
#   tools/sizes/run.sh --size 640x400
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p build/sizes
swiftc -O -swift-version 5 macos/Windward/Engine/*.swift tools/sizes/main.swift -o build/sizes/sizes -framework Metal -framework QuartzCore
build/sizes/sizes macos/Windward/Data "$@"
