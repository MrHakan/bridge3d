# Charts and areas

Bridge 3D's charted sailing areas include Istanbul (the Bosphorus) and
Çanakkale (the Dardanelles). All are drawn from an S-57-style
object model (depth areas, contours, soundings, coastline, aids to
navigation, traffic separation scheme, bridges, anchorages) by
`scripts/build-areas.mjs`, which writes:

- `data/areas/<id>.json` — the chart objects, in metres east/north of the
  area origin on a local projection (`js/chart/geo.js`);
- `data/areas/<id>-grid.bin` — the runtime seabed/terrain grid, Int16 little
  endian in decimetres (negative under water), used by the ship model (depth,
  grounding), the radar (land echoes, shadows) and the 3D terrain;
- `data/areas/<id>-cover.json` (from `scripts/build-cover.mjs`) — what stands on the
  land, for the 3D window alone: see [Towns and woods](#towns-and-woods).

No licensed ENC (S-57/S-63 cells) is used anywhere. **No area is fit for
navigation**; the chart says so in its permanent warning line.

## Towns and woods

`data/areas/<id>-cover.json` holds the ground of each strait and canal area in cells of
100 m: homes, works (shops, offices, industry) or woods, from OpenStreetMap's `landuse` and
`natural=wood` (ODbL). Where nobody has drawn the homes' ground, their residential streets tell
of it, and single gaps between built-up or wooded cells, and along the water beside them, are
filled. Only cells with land in them are kept, within 2.5 km (woods 3.5 km) of water 5 m deep or
more. The file is runs of like cells, row after row from the south-west.

`js/land-cover.js` lays the buildings and trees on it. Their number, storeys and colours are
the exercise's, by area; none is surveyed, and none is a mark to navigate by. Nothing is laid on a
berth's quay or within about 50 m of a light, a beacon or a landmark.

To rebuild (into any folder, not committed):

```sh
bash scripts/fetch-cover.sh ~/cover istanbul canakkale     # OSM via Overpass
node scripts/build-cover.mjs ~/cover istanbul canakkale
```

Then set `AREAS_VERSION` in `sw.js` to the value `tests/offline.test.mjs` gives.

## Istanbul Strait

| Layer | Source | Notes |
|---|---|---|
| Coastline | OpenStreetMap `natural=coastline` (ODbL) | Inner water pockets under 4000 grid cells that do not touch the edge are treated as land (ponds, dock basins). |
| Aids, lights, TSS, anchorages, wrecks | OpenStreetMap `seamark:*` (ODbL) | Light characters are rebuilt from the OSM tags (e.g. `Fl(2)G.10s`). OSM seamark data may be out of date. |
| Bridges | OpenStreetMap `man_made=bridge` (ODbL) | Vertical clearances are the published figures (64 m for the three suspension bridges); Galata and Atatürk are low opening bridges and shown as obstructions. The suspension bridges' main spans and tower heights are the published ones ([15 July Martyrs](https://en.wikipedia.org/wiki/15_July_Martyrs_Bridge) 1074 m and 165 m, [Fatih Sultan Mehmet](https://en.wikipedia.org/wiki/Fatih_Sultan_Mehmet_Bridge) 1090 m and 105 m above the road, [Yavuz Sultan Selim](https://en.wikipedia.org/wiki/Yavuz_Sultan_Selim_Bridge) 1408 m and 322 m); the build centres the main span on the water the bridge crosses. |
| Offshore depths | EMODnet Bathymetry DTM (CC BY 4.0) | Used in the Sea of Marmara and the Black Sea approaches. |
| Depths inside the strait | **Modelled** | A depth profile along the strait axis (about 40 m at the southern entrance, about 100 m off Rumelihisarı, 50–80 m to the north), shaped across the channel by the distance to the shore and blended into EMODnet where the strait opens out. |

The strait axis is found by a shortest path through the water between the two
entrances (33.8 km; the narrowest half-width, about 340 m, is off Rumelihisarı,
in line with the strait's roughly 700 m minimum width). Traffic lanes, the
surface current and the start position are laid out along it.

The surface current sets south towards the Sea of Marmara: about 2 kn in
mid-channel, faster where the strait narrows (capped at 3.8 kn), slacker near
the banks and fading out beyond the entrances. The real current is far more
complex (counter-currents in the bays, wind-driven reversals); this is a
training approximation.

To rebuild:

```sh
scripts/fetch-istanbul.sh                         # OSM via Overpass + EMODnet WCS into ~/Projects/_work/bridge3d/src
node scripts/build-areas.mjs istanbul --src ~/Projects/_work/bridge3d/src
```

## Çanakkale Strait

Built by the same pipeline as the Istanbul Strait (`buildStrait` with the
`CANAKKALE` settings in `scripts/build-areas.mjs`), with these differences:

| Layer | Source | Notes |
|---|---|---|
| Coastline, aids, lights, wrecks | OpenStreetMap (ODbL) | As for Istanbul. OSM has few buoys here; the lights and beacons are charted. |
| Bridges | OpenStreetMap `man_made=bridge` (ODbL) | The 1915 Çanakkale Bridge, a fixed span. Its 70 m is the published design air clearance ([1915 Çanakkale Bridge](https://en.wikipedia.org/wiki/1915_%C3%87anakkale_Bridge)), not from OpenStreetMap (no clearance tag) or a chart. Every own ship passes under it in any loading. Its two towers stand in the water 2023 m apart (the published main span), 318 m to where the main cables meet them, with 770 m side spans; the build centres them on the strait. Each foundation is modelled as a round caisson 80 m across: it shows on the chart, radar and in the window, a ship driven into it has struck it, the route check and look-ahead warn of it, and the exercise's lanes keep at least 350 m off the edge of both. The Istanbul bridges' towers stand ashore: they echo and show in the window, but the bank is the only obstruction there. |
| Traffic separation scheme | **The exercise's** | OpenStreetMap charts only the scheme's northern end (Gelibolu to north of Nara), so the exercise lays its own along the strait axis: the axis is the separation line and each lane's centre line runs 40 % of the local half-width off it (150–1000 m), from 1 km after the axis starts to 3.5 km before it ends. Like the real scheme inside the strait it divides the lanes by a line, not a zone (the real one has a separation zone only at the southern exit). It is not the charted scheme. |
| Offshore depths | EMODnet Bathymetry DTM (CC BY 4.0) | Most of the channel is wide enough that EMODnet's depths carry across it. Off the Gelibolu peninsula's Aegean coast the sea is EMODnet's, with a shallow taper at the beach. |
| Depths near the shore | **Modelled** | An axis depth profile (about 60 m at the entrances, 80–105 m in the Narrows and off Nara Burnu), shaped by the distance to the shore within about 2.6 km of it. |

The axis runs 65.5 km from the Aegean entrance to off Gelibolu, pulled
towards mid-channel and smoothed over about 2 km; the narrowest half-width,
about 670 m, is in the Narrows between Çanakkale and Kilitbahir. The lane
warning treats 40 m either side of the separation line as the zone (the
exercise's guide). The runtime grid is 75 m (Istanbul: 50 m) to keep the
files small.

The exercise's passage runs from 14 km to 38 km along the axis: from about
10 km below the Narrows, through them and round Nara Burnu. The passage plan
ends there; the bridge (km 57) and the Gelibolu–Lapseki ferries lie beyond it
and are on the chart for reference.

The surface current sets south-west towards the Aegean: 1.0–1.5 kn in the
open reaches, up to 3.5 kn in the Narrows and off Nara Burnu (kn = 1.5 ×
1800 m / half-width, 1.0–3.5 kn), slacker by the banks and fading out beyond
the entrances. That is a strong day: moorings measured an upper-layer mean of
about 0.8 kn at the Gelibolu end and more than 1.4 kn at the Aegean end, with
2.5 kn the highest recorded at one mooring over 14 months,
and a survey found about 1.9 kn past Nara; northerly winds strengthen it, and
the regulation's 4 kn and 6 kn entry limits show it can run harder. The real
flow is two-layered and wind-driven; this is a training approximation.

What the exercise does not enforce, from the Turkish Straits Maritime Traffic
Regulation (2019, amended 2020): 10 kn over the ground in the strait; no
overtaking between Nara and Kilitbahir Burnu or near the bridge piers; one-way
traffic at 1 nm visibility or less and the strait closed at 0.5 nm; no
transit with an air draught of 70 m or more. Sources and the rest of the
regulation's rules for Çanakkale are in
[docs/RULES_BRIEF_FOG_CANAKKALE.md](RULES_BRIEF_FOG_CANAKKALE.md).

To rebuild:

```sh
scripts/fetch-canakkale.sh                        # into ~/Projects/_work/bridge3d/src-canakkale
node scripts/build-areas.mjs canakkale --src ~/Projects/_work/bridge3d/src-canakkale
```

## Strait of Gibraltar

Built by the same pipeline (`GIBRALTAR` settings), from Cape Trafalgar's
longitude to past Europa Point (35.70–36.25°N, 6.05–5.10°W, 84 × 60 km):

| Layer | Source | Notes |
|---|---|---|
| Coastline, aids, lights, wrecks | OpenStreetMap (ODbL) | As for Istanbul. The south cardinal's composite character reads `Q(6)+LFl`. |
| Traffic separation scheme | OpenStreetMap (ODbL) | The charted scheme (COLREG.2/Circ.58): its lanes, zones and precautionary areas. Its lanes run east and west; the chart's `north` lane is the eastbound one and each lane is named by the way it runs. |
| Anchorages | OpenStreetMap; **the exercise's** in the bay | OpenStreetMap has one, off Morocco. The Bay of Gibraltar's three (east of the Rock, west of the harbour, off Algeciras) are drawn by the exercise after the ports' and are marked so. |
| Depths | EMODnet Bathymetry DTM (CC BY 4.0) | EMODnet's throughout, with no modelled strait: the channel is 300–900 m deep and EMODnet resolves it. A taper towards the shore where its cells read too shallow. The runtime grid is 150 m and the soundings sit 600 m apart. |

The exercise's passage starts west of the GIBREP meridian (005°58′W) on the
line of the eastbound lane and ends past the scheme's eastern end, clear of
Europa Point (about 60 km). The surface current is the Atlantic inflow, east
into the Mediterranean: about 2 kn in the Tarifa narrows (1.2–2.6 kn, faster
where the strait narrows), fading out over 12 km beyond the axis' ends. The
real current swings with the tide (about ±1 kn, half-daily) and the wind, and
turns west at times; this is a mean.

The traffic: lane ships (6, 10, 14 by density), high-speed craft on Tarifa–
Tangier and Algeciras–Ceuta at 30–36 kn, a ro-pax Algeciras–Tanger Med out of
the bay clear of Punta Carnero, fishing vessels between the lanes and the
shelf, and anchored ships in the anchorages. The crossings start off each
harbour's mouth, where the grid has water for a hull.

GIBREP (IMO MSC.300(87)): eastbound ships report to Tangier Traffic on
channel 69 on crossing 005°58′W, westbound ships to Tarifa Traffic on
channel 10 on crossing 005°15′W, and keep watch on that channel through the
area. Tarifa Traffic (MRCC Tarifa, MMSI 002240994) keeps the VHF DSC watch;
Tarifa NAVTEX (G, 518 kHz, from 0100 UTC every 4 h) numbers its warnings
NR-n/yyyy.

To rebuild:

```sh
scripts/fetch-gibraltar.sh                        # into ~/Projects/_work/bridge3d/src-gibraltar
node --max-old-space-size=8000 scripts/build-areas.mjs gibraltar --src ~/Projects/_work/bridge3d/src-gibraltar
```

## Dover Strait

Built by the same pipeline (`DOVER` settings), from outside the CALDOVREP line
off North Foreland to south-west of the Varne (50.80–51.40°N, 1.00–2.20°E,
84 × 67 km):

| Layer | Source | Notes |
|---|---|---|
| Coastline, aids, lights, wrecks | OpenStreetMap (ODbL) | As for Istanbul. |
| Traffic separation scheme | OpenStreetMap (ODbL) | The charted scheme. The main lanes run north-east and south-west (the chart's `north` lane is the south-west-bound one); the inshore lanes are kept as `local`. |
| Depths | EMODnet DTM (CC BY 4.0) | EMODnet's throughout, to chart datum, tapered only within 600 m of the shore (`shoreTaperM`) so the Varne, the Ridge, the Goodwin Sands and the Sandettie keep their shoals. The runtime grid is 100 m, the soundings sit 900 m apart and the contours are simplified to 12 m. |
| The Downs anchorage | The exercise's | OpenStreetMap charts none inside the Goodwin Sands. |

The axis runs midway between the two main lanes (`axisLine`). The passage
starts in the south-west-bound lane 3.5 km before the CALDOVREP line and ends
south-west of the Varne (about 50 km).

The tide (`js/tide.js`) is an exercise model, not a prediction: one
semi-diurnal constituent (12 h 25 min) between Dover's mean high and low water
at springs (6.8 / 0.8 m) or neaps (5.3 / 2.1 m), and a stream that runs
north-east fastest at HW Dover +2 (2.6 kn springs, 1.8 neaps) and south-west at
HW −4 (2.9 and 2.0 kn), slack about HW −1 and +5. The seed picks springs or
neaps and the time of HW; the stream scales and turns the area's current shape
(strongest where the strait narrows, slacker towards the shores), and the
height of tide is added to the charted depths under her keel. The briefing
gives the tide and the stream at the start. The Varne lies under the
south-west-bound lane's centre line: lane ships pass either side of it, and
the passage plan the exercise starts with is left on the line for the officer
to amend.

The traffic: lane ships (10, 16, 22 by density), two ro-pax ferries of
180–215 m at 18–22 kn on Dover–Calais and Dover–Dunkirk along OpenStreetMap's
routes, a few ships in the Downs and Boulogne trawlers between the lanes and
the shore.

CALDOVREP (IMO MSC.85(70); MGN 364): south-west-bound ships report to Dover
Coastguard on channel 11 not later than the line from North Foreland
(51°23′N 001°27′E) to the French–Belgian border (51°05′N 002°33′E);
north-east-bound ships to Gris Nez Traffic on channel 13 before the line from
the Royal Sovereign light tower through the Bassurelle buoy to the French
coast. Dover Coastguard (MRCC Dover, MMSI 002320010) keeps the VHF DSC watch;
Niton NAVTEX (K, 518 kHz, from 0140 UTC every 4 h) the broadcasts, with the
UK's WZ coastal warnings.

To rebuild:

```sh
scripts/fetch-dover.sh                            # into ~/Projects/_work/bridge3d/src-dover
node --max-old-space-size=8000 scripts/build-areas.mjs dover --src ~/Projects/_work/bridge3d/src-dover
```

## Singapore Strait

Built by the same pipeline (`SINGAPORE` settings), from west of the Phillip
Channel to past STRAITREP's sector 8/9 limit (1.02–1.32°N, 103.50–104.08°E,
64 × 33 km):

| Layer | Source | Notes |
|---|---|---|
| Coastline, aids, lights, wrecks, anchorages | OpenStreetMap (ODbL) | As for Istanbul. One light's character (`Fl YR 3;2s`) is not read and is left off. |
| Traffic separation scheme | OpenStreetMap (ODbL) | The charted scheme: its lanes, zones and boundaries. The through lanes run east and west (the chart's `north` lane is the eastbound one); the port's approach lanes are kept as `local` and drawn, but no traffic is laid along them. |
| Depths | GEBCO 2026, 15″ (public domain) | Outside EMODnet's coverage. Read from GEBCO's OPeNDAP text service (`scripts/gebco.mjs`). Its cells are about 460 m, too coarse for the channels among the islands, so the floor along the main lanes is modelled to at least 23 m within 900 m of their centre lines. The runtime grid is 75 m and the soundings sit 800 m apart; the contours are simplified to 15 m. |

The axis is not the shortest water path, which threads the islands: it is
laid by hand through the Phillip Channel north of Pulau Pelampong and Pulau
Nipa and along the scheme to the east (`axisLine`), its narrowest half-width
about 700 m. The passage starts on the eastbound lane south-west of the
Phillip Channel, in STRAITREP's sector 7, and ends past 104°02.1′E (about
66 km). The stream is a tidal one, here west-going against her: 0.8–2.5 kn,
strongest where the strait narrows; the real one turns with the tide.

The traffic: lane ships (8, 13, 18 by density), anchored ships in the
anchorages (8, 14, 20), a few fishing boats, and high-speed ferries of 35–45 m
at 24–30 kn from HarbourFront to Sekupang and Harbour Bay and from Tanah Merah
to Batam Centre. The HarbourFront boats start off the Southern Islands, where
GEBCO's grid first has water for a hull.

STRAITREP (IMO MSC.73(69)): sector 7 to VTIS West on channel 73, across
103°44.5′E sector 8 to VTIS Central on 14, across 104°02.1′E sector 9 to VTIS
East on 10. Singapore POCC (MRCC Singapore, MMSI 005630002) keeps the VHF DSC
watch; Singapore NAVTEX (C, 518 kHz, from 0020 UTC every 4 h) the broadcasts.

To rebuild:

```sh
scripts/fetch-singapore.sh                        # into ~/Projects/_work/bridge3d/src-singapore
node --max-old-space-size=8000 scripts/build-areas.mjs singapore --src ~/Projects/_work/bridge3d/src-singapore
```

## Zhoushan fishing grounds

Built by the same pipeline (`ZHOUSHAN` settings), the East China Sea off the
Zhoushan archipelago (29.82–30.85°N, 122.18–123.22°E, 100 × 114 km):

| Layer | Source | Notes |
|---|---|---|
| Coastline, aids, lights | OpenStreetMap (ODbL) | As for Istanbul. OSM charts no scheme here; its few separation lines off the Yangtze lie outside the frame. |
| Coastal route | The exercise's | Two lanes either side of an axis along 123°00′E, south to north. |
| Collision warning zones | China MSA | Zones 17 (west of Haijiao, 30°34′09″–30°48′36″N, 122°58′30.6″–123°01′52.2″E), 18 (Xiaobanmen, 29°54′–30°21′N, 122°35′–122°40′E) and 19 (east of Waishuijiao, 5.5 NM round 30°09′57.2″N 123°00′22.3″E), of the 38 merchant and fishing vessel collision warning zones China MSA publishes, charted as caution areas. |
| Depths | GEBCO 2026, 15″ (public domain) | Read from GEBCO's OPeNDAP text service (`scripts/gebco.mjs`). The shelf is 10–20 m among the islands and 40–55 m on the route; the depths are tapered within 400 m of the shore. The runtime grid is 200 m and the soundings sit 900 m apart. |

The passage starts on the coastal route at 30°00.6′N, south of zone 19, and
ends 6 NM north of it at 30°21.3′N (about 20 NM). The set is a weak north-going
half knot. The real streams on the shelf turn round the clock.

The fleet (`js/fishing.js`) is placed round her at the start (1.5–10.5 km, none
of its gear within 900 m of her) and kept topped up ahead of her, within 75° of
her heading, as the traffic retires the vessels astern. The mix is three pairs,
five single trawlers and three drift-netters in eleven. The pairs' 400–500 m nets,
3–4 kn and 200 m spacing are Ningbo MSA's guidance; the rest is this simulator's.

Shanghai MRCC (MMSI 004122100, 31°06′N 121°32′E) keeps the coast's VHF DSC
watch, out of VHF range from the route; Shanghai NAVTEX (Q, 518 kHz, from 0240
UTC every 4 h) does the broadcasts. Class B and fishing vessels' MMSIs carry
China's MID 412.

To rebuild:

```sh
scripts/fetch-zhoushan.sh                         # into ~/Projects/_work/bridge3d/src-zhoushan
node --max-old-space-size=8000 scripts/build-areas.mjs zhoushan --src ~/Projects/_work/bridge3d/src-zhoushan
```

## Gulf of Izmit

Built by the same pipeline (`IZMIT` settings), the Gulf of Izmit from the Sea
of Marmara off Tuzla to the head of the gulf at Izmit (40.62–40.84°N,
29.20–29.96°E, 64 × 24 km):

| Layer | Source | Notes |
|---|---|---|
| Coastline, aids, lights | OpenStreetMap (ODbL) | As for Istanbul. OSM charts no scheme in the gulf, and none is made up. |
| Bridge | OpenStreetMap way 451782650 (ODbL) | The Osmangazi Bridge's deck outline. Its figures are the published ones ([Osman Gazi Bridge](https://en.wikipedia.org/wiki/Osman_Gazi_Bridge), after its builders): 64 m clearance, a 1550 m main span, 566 m side spans, 252 m towers. Both towers stand in the water, 1550 m apart, with the caisson foundations of the 1915 Çanakkale Bridge's model. The gas carrier in part load or ballast is taller than 64 m: her briefing says so. |
| Anchorages, pilot places | Limanlar Yönetmeliği (the ports regulation), Ek-1 | Kocaeli's Izmit, Hereke and Yarımca anchorages and the fuel barges', Yalova's Nos. 1 and 2, as amended in Resmî Gazete 30898 (24.9.2019); Yalova's pilot boarding (40°43′24″N 29°21′24″E) and landing (40°44′24″N) places. OSM's anchorage relations are left out. Eskihisar's anchorage (a line and the shore) is not drawn. |
| Ferries | OpenStreetMap `route=ferry` (ODbL) | Eskihisar–Topçular (way 4640660) across the gulf west of the narrows, Hereke–Karamürsel (way 1211249680) east of them. |
| Depths | EMODnet Bathymetry DTM, 1/16′ (CC BY 4.0) | EMODnet covers the whole frame at its finest cell (about 115 m), no gaps: GEBCO is not needed. Over 1,000 m at the Marmara edge, 30–60 m in the narrows, 100–200 m in the Hereke–Karamürsel basin, 20–30 m off Izmit. Tapered within 400 m of the shore. |

The passage in starts west of the Yalova pilot station at 29°19′E and ends
abeam the line between the Hereke and Yarımca anchorages at 29°39′E (about
18 nm); the passage out runs the other way from off Yarımca to 29°20′E. The
traffic and her plan keep to the exercise's own tracks, 30% of the way from
the gulf's mid-line to the starboard shore (at most 900 m off it, nearer it
where the water within 200 m of the track is under 30 m); they are not
charted and not drawn, and no Rule 10 applies. The set is the exercise's: a
weak westerly 0.3 kn, a little more in the narrows. The traffic's mix
(tankers, vehicle carriers, ro-ros, coasters, bulk, container ships and tows)
is the exercise's; sim-core has no vehicle carrier or ro-ro, so they are drawn
with the ro-pax hull and named for what they are, AIS type Cargo.

Istanbul Radio (MMSI 002711000) keeps the VHF DSC watch, in range west of the
narrows; Istanbul NAVTEX (D) does the broadcasts. Class B and the local craft
carry Turkey's MID 271.

To rebuild:

```sh
scripts/fetch-izmit.sh                            # into ~/Projects/_work/bridge3d/src-izmit
node --max-old-space-size=8000 scripts/build-areas.mjs izmit --src ~/Projects/_work/bridge3d/src-izmit
node scripts/build-previews.mjs                   # the start chart's frame
```

## Mediterranean

The whole basin, 30–46°N, 6°30′W–36°30′E, in three levels built by
`scripts/build-med.mjs` into `data/med/` (not by `build-areas.mjs`: the basin is
far too big for one grid):

| Level | What | Notes |
|---|---|---|
| Overview | GEBCO 2026 at 1′ (`overview.bin`, 2580 × 960) | Each cell is the highest of its 15″ samples, so it never reads deeper than the tiles it stands for. Away from the coast (two cells and more from a folio square) it keeps only land or deep water, which is all the start chart reads there. |
| Folio | One byte for each 1′ cell of the overview (`folio.bin`, 2580 × 960, deflated) | 1: the basin's water (flooded from the box's `seed`, 35°N 18°E, never across a limit) and the land within some 5 km of it; 0: outside the chart, drawn as no data. At run time each degree square is a tile square (in the manifest), open water deeper than the deepest contour (no tile: the overview's soundings), or neither. |
| Tiles | GEBCO 2026 at its native 15″ (`t/<row>-<col>.bin`, 241 × 241) | Every degree square with land and basin water, or basin water under 500 m (278 of them). A tile's last row and column are its neighbours' first, so contours meet across the seams. Each session wants the 3 × 3 squares round her frame's origin; a batch is published at once when all of it has come (or after 8 s, a late one when it comes), and up to 16 tiles no one wants are kept besides. |
| Lights | OpenStreetMap (ODbL), `lights.json` | The coast's `light_major` and `light_minor` seamarks of 10 NM range and more (717), with their characters parsed by `js/lights.js`; those whose character does not parse are left out and named in the build's log, and so are sectors without both bearings (never made all round) and records all round with nothing to tell which is the light (a red and a green with no bearings: the light left out). |

The basin's water is a flood fill of GEBCO's sea from the box's seed (35°N
18°E, the Ionian Sea), so the Atlantic, the Black Sea beyond the Çanakkale
Strait and the Red Sea beyond Suez are outside it. The chart is drawn again in
each frame (`js/areas/med.js` `refresh`): within a square of her frame the
tiles' contours, coast and soundings, and where a tile has not come its
overview cells' highest at the tile's spacing (the heights the ship reads
then); for the longer ranges the overview's coast and depth areas, each drawn
round the whole of every 1′ cell in it (each cell its tile's highest, so an
islet or shoal of one cell is never lost); and, cell by cell, no data where
the folio does not cover. These are the GEBCO grid's heights interpolated,
not a survey: a sounding or a shoal smaller than its cells may not be there.
The contours of a tile are worked out once and kept with it.

The coastal services are the basin's own (`js/gmdss/med-services.js`): the
NAVTEX stations of NAVAREA III from the ITU list, the VHF DSC coast stations,
their sites and MRCCs from the GMDSS Master Plan; a drill's warnings come from
her nearest station in range, its SAR from the MRCC whose watch it is.

The voyages' waypoints (`MED_VOYAGES`) keep 18 m and more under the passage
everywhere on GEBCO's grid; the Gibraltar to Çanakkale passage goes up the
Aegean through the Kafireas Strait, between Evia and Andros. Traffic meets her
from every quarter, as in the open sea, on tracks that keep to water.

To rebuild (the sources, some 400 MB, are not committed):

```sh
scripts/fetch-med.sh                              # into ~/Projects/_work/bridge3d/src-med; fails if anything did not come
node --max-old-space-size=4096 scripts/build-med.mjs   # built beside data/med, which it replaces when done
node scripts/build-previews.mjs
```

Two builds from the same sources give the same files byte for byte.

## Presentation

`js/chart/s52.js` holds the S-52 day, dusk and night colour tables and the
presentation rules used here: two or four depth shades from the shallow,
safety and deep contours; the safety contour falls back to the next deeper
contour present; soundings at or shallower than the safety depth are black
(`SNDG2`), deeper ones grey (`SNDG1`); display categories Base ⊂ Standard ⊂
All, with a custom per-layer override. The symbols themselves are drawn by
this project after the S-52 and IEC 62288 conventions; no Presentation
Library artwork is copied.

## Radar

`js/radar.js` is a ray model for training, not a propagation model: each
bearing cell is recomputed as the sweep passes it. Land paints where it rises
into view of the antenna (radar horizon with k = 4/3, terrain shadowing),
ships by their size and aspect, bridges as lines, buoys as small echoes; sea
clutter falls off with range and is reduced by the SEA (anti-clutter) control,
and GAIN sets the receiver threshold. The same echoes can be overlaid on the
ECDIS chart.
