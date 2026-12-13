#!/bin/bash
# Fetches the raw Mediterranean folio sources into ~/Projects/_work/bridge3d/src-med (not committed):
# GEBCO_2026 at its native 15 arc-seconds (OPeNDAP text, the grid's own cells; public domain, attribution
# requested), one band of a degree of latitude at a time, and the coast's major lights (Overpass, ODbL).
# Each file is fetched to a .part beside it and replaces it only when complete; anything that does not
# come is reported and the script fails (no meta.json is written: build-med.mjs refuses the sources).
set -u
mkdir -p ~/Projects/_work/bridge3d/src-med && cd ~/Projects/_work/bridge3d/src-med
failed=0
rm -f meta.json
S=30; W=-6.5; N=46; E=36.5
UA="bridge3d-chart-build/0.1 (https://github.com/MrHakan)"
# GEBCO_2026 at 15 arc-seconds: grid row j is latitude -90 + (j + 0.5) / 240, column i longitude -180 + (i + 0.5) / 240.
I0=$(awk "BEGIN{printf \"%d\", ($W + 180) * 240}"); I1=$(awk "BEGIN{printf \"%d\", ($E + 180) * 240 - 1}")
for lat in $(seq $S $((N - 1))); do
  out="gebco-$lat.ascii"
  [ -s "$out" ] && grep -q "^elevation.lon" "$out" && continue
  J0=$(( (lat + 90) * 240 )); J1=$(( J0 + 239 ))
  ok=0
  for attempt in 1 2 3 4; do
    code=$(curl -s -m 600 -o "$out.part" -w "%{http_code}" "https://dap.ceda.ac.uk/thredds/dodsC/bodc/gebco/global/gebco_2026/ice_surface_elevation/netcdf/GEBCO_2026.nc.ascii?elevation%5B$J0:$J1%5D%5B$I0:$I1%5D")
    echo "gebco $lat try $attempt -> $code $(wc -c < "$out.part")"
    if [ "$code" = 200 ] && grep -q "^elevation.lon" "$out.part"; then mv "$out.part" "$out"; ok=1; break; fi
    sleep $((attempt * 15))
  done
  [ $ok = 1 ] || { echo "gebco $lat FAILED"; rm -f "$out.part"; failed=1; }
done
fetch() {  # name query min-bytes
  local wait=10
  for attempt in 1 2 3 4 5 6; do
    for ep in https://maps.mail.ru/osm/tools/overpass/api/interpreter https://overpass-api.de/api/interpreter https://overpass.kumi.systems/api/interpreter; do
      code=$(curl -s -m 300 -A "$UA" -o "$1.json.part" -w "%{http_code}" --data-urlencode "data=$2" "$ep")
      size=$(wc -c < "$1.json.part")
      echo "$1 try $attempt $ep -> $code $size"
      if [ "$code" = 200 ] && [ "$size" -gt "$3" ] && head -c 50 "$1.json.part" | grep -q '{'; then mv "$1.json.part" "$1.json"; return 0; fi
    done
    sleep $wait; wait=$((wait * 2))
  done
  echo "$1 FAILED"; rm -f "$1.json.part"; return 1
}
# Lights of 15 nm nominal range and more round the basin: the landfall and coasting lights.
fetch lights "[out:json][timeout:280];(node[\"seamark:light:range\"]($S,$W,$N,$E);node[\"seamark:light:1:range\"]($S,$W,$N,$E););out;" 10000 || failed=1
if [ $failed != 0 ]; then echo "fetch-med FAILED: run it again (what came is kept)"; exit 1; fi
echo "{\"bbox\":[$S,$W,$N,$E],\"fetched\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" > meta.json
echo fetch-all-done
