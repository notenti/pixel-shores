# Pixel Shores

Procedural aerial pixel-art coastlines, rendered at the exact resolution of your Mac's screen.

```sh
node render.js --list                                   # displays and coasts
node render.js --display mbp16 --coast maui --time golden --seed 108
node render.js --display studio --dynamic --seed 108    # 5 times of day + macOS dynamic .heic
node render.js --display mbp14 --count 12 --sheet       # 12 random places + a contact sheet
```

Needs Node 18+. The `.heic` step also needs Python 3 with `pip install pillow-heif`.

## How it stays sharp

* Art is drawn on a grid of `screen ÷ scale` pixels (default `--scale 4`, so one art pixel is 2×2 points on a Retina display).
* It's enlarged by a whole number, then centre-cropped to the panel's exact pixels, so macOS shows it 1:1 with no blur.
* Rocks, water depth, surf and boat lanes scale with the canvas. People, boats and umbrellas stay at a fixed pixel size, so a bigger screen shows more coast, not just bigger pixels.
* Use `--scale 3` for finer, busier scenes or `--scale 6` for chunkier art. Use `--size 5120x2160` for any other screen.

| id | resolution | display |
|---|---|---|
| mba13 | 2560×1664 | MacBook Air 13" |
| mba15 | 2880×1864 | MacBook Air 15" |
| mbp14 | 3024×1964 | MacBook Pro 14" |
| mbp16 | 3456×2234 | MacBook Pro 16" |
| imac | 4480×2520 | iMac 24" |
| studio | 5120×2880 | Studio Display |
| xdr | 6016×3384 | Pro Display XDR |
| 4k | 3840×2160 | 4K UHD |

## Coasts

`maui` Lava Point · `riviera` Riviera Cove · `caribbean` Caribbean Pier · `maldives` Lagoon Villas · `krabi` Karst Bay · `oregon` Haystack Coast · `sydney` Surf Beach · `seychelles` Granite Cove · `cape` Penguin Cove · `baja` Desert Coast · `cyclades` Cyclades Cove

Times of day: `morning`, `midday`, `golden`, `sunset`, `night`. A seed fixes the layout, so all five times show the same place.

## Dynamic wallpaper

`--dynamic` writes the five PNGs and packs them into one `.heic` with Apple's `h24` time-of-day metadata. The frames change at 7:00, 11:30, 16:30, 18:45 and 21:30. Light appearance uses the midday frame and Dark uses the night frame. To install it, double-click the `.heic` and choose "Set Desktop Picture", or drag it into System Settings › Wallpaper.

## Files

* `engine.js`: the generator (coasts, times of day, drawing). It runs in Node and in the browser.
* `render.js`: the command-line renderer and PNG encoder.
* `make_dynamic.py`: builds the `.heic` from a five-frame folder.
* `index.html`: an interactive browser preview with animation.
