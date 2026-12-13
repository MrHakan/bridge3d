#!/bin/bash
# Fetches the raw Strait of Gibraltar sources into ~/Projects/_work/bridge3d/src-gibraltar
# (not committed):
# OSM coastline, seamarks, bridges, lighthouses and ferry routes (Overpass, ODbL) and EMODnet DTM (CC BY 4.0).
set -u
mkdir -p ~/Projects/_work/bridge3d/src-gibraltar && cd ~/Projects/_work/bridge3d/src-gibraltar
S=35.70; W=-6.05; N=36.25; E=-5.10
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
# WCS 2.0.1 (the service dropped 1.0.0): the DTM at its native 1/16 arc-minute, with land heights.
code=$(curl -s -m 240 -o emodnet.tif -w "%{http_code}" "https://ows.emodnet-bathymetry.eu/wcs?service=WCS&version=2.0.1&request=GetCoverage&coverageId=emodnet__mean&subset=Lat($S,$N)&subset=Long($W,$E)&format=image/tiff")
echo "emodnet -> $code $(wc -c < emodnet.tif)"
echo "{\"bbox\":[$S,$W,$N,$E],\"fetched\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}" > meta.json
echo fetch-all-done
