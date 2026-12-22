# Search and rescue: the figures behind `js/sar.js`

The SAR exercise (#121) follows IAMSAR. This page lists where each figure in `js/sar.js` comes from.
Where the exercise picks a value itself, it is marked as the exercise's guide.

## Leeway

Leeway speed (kn) = multiplier × wind speed (kn) + modifier, towards downwind. Each object also has a
divergence angle either side of downwind. `SEARCH_OBJECTS` is a subset of the leeway taxonomy in
Allen, A. A. and Plourde, J. V. (1999), *Review of Leeway: Field Experiments and Implementation*,
USCG Research and Development Center, Report CG-D-08-99. IAMSAR Vol. II and the national SAR manuals
table it. The values here were read from:

- AMSA, *National Search and Rescue Manual*, February 2026, Appendix D-5, Table D-5:1 (leeway tables)
  and Table D-5:2 (maritime liferafts with deep ballast and canopies):
  <https://amsa.gov.au/sites/default/files/2026-03/NATSAR-Manual-February-2026-Appendices.pdf>
- NZSAR, *NATSAR Leeway Tables* (2022) and their addendum:
  <https://www.nzsar.govt.nz/assets/Downloadable-Files/NATSAR-2022-Leeway-Tables.pdf>,
  <https://www.nzsar.govt.nz/assets/Downloadable-Files/NATSAR-2022-Leeway-Tables-Addendum.pdf>

| `js/sar.js` | Taxonomy entry | Multiplier | Modifier (kn) | Divergence (°) |
|---|---|---|---|---|
| `piw` | Person in water, mean | 0.011 | 0.07 | 30 |
| `piw-lifejacket` | PIW vertical, PFD | 0.005 | 0.07 | 18 |
| `piw-suit` | PIW, survival suit | 0.014 | 0.10 | 30 |
| `raft` | Maritime liferaft, no ballast systems, mean | 0.042 | 0.03 | 28 |
| `raft-drogue` | No ballast, canopy, with drogue | 0.030 | 0.00 | 28 |
| `raft-ballast` | Deep ballast and canopy, 4–6 person, no drogue | 0.038 | −0.04 | 15 |
| `raft-ballast-drogue` | Deep ballast and canopy, 4–6 person, with drogue | 0.018 | 0.03 | 12 |
| `capsule` | Maritime life capsule | 0.038 | −0.08 | 22 |
| `fishing` | Fishing vessel, mean | 0.037 | 0.02 | 48 |
| `cruiser` | Sport boat, cuddy cabin, modified V-hull | 0.069 | −0.08 | 19 |

The manual's own worked example: a person in the water in 20 kn of wind has a leeway of
0.011 × 20 + 0.07 = 0.29 kn (AMSA NATSAR Manual 3.5.50). `tests/sar.test.mjs` checks this case.
A negative modifier in light air would give a leeway into the wind, so `leewayKn` never returns less
than 0.

IAMSAR Vol. III, the shipboard volume, simplifies this. It gives a liferaft leeway graph and treats a
person in the water as having no leeway. `js/sar.js` uses the Vol. II taxonomy for every object.

## Datum

IAMSAR Vol. II 4.4.7: in the first drift interval, leeway gives two datums. One uses the leeway left of
downwind and the other the leeway right of it, and each keeps its own side afterwards. Each datum
moves with the vector sum of the total water current and its leeway (Vol. II 4.4, Vol. III Section 2,
"Datum"). `driftDatum` moves the two datums a step at a time (5 minutes, the exercise's guide). At each
step it uses the current where the datum is at the step's middle, because the exercise's currents vary
along a strait.

## AIS-SART

`js/flotsam.js` (`aissart`) and `js/ais.js` follow IEC 61097-14 and ITU-R M.1371. Once a minute, an
AIS-SART sends a burst of position reports (message 1). The navigational status is 14,
"AIS-SART active", and the safety text (message 14) is SART ACTIVE. Its MMSI is 970 followed by a
two-digit maker's number and a four-digit sequence (ITU-R M.585); the exercise uses maker 01.
Course and speed come from its own GNSS. The exercise takes them from the last minute's drift.
IAMSAR Vol. III (2016) Section 4 lists it beside the radar SART as one of the SOLAS survival craft
locating devices, and asks that a ship which receives one report it to the nearest RCC. The
symbol is a circle with a cross inside (IMO SN.1/Circ.243/Rev.2). Its antenna is about 1 m above the
water. **The exercise's guide** works out the reach the same way as for any AIS:
2.5 × (√ own antenna height + √ 1 m) NM.

## Probable error and the area

- **Drift error (De).** The drift distance times a confidence factor: 0.3, or 0.125 when the drift is
  well known. Source: CAMSAR (the Canadian IAMSAR supplement) 4.07.5 and the US Joint Pub 3-50
  glossary ("confidence factor, normally 0.3"). IAMSAR Vol. II 4.4.8 also gives a second method,
  a drift velocity error rate times the time, with 0.3 kn per component when nothing better is known.
- **Total probable error.** E = √(De² + X² + Y²) (IAMSAR Vol. II 4.5.3). X is the error of the distress
  position and Y is the search ship's own position error. **The exercise's guide** takes both as
  0.1 NM, as for GNSS fixes.
- **Area.** Two datums each have a circle of radius E. `searchArea` returns the rectangle that holds
  both circles, with its long side along the line between the datums. This follows the way IAMSAR
  Vol. II joins leeway-divergence datums into one search area. Choosing the optimal search factor for
  the available effort (Vol. II 4.6–4.7) is left to the exercise (#121 step 4).

## Track spacing and the patterns

- **Track spacing.** Source: IAMSAR Vol. III (2016), Section 3, "Recommended track spacings for
  merchant vessels" (uncorrected S_u, NM, at a meteorological visibility of 3, 5, 10, 15 and 20 NM).
  The rows `TRACK_SPACING` uses are a person in the water, liferafts for 4, 6, 15 and 25 persons, and
  boats of 5, 7, 12 and 24 m.
  - **The exercise's guide** interpolates between the columns. Below 3 NM it scales the 3 NM figure in
    proportion to the visibility, and it never lays legs closer than 0.1 NM.
  - Each search object uses the closest row: a liferaft of 4–6 persons uses the 4-person row, a life
    capsule the 15-person row, a fishing vessel the 12 m boat and a cabin cruiser the 7 m boat.
- **Weather correction factor f_w.** Same section. For a person in the water it is 1, 0.5 or 0.25;
  for other search objects it is 1, 0.9 or 0.6. The three bands are wind 0–15, 15–25 and over 25 kn,
  or sea 0–1, 1–1.5 and over 1.5 m, whichever is worse. S = S_u × f_w.
- **Expanding square (SS).** Same section, "Search patterns". The commence search point is always
  the datum, and the first leg usually goes into the wind. The leg lengths go S, S, 2S, 2S, 3S, …
- **Sector (VS).** It covers a circle round the datum: 2–5 NM for ships, with each turn 120°. A
  second search is turned 30°.
- **Parallel sweep (PS).** The legs are parallel to the area's long sides, and the commence search
  point is half a track space inside the corner. **The exercise's guide** starts from the corner
  nearest the ship.
- **Navigation.** Volume III advises a ship searching for a person in the water by SS or VS to use
  dead reckoning, or to search relative to a smoke float dropped at the datum, so the pattern drifts
  with the person. The ECDIS lays the pattern over the ground from the datum at the time the search
  starts.

## The drill

`js/sar-drill.js`. Three scenarios, seeded by the run's seed.

### Placing it

- It is placed 3–5 NM (the SART's raft 6.5–8 NM) ahead of her, within 40° of her heading, in water
  with no land within 0.6 NM. If that spot is not clear, nearby ranges and bearings are tried.
- The incident time is 30–60 min before the alert. The true LKP is found by running its drift
  backwards from where it is. The alert's LKP is that point moved by up to 0.3 NM, uniform over a disc.
- Its leeway is the table's × (1 ± 0.2), to one side of downwind by 40–100 % of the divergence angle.

### Detection: the inverse cube law

For a sensor of sweep width W, at range r, she sweeping at v (at least 3 kn: a lookout still sweeps
round), the detection rate is

```
λ(r) = v · W² / (8π r³)            (r ≥ 5 m)
```

A straight pass at lateral range x then detects with probability

```
p(x) = 1 − exp(−W² / (4π x²))
```

and ∫ p(x) dx = W. Each sensor draws one exponential threshold and finds the object when its
accumulated hazard ∫ λ dt passes it.

| Sensor | W |
| --- | --- |
| Eye, day | IAMSAR merchant track spacing S_u × f_w |
| Eye, night | Luminous range of the object's light (IALA nominal range from its candela) |
| Radar, SART | 10 NM: definite, within 5 NM |
| Radar, disabled boat | 2 NM |
| Radar, person | 0 |

The eye sees nothing past the visibility.

Lights: a liferaft canopy light 4.3 cd (SOLAS LSA Code 4.1.3.3: 4.3 cd), a lifejacket light 0.75 cd
(LSA Code 2.2.3: 0.75 cd). Their nominal ranges are about 2 NM and 1 NM.

### Coverage

A 0.1 NM grid covers the probable area of the alert's datum plus 0.5 NM, capped at 120 × 120 cells.
Every second the eye's hazard is added to the cells within 3 W of her. The debrief gives the mean POD
(1 − e^−H) over the cells inside the area, and the share of cells at 50 % or better.

### Recovered or called off

- Recovered by the rescue boat: launched once the object is sighted, within 1 NM and at 5 kn or less through
  the water (SOLAS III/17.3). It takes each person across in 25 s, comes back and is hoisted. It is the man
  overboard drill's boat (`js/mob.js`), with that drill's speeds and times.
- Or alongside: within 30 m of her hull, 1.5 kn or less, for 60 s, her boat not away. Guide: within 90 min of the alert.
- Called off: 4 h after the alert.
- Her flotsam watch does not count the survivors she goes alongside, unless she strikes them.

## On-scene coordination

`splitArea` and `assignSearch` in `js/sar.js`, carried by the `b3d:sar` message (`js/net/codec.js`,
NET_VERSION 24).

- The area is cut into n equal parts along its length. If a part comes out shorter than the area's
  width, it is turned 90° so that its long side is its axis. The parallel sweep runs that long way.
- Ships are sorted by where they lie along the axis, which keeps them from crossing to reach their
  sub-areas.
- What goes on the wire:
  - the area's centre (m) and axis (0.1°), its length and width (0.001 NM);
  - the track spacing (m, 50–20000);
  - the search object's id;
  - the ships' seat ids, in sub-area order.
- The host stamps it with the OSC's seat id and a running number. It drops the plan if it names a seat
  with no ship in the exercise, and takes one plan every 2 s from each bridge.
