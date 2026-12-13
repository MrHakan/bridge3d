#!/bin/bash
# Fetches the raw Zhoushan fishing grounds sources into ~/Projects/_work/bridge3d/src-zhoushan (not committed):
# OSM coastline, seamarks, bridges, lighthouses and ferry routes (Overpass, ODbL) and GEBCO_2026 depths
# (OPeNDAP text, the GEBCO grid's own cells; public domain, attribution requested).
set -u
mkdir -p ~/Projects/_work/bridge3d/src-zhoushan && cd ~/Projects/_work/bridge3d/src-zhoushan
S=29.60; W=122.10; N=30.85; E=123.25
BBOX="$S,$W,$N,$E"
UA="bridge3d-chart-build/0.1 (https://github.com/MrHakan)"
fetch() {  # name query min-bytes
  local wait=10
  for attempt in 1 2 3 4 5 6; do
    for ep in https://maps.mail.ru/osm/tools/overpass/api/interpreter https://overpass-api.de/api/interpreter https://overpass.kumi.systems/api/interpreter; do
      code=$(curl -s -m 240 -A "$UA" -o "$1.json" -w "%{http_code}" --data-urlencode "data=$2" "$ep")
      size=$(wc -c < "$1.json")
      echo "$1 try $attempt $ep -> $code $size"
      if [ "$code" = 200 ] && [ "$size" -gt "$3" ] && head -c 50 "$1.json" | grep -q '{'; then return 0; fi
    done
    sleep $wait; wait=$((wait * 2))
  done
  echo "$1 FAILED"; return 1
}
fetch coast "[out:json][timeout:200];way[\"natural\"=\"coastline\"]($BBOX);out geom;" 100000
fetch seamarks "[out:json][timeout:200];(node[\"seamark:type\"]($BBOX);way[\"seamark:type\"]($BBOX);relation[\"seamark:type\"]($BBOX););out geom;" 10000
fetch structures "[out:json][timeout:200];(way[\"man_made\"=\"bridge\"]($BBOX);node[\"man_made\"=\"lighthouse\"]($BBOX);way[\"man_made\"=\"lighthouse\"]($BBOX);way[\"man_made\"~\"pier|breakwater|groyne\"]($BBOX););out geom;" 2000
fetch ferries "[out:json][timeout:200];way[\"route\"=\"ferry\"]($BBOX);out geom;" 2000
# GEBCO_2026 at 15 arc-seconds: grid row j is latitude -90 + (j + 0.5) / 240, column i longitude -180 + (i + 0.5) / 240.
J0=$(awk "BEGIN{printf \"%d\", ($S + 90) * 240}"); J1=$(awk "BEGIN{printf \"%d\", ($N + 90) * 240}")
I0=$(awk "BEGIN{printf \"%d\", ($W + 180) * 240}"); I1=$(awk "BEGIN{printf \"%d\", ($E + 180) * 240}")
code=$(curl -s -m 240 -o gebco.ascii -w "%{http_code}" "https://dap.ceda.ac.uk/thredds/dodsC/bodc/gebco/global/gebco_2026/ice_surface_elevation/netcdf/GEBCO_2026.nc.ascii?elevation%5B$J0:$J1%5D%5B$I0:$I1%5D")
echo "gebco -> $code $(wc -c < gebco.ascii)"
echo "{\"bbox\":[$S,$W,$N,$E],\"fetched\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" > meta.json
echo fetch-all-done
