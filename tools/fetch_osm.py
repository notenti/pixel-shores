#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Download the OpenStreetMap features around each Hawaiian beach in tools/beaches.json.

Coastline, sand, roads, buildings, parks, parking and reef go into one JSON file per beach in an output
folder, for build_sites.py. OSM data is © OpenStreetMap contributors, available under the ODbL.

    uv run tools/fetch_osm.py osm/ [beach-id ...]

Beaches already downloaded are skipped. Busy Overpass servers are retried, alternating between mirrors.
"""

import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BEACHES = json.loads((Path(__file__).parent / "beaches.json").read_text())
ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def query(b: dict) -> str:
    a = f"(around:{round(b.get('radius') or 700)},{b['lat']},{b['lon']})"
    return f"""[out:json][timeout:90];(
    way["natural"]{a}; way["highway"]{a}; way["building"]{a}; way["leisure"]{a}; way["landuse"]{a};
    way["amenity"]{a}; way["man_made"]{a}; way["waterway"]{a}; way["tourism"]{a}; way["shop"]{a};
    relation["natural"]{a}; relation["building"]{a}; relation["leisure"]{a}; relation["landuse"]{a};
    node["amenity"]{a}; node["shop"]{a}; node["tourism"]{a}; node["natural"="tree"]{a}; node["leisure"]{a};
  ); out geom;"""


def fetch_one(b: dict, out: Path) -> None:
    file = out / f"{b['id']}.json"
    if file.exists():
        print(b["id"], "cached")
        return
    wait = 5.0
    for attempt in range(10):
        ep = ENDPOINTS[attempt % len(ENDPOINTS)]
        host = urllib.parse.urlparse(ep).netloc
        body = urllib.parse.urlencode({"data": query(b)}).encode()
        req = urllib.request.Request(ep, data=body, headers={
            "User-Agent": "pixel-shores-site-builder/1.0",
            "Content-Type": "application/x-www-form-urlencoded",
        })
        try:
            with urllib.request.urlopen(req, timeout=120) as res:
                txt = res.read().decode("utf-8")
            if txt.startswith("{"):
                n = len(json.loads(txt)["elements"])
                file.write_text(txt)
                print(b["id"], "ok", n, "elements via", host)
                return
            print(b["id"], "attempt", attempt, host, "not JSON")
        except urllib.error.HTTPError as e:
            print(b["id"], "attempt", attempt, host, e.code)
        except (urllib.error.URLError, TimeoutError) as e:
            print(b["id"], "attempt", attempt, host, type(e).__name__)
        time.sleep(wait)
        wait = min(wait * 2, 60)
    print(b["id"], "FAILED")


def main() -> None:
    sys.stdout.reconfigure(line_buffering=True)  # show progress as it happens, also when piped
    if len(sys.argv) < 2:
        sys.exit("usage: fetch_osm.py <outDir> [id ...]")
    out = Path(sys.argv[1])
    only = set(sys.argv[2:])
    out.mkdir(parents=True, exist_ok=True)
    for b in BEACHES:
        if not only or b["id"] in only:
            fetch_one(b, out)
            time.sleep(2)


if __name__ == "__main__":
    main()
