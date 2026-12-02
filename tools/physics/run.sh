#!/bin/bash
# Build the physics check with the app's engine and run it (see main.swift for the options).
#   tools/physics/run.sh --coasts waikiki,maui --seeds 1-8
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p build/physics
swiftc -O -swift-version 5 macos/PixelShores/Engine/*.swift tools/physics/main.swift -o build/physics/physics -framework Metal -framework QuartzCore
build/physics/physics macos/PixelShores/Data "$@"
