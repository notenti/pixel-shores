# Pixel Shores

**Living pixel-art coastlines for your Mac desktop.**

[![macOS app](https://github.com/notenti/pixel-shores/actions/workflows/macos-app.yml/badge.svg)](https://github.com/notenti/pixel-shores/actions/workflows/macos-app.yml)

![Lagoon Villas, late afternoon: a seaplane taxis past the overwater villas while boats, mantas and swimmers move through the lagoon](docs/live.gif)

Pixel Shores draws a seaside from above, one pixel at a time, and keeps it alive on your desktop. The tide comes in, boats head out at dawn, the beach fills up by lunch, fog burns off, lights come on at dusk, and some Friday nights there are fireworks. Every place is generated from a seed: sixteen kinds of coast, from a Maui lava point to an Antarctic ice coast, and a new one every day if you like. Thirteen real Hawaiian beaches, drawn from their OpenStreetMap layouts, sit alongside them.

![One Friday on Riviera Cove, from before dawn to after the fireworks, in 12 seconds](docs/day.gif)

*One Friday on Riviera Cove, from before dawn to after the fireworks, in 12 seconds.*

## The Mac app

**Pixel Shores.app** lives in the menu bar and runs the scene as your wallpaper, behind your desktop icons, on every display and every Space.

### Through the day

* **Light** follows your clock and blends smoothly from dawn to night. Sunrise and sunset follow the coast's real latitude and today's date: Cornwall is dark by five in December, and Iceland barely gets dark in June.
* **People** arrive through the morning, crowd the sand after lunch and drift home at dusk. Surfers paddle out at dawn and late afternoon, and walkers come out early and at sunset.
* **Boats keep schedules.** Fishing boats run at dawn and again in the afternoon, tour boats and seaplanes run during the day, and trawlers work through the night with their lights on.
* **The sea moves:** a 12.4-hour tide moves the waterline up and down the beach, and an afternoon sea breeze adds whitecaps.
* **Each day has its own weather** suited to the coast: morning fog that burns off by eleven, afternoon cloud, passing showers, an afternoon storm, overcast, or clear.
* **After dark**, windows, lanterns, torches, lighthouse beams, boat lights and bonfires come on, and the Maldives lagoon glows blue where the waves break.
* **Events:** fireworks over the water on Friday and Saturday nights at nine, and at midnight on New Year's Eve. On Lava Point, a cliff diver jumps at sunset.

### Get it

**[Download Pixel Shores for Mac](https://github.com/notenti/pixel-shores/releases/latest/download/Pixel-Shores.zip)** (macOS 13 or later), unzip it, and move **Pixel Shores.app** to Applications. All versions are on the [releases page](https://github.com/notenti/pixel-shores/releases). The app isn't notarized, so the first time, right-click it and choose **Open**. If macOS still refuses, run `xattr -dr com.apple.quarantine "/Applications/Pixel Shores.app"`.

**Or build it** on your Mac. It needs macOS 13 or later and Apple's command line tools (`xcode-select --install`):

```sh
./macos/build.sh
open "dist/Pixel Shores.app"
```

Either way you get one universal app for Apple silicon and Intel Macs.

### The menu

Click the water-waves icon in the menu bar to choose:

| | |
|---|---|
| **Coast** | any of the sixteen, any coast, or one of the thirteen Hawaiian beaches |
| **Place** | a new place every day, keep today's, or shuffle to another |
| **Weather** | suits the coast, or pin clear, clouds, morning fog, overcast, showers or storm |
| **Pixel size** | chunky, standard or fine |
| **Frame rate** | 6, 10 or 15 frames per second |
| **Extras** | a time-and-weather overlay, and "Play a day in 2 minutes" |
| **Pause**, **Open at Login**, **Quit** | |

### Performance

The scene is drawn on a small grid (screen ÷ 4) and scaled up, so there's far less to draw than the full Retina resolution.

| | MacBook Pro 16" wallpaper (864×559 art pixels) |
|---|---|
| One frame | about 10–17 ms on a 2.3 GHz server CPU core, slower than any Apple silicon Mac |
| At 10 frames a second | about 10–17% of one CPU core |
| Memory | about 40 MB for the scene, plus the system web view |
| Changing light | upcoming times of day are built in the background, a few milliseconds per frame, so the animation doesn't stall |

It pauses when your displays sleep, the screen locks, or a fullscreen app covers the desktop. In Low Power Mode it drops to 6 frames a second. Each display runs its own scene. These figures come from a Linux server, not a real Mac, so treat them as estimates.

macOS has no public API for animated third-party wallpapers. Like other live-wallpaper apps, Pixel Shores puts a click-through window just above the desktop picture and below your icons.

## Sixteen coasts

![Sixteen coasts](docs/coasts.png)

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

## Thirteen real Hawaiian beaches

![Thirteen Hawaiian beaches drawn from their real OpenStreetMap layouts](docs/hawaii.png)

Besides the invented coasts, Pixel Shores draws thirteen real beaches on Oʻahu and Maui. Their coastline, sand, reef, roads, parking lots, buildings, pools and footpaths come from [OpenStreetMap](https://www.openstreetmap.org/copyright) (© OpenStreetMap contributors, ODbL), turned so the ocean is at the top. Cars drive the real roads with their headlights on after dark. Building windows light up at dusk, and towers throw shadows as long as they are tall.

| id | beach | what's there |
|---|---|---|
| `waikiki` | Waikīkī Beach · Honolulu | hotels and Kalākaua Ave traffic, surf lessons, outrigger canoes, catamarans, board racks, tiki torches, manu-o-kū (white terns) |
| `hanauma` | Hanauma Bay · SE Oʻahu | crater bay, reef flats full of snorkelers, honu, no boats |
| `lanikai` | Lanikai Beach · Windward Oʻahu | beach houses, kayaks heading for the Mokuluas, paddleboards |
| `makapuu` | Makapuʻu Beach · East Oʻahu | heavy shorebreak with bodysurfers, humpbacks, ʻiwa (frigatebirds) |
| `waimea` | Waimea Bay · North Shore | river lagoon, Kam Hwy, family pop-up tents, a jumper off the rock at sunset |
| `pipeline` | ʻEhukai · Pipeline | big surf packed with surfers, beach houses, ironwoods, chickens |
| `laniakea` | Laniākea · North Shore | honu basking on the sand with onlookers, food trucks, highway traffic, sometimes a monk seal |
| `mokuleia` | Mokulēʻia · North Shore | quiet ironwood shore, kitesurfers, skydivers drifting down, monk seals behind rope rings |
| `kaanapali` | Kāʻanapali Beach · West Maui | resorts, golf, Black Rock cliff diver at sunset, catamarans, humpbacks |
| `napili` | Nāpili Bay · West Maui | sheltered bay with condos and pools, lots of honu and snorkelers |
| `makena` | Mākena · Big Beach | wide sand, kiawe scrub, shorebreak, food trucks by the lot |
| `hookipa` | Hoʻokipa · North Shore Maui | windsurfers, surfers, dozens of honu hauled out on the sand |
| `waianapanapa` | Waiʻānapanapa · Hāna Coast | black-sand cove, lava cliffs, jungle trails |

"Any coast" still picks only from the invented coasts. Choose a Hawaiian beach by id (`--coast waikiki`, `live.html?coast=waikiki`) or from the **Hawaiian beaches** submenu in the Mac app.

To refresh the map data or add a beach, edit `tools/beaches.json` and run:

```sh
node tools/fetch-osm.js osm/          # download OpenStreetMap features around each beach (Overpass API)
node tools/build-sites.js osm/        # rebuild sites.js
node tools/hawaii-sheet.js            # rebuild docs/hawaii.png
```

## Weather

![The same Cornish cove in clear, cloudy, overcast, foggy, rainy, stormy and snowy weather, and fog at night](docs/weather.png)

* **Clouds:** cloud shadows drift over land and water.
* **Overcast:** flat grey light with soft shadows.
* **Fog:** banks of fog over the water, thinner on land.
* **Rain:** streaks, rings on the water, wet sand, closed umbrellas and an emptier beach.
* **Storm:** darker light, bigger surf and whitecaps, with lightning when animated.
* **Snow:** snow on the ground and trees, with falling flakes.

Weather is drawn before the time-of-day light, so fog turns orange at sunset, and lighthouse beams and windows glow through it at night.

## Still and dynamic wallpapers

Prefer a picture that doesn't move? `render.js` writes PNGs at your screen's exact resolution, and can pack the five times of day into a macOS dynamic wallpaper, one `.heic` that changes through the day on its own.

```sh
node render.js --list                                        # displays, coasts and weather
node render.js --display mbp16 --coast maui --time golden --seed 108
node render.js --display studio --dynamic --seed 108         # 5 times of day + a dynamic .heic
node render.js --display mbp16 --coast skeleton --weather fog --time morning
node render.js --display mbp14 --count 12 --sheet            # 12 random places + a contact sheet
```

This needs Node 18 or later. The `.heic` step also needs Python 3 and `pip install pillow-heif`. To use a `.heic`, double-click it and choose "Set Desktop Picture". Light appearance uses the midday frame, and Dark uses the night frame. Six samples are in `wallpapers/`.

| `--display` | resolution | display |
|---|---|---|
| `mba13` | 2560×1664 | MacBook Air 13" |
| `mba15` | 2880×1864 | MacBook Air 15" |
| `mbp14` | 3024×1964 | MacBook Pro 14" |
| `mbp16` | 3456×2234 | MacBook Pro 16" |
| `imac` | 4480×2520 | iMac 24" |
| `studio` | 5120×2880 | Studio Display |
| `xdr` | 6016×3384 | Pro Display XDR |
| `4k` | 3840×2160 | 4K UHD |

Or use `--size WxH` for any other screen.

## In a browser

`live.html` is the same live wallpaper as a web page. Use it in any browser or in [Plash](https://sindresorhus.com/plash); add `?speed=720&hud=1` to watch a day in two minutes. `index.html` is a playground for browsing seeds, coasts, times of day and weather.

| `live.html` option | default | meaning |
|---|---|---|
| `coast` | `auto` | a coast id, or `auto` to pick from the seed |
| `seed` | `daily` | a number for a fixed place, or `daily` for a new place each day |
| `scale` | `4` | screen pixels per art pixel |
| `fps` | `10` | frames per second |
| `weather` | `auto` | `clear`, `clouds`, `marine`, `overcast`, `showers`, `storm` |
| `sunrise`, `sunset` | from latitude | override the daylight hours, e.g. `sunrise=6.5` |
| `speed` | `1` | fast-forward the clock, e.g. `720` plays a day in 2 minutes |
| `hour` | | freeze the clock at an hour, e.g. `hour=19.5` |
| `hud` | `0` | `1` shows the place, time, weather, crowd and tide |
| `whales`, `fireworks` | `1` | `0` turns them off |

`node timelapse.js --coast cornwall --seed 12 --out day.mp4` renders a whole day to video. It needs ffmpeg. Three timelapses are in `docs/timelapse/`.

## How it works

* **A seed is a place.** The shoreline, rocks, villages, trees, props, boats and wildlife all come from one seeded random sequence, kept separate from the light and weather. So a place looks the same at every hour and in every weather.
* **Sharp pixels at any size.** Art is drawn on a grid of screen ÷ scale pixels, enlarged by a whole number, and centre-cropped to the panel's exact resolution, so macOS shows it 1:1. Rocks, water depth and surf grow with the canvas, while people and boats keep their pixel size, so a bigger screen shows more coast rather than bigger blocks.
* **Five lit scenes, blended.** Each time of day has its own lit ground, with shadows that point the right way. The live wallpaper blends between them as the hours pass, and the light grade blends with them.
* **Built in the background.** Scenes are built by a generator that pauses after each small chunk of work. The live wallpaper builds the next time of day a few milliseconds per frame, well before it's needed.

## Repository

| | |
|---|---|
| `engine.js` | the generator: coasts, times of day, weather, animation. Runs in Node and the browser |
| `live.js`, `live.html` | the live wallpaper and the controller that runs its day |
| `macos/` | the Mac app (`PixelShores/main.swift`), its icon and `build.sh` |
| `render.js`, `make_dynamic.py` | still and dynamic wallpapers at exact resolutions |
| `timelapse.js` | a day of the live wallpaper as MP4 |
| `index.html` | the browser playground |
| `test-live.html` | a test bench for the live wallpaper: the Mac app's settings as buttons, with how long each change takes and any stutter |
| `docs/` | the images and videos in this README |
| `wallpapers/` | six sample dynamic wallpapers |
