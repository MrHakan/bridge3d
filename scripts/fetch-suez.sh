#!/bin/bash
# Fetches the raw Suez Canal sources into ~/Projects/_work/bridge3d/src-suez (not committed):
# OSM coastline, seamarks, bridges, lighthouses, ferry routes, the canal's water polygons and
# fairway lines and the overhead power lines (Overpass, ODbL), the EMODnet DTM (CC BY 4.0; it
# covers the Mediterranean side only) and GEBCO_2026 (public domain, attribution requested) for
# the Gulf of Suez, the lakes and the land heights.
#
# Each download goes to a .part file and is kept only when it is whole: an HTTP 200, more than a
# floor of bytes, Overpass JSON that parses with elements and no `remark` (Overpass reports a
# timeout or a memory limit there, with a 200 and a partial answer), a TIFF that starts as one, a
# GEBCO text with its grid. A file already there and whole is not fetched again (FORCE=1 refetches).
set -u
mkdir -p ~/Projects/_work/bridge3d/src-suez && cd ~/Projects/_work/bridge3d/src-suez
# From the Port Said anchorage in the Mediterranean to the Suez anchorage in the Gulf of Suez.
S=29.80; W=32.15; N=31.50; E=32.68
BBOX="$S,$W,$N,$E"
UA="bridge3d-chart-build/0.1 (https://github.com/MrHakan)"
NODE=$(ls ~/.hermes/tools/node-*/bin/node 2>/dev/null | head -1); NODE=${NODE:-node}
FAILED=0

# Whether an Overpass answer is whole: JSON, an elements array, no remark.
overpass_ok() {  # file
  "$NODE" -e '
    const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    if (!Array.isArray(j.elements)) { console.error("no elements"); process.exit(1); }
    if (j.remark) { console.error("remark: " + j.remark); process.exit(1); }
    console.log(j.elements.length + " elements");' "$1"
}
fetch() {  # name query min-bytes
  if [ -s "$1.json" ] && [ "${FORCE:-0}" != 1 ] && overpass_ok "$1.json" > /dev/null 2>&1; then echo "$1 kept"; return 0; fi
  local wait=10
  for attempt in 1 2 3 4 5 6; do
    for ep in https://maps.mail.ru/osm/tools/overpass/api/interpreter https://overpass-api.de/api/interpreter https://overpass.kumi.systems/api/interpreter; do
      rm -f "$1.json.part"
      code=$(curl -s -m 300 -A "$UA" -o "$1.json.part" -w "%{http_code}" --data-urlencode "data=$2" "$ep")
      size=$(wc -c < "$1.json.part" 2>/dev/null || echo 0)
      echo "$1 try $attempt $ep -> $code $size"
      if [ "$code" = 200 ] && [ "$size" -gt "$3" ] && overpass_ok "$1.json.part"; then mv "$1.json.part" "$1.json"; return 0; fi
    done
    sleep $wait; wait=$((wait * 2))
  done
  rm -f "$1.json.part"
  echo "$1 FAILED"; FAILED=1; return 1
}
fetch coast "[out:json][timeout:250];way[\"natural\"=\"coastline\"]($BBOX);out geom;" 100000
fetch seamarks "[out:json][timeout:250];(node[\"seamark:type\"]($BBOX);way[\"seamark:type\"]($BBOX);relation[\"seamark:type\"]($BBOX););out geom;" 10000
fetch structures "[out:json][timeout:250];(way[\"man_made\"=\"bridge\"]($BBOX);node[\"man_made\"=\"lighthouse\"]($BBOX);way[\"man_made\"=\"lighthouse\"]($BBOX);way[\"man_made\"~\"pier|breakwater|groyne\"]($BBOX);way[\"bridge\"][\"highway\"~\"motorway|trunk|primary|secondary\"]($BBOX);way[\"bridge\"][\"railway\"=\"rail\"]($BBOX););out geom;" 2000
fetch ferries "[out:json][timeout:250];way[\"route\"=\"ferry\"]($BBOX);out geom;" 200
# The canal's own water and its fairway lines: the polygons its section is laid over.
fetch water "[out:json][timeout:250];(way[\"water\"~\"canal|river|lake|lagoon\"]($BBOX);relation[\"water\"~\"canal|river|lake|lagoon\"]($BBOX);way[\"waterway\"~\"canal|fairway\"]($BBOX);relation[\"waterway\"~\"canal|fairway\"]($BBOX););out geom;" 10000
# Overhead power lines: drawn only where OSM gives a clearance over the water.
fetch power "[out:json][timeout:250];(way[\"power\"=\"line\"]($BBOX);node[\"power\"=\"tower\"][\"height\"]($BBOX););out geom;" 500

# WCS 2.0.1: the EMODnet DTM at its native 1/16 arc-minute, with land heights (the Mediterranean side).
if [ -s emodnet.tif ] && [ "${FORCE:-0}" != 1 ]; then echo "emodnet kept"; else
  rm -f emodnet.tif.part
  code=$(curl -s -m 300 -o emodnet.tif.part -w "%{http_code}" "https://ows.emodnet-bathymetry.eu/wcs?service=WCS&version=2.0.1&request=GetCoverage&coverageId=emodnet__mean&subset=Lat($S,$N)&subset=Long($W,$E)&format=image/tiff")
  size=$(wc -c < emodnet.tif.part 2>/dev/null || echo 0)
  echo "emodnet -> $code $size"
  if [ "$code" = 200 ] && [ "$size" -gt 100000 ] && head -c 4 emodnet.tif.part | grep -q -e 'II\*' -e 'MM'; then mv emodnet.tif.part emodnet.tif
  else rm -f emodnet.tif.part; echo "emodnet FAILED"; FAILED=1; fi
fi
# GEBCO_2026 at 15 arc-seconds: grid row j is latitude -90 + (j + 0.5) / 240, column i longitude -180 + (i + 0.5) / 240.
if [ -s gebco.ascii ] && [ "${FORCE:-0}" != 1 ]; then echo "gebco kept"; else
  J0=$(awk "BEGIN{printf \"%d\", ($S + 90) * 240}"); J1=$(awk "BEGIN{printf \"%d\", ($N + 90) * 240}")
  I0=$(awk "BEGIN{printf \"%d\", ($W + 180) * 240}"); I1=$(awk "BEGIN{printf \"%d\", ($E + 180) * 240}")
  rm -f gebco.ascii.part
  code=$(curl -s -m 300 -o gebco.ascii.part -w "%{http_code}" "https://dap.ceda.ac.uk/thredds/dodsC/bodc/gebco/global/gebco_2026/ice_surface_elevation/netcdf/GEBCO_2026.nc.ascii?elevation%5B$J0:$J1%5D%5B$I0:$I1%5D")
  echo "gebco -> $code $(wc -c < gebco.ascii.part 2>/dev/null || echo 0)"
  if [ "$code" = 200 ] && grep -q '^elevation.lon\[' gebco.ascii.part; then mv gebco.ascii.part gebco.ascii
  else rm -f gebco.ascii.part; echo "gebco FAILED"; FAILED=1; fi
fi
if [ "$FAILED" = 0 ]; then
  echo "{\"bbox\":[$S,$W,$N,$E],\"fetched\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" > meta.json
  echo fetch-all-done
else
  echo "fetch incomplete: run again (whole files are kept)"; exit 1
fi
