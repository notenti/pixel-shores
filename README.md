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

## Live wallpaper

`live.html` turns a coast into a wallpaper that follows your clock through the day:

* **Light:** the five times of day blend smoothly. Sunrise and sunset follow each coast's real latitude and today's date, so Iceland in June barely gets dark and Cornwall in December gets dark early.
* **People:** the beach fills up from mid-morning and empties after sunset. Surfers come out at dawn and late afternoon, and walkers come out early and around sunset. At night only the bonfires stay lit.
* **Boats:** they keep a schedule. Fishing boats run at dawn and again in the afternoon, tour boats and seaplanes run during the day, kayaks go out in the morning, and trawlers work through the night. Boats only appear or leave while off screen.
* **Sea and sky:** a 12.4-hour tide moves the swash up and down the beach, an afternoon sea breeze adds whitecaps, and lights come on at dusk.
* **Daily weather:** each day picks one weather plan to suit the coast: morning fog that burns off by eleven, afternoon cloud, passing showers, an afternoon storm, overcast, or clear.
* **Events:** fireworks over the water on Friday and Saturday nights at nine, and at midnight on New Year's Eve.
* **A new place every day** by default, or pin one with `coast` and `seed`.

Watch a whole day in a couple of minutes with `live.html?speed=720&hud=1`, or play a timelapse in `docs/timelapse/`.

### The Mac app

`macos/` holds **Pixel Shores.app**, a menu bar app that runs the live scene as your wallpaper on every display and every Space. macOS has no public API for third-party animated wallpapers, so like other live-wallpaper apps it places a click-through window behind the desktop icons.

* Build it on your Mac (macOS 13 or later, Apple's command line tools: `xcode-select --install`):
  ```sh
  ./macos/build.sh
  open "dist/Pixel Shores.app"
  ```
  Drag it to Applications to keep it. Or download the `Pixel-Shores-app` build from the **macOS app** workflow on GitHub Actions. A downloaded build isn't notarized, so the first time, right-click it and choose Open, or run `xattr -dr com.apple.quarantine "Pixel Shores.app"`.
* The water-waves icon in the menu bar lets you pick the coast (or a new place every day), weather, pixel size and frame rate, and turn on whales, weekend fireworks, the time-and-weather overlay, a two-minute day preview, Pause, and Open at Login.
* It pauses when your displays sleep, the screen locks, or a fullscreen app covers the desktop, and drops to 6 frames a second in Low Power Mode. Each display runs its own scene.

You can also run `live.html` in [Plash](https://sindresorhus.com/plash) or any browser.

| option | default | meaning |
|---|---|---|
| `coast` | `auto` | a coast id, or `auto` to pick from the seed |
| `seed` | `daily` | a number for a fixed place, or `daily` for a new place each day |
| `scale` | `4` | screen pixels per art pixel |
| `fps` | `10` | frames per second (pixel art looks right at 8–12) |
| `weather` | `auto` | `clear`, `clouds`, `marine`, `overcast`, `showers`, `storm` |
| `sunrise`, `sunset` | from latitude | override the daylight hours, e.g. `sunrise=6.5` |
| `speed` | `1` | fast-forward the clock, e.g. `720` plays a day in 2 minutes |
| `hour` | | freeze the clock at an hour, e.g. `hour=19.5` |
| `hud` | `0` | `1` shows the place, time, weather, crowd and tide |
| `whales`, `fireworks` | `1` | `0` turns them off |

For example: `live.html?coast=cyclades&seed=4242&fps=12`

```sh
node timelapse.js --coast cornwall --seed 12 --weather marine --date 2026-12-04 --out day.mp4   # needs ffmpeg
```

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
* `live.html` + `live.js`: the live wallpaper and the controller that runs its day.
* `timelapse.js`: renders a day of the live wallpaper to MP4.
