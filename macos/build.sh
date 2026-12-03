#!/bin/bash
# Build "Pixel Shores.app" (a menu bar live wallpaper) into dist/.
# Needs macOS 13+ and Apple's command line tools:  xcode-select --install
set -euo pipefail
cd "$(dirname "$0")/.."
APP="dist/Pixel Shores.app"
rm -rf "$APP" build/macos
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/Data" build/macos

# universal binary: Apple silicon and Intel
for arch in arm64 x86_64; do
  swiftc -O -swift-version 5 -parse-as-library -target "$arch-apple-macos13.0" macos/PixelShores/*.swift macos/PixelShores/Engine/*.swift -o "build/macos/PixelShores-$arch" \
    -framework Cocoa -framework QuartzCore -framework Metal -framework ServiceManagement -framework IOKit
done
lipo -create -output "$APP/Contents/MacOS/PixelShores" build/macos/PixelShores-arm64 build/macos/PixelShores-x86_64

cp macos/Info.plist "$APP/Contents/Info.plist"
# version: $VERSION if set (CI passes the release tag), else the latest local v* tag, else what Info.plist says
VERSION="${VERSION:-$(git describe --tags --abbrev=0 --match 'v*' 2>/dev/null || true)}"
VERSION="${VERSION#v}"
if [ -n "$VERSION" ]; then
  /usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VERSION" "$APP/Contents/Info.plist"
fi
# the coasts, times of day and weather, the real beaches, and the GPU kernel (compiled at launch)
cp macos/PixelShores/Data/coasts.json macos/PixelShores/Data/sites.json "$APP/Contents/Resources/Data/"
cp macos/PixelShores/Engine/Shores.metal "$APP/Contents/Resources/"
# the little picture of each coast in the menu (tools/previews.sh renders them)
cp -R macos/Previews "$APP/Contents/Resources/Previews"
iconutil -c icns macos/AppIcon.iconset -o "$APP/Contents/Resources/AppIcon.icns"

# ad-hoc signature so macOS will run a locally built app
codesign --force --deep --sign - "$APP"
echo "Built $APP"
echo "Open it with:  open \"$APP\"   (it lives in the menu bar; drag it to /Applications to keep it)"
