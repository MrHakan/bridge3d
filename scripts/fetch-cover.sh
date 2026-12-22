#!/bin/bash
# Fetches what stands on each area's land (built-up ground and woods, OpenStreetMap through Overpass, ODbL)
# for scripts/build-cover.mjs, into the folder given (not committed):
#
#   bash scripts/fetch-cover.sh <folder> istanbul canakkale …
set -u
OUT="$1"; shift
mkdir -p "$OUT"
UA="${UA:-chart-build/0.1}"
for id in "$@"; do
  for what in cover streets; do
    file="$OUT/$id-$what.json"
    [ -s "$file" ] && continue
    query="$(node scripts/build-cover.mjs --query "$what" "$id")" || exit 1
    wait=10
    for attempt in 1 2 3 4; do
      for ep in https://overpass.openstreetmap.fr/api/interpreter https://overpass-api.de/api/interpreter; do
        code=$(curl -s -m 240 --compressed -A "$UA" -o "$file" -w "%{http_code}" --data-urlencode "data=$query" "$ep")
        echo "$id $what try $attempt $ep -> $code $(wc -c < "$file")"
        if [ "$code" = 200 ] && tail -c 20 "$file" | grep -q '}'; then break 2; fi
        rm -f "$file"
      done
      sleep $wait; wait=$((wait * 2))
    done
    sleep 5
  done
done
