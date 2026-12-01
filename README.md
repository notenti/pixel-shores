# Pixel Shores

Procedural aerial pixel-art coastlines, rendered at the exact resolution of your Mac's screen.

![Sixteen coasts](docs/coasts.png)

```sh
node render.js --list                                   # displays and coasts
node render.js --display mbp16 --coast maui --time golden --seed 108
node render.js --display studio --dynamic --seed 108    # 5 times of day + macOS dynamic .heic
node render.js --display mbp14 --count 12 --sheet       # 12 random places + a contact sheet
node render.js --display mbp16 --coast skeleton --weather fog --time morning
node render.js --display mbp16 --weather auto --dynamic # weather that suits each coast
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

| id | coast | what's there |
|---|---|---|
| `maui` | Lava Point · West Maui | lava headland, cliff diver at sunset, humpbacks, outrigger canoes |
| `riviera` | Riviera Cove · Ligurian coast | beach-club rows of matching umbrellas, terraced village, yachts |
| `caribbean` | Caribbean Pier · Leeward Antilles | wooden pier, beach bar, stingrays, pelicans |
| `maldives` | Lagoon Villas · Maldives atoll | overwater villas, seaplane, mantas, glowing waves at night |
| `krabi` | Karst Bay · Andaman Sea | limestone towers, longtail boats |
| `oregon` | Haystack Coast · Pacific Northwest | basalt sea stacks, kelp, orcas, driftwood, bonfires |
| `sydney` | Surf Beach · Eastern Australia | big surf, surfers, flags and lifeguard tower, ocean rock pool |
| `seychelles` | Granite Cove · Seychelles | pink granite boulders, giant tortoises |
| `cape` | Penguin Cove · Cape Peninsula | penguin colony, boulders, southern right whales |
| `baja` | Desert Coast · Baja California | cacti, palapas, gray whales, sea lions |
| `cyclades` | Cyclades Cove · Aegean islands | whitewashed village with blue domes, fishing caïques |
| `iceland` | Black Sand · South Iceland | black sand, basalt stacks, puffins, heavy surf |
| `antarctic` | Ice Coast · Antarctic Peninsula | icebergs and floes, penguins, research station, expedition ship |
| `costarica` | River Mouth · Pacific Costa Rica | river plume, mangroves, crocodiles, macaws, surfers |
| `cornwall` | Cornish Cove · Cornwall | hedgerow field patchwork, beach huts, surf |
| `skeleton` | Skeleton Coast · Namibia | dune ridges, shipwreck in the surf, fur seal colony |

Times of day: `morning`, `midday`, `golden`, `sunset`, `night`. A seed fixes the layout, so all five times show the same place.

## Weather

![Weather](docs/weather.png)

`--weather clear | clouds | overcast | fog | rain | storm | snow | auto`

* **clouds:** cloud shadows drift over the land and water.
* **overcast:** flat grey light with soft shadows.
* **fog:** banks of fog over the water and thinner fog on land.
* **rain:** streaks, rings on the water, wet sand, closed umbrellas and an emptier beach.
* **storm:** darker, bigger surf, whitecaps, and lightning in the animated preview.
* **snow:** snow on the ground and trees, with falling flakes.

Weather is drawn before the time-of-day light, so fog turns orange at sunset, and lighthouse beams and windows glow through it at night. `auto` picks weather that suits the coast: fog on the Skeleton Coast, snow at the Ice Coast, rain in Cornwall. It stays fixed for a seed, so a dynamic wallpaper keeps the same weather all day.

## Dynamic wallpaper

`--dynamic` writes the five PNGs and packs them into one `.heic` with Apple's `h24` time-of-day metadata. The frames change at 7:00, 11:30, 16:30, 18:45 and 21:30. Light appearance uses the midday frame and Dark uses the night frame. To install it, double-click the `.heic` and choose "Set Desktop Picture", or drag it into System Settings › Wallpaper.

## Files

* `engine.js`: the generator (coasts, times of day, drawing). It runs in Node and in the browser.
* `render.js`: the command-line renderer and PNG encoder.
* `make_dynamic.py`: builds the `.heic` from a five-frame folder.
* `index.html`: an interactive browser preview with animation.
