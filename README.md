# Bridge 3D

A desktop ship's-bridge simulator in the browser: an **ECDIS** laid out like a
type-approved chart system, an **X-band radar PPI** and the **3D view from the
bridge windows**, all driven by one ship and traffic simulation. Sail a
fictional strait, or the **Istanbul Strait** built from OpenStreetMap and
EMODnet data.

**Training simulator. The charts are simulated or approximate — never use them
for navigation.**

The ship model, COLREG traffic, lights and 3D scene come from
[colreg3d](https://github.com/MrHakan/colreg3d). Three.js is vendored; the app
makes no third-party requests and runs offline once loaded.

## Stations

| Station | What it does |
|---|---|
| Window | The view ahead from the bridge, with look-round (drag, Port/Ahead/Stbd/Astern) and binoculars (B, wheel to zoom). Traffic shows its COLREG lights and shapes; charted buoys, beacons and lights stand in IALA Region A colours and topmarks and flash their charted characters, sector colours and ranges (luminous range shrinks with visibility); charted bridges are built across the strait. |
| ECDIS | Status bar, InstantAccess bar, chart, sensor/own-ship/route/cursor/alert boxes and a permanent warning line. S-52 day/dusk/night palettes, Base/Standard/All display categories, safety contour and depth shades, north/course/head up, own-ship centring or free panning, own-ship vectors and past track, AIS targets, EBL/VRM, pick report, radar overlay, a **CHART 1** symbol browser for buoys, beacons and light characters, and **PLAN**: a route of waypoints with per-waypoint XTD limits and turn radii (edited in a table or on the chart), wheel-over points, a route check against the safety contour, land and separation zones, and route monitoring (WPT, BRG, DIST, XTD, course to steer, next course, time to wheel-over, time to go). |
| Radar | Head/north/course up, ranges 0.25–24 NM with rings, gain and sea clutter, EBL and VRM (click a point, or Alt/Shift + wheel), radar horizon and land shadows. |
| Conning | Helm order and rudder angle, engine telegraph, heading, COG/SOG, STW, rate of turn, depth, UKC, wind, passage progress and alerts. |

Layouts: the full **Bridge** (all four) or one station full screen
(**ECDIS**, **Radar**, **Window**); keys 1–4.

## Controls

| Key | Action |
|---|---|
| ← → or A D | Helm 5° (Shift: 1°) |
| X | Midships |
| ↑ ↓ or W S | Engine telegraph |
| Space | Pause |
| [ ] | Time warp ×1 – ×16 |
| Q E | Look 15° left / right |
| B | Binoculars |
| 1 2 3 4 | Bridge / ECDIS / Radar / Window layout |
| K | Acknowledge the top unacknowledged alert (or click an alert) |
| M | Silence the alert sound for 30 s |

URL options: `?area=istanbul` or `?area=fictional` starts straight away
(`&seed=N`, `&daylight=night`, `&layout=radar`); `?fx=lite` uses fewer 3D
effects for slower machines (also the Lite FX button).

## Alerts

Alerts are managed after the bridge alert management (BAM) idea:

- **Alarm** (act now: under-keel clearance, the safety contour inside the
  anti-grounding look-ahead along COG) flashes and sounds until acknowledged;
  silenced, it sounds again after 30 s.
- **Warning** (act soon: CPA/TCPA, inside the safety contour, off track beyond
  the XTD limit) flashes until acknowledged, with one tone when it is raised
  and again after 5 min unacknowledged.
- **Caution** (be aware: wheel-over within 60 s, arrival, end of route, traffic
  rules) is steady and clears itself.

An alert whose condition clears before it is acknowledged stays listed, dimmed,
until acknowledged. The limits (CPA 0.5 NM within 12 min, UKC 2 m, XTD 110 m
narrowed where the lane is tight, look-ahead 3 min, wheel-over 60 s) are this
exercise's guides, not figures from COLREG, IMO or a type-approval standard.

## Areas and data

[docs/RULES_BRIEF.md](docs/RULES_BRIEF.md) is the sourced brief of the rules this simulator follows (S-52, SN.1/Circ.243, the ECDIS performance standard and bridge alert management, IALA buoyage, the Turkish Straits traffic regulations); facts marked ⚠ are unverified. See [docs/CHARTS.md](docs/CHARTS.md) for how both charts are built, what is
modelled and how to rebuild them. Istanbul data © OpenStreetMap contributors
(ODbL 1.0) and EMODnet Bathymetry (CC BY 4.0).

## Development

No build step. Serve the folder over HTTP (modules and the service worker do
not run from `file://`):

```sh
npx serve .            # or any static server
npm run check          # syntax, shared-file hashes and node tests
npm run test:browser   # Playwright: setup, both areas, ECDIS, radar, 3D, controls, layouts, offline
```

`js/colreg/` is an exact copy of colreg3d's modules, locked by
`js/colreg/MANIFEST.json`. Do not edit it here: change colreg3d, then
`npm run sync:colreg -- ../colreg3d`; `npm run check` fails on any drift.

When a shipped file changes, bump `APP_VERSION` in `sw.js`, `js/main.js`,
`index.html` and `package.json` (a test checks they agree), and add new files
to the service worker's `APP_SHELL` (a test walks the imports).

| Path | Contents |
|---|---|
| `js/main.js` | App shell: setup, layouts, conning, frame loop |
| `js/sim.js` | Session: fixed 0.25 s steps, own ship, traffic, results (no DOM) |
| `js/areas/areas.js` | Area loading, the Istanbul scenario (axis, lanes, current, traffic) |
| `js/ecdis.js`, `js/chart/*` | ECDIS station, S-52 rules, chart renderer, projection, contour builder |
| `js/radar.js` | Radar echo model and PPI |
| `js/view3d.js` | 3D bridge window |
| `scripts/` | Chart build, Istanbul data fetch, colreg3d sync |

## Roadmap

1. **M1** — ECDIS, radar and 3D bridge over both areas.
2. **M2** — IALA buoyage and lights in full, Chart 1 symbol browser.
3. **M3** — Route planning, cross-track distance, ECDIS alarms (this release).
4. **M4** — AIS reports, target tracking (TT/ARPA), Imazu encounters.
5. **M5** — Loading and stability, squat and dynamic UKC.

## License

Bridge 3D is free software under the GNU General Public License, version 3
(see `LICENSE`). Third-party material — Three.js (MIT), colreg3d's adapted
captv89 material (MIT) and Imazu data (CC BY 4.0), OpenStreetMap (ODbL) and
EMODnet (CC BY 4.0) data, the S-52 colour values — is listed in
`THIRD_PARTY_NOTICES`. The Istanbul area files are a derivative database
under the ODbL 1.0.
