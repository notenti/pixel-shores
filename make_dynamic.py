#!/usr/bin/env python3
"""Pack a Pixel Shores day set into a macOS dynamic wallpaper (.heic).

    python3 make_dynamic.py out/lava-point-1-3456x2234   ->  out/lava-point-1-3456x2234.heic

The folder must hold 1-morning.png ... 5-night.png (render.js --time all writes these).
macOS reads the apple_desktop:h24 XMP tag and switches frames by time of day;
it uses the midday frame for Light appearance and the night frame for Dark.
"""
import base64, plistlib, sys
from pathlib import Path
from PIL import Image
import pillow_heif

FRAMES = [("1-morning.png", 7/24), ("2-midday.png", 11.5/24), ("3-golden.png", 16.5/24), ("4-sunset.png", 18.75/24), ("5-night.png", 21.5/24)]

def h24_xmp(times, light, dark):
    plist = {"ap": {"l": light, "d": dark}, "ti": [{"i": i, "t": t} for i, t in times]}
    b64 = base64.b64encode(plistlib.dumps(plist, fmt=plistlib.FMT_BINARY)).decode()
    return ('<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="XMP Core 6.0.0">'
            '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
            '<rdf:Description rdf:about="" xmlns:apple_desktop="http://ns.apple.com/namespace/1.0/">'
            f'<apple_desktop:h24>{b64}</apple_desktop:h24>'
            '</rdf:Description></rdf:RDF></x:xmpmeta>').encode()

def main(folder, out=None, quality=94):
    folder = Path(folder)
    out = Path(out) if out else folder.with_suffix(".heic")
    imgs = [Image.open(folder / name).convert("RGB") for name, _ in FRAMES]
    heif = pillow_heif.from_pillow(imgs[0])
    for im in imgs[1:]:
        heif.add_from_pillow(im)
    xmp = h24_xmp([(i, t) for i, (_, t) in enumerate(FRAMES)], light=1, dark=4)
    # 4:4:4 chroma keeps hard pixel edges crisp; quality 94 keeps files small without visible loss on flat colour
    heif.save(out, quality=quality, chroma=444, xmp=xmp)
    print(f"{out}  ({out.stat().st_size/1e6:.1f} MB, {len(imgs)} frames)")
    return out

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(1)
    main(*sys.argv[1:])
