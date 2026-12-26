# Bridge 3D

A desktop ship's-bridge simulator in the browser: an **ECDIS** laid out like a
type-approved chart system, an **X-band radar PPI** and the **3D view from the
bridge windows**, all driven by one ship and traffic simulation. Sail the
**Istanbul** and **Çanakkale Straits**, the **Strait
of Gibraltar** and the **Dover Strait** built from OpenStreetMap and EMODnet data, the **Singapore
Strait** and the **Zhoushan fishing grounds** in the East China Sea from OpenStreetMap and GEBCO
data, the **Gulf of Izmit** under the Osmangazi Bridge, the **Suez Canal** in a convoy, the whole **Mediterranean**, open sea from Gibraltar to Port Said, or the **Imazu
encounter cases**.

[![Bridge 3D trailer: fog, radar, ECDIS, the Bosphorus and multiplayer in 1:46](docs/readme/trailer.jpg)](https://youtu.be/3xKbiEdxcC0)

**[Play in the browser](https://mrhakan.github.io/bridge3d)** · **[Watch the 1:46 trailer](https://youtu.be/3xKbiEdxcC0)** · **[Feature list, in 14 videos](https://www.youtube.com/playlist?list=PLDh-iISDlR0k)** · **[Buy me a coffee](https://buymeacoffee.com/mrhakan)**

**Training simulator. The charts are simulated or approximate — never use them
for navigation.**

The ship model, COLREG traffic, lights and 3D scene come from
[colreg3d](https://github.com/MrHakan/colreg3d). Three.js is vendored; a solo
run makes no third-party requests and runs offline once loaded (an area once
it has been sailed: its chart is cached on first use). A multiplayer
exercise goes through the site's netplay (see *Multiplayer*).

## Stations

The app bar's **Tools** menu holds what is opened now and then: **Anchors**
(J), **Tugs** (I), **Sounder** (U), **Briefing** and **Debrief**; its button is
lit while one of the panels is open. On a dark bridge the app bar and the
conning go down with the displays, without white or glow, and the ECDIS's
**BRILL** sets how bright they are.

| Station | What it does |
|---|---|
| Window | The view ahead from inside an enclosed wheelhouse (framed raked windows, a console with live speed, heading and rudder repeaters, wing doors) over her own foredeck, with look-round (drag; on a touch screen and in the bridge layout a bar has Port/Ahead/Stbd/Astern too), the console's ECDIS and radar (there also Console, or **ECDIS** / **Radar** to step up to one and read it square on, painted at twice the detail) and binoculars (B: a 7×50 field with a mil scale and the compass bearing of its centre; wheel to zoom). The wheelhouse poster hangs on the console's front, with her own trials' figures: a click opens it. Traffic shows its COLREG lights and shapes; charted buoys, beacons and lights stand in IALA Region A colours and topmarks and flash their charted characters, sector colours and ranges (luminous range shrinks with visibility); charted bridges are built across the strait; the land is textured from CC0 Poly Haven materials (procedural fallback in Lite FX). |
| ECDIS | Status bar, chart toolbar, chart, sensor/own-ship/route/cursor/alert boxes and a permanent line with the chart's sources (point at it, or put the keyboard's focus on it, to read it whole; a click on the bar's alert shows that whole too). S-52 day/dusk/night palettes, with a BRILL button that brightens dusk and night (each step doubles the light; they open at ×4 and ×8, readable in a lit room), Base/Standard/All display categories, SCAMIN (objects leave the chart as it zooms out past their scale; a switch turns it off), safety contour and depth shades, north/course/head up, own-ship centring or free panning (drag the chart with the mouse or a finger; the wheel or two fingers step the range), own-ship vectors and past track, AIS and tracked radar targets with target data (click a target), EBL/VRM, pick report, radar overlay, a **CHART 1** symbol browser for buoys, beacons and light characters, and **PLAN**: a route of waypoints with per-waypoint XTD limits and turn radii (edited in a table or on the chart), wheel-over points, a route check against the safety contour, land and the separation zones or line, and route monitoring (WPT, BRG, DIST, XTD, course to steer, next course, time to wheel-over, time to go). |
| Radar | Head/north/course up, ranges 0.25–24 NM with rings, gain, sea and rain clutter (RAIN: the rain control, FTC), EBL and VRM (click a point, or Alt/Shift + wheel), own ship off the centre for a longer view one way (drag the picture with the mouse or a finger, up to two thirds of the radius; **OFF CENT** gives the longest view ahead, and puts her back), the range stepped by the wheel or two fingers, radar horizon and land shadows. **Target tracking (TT)**: acquire an echo (ACQ, then click it; or AUTO ACQ in the acquisition zones: **AZ** sets two, each a ring or a sector between two ranges, relative to her head and turning with her, by two clicks on the PPI; a run starts with a ring from 3 to 6 NM), true or relative vectors (VECT), cancel the selected track (CNCL TT or Delete; with Shift, every track), and target data for the selected target. **TRIAL**: a trial course, speed and delay; each target's CPA and TCPA are worked out as if own ship took them, the vectors turn relative to the trial motion (bending at a delayed manoeuvre) and the target data adds TRIAL CPA and TCPA. It is a what-if at constant velocities: the turn and the speed change are taken as instant. A target is dangerous on the trial if either leg passes inside the guide's CPA within its TCPA window. The live alarms are not touched. **PI**: up to four parallel index lines, each on a bearing (°T) at an offset from own ship (+ starboard, − port) and carried with her: LEG lays the selected line along the route's present leg (Shift: the next leg), SET then a click on an echo (a headland's edge) runs it through that point, CLR clears it. An echo that keeps sliding along its line says she is on her track without GNSS; one that drifts off it shows how far she is set. |
| Conning | Helm order and rudder angle with graded orders (hard over, 20°, 10°, 5°, midships), steering mode (**HAND** follow-up, **NFU** non-follow-up, **AUTO** autopilot with set heading and rudder limit), engine telegraph with the order beside the engine's output (the order buttons, or the handle under them: press it and pull it astern or ahead; it is heavy, goes one order at a time with a knock at each, and sets the order when you let go), the **fog signal** programme and whistle with the **sound reception** indicator, heading, COG/SOG, STW, rate of turn, depth, dynamic UKC, squat, draughts fore and aft, heel, wind, passage progress and alerts. **Ship's condition** opens the loading, stability and squat figures; **Wheelhouse poster** her manoeuvring characteristics (IMO A.601(15)): particulars, the telegraph's speeds, turning circles from full and half ahead to both sides, crash stops and the engine stopped, trialled on her own ship model in deep, calm water. |

<p>
  <img src="docs/readme/night-lights.webp" width="49%" alt="Night view from the wheelhouse on the Istanbul Strait: shore lights, a green light and its reflection on the water, and the lit console repeaters">
  <img src="docs/readme/three-radar.webp" width="49%" alt="X-band radar PPI on the Istanbul Strait with coastline echoes, EBL, VRM and the control bar">
</p>

*Window at night and the radar on the Istanbul Strait.*

<p>
  <img src="docs/readme/scamin.webp" width="70%" alt="The ECDIS at 12 NM on the Istanbul Strait drawn twice: on the left with SCAMIN on, the strait with only its fairway and a few buoys; on the right with SCAMIN off, every lateral buoy, beacon and light sector along it">
</p>

*SCAMIN at 12 NM: on (left), the buoys, beacons and light sectors whose scale is larger leave the chart; off (right), all of them.*

![S-52 Day ECDIS on the Istanbul Strait with the monitored lane route, sensor boxes and a selected AIS target](docs/readme/stations-ecdis.webp)
*ECDIS (S-52 Day) on the Istanbul Strait with route monitoring.*

![Conning panel: helm order with steering modes, engine telegraph with order and output, fog signal, and heading, speed, depth, UKC with h/T and its depth class, squat, draughts and heel](docs/readme/stations-conning.webp)
*Conning panel: helm, steering modes, telegraph, fog signals and ship readouts, with h/T and its depth class beside the UKC.*

Layouts: the full **Bridge** (all four) or one station full screen
(**ECDIS**, **Radar**, **FPS**), and for the host of a multiplayer exercise
the **Instructor** station; keys 1–5. **FPS** is the bridge window alone, seen
as the officer on watch: a click locks the mouse to the look (Esc frees it), a
display under the pointer or the centre dot is outlined with its name, and a
click on it steps up to the console and opens that display's own panel over
the view, every control working; Esc or *Back* steps back to where you were looking, the mouse locked
again if it was. Overhead hang the repeaters: rate of turn (full scale 30°/min on ships of 150 m and
more, 60 down to 50 m, 120 below), rudder angle with the helm order marked, the echo sounder (depth,
under-keel clearance and its trace) and the wind as she feels it, an arrow round a ship. On a wing to
port are the fog signal controller (the programme, the time to the next signal, the whistle's lamp) with
the sound reception system's eight sectors, and the speed log (over the ground and through the water)
above the engine's order and output; on a wing to starboard the inclinometer (her roll, the largest to
either side in the last minute, the roll and encounter periods) and the draught gauge with heel, squat
and h/T. With all of it on the bridge, the conning panel is folded away in **FPS** where there is a
mouse and a wide window, and nothing of it stays in a corner: a new status line shows low in the view for a few
seconds, and the alerts are on the console's alarm monitor (over the view only where that is not to be seen: through
the binoculars or out on a bridge wing). **0** (**Panel** on a touch screen) brings the panel back, and the choice is
kept (`&conning=shown` or `folded` for one visit). Outboard of the radar the **alarm monitor** has the machinery's state
(main engine, order, output, power, steering, position) over the last sixteen alarms; one not acknowledged flashes. Click
it for every alarm of the run (see *Alerts*). On the
console between the two displays are the gyro repeater (the heading, the autopilot's set course
marked) and the engine telegraph: aim at it and click the top half for one order ahead, the bottom
half for astern, or hold to go on through the detents, rung when you let go. Next to the ECDIS, to
port, is the VHF: hold its handset to talk (as the talk key, V), turn the wheel over the set for its
channel, click the set to use it in full. Under the console's rail hangs the wheelhouse poster: look
down and click it. With a mouse no buttons lie over the view. In the bridge layout the
dividers between the panes resize them (drag, or arrows on a focused divider;
a double-click resets), and the split is kept. **POP OUT** opens the ECDIS,
the radar or the conning panel in its own window, for a second screen; the
others take its room, and **DOCK** or closing that window brings it back. The
simulation runs in the main page, so keep it shown (a browser that blocks
pop-ups asks to allow them for the site).

**Screens** (1 / 2 / 3, in the app bar) lays the bridge out over several
monitors in one click: with **3** the page keeps the 3D window and the controls,
the ECDIS goes full screen on screen 2 and the radar on screen 3; with **2** the
radar and the ECDIS stand side by side (with a divider) in one window, full
screen on screen 2; **1** brings them back into the page. In Chromium, allow
*window management* when asked and each window is placed on its screen (the
page's own screen is screen 1, the others follow left to right) and asked to go
full screen there. Elsewhere, or if it is refused, the same windows open with a
line of steps: drag each to its screen and press **Go full screen** (or F11; on a
Mac, the green full-screen button). The choice is remembered and offered again at
the next start; browsers open windows only from a click, so nothing opens on its
own.

The sea mirrors the sky over it, dusk and the glow round the sun included, less of it the rougher it is,
so the horizon stands clear of the sky; its ripples run downwind under patches of stronger wind, and the
shoals show green-blue. Near a shore the land is laid at the chart grid's own fineness (50 to 200 m),
farther inland coarser; Lite FX has the coarse land everywhere and one layer of ripples fewer.

In full FX the sea is a sea of its own (`js/sea3d.js`, `js/sea-short.js`). Between the four long waves that move the
ships run some 170 short ones from the same spectrum, down to 30 cm, with sharp crests and wide troughs. Where crests
crowd they break and leave foam, which lingers and thins to a lace: next to none in 6 kn, a white horse here and there
in 16 kn, a fifth of the sea in a storm, with rows of it down the wind (Monahan and O'Muircheartaigh's share for the
wind). The slopes too fine to draw still count, as roughness (Cox and Munk's): they widen the sun's path and the lights'
columns, and darken the far sea. The short waves are for the eye alone: no ship and no result feels them, and floats,
rafts and people in the water are put on the surface as it is drawn. The traffic rides the long waves. Lite FX, and a
GPU that cannot draw into float textures, keep the four waves on the coarse grid.

With **Light** at Dusk the run begins a quarter of an hour before the true sunset of the day and the place
(from the almanac; the run's clocks are at that hour UTC), and the sun goes down where it does there: the sky
burns on its side, the shore lights come on, and in an hour and a half it is night and stays so. Lights are
shown from sunset to sunrise (COLREG Rule 20(b)), so the bridge works by the night's rules from the start: the
ECDIS in its dusk colours, the vessels in sight told by their lights.

In the eight strait and canal areas towns, works and woods stand where OpenStreetMap has them, within 2.5 km
of the water she can be on (woods 3.5 km). The buildings themselves are not surveyed: their storeys, walls and
roofs follow the area's own ways (tiled blocks on the Bosphorus, brick terraces at Dover, towers at Singapore,
flat roofs along the Suez Canal), and by night one window in four is lit. Radar, sight lines and the exercise
know nothing of them. In clear weather the land takes the horizon's colour with distance and is seen to
about 14 NM; in fog, haze and rain it goes with everything else.

The ships are built on the page, plate by plate (`js/ship-yard.js` and the plans in `js/yard/`): a hull lofted from her
lines, a window for every cabin, stairs, winches, cranes, cargo. A ship is one draw call and nothing to download, and
at her plan's length her masts, wings and stern stand where the rules' lights are (a much shorter or longer one is scaled,
and her lights then stand a little off her masts). The entries of `models/manifest.json` marked `built` are
such ships; the others are loaded.

The wheelhouse's steering stand, chairs, telegraph and chart table are built the same way (`js/cabin-devices.js`).

The window shows textured models (made with Meshy AI, cached on first use): the Bosphorus yalıs, apartment blocks, village
houses, mosques and towers on the shore close to her (within about 1 km among a town's own blocks, 2 km elsewhere; simple
blocks farther out). The sun falls into the wheelhouse through its windows, round as she turns and up the after bulkhead as it sets; by night the displays light what stands
before them and a red lamp the chart table, where the chart of the area lies.
Steel, wood, leather, rubber and the deck's covering are worked out in the shader, with the windows mirrored in what shines.
The ships are painted steel to the light (`js/ship-light.js`): plates and their welds, rust run down from the scuppers, a wet
band at the waterline, the horizon mirrored in a glossy side. By night some of their windows are lit, a passenger ship's most of
all; those that look forward and the bridge are dark, for the lookout.
Full FX loads the HD set (`models/hd/`, about 3 MB for the shore), Lite FX the standard set (`models/`, about 2 MB).
`models/` also keeps the textured ships and furniture from before: without `built` in its entry a model is loaded from
there again, in Lite FX with its HD file in the binoculars. Without a GPU (a software WebGL renderer) each takes a step down: the standard set in full
FX, none in Lite; `?models=hd|std|none` overrides it. A loaded ship's cargo deck is drawn as plain geometry
on a cleaned deck, as Meshy turns such gear into lumps: the tanker's pipes, catwalk, manifold and hose
cranes; the container ship's stacks of 40 ft boxes, hatch covers, lashing bridges and accommodation; the
bulk carrier's hatch coamings and covers between its cranes; rails on all three.

### Own ships

Setup's **Own ship** list (or `?ship=`) holds eleven ships in three groups:

- **Cargo ships:** container ship (220 m), Suezmax tanker (274 m), Kamsarmax bulk carrier (229 m), Moss
  LNG carrier (290 m) and general cargo ship (95 m).
- **Passenger ships:** cruise ship (294 m) and Ro-Pax ferry (140 m).
- **Tugs and small craft:** harbour tug (32 m), stern trawler (38 m), pilot boat (17 m) and motor yacht (12 m).

Each one handles, squats and loads as its type: her form coefficients, KG and free-surface correction,
anchor gear and air draught are her own. The tug, cruise ship and small craft keep at least 90 % of their
design draught in any loading. Each has a near deck of her own for the window:
- the bulk carrier's hatch coamings and covers;
- the Moss carrier's tank domes and pipe rack;
- the cruise ship's mooring deck, far below a bridge set well forward;
- the trawler's whaleback, and her working deck and gantry astern;
- the pilot boat's fender collar and boarding platform;
- the yacht's sun pad and bow rail.

The trawler and the pilot boat have a compact wheelhouse, and the yacht a helm station. Tests check that
the conning position's sightline stays clear (SOLAS V/22): the sea is in view from min(2 L, 500 m) ahead of
the bow, 10° either side.

Each also runs sea trials in the tests (IMO MSC.137(76)): a 35° turning circle, 10°/10° and 20°/20°
zig-zags and a full-astern stop from full ahead. Those of 100 m and over keep within the standards
(advance 4.5 L, tactical diameter 5 L, track reach 15 L, the overshoots by L/V); the small craft must
turn and stop. She can run them herself too (see Sea trials). Her own ship rides the sea the 3D window draws: she heaves on the mean height of the
sea along her length and across her beam (a long ship rides through waves a small craft rides over),
pitches with its slope along her, and rolls at her natural period from the loading's GM (IS Code
2008, 2.3.4: T = 2 C B / √GM), driven by the slope across her and damped. A ship in ballast, stiffer,
rolls quicker than the same ship loaded, and harder where her period meets the swell's.
**Steady bridge** (a switch at the top of New session) cuts
her bridge's roll, pitch and heave to a fifth for those the motion upsets; it is kept for the next
visit, and is on from the start where the system asks for reduced motion.

The wind and the stream act on her as forces (`js/windage.js`). The apparent wind, the true wind
less her own way, pushes on her areas above water, which come from her loading: a ship in ballast
shows more side to the wind. A head wind takes way off her. Across her, she sags to leeward until the
hull's resistance balances the push. That resistance grows with her way, so in a 28 kn beam wind a
loaded container ship makes about 2° of leeway at full speed and drifts about 1.4 kn stopped. The push
acts at the centre of her windage and the water's resistance at her pivot point. With way on and the
accommodation aft, her bow comes up into the wind, so the helm or the autopilot has to hold her: with
the helm amidships she turns a few degrees a minute. Going astern, her stern seeks the wind. Where the
stream sets her bow and her stern by different amounts, as across a strait's current, she turns with
the water. The turn the wind and the stream give her is held to a quarter of her rate of turn at full
rudder, so the helm can always hold her at speed. At anchor, the anchor's own model takes over.

New session's **Hull model** puts a ship of 80 m and over on a 3-DOF MMG model (`js/mmg.js`, after
Yasukawa & Yoshimura 2015). Surge, sway and yaw come from the hull's forces, the screw's thrust and the
rudder's lift, with the published KVLCC2 coefficients scaled to her length, beam, draught and block
coefficient. In a hard-over turn she drifts with her stern outside her track and loses about half her
speed. A kick ahead steers her from rest through the screw race, and with no way and no engine the
rudder does nothing. A full tanker answers slower and overshoots more on a zig-zag than a container
ship. The wind and the stream act as forces on the same model. The wheelhouse poster and the stopping
distance are run on the model she is on. Smaller craft, and the default, keep the steering model.
In shoal water the MMG ship turns wider, answers the helm later, overshoots less and loses speed at
the same rpm (see *Shallow water*).

The sea comes from the wind (`js/sea-waves.js`). A Pierson–Moskowitz spectrum for the wind speed gives
the significant height and the peak period of a fully developed sea: about 0.2 m in 6 kn, 1.5 m in
16 kn and 4.7 m with an 11 s peak in 28 kn. The spectrum is cut into four bands of equal energy, one
wave each, spread about the wind's direction, so the crests come from windward and the longest swell
runs with the wind. The water, her pitch, heave and roll, the floats and buoys, and the rain's veil and
spray all ride the same four waves. Lite FX draws the two longest. Bands too short for the water's grid
are lengthened to 30 m, their height kept.

## Controls

| Key | Action |
|---|---|
| ← → or A D | Helm 5° (Shift: 1°). On the autopilot: set heading. In NFU: hold to move the rudder |
| X | Midships (takes over in hand steering) |
| H N P | Hand steering, non-follow-up, autopilot |
| ↑ ↓ or W S | Engine telegraph |
| T | Take the bearing of the window's centre (in the coastal navigation drill, a bearing to name and fix by) |
| F1 or ? | Keys sheet |
| Space | Pause |
| [ ] | Time warp ×1 – ×16 (×72 in the tropical cyclone drill) |
| Q E | Look 15° left / right |
| B | Binoculars |
| . | Identify the vessel in the middle of the binoculars (the Identify drill) |
| 1 2 3 4 5 | Bridge / ECDIS / Radar / Window / Instructor layout |

These are the defaults. **Change keys and controller…** in the keys sheet
puts each order on two keys of your choice and on a controller button, and
takes a controller's axes: a wheel or stick for the helm (orders to 35° each
side) and a lever for the engine telegraph (centre STOP, forward ahead, back
astern), each with invert and a centre dead zone. An axis gives an order only
when it moves, so the keys and the screen still work. The settings are kept
in this browser. While a dialog is open, neither keys nor the controller give
orders.
| K | Acknowledge the top unacknowledged alert (or click an alert) |
| M | Silence the alert sound for 30 s |
| R | Every sound on or off: alarms, sound signals, the telegraph, the VHF voice heard and spoken alerts |
| Delete | Cancel the selected track (with none selected, every track) |
| F | Fog signal programme: off, making way, stopped |
| G | Whistle: one prolonged blast (Shift: one short blast) |

![Keys and controller dialog: key slots for each order, the controller's helm and engine axes, invert and dead zone](docs/readme/controls-dialog.webp)
*Keys and controller: rebind the keys and set up the helm and engine lever axes.*

URL options: `?area=istanbul`, `?area=canakkale`, `?area=gibraltar` or `?area=imazu` starts
straight away (`&seed=N`, `&daylight=dusk` or `night`, `&layout=radar`, `&drill=1`–`22`
for the Imazu case, `&ais=none` for radar only, `&visibility=haze`, `fog` or
`bank` for a fog bank that closes in during the run, `&precip=rain` or `heavy`
for rain); `?fx=lite` uses fewer 3D
effects for slower machines (also the Lite FX button), and `?fx=full` keeps the
full set. If Full draws the 3D view at under 30 frames a second, the status
line offers Lite FX once (see *Frame time*). A value that is not one
of the setup dialog's choices is ignored, with a note in the status line.

## Alerts

Alerts are managed after the bridge alert management (BAM) idea:

- **Alarm** (act now: under-keel clearance, the safety contour inside the
  anti-grounding look-ahead along COG, off track beyond the XTD limit) flashes
  and sounds three short signals every 7 s until acknowledged; SILENCE quiets
  the alerts sounding then for 30 s, and an alert raised meanwhile still sounds.
- **Alarm** also for a **dangerous target**: an AIS target or radar track
  whose CPA and TCPA fall inside the guides.
- **Warning** (act soon: a lost tracked or activated target, a target acquired
  automatically, inside the safety contour, wheel-over within 60 s, off the
  autopilot's set heading) flashes until acknowledged, with two short signals
  when it is raised and again after 5 min unacknowledged. Acknowledging a lost
  target's warning removes the lost symbol.
- **Warning** also when the depth Froude number reaches 0.7 (squat climbing
  steeply); a **caution** from 0.6 (an alert that eases drops to the lower
  level), and for heel beyond 5°.
- **Caution** (be aware: arrival, end of route, traffic rules) is steady,
  silent and clears itself.

![ECDIS in the S-52 Dusk palette with an unacknowledged red safety contour alarm, an amber wheel-over warning and the ACK and SILENCE buttons](docs/readme/alerts-bam.webp)
*ECDIS in Dusk with an alarm and a warning waiting for ACK.*

The priorities follow MSC.530(106) appendix 5 for the ECDIS alerts (deviation
from route an alarm, approach to a critical point a warning).

The sound patterns follow the IEC TC80 bridge alert management guide for
mariners (Table 2).

Every alert of the run goes into the **alarm log**, the newest on top: when it was raised, acknowledged
and cleared (UTC), its system, priority and state. In **FPS** the console's alarm monitor has the last
sixteen and a click on it opens the whole log; elsewhere **Alarm log** on the conning panel does. It can
show only the alarms on now or those not acknowledged, and acknowledges them there (a dangerous or lost
target only at the radar or the ECDIS, where it is shown).

An alert whose condition clears before it is acknowledged stays listed, dimmed,
until acknowledged. The UKC alarm watches the least clearance at the bow, the
stern, the keel amidships and both bilges (each over the seabed under it,
after squat and heel), less a wave allowance for the sea state. The limits (CPA 0.5 NM within 12 min, UKC 2 m, XTD 110 m
narrowed where the lane is tight, look-ahead 3 min, wheel-over 60 s, off
heading 10° for 20 s) are this
exercise's guides, not figures from COLREG, IMO or a type-approval standard.
In the Suez Canal and its lakes the target alarm's guide is CPA 0.05 NM within 3 min: the
other convoy in its own channel and the ferries held at their landings pass
well inside 0.5 NM by design, and would keep the alarm on through most of a
transit. Back at sea off either end it is 0.5 NM within 12 min again.

## Restricted visibility

Visibility is clear, haze (about 2 nm), fog (about 0.3 nm) or a **fog bank**
that closes in from clear to fog a few minutes into the run (the seed sets
when). The window, the light ranges and the encounter judge (Rule 19 for ships
beyond the visibility) follow it as it changes.

**Rain** (setup, or `&precip=rain|heavy`) closes the visibility in to about
3 nm, heavy rain to about 0.8 nm, which counts as restricted visibility (Rule
3(l) names heavy rainstorms); a fog thicker than the rain keeps its own. In
rain, a ship further off than the visibility is not in sight, so the debrief
judges her by Rule 19 until she is seen; rain alone (about 3 nm) does not call
for fog signals. On the radar, rain paints clutter around own ship and weakens
the echoes behind it; the **RAIN** control (FTC) clears the clutter at the cost
of a little of every echo. Small craft close to the ship are tracked less
reliably, and ships far off a little less. The strengths are the exercise's
training model, not a propagation model.

<p>
  <img src="docs/readme/fog-hook.webp" width="49%" alt="Bridge window of the container ship in fog, a ship's grey shape and masthead lights fine on the starboard bow">
  <img src="docs/readme/vis-rain-radar.webp" width="49%" alt="Radar in heavy rain on the Çanakkale Strait: clutter around own ship, coastline and ship echoes, and the RAIN control">
</p>

*Fog from the bridge window; heavy rain on the radar in the Çanakkale Strait.*

- **Fog signals (Rule 35).** The conning panel's fog signal programme sounds
  one prolonged blast (making way, Rule 35(a)) or two (stopped, Rule 35(b));
  it sounds them every 100 s (the exercise's guide, inside Rule 35's 2
  minutes). Key **F** steps the programme and sets it once the key rests, so
  passing a programme on the way to another does not sound it. **WHISTLE**
  gives a prolonged blast by hand and **•** a short one (or Shift+G); blasts
  close together make one signal.
  Rule 34's signals — short blasts alone, and the overtaking signals of Rule
  34(c) — are recorded with their meaning but not judged as fog signals. The
  WHISTLE button lights while own ship's whistle sounds. Rule 32's blasts: a
  short one about 1 s, a prolonged one 5 s.
- **Signals heard.** Traffic sounds its own Rule 35 signal: power-driven
  making way or stopped, one prolonged and two short (not under command,
  restricted in her ability to manoeuvre, constrained by her draught, sailing,
  fishing, towing), one prolonged and three short (towed), the bell (and gong,
  100 m or more) at anchor, the pilot's four short in addition. A signal is
  heard within the whistle's range of audibility for the ship's length (COLREG
  Annex III 1(c): 2, 1.5, 1 or 0.5 nm), a bell or gong out to 0.4 nm (the
  exercise's guide), at a pitch inside her length's band (Annex III 1(b)),
  through the speakers panned to her side and quieter with range (at time
  warps up to ×2). Vessels under 12 m stay silent here (Rule 35(j) asks them
  for some other efficient sound signal: a simplification). The **sound
  reception** indicator lights the sector it came from (8 sectors) and shows
  the latest signal's side and blasts (▬ prolonged, • short); its full wording
  is read out to screen readers once per signal.
- **Debrief.** In restricted visibility the debrief judges the fog signals
  (none overdue past Rule 35's 2 minutes, none wrong for making way or
  stopped; between the two speeds, and for 2 minutes after she starts or
  stops making way, either is right) and Rule 19(e): after a signal heard
  forward of the beam from a ship with a risk of collision, the telegraph at
  Slow ahead or less within 3 minutes. For information it compares the
  stopping distance on a crash stop at the speed held with the visibility.

Rule 35's 2 minutes, Rule 32's blast lengths and Annex III's whistle ranges
and bands are COLREG figures. Everything else here — the 2 nm at which a fog
bank counts as restricted visibility, making way above 0.5 kn and stopped
again under 0.05 kn through the water, both judged on the STW readout to
0.1 kn (so 0.5 is not making way and 0.0 is stopped), either signal right
between the two and for 2 minutes after that changes, the 100 s programme, the
bell's 0.4 nm, Slow ahead within 3 minutes, stopping within the visibility, the
8 sectors — is this exercise's guide.

## Signal lamp

Hold **Y** or the **LAMP** button on the conning panel to key a light in Morse. The button under it
chooses which:

- **MAST** (the default): the all-round white light at the truck of the main mast, seen from every side,
  5 nm at night (as the manoeuvring light, COLREG Annex I/12) and 1 nm by day (the exercise's figure).
- **AIMED**: the daylight signalling lamp (SOLAS V/19, IMO MSC.95(72)), aimed where the bridge looks (the
  3D view's direction; ahead without it) and seen in its beam (half as bright 4.5° off its axis, a tenth
  7° off: the widest the standard allows), at least 2 nm by day and 6 nm at night.

Neither is seen further than the visibility. Held over 4 s it is a light to attract attention (Rule 36).

What she keyed is read back under the panel at her own speed (a dot one unit,
a dash three); what she sees of another ship's lamp is read the same way, with
its bearing, and both go in the record. Call **AA** (or WHAT SHIP): the ship of
the traffic the bridge looks at, or the nearest in the aimed lamp's beam, answers with **DE** and her name. In a
multiplayer exercise every bridge sees the others' lamps as they are keyed:
a way to say who is who without the radio.

## Pilot boarding

Choose **Pilot boarding: On** in the setup (or `&pilot=drill` in a link): a
minute or two into the run the pilot boat calls (on the channel the VHF set is
on, and on the status line) and asks for the pilot ladder on one side, a lee on
that side and 7 kn. Make the lee by bringing the sea (it runs with the wind)
onto her other bow, slow to between 4 and 9 kn through the water and hold her
steady: the boat stands by off her side until she is, then comes alongside and
the pilot climbs for 40 s. Speed up or swing on the climb and he steps back
onto the boat.

With the ladder side to weather in a moderate sea (14 s on the ladder) or a
rough one (6 s), the pilot is thrown off it into the water between the boat and
her side: an alarm, and the engine must be stopped within 30 s to keep the
propeller off him. The boat picks him up and takes him ashore, and the debrief
marks the lee, the pilot embarked and the stop. The ladder goes on the lee side
(SOLAS V/23, IMO A.1045(27)); the speeds and the times are the exercise's.

The boat is a pilot vessel in the traffic (on the radar, the AIS and in the 3D
window) and finds its own way: it runs for where it meets her (a lead point
from her course and speed), round land and water under 3 m deep with 30 m to
spare (a path over the chart, pulled into straight legs), and when the ladder
moves to her other side it goes down its side and round her stern, never across
her bow. While it stands by, closes or lies alongside, it is not a collision and
not an encounter in the debrief; elsewhere it is a ship like any other. (In a
multiplayer exercise the boat stays each station's own.)

The bridge rigs the ladder. The boat's call names the side, the height of the
ladder's foot above the water (its deck: 1.5 to 3 m) and, from her freeboard
(her depth less her draught at the loading condition), the arrangement: a
pilot ladder alone for a climb of up to 9 m, a combination arrangement (an
accommodation ladder and the pilot ladder) over that (SOLAS V/23.3.3.2,
MSC.576(110)). The **Pilot ladder** panel under the conning shows what was
asked and her freeboard; pick the side, the height and the arrangement and
*Rig* it (*In* takes it in). The boat closes only to a ladder it can use:
none, on the other side, a pilot ladder alone for a climb over 9 m, or its
foot more than 0.5 m off the height asked, and it stands by and says what is
wrong. Rigged on her other side, the boat comes round her stern to it. The
debrief has a row: rigged as asked at the first go.

In the 3D window the ladder hangs on her side where it was rigged, its foot
at the height set, a wider spreader step every fifth, its lowest four steps of
rubber; a combination arrangement runs up past a platform and on up the
accommodation ladder to her deck. The gate in her rail at the ladder's head is
open, with two stanchions to hold on to. The pilot stands on the boat's
foredeck as it comes and climbs as it lies alongside, a hand and the other foot
at a time, walking once he is on the accommodation ladder. He steps aboard
between the stanchions; an officer meets him there, a lifebuoy by the ladder,
shakes hands and takes him aft to the bridge. He is in the water if he falls.
**Watch** in the panel shows it from a camera at the ladder, off her side, that
goes up with the pilot; press it again, or *Console*, for the bridge.

![The pilot climbing the ladder on her side, an officer waiting for him at the open gate in the rail](docs/readme/pilot-ladder.webp)
*The pilot on the ladder, the officer at the gate in the rail.*

## Helicopter: a MEDEVAC

Choose **Helicopter → MEDEVAC** (`&heli=drill`) in any area, solo. **Light**
sets day, dusk or night. The drill selects the 229 m bulk carrier, or keeps
the 274 m Suezmax tanker if you have chosen her. The bulk carrier has no
deck cranes and a clear hatch near midships; the tanker has a landing area
on her main deck. The other ships have no place for it: choosing one of
them turns the drill off.

A casualty needs evacuation. You start at slow ahead, 15° to port of the
suggested course. After 10 seconds the **VHF** window opens. MRCC gives
the rendezvous and Rescue 01's ETA (two minutes into the run). Check the
traffic and sea room before turning. Agree Ch 6, clear the area, secure
loose gear, ready the fire party and rescue equipment, show the wind and
brief the deck party. By night light the deck without dazzling the pilot.
**Report course, speed and wind** sends the current readings and readiness
on the set. Both sides of the exchange stay in the VHF log.

Meet within **0.10 NM**. Once the helicopter is due, hold steady there
for **15 s**. Rescue 01 comes up the port side from astern and follows
the ship. Keep making way, not circling the rendezvous. The pilot asks
for relative wind **30° on the port bow** and constant speed through the
water (IAMSAR Vol. III, *Helicopter operations*, usual stern approach).
The wind instrument includes your motion over the ground. The pilot can
ask for a different wind for another approach or deck position.

This crew accepts **20–40° port**, **6–36 kn** of wind and **4–7 kn**
through the water. From the start of the steady period stay within
**3°** and **0.5 kn** of the initial heading and speed. Keep the rate of
turn at or below **6°/min** and roll within **4°**. Roll here is an
exercise estimate from sea state, wave direction, natural period and
heel, independent of camera motion. Outside limits on approach or in
the hover, or off Ch 6, Rescue 01 calls a break-off and stands off for
another steady period. The debrief gives the heading and speed spreads
and wind range for each hover. To pass, reach the rendezvous within
three minutes, complete the checks and report, and finish the lift
without a break-off. These times and limits are exercise figures.

Look ahead, just to port. The winch head is 16 m above the hatch. The
winchman comes down in 20 s, spends 18 s on deck and goes up beside the
stretcher in 24 s. One of the deck party kneels by the casualty, and an
officer watches the wire from clear of it. Let the hook discharge on deck
before handling it. Never make the wire fast.

On the bulk carrier this is a winch site, not a landing site.
The ICS *Guide to Helicopter/Ship Operations*, sixth edition, §§2.1.3
and 2.4.3, fig. 2.4, shows the yellow 5 m clear circle and **WINCH ONLY**.
For an 18 m helicopter with rotors running, the inner and outer zones
are 27 and 36 m across. The outer yellow line is 0.3 m wide, four parts
paint to one gap, where it falls on deck. The checks are an exercise
summary, not a replacement for the ship's checklist (ICS Appendix A).

### The Suezmax tanker's landing area

It lies on the port side of the main deck, between the manifold and the
forecastle. The tankers of 240 m and longer that you meet have it too.
Its layout is the guide's *landing area at the ship's side (non-purpose
built)*, fig. 2.1, for a helicopter with a **D-value of 18 m** (her length
over all, rotors running):

| | Measure |
|---|---|
| Clear zone | a circle 18 m across (D), 27 m (1.5D) long at the side; nothing in it over 2.5 cm |
| Manoeuvring zone | 36 m (2D) long at the side; nothing in it over 25 cm |
| Touchdown circle | 9 m (0.5D), dark green in a yellow line |
| **H** | white, 4 m by 3 m, strokes 0.75 m |
| D-value | **18** in white, 0.9 m high, at three places in the clear zone's line |

The rails are down along the whole of it, and the tank hatches, vents,
valves and pipes that would stand there are ahead or astern of it. The
guide gives the manoeuvring zone's length at the side; its width inboard
(0.65D from the middle) is read off the drawing. In the drill Rescue 01
winches over the **H** and does not land.

![Rescue 01 in the hover beside the tanker's catwalk: the green touchdown circle with its H, the yellow clear and manoeuvring zones open to the ship's side, the rails down along them](docs/readme/heli-landing-area.webp)

![On the tanker's landing area the winchman and one of the crew kneel either side of a casualty in an orange stretcher, the officer standing clear, the winch wire above them](docs/readme/heli-medevac.webp)
*The stretcher about to be hooked on, on the Suezmax tanker.*

## Man overboard

![The container ship's rescue boat with its crew being lowered on the davit falls](docs/readme/man-overboard.webp)
*The rescue boat being lowered on the davit falls.*

Choose **Man overboard: On** in the setup (or `&mob=drill` in a link) and
someone goes over the side in the first minutes of the run. The lookout reports
it, the alarm sounds and the **Man overboard** panel opens:

- **Immediate actions.** Rudder hard over to the person's side swings the stern
  — and the propeller — clear; a person under the stern with the propeller
  turning is lost. **MOB** (key O) puts the MOB mark in at the ship's position;
  the ECDIS shows the mark and its bearing and range.
- **Recovery turns (IAMSAR Vol. III).** The debrief tells the turn from the
  heading trace: the **Williamson** turn (hard over, at 60° off the course hard
  over the other way, midships 20° short of the reciprocal: back down her own
  track), the **Anderson** turn (one turn of about 250°: the quickest) or the
  **Scharnow** turn (at 240° the other way: for a person missed some time ago,
  not seen going over).
- **Rescue boat.** **LAUNCH BOAT** (key L) lowers it once she makes 5 kn or less
  through the water (SOLAS III/17.3; applied astern too), and it is ready 5 minutes
  after the alarm (the most SOLAS III/14 allows). Rung ahead again while it is
  lowered, it holds on the falls until the way is off. It runs at 6 kn (the LSA
  Code) to the person, takes them in, and comes back to be hoisted; the person
  on board ends the run. The boat cannot come alongside a ship faster than
  itself: take the way off.
- **Drift.** The person and the lifebuoy drift with the current and downwind
  (leeway), so the mark falls behind where the person is: keep them in sight.
- **Debrief.** The MOB mark within 30 s, the rudder to the person's side within
  15 s, the turn, and the recovery within 30 minutes. These times, the
  leeway and the hour after which the person is lost are this exercise's guide.

### Search planning on the ECDIS

**SAR** on the ECDIS status bar opens the search planner (IAMSAR Vol. III).

![The ECDIS on the Istanbul Strait with the search planner open: a person in the water picked on the chart, the datum drifted from it by wind and current, and a sector search's legs VS1 to VS6 round it, loaded as the route](docs/readme/sar-planner.webp)
*A sector search round the datum, loaded as the route; the planner shows the LKP, the leeway, the drift and the area.*

- **Last known position (LKP).** Pick one of three:
  - **OWN SHIP**: where she was *Seen before* minutes ago, taken from her track.
  - **MOB**: the MOB mark, at the time it was put in.
  - **PICK**: a click on the chart.
- **Datum.** It is worked out for the start of the search (*Search in* minutes from now).
  - The search object's leeway runs to both sides of downwind.
  - The area's current applies where each datum drifts.
  - Each datum gets a circle of probable error, and the area to search is the rectangle round both
    circles.
- **Track spacing.** S is the IAMSAR Vol. III figure for merchant vessels, by the object and the
  visibility, times the weather factor for the wind.
- **Patterns.** Each is drawn on the chart, and **LOAD AS ROUTE** makes it the route to follow.
  - **SS, expanding square.** It starts at the datum. The legs are S, S, 2S, 2S, … with each turn
    90° to starboard, and the first leg points into the wind.
  - **VS, sector.** Three triangles of 2–5 NM through the datum, each turn 120° to starboard.
  - **PS, parallel sweep.** Tracks run along the area's long side, S apart. The first starts half a
    track space in from the area's corner nearest her.
- **Live update.** The plan is worked out again every second, so the datum moves on with the clock.
- **ALERT** takes the last known position and the search object from a search and rescue drill's relay.

### Sandettie deep-water route

Choose **Dover Strait → Deep-water route → Sandettie** (solo), or [start the passage](https://mrhakan.github.io/bridge3d/?area=dover&dwr=drill&seed=3).
The loaded Suezmax draws 16.4 m. Start north-eastbound on 037°, just under 7 NM before
the entrance. Finish 3 NM inside the DW limits, west of Sandettie Bank. Allow about
40 minutes at 15 kn. The tide sets along the strait. There is less water over the bank
to starboard than she draws, and south-westbound traffic close to port.

She is constrained by her draught (CBD, AIS status 4). Look at the foremast: three
all-round reds in a vertical line by night, a black cylinder by day (Rule 28). In fog,
WAY and STOP both sound one prolonged and two short blasts (Rule 35(c)). At anchor
use ANCH. Rule 18(d) calls for particular caution, not a right of way. Except for ships
not under command or restricted in their ability to manoeuvre, others must avoid
impeding her safe passage if circumstances admit.

The usual traffic runs. Four more vessels cross as you approach, not at fixed times:
a Dover–Dunkirk ferry, a trawler with 260 m of gear, a tug towing a barge and a sailing
yacht. The last three hold course and speed. Watch the trawl and the tow, not just the
ships. Rules 10(i) and (j) do not excuse inaction when collision threatens (Rules 2, 8
and 17). Run again with the same seed and orders to repeat the encounters.

<p>
  <img src="docs/readme/dwr-cbd-night.webp" width="49%" alt="Through the binoculars at night: the loaded tanker's foremast over her bow with three all-round red lights in a vertical line, constrained by her draught">
  <img src="docs/readme/dwr-ecdis.webp" width="49%" alt="The ECDIS: own ship on her planned track in the north-eastbound lane, the deep-water route's limits and arrows in magenta beside the shoal water of Sandettie Bank">
</p>

The debrief counts seconds outside the DW limits between the end lines. For each
crossing it shows the closest approach between ship centres, distance from own centre
to the gear or tow, largest heading change since the crossing began and lowest speed
through the water. The exercise allows 10 s outside, asks for 185 m off gear and tow
and stops measuring once clear and opening beyond 1,800 m. These are exercise guides,
not COLREG limits.

Sources: [IMO SN.1/Circ.263](https://danishpilotservice.dk/wp-content/uploads/2021/03/263.pdf),
Strait of Dover deep-water route, positions (i)–(iv) (WGS 84). The two end lines match
the OpenStreetMap boundaries in the Dover chart. The DW limits follow its separation
line and zones between them. Arrows follow its north-eastbound lane (INT 1 M27).
The ferry follows the OpenStreetMap crossing. Depths are from EMODnet. The planned
track and the meetings are for the exercise, not for navigation.

### Search and rescue drill

**Search and rescue** on the set-up (solo) puts something to find in the sea ahead of her:

| Scenario | Object | Set-up it brings |
| --- | --- | --- |
| Life raft with a SART, by day | 4 persons, SART on, 6.5–8 NM off | Daylight |
| Person in the water, at night | Lifejacket and its light, 3–5 NM off | Night, clear |
| Disabled boat in fog | 9 m cruiser, 3 persons, no light, 3–5 NM off | Fog |

<p>
  <img src="docs/readme/sar-raft-day.webp" width="49%" alt="A life raft through the binoculars by day: orange canopy, boarding ramp, its SART on a pole">
  <img src="docs/readme/sar-raft-night.webp" width="49%" alt="The same life raft at night: the canopy dark orange in the dark, its white canopy light lit on top">
</p>

<p>
  <img src="docs/readme/sar-smoke-day.webp" width="49%" alt="A life raft through the binoculars by day, her buoyant smoke signal's orange smoke lying low over the water and drifting downwind">
  <img src="docs/readme/sar-flare-night.webp" width="49%" alt="A life raft at night, a survivor holding up a red hand flare, its smoke lit red and drifting away">
</p>

*The life raft through the binoculars by day, and its canopy light at night.*

- **The alert.** 20 s into the run the MRCC's MAYDAY RELAY gives what to look for and a last known
  position with its UTC time. The incident was 30–60 min before, and the position is a fix up to
  0.3 NM off where it really was. The relay stays on the alert list until she finds it.
- **The drift.** The object drifts with the area's current and its own leeway (IAMSAR's, within
  20 % either way and to one side of downwind), as the planner assumes.
- **Detection.** Each sensor finds it by chance, by Koopman's inverse cube law with its own sweep
  width:
  - the lookout: IAMSAR's track spacing by day, the light's luminous range by night;
  - the radar: a SART's dots within 5 NM; a small craft's echo within its 2 NM sweep width; nothing
    off a person.
- **Visual cues.** By day, look for the raft's orange smoke (3 min). At night, look for
  the canopy light, a red parachute rocket and, closer in, a red hand flare (60 s). The lifejacket
  light flashes. The disabled boat shows two red lights in fog. In multiplayer the first trainee's ship to
  approach sets off the same signals for every bridge. None of these cues changes detection.
- **Rescue boat.** Once the object is sighted and within 1 NM, at 5 kn or less through the water, **Launch
  boat** (the man overboard drill's key and panel) sends it, on the side the object bears: a minute down the
  falls, out at 6 kn, each person across in 25 s (the exercise's figure), back, and hoisted. The persons are
  seen in the boat one by one, and the liferaft drifts on empty.
- **Recovery.** By the rescue boat; or with her own side, alongside (within 30 m of her hull), making 1.5 kn
  or less, for 60 s.
- **Called off.** 4 h after the alert, not recovered.
- **Debrief.** When it was found and by what, the lookout's coverage of the probable area (mean
  probability of detection over a 0.1 NM grid), and the recovery time against a 90 min guide.

Formulas and figures: [docs/SAR.md](docs/SAR.md#the-drill).

### On-scene coordination (multiplayer)

The ECDIS's SAR panel has three more buttons in a multiplayer exercise:

- **ASSIGN (OSC)** cuts the planned search area into equal sub-areas along its length, one for each
  ship in the exercise. Ships are given sub-areas in the order they lie along the area, so their
  tracks do not cross. The plan goes to every bridge with the track spacing, and the sender becomes
  the On-Scene Coordinator. The OSC can send one plan every 2 s.
- Every bridge's ECDIS draws every sub-area with its ship's name. Her own is drawn solid, with its
  parallel sweep from where she is. **MY AREA** loads that sweep as the route.
- **SITREP** writes a situation report into the VHF call box, where it can be edited before it is sent.
  The report gives the object, the datum, the area, the ships, the pattern and spacing, the weather, and
  the time of the next report.

The instructor's own ship can be the OSC too. As the VTS, the instructor plays the MRCC: a drifting
object from the drop list and the calls on the VHF.

## Mariner's objects

The passage plan's no-go areas, abort points and clearing bearings (IMO
A.893(21)), on the ECDIS's **Route plan** under **Mariner's objects**. The ECDIS
watches them as user-defined objects (MSC.530(106)), at the position it has (a
spoofed GNSS fix moves them with it).

| Object | Drawn | Watched |
| --- | --- | --- |
| No-go area | **NO-GO**: click the corners, then the first corner again (or Enter). | Inside: warning. On the look-ahead along COG: caution. A planned corridor into one fails CHECK ROUTE. |
| Abort point | **ABORT**: click the track. | Within 0.5 NM: caution. Passing it is noted in the record. |
| Clearing bearing | **CLR BRG**: click a light, then a point on the line beside the danger. NMT or NLT is set from the side the track is on. | Bearing the light on the danger side: warning. |
| Parallel index line | **PI**: click a light, a beacon or a headland's edge abeam of a leg. The line runs parallel to the leg at the reference's cross-index range, with the wheel-over mark for the turn at the leg's end. | On the radar with **PLAN** (see [Parallel indexing](#parallel-indexing)). |

- **AUTO** (a switch, on by default) draws them from the route and the safety
  contour, again whenever either changes:
  - No-go areas over the water shallower than the safety contour within 600 m
    beyond the corridor: a convex outline per 1.5 km stretch and side.
  - Abort points 1 NM before the narrowest stretches, where the water deeper than
    the safety contour is less than 1.4 km wide across the track (up to three,
    3 NM apart).
  - Clearing bearings past the closest dangers, from a light about ahead or
    astern on the leg. The whole stretch beside the danger is at least 1° inside
    the line, and the danger is outside it.
- The numbers are this simulator's planning guides (`PASSAGE_GUIDE` in
  `js/passage.js`). Escape drops what is being drawn; **×** deletes an object
  drawn by hand.

## Faults

The instructor puts a fault on a ship from her card (**Inject**, and **Clear**
for every one on her). Her card lists the faults on her. Each fault is noted in
her debrief record.

| Fault | What her bridge has | What to do |
| --- | --- | --- |
| Steering control failure | Alarm. HAND and AUTO no longer move the rudder; the helm order stays where it was put. | Steer in non-follow-up (**N**, then hold **A** or **D**). |
| Rudder jammed | Alarm. The rudder stays at its angle (or the one the instructor gives), whatever the mode. | Steer with the engine; anchor, or show NUC, if she cannot be kept clear. |
| Blackout | Alarm. The main engine stops (the telegraph keeps its order) and the steering gear has no power. After 45 s the emergency generator runs one steering pump: the rudder moves at half its rate. After 3 min the main engine answers again. | Steer on the one pump, keep her clear, call by VHF. |
| GNSS lost | Warning. The ECDIS position goes on by dead reckoning (heading and speed through the water: no current). | Fix her by bearings and ranges, **FIX** on the ECDIS and a click where she is. |
| GNSS spoofed | Nothing. The fix walks off at 12 kn to about 1.2 NM (or jumps 2.4 NM) and stays there. | Notice the radar overlay (**RAD**) off the coast on the chart, or the bearings not fitting, and go to **DR**. |
| Gyro drifting | Nothing: a slow drift trips no alarm. The gyro heading wanders off hers at 2°/min to 10° and stays there. Her heading readouts, DR and the bearings from the bridge window show the gyro's heading, and the autopilot steers by it, so she turns off by the error. | Notice COG against HDG, the track off the route, or a transit bearing that does not fit; steer by hand on a known mark and tell the instructor. |

The ECDIS shows the position's source under the SENSOR position: **GNSS**,
**DR**, or **DR · GNSS LOST**. **DR** switches to dead reckoning from the
position shown, and back. **FIX**, then a click on the chart, puts her there
and dead reckoning goes on from it. Route monitoring, the look-ahead, the
radar's position readout and the overlay all work on the ECDIS position: the
real ship and the radar's picture of the coast do not move.

## Anchoring

Both bower anchors are there to use in any run: **Anchors** in the **Tools** menu
(key J) opens the **Forecastle** panel, and it stays open while an anchor is out of
the hawse. Choose **Anchoring: On** in the setup (or `&anchor=drill` in a link)
for the drill: bring her up in a berth, the nearest charted anchorage
(Istanbul's inspection anchorage), or else the nearest open water within 4 NM,
ahead of her first, from 12 m, with room to swing. Either way no deeper than
her cable suits (the guide's scope within 90% of it, and 40 m at most), and
never in the traffic lanes or a narrow channel (Rules 9(g), 10(g)). Where
there is none, the run says so and has no anchoring drill. One drill a run:
choosing the anchoring drill turns the man overboard drill off.

![Bridge layout at Istanbul's inspection anchorage: the Forecastle panel reports her brought up on the port anchor with 7 shackles out, and the ECDIS shows the anchor watch circle](docs/readme/anchoring-berth.webp)
*Brought up at Istanbul's inspection anchorage: the Forecastle panel and the anchor watch on the ECDIS.*

- **Ground tackle.** Each ship's anchors and cable come from her Equipment
  Number (IACS UR A1): the container ship carries 8 700 kg anchors on 11
  shackles of 73 mm Grade 3 cable. A shackle is 27.5 m (15 fathoms).
- **The orders.** **Stand by** clears the anchor away (lashings and stopper
  off, brake on, out of gear: 90 s). **Let go** with a little sternway, at
  0.5 kn or less over the ground, and the cable is checked at the shackles set
  under the buttons (**−**/**+**); on the bottom, the same button surges more
  out. **Walk back** puts the windlass in gear: in water deeper than 25 m, walk
  the anchor back to within 10 m of the bottom before letting go, or the cable
  runs away; let go more than 60 m above the bottom and it runs to the bitter
  end, past what the brake (or the windlass) can check. **Hold on** puts the
  brake on; **Heave up** brings it in. Heaving or walking back, **−**/**+** set
  the next order's length and leave the one in hand.
- **The cable.** It hangs from the hawse as a catenary; the anchor holds with
  its own weight and the cable lying on the bottom (better in sand than in
  soft mud). The forecastle reports the shackles in the water,
  how the cable leads (o'clock from the bow) and its weight; she is **brought
  up** when the cable checks her and slackens, and then she lies to her anchor
  and swings head to wind. Pulled harder than the anchor holds, it drags: the
  cable jerks, the forecastle says so, and the anchor watch warning comes up
  when she leaves her swinging circle (shown on the ECDIS with the anchor).
  The watch runs while the cable is held on the brake; paying out, walking
  back or heaving, it starts again at the next bring-up. With no way on and an
  anchor cleared away, the wind and the sea set her astern before it bites.
- **Heaving up.** The windlass brings in a shackle in about 2.5 minutes (UR A3:
  at least 9 m a minute); too much weight on the cable stalls it, so ease the
  weight with the engine. The forecastle reports the anchor aweigh, sighted
  and clear, and home.
- **At anchor.** Brought up, she shows the anchor lights and the ball, and she
  stays at anchor until no anchor is on the bottom. She is neither the
  give-way nor the stand-on vessel: encounters open then close ungraded. In
  restricted visibility her fog signal is Rule 35(g)'s: the **ANCH** programme
  rings the bell (and the gong aft, 100 m or more) every 50 s.
- **Debrief.** The speed over the ground when letting go, walking back in deep
  water, the cable (about 3 times the depth plus 90 m in calm weather, 4 times
  plus 145 m in rough), the anchor within 185 m of the berth's centre, the
  anchor holding (dragged less than 15 m), and the time to heave up, from the
  last bring-up. The drill ends 10 minutes after she is brought up with the
  anchor holding, and not while someone is in the water. These are this
  exercise's guides.

## Berthing: tugs and the bow thruster

Choose **Berthing: Alongside** in the setup (or `&berth=drill` in a link) at
Istanbul, Dover or Gibraltar, the areas whose charts have a berth. She starts
1 400 m out from the berth's turning basin (at Dover and Gibraltar at the outer
end of its channel), heading in at dead slow, and the ECDIS has the way in as
her route. The briefing gives the berth and the side to the quay: lay her
there, on the fenders under 0.15 m/s across, parallel to the quay, and stopped
for a minute. A berth that does not take her (her draught or her length) says
so, and the run has no drill. One drill a run: berthing turns the others off.
Use Shift+Q or Shift+E to step out onto a bridge wing to watch the fenders, numbered bollards, tugs and lines, and press it again to return.

![Bridge layout in Haydarpaşa's turning basin: two tugs fast on the starboard side pushing at half, the bow thruster at 25% to port, and the berth with its dredged pocket on the ECDIS](docs/readme/berthing-tugs.webp)
*Coming onto the quay at Haydarpaşa: both tugs pushing at half, the bow thruster to port.*

![The berth in the 3D window at Haydarpaşa: the container ship off the quay with its fenders and numbered bollards, a tug pulling on a line from her bow and another from her quarter, each with its wash astern](docs/readme/berth-3d.webp)
*The same berth in the 3D window: the quay's fenders and bollards, two tugs on their lines and their wash.*

- **Tugs** (`js/tugs.js`). Ships of 150 m and over are given a forward and an
  after tug, ships from 100 m an after tug only, on the side away from the
  quay. Their bollard pull is from her displacement: 15 t for a coaster, 60 t
  for the container ship, 80 t for a loaded tanker. **Tugs** in the
  **Tools** menu (key I) opens the panel: for each tug **Make fast**, **Push** or **Pull** at
  half or full, **Stop** and **Let go**. A tug answers after a few seconds,
  takes two minutes to make her line fast, and builds her pull up slowly. Her
  pull fades as the ship gathers way. Each order goes into the record as the
  SMCP phrase ("Forward tug, make fast on the starboard bow.") with the tug's
  answer.
- **Bow thruster.** The panel's slider, or Z and C for a quarter to port or
  to starboard. It only works at low speed: at 4 kn it has almost no effect.
- **Debrief.** Her first landing (speed across and along the quay, angle to
  it), alongside on the side briefed, the time from the start (guide: 40
  minutes), whether every tug was fast before she landed (and how many orders
  were given) and how long the thruster ran. In a berth's dredged water the
  under-keel clearance guide is the port's, a tenth of her draught, not the
  exercise's 2 m.

### A trainee's tug (multiplayer)

In a multiplayer exercise a trainee can take a **Harbour tug** as her own ship
and work another trainee's ship (or the instructor's) on a line
(`js/net/towline.js`). Bring her towing hook within 80 m of the ship's bow or
stern fairlead, close enough but with the hulls clear of each other, at the
ship's speed (within 1.2 m/s), and press **Pass line** on the tugs panel (I).
The host makes the line fast with 6 m of slack and runs the line physics.
Once the line is taut it pulls both ships: 60 t at 6 m of stretch, damped. Each
station feels its own end four times a second. Snatch the line past 2.5 times
her bollard pull and it parts. Either master can **Let go**. Both panels
show the line, its fairlead and its tension, and each word on it goes into
both records.

![The tug's bridge: on the ECDIS the tug in the fairway with the instructor's container ship right astern of her, and the tugs panel's towline: on INSTRUCTOR's bow, 26 t, with Let go](docs/readme/towline.webp)
*On the line: the instructor's ship right astern of the tug, 26 t on the towline.*

## Targets

Two sensors, kept apart as on a real bridge:

- **AIS**: every ship carries a class A or class B transponder (or none, for
  small craft) and reports at the ITU-R M.1371 intervals for its speed and
  turning; the receiver keeps the latest report, dead-reckons it to the present
  and loses a target that falls silent. Reports come from the GNSS antenna, not
  the hull's centre, and a few are lost on the way. Targets inside 3 NM are
  activated (heading line, vector); farther ones sleep (a small triangle).
- **Radar tracking (TT)**: the radar plots each echo once a scan with range and
  bearing noise; an alpha-beta filter over the plots gives course and speed, a
  trend after one minute and a steady vector by three, with the lag after a
  target alters course that real trackers show (the steady clock restarts
  after a manoeuvre). Up to 40 tracks; a track missed for several scans is
  lost. On standby the radar plots nothing, so tracks are lost and nothing can
  be acquired; AIS goes on.
- A lost target stays at its last measured or reported position, without CPA
  or TCPA, until its loss is acknowledged.

An AIS target and the track of the same ship are shown once, as the AIS target
with the track's number. Symbols follow IEC 62288 and SN.1/Circ.243 on both
the radar and the ECDIS. The noise, loss and range figures are the exercise's
assumptions, labelled as such in `js/ais.js` and `js/arpa.js`.

The **open sea: Imazu cases** area is a generated 60 m deep sea with no land:
own ship heads north at 12 kn and meets one of H. Imazu's 22 standard encounter
cases (one to three ships that hold their course and speed), as tabulated by
Sawada, Sato & Majima (2021). Pick the case in the setup dialog.

`?area=ocean` opens an **open ocean passage** with no end: deep water at a
notional position (36°N 025°W), heading 090° with traffic from every quarter
spawned round her as she goes. It is a test bed for long passages and is not in
the setup dialog yet. A local chart frame is only true for a few tens of
kilometres, so here the frame moves with her (`js/rebase.js`): once she is 10 nm
from its origin a new origin is taken near her and every position the session
holds (ships and their routes, ARPA tracks, AIS targets, her track, the replay)
is carried into it exactly. Nothing moves on the Earth, and the ECDIS, the radar
trails and the plan follow. A move to another latitude scales east distances by
the new frame's truer one (about 0.2% for 10′ of latitude), so a debrief's
clearances can differ by a metre or two from a run without moves; the ships,
outcomes and grades do not. Multiplayer and fishing-fleet sessions keep a fixed
frame for now.

![Radar in open water on Imazu case 16: three ships converging with relative vectors](docs/readme/targets-imazu.webp)
*Imazu case 16 on the radar, relative vectors on.*

## Heavy weather

Pick **Gale** or **Storm** for the sea in New session, or change the sea from the instructor's
station. At 35 and 48 kn the fully developed Pierson–Moskowitz sea gives significant heights of
7.3 and 13.7 m. On the open sea (the Open ocean passage or the Mediterranean Sea), choose
**Heavy weather → Drill**, or open `?area=ocean&heavyweather=drill`: the loaded container ship
at full ahead in a storm, the sea set so she meets a crest once each roll. The rolls build.
Watch the inclinometer, try a course and speed on the plot, check the sea room and the traffic,
then give the orders: the plot does not steer her. Hold her outside the shading for 45 s. The
debrief shows the first order and when it was given, the time in each zone, the greatest roll
and pitch, the seas shipped, the slams and the screw racing.

![The ship rolling in a storm, her present and trial courses on the heavy weather plot](docs/readme/heavy-weather.webp)

**ROLL** on the console (her angle of roll, with her natural roll period and the encounter
period under it) opens the plot on any passage. North is up, distance from the centre is speed
through the water in knots, and the arrow shows the wave train nearest the peak of the spectrum.
The shading follows [IMO MSC.1/Circ.1228](https://wwwcdn.imo.org/localresources/en/OurWork/Safety/Documents/Stability/MSC.1-CIRC.1228.pdf),
annex 1.6 and 4.2, figures 1–3:

- the encounter period TE = 3 TW² / (3 TW + V cos α), α = 0° in a head sea;
- **1:1 roll**: TE near her natural roll period TR (synchronous rolling, and parametric rolling at 1:1);
- **Half period**: TE near half TR (parametric rolling, head or following seas);
- **Surf-riding**: 135° < α < 225° and V > 1.8 √L / cos(180° − α) knots;
- **High waves** (successive high-wave attack): TE 1.8–3.0 TW in a following or quartering sea,
  when the mean wave length is over 0.8 L, the significant height over 0.04 L and she shows signs
  of dangerous behaviour.

The circular says "close"; the ±10% roll bands and the 45 s are the exercise's. Other wave
trains can still set her rolling outside the shading.

A crest amidships reduces her GM and can build a parametric roll. A following crest can carry
her along and throw her stern round. In head seas she loses way, ships green water over the
bow, the forefoot can slam as it comes down, and the governor cuts back when the screw lifts
clear. The added resistance is Kreitner's head-sea estimate, R = 0.64 g Hs² CB ρ B² / L
([DeKeyser, Morobé and Mittendorf 2022, equation 15](https://arxiv.org/abs/2212.13061)). The
motions and loads are training estimates, not a ship's stability guidance.

## Loading, squat and under-keel clearance

Pick the loading condition in setup (loaded, part loaded or ballast; or
`?loading=ballast`). It sets the draughts fore and aft and the trim, and the
area's water sets the density: the Istanbul Strait carries brackish Black Sea
water (1.014 t/m³) and the Çanakkale Strait Marmara surface water (1.018 t/m³),
so she sinks by the dock water allowance. Hydrostatics come
from form coefficients (Morrish's KB, a waterplane fit for BM), with KG and the
free-surface correction assumed per ship type.

Under way the keel sees:

- **Squat** after Barrass (2009): blockage against the width of influence (or
  the channel), maximum by the bow for full hulls and by the stern for fine
  ones. The ICORELS bow squat (PIANC 2014) is drawn beside it for comparison.
- **Heel** in the turn (outward) and from a beam wind, and the bilge sinking
  ½ B sin φ.
- **Wave allowance**: half the significant height of the sea state, less for
  long ships.

![Ship's condition dialog for the loaded container ship in the Istanbul Strait: draughts, stability, squat and net UKC, and the Barrass and ICORELS squat curves](docs/readme/loading-condition.webp)
*Ship's condition: hydrostatics, under-keel clearance and the squat curves.*

Touching bottom names the point (bow, stern or bilge) and what took the water.
Hull coefficients, KG and the allowances are this exercise's assumptions, not
a loading computer or stability booklet.

### Bank effect

With a bank or a shoal (shallower than 1.2 times her draught, or 60 % of the depth
under her) within two beams of one side, the stern is drawn towards it and the bow
sheers away, with the square of the speed through the water. Held over
0.025°/s for 4 s it goes in the record as a note; in training mode the coach says
how to hold her (a little helm towards the bank, the middle of the channel, less
speed). The debrief shows how often she felt it and the strongest.

### Shallow water

The MMG hull reads the depth under her midships against her mean draught (h/T). From h/T 4 down
to 1.2 it corrects the hull for the shoal: the hull derivatives and the added masses after Ankudinov
et al. (1990), the resistance after Furukawa et al. (2016), and the yaw term N'vvr from KVLCC2 captive
tests (Nguyen, Nguyen & Yoon 2020). Deeper than h/T 4, nothing changes.

| Loaded: tactical diameter, first 10°/10° overshoot | deep | h/T 3 | h/T 1.5 | h/T 1.2 |
|---|---|---|---|---|
| Tanker | 3.21 L, 6.9° | 3.52 L, 6.8° | 4.18 L, 4.2° | 7.70 L, 1.4° |
| Container ship | 3.00 L, 4.3° | 3.24 L, 4.2° | 3.72 L, 3.4° | 5.43 L, 1.8° |

Against FHR's free-running KVLCC2 tests at h/T 1.2 (Eloot et al. 2015), the +10°/−2.5° manoeuvre
falls within two standard deviations on four of its five measures. On the harder −20°/+5° she
answers too slowly and is too course-stable, as the paper's own simulations were. Take it as a
training trend, not validated manoeuvring data. The conning display shows h/T and its PIANC class
beside the UKC: deep (over 3), medium deep (1.5 to 3), shallow (1.2 to 1.5) and very shallow
(under 1.2).

## Compass error by the sun

Choose **Compass error: On** in the setup (or `&compass=sun` in a link;
solo only). Her gyro has a steady error, a few tenths to 3°, HIGH or LOW,
that the autopilot and every repeater carry. The run starts on a clear day
with the sun 12–24° up, morning or afternoon, for the exercise's date and
her position.

- **Sun's bearing.** The bearing on the gyro repeater's azimuth circle, to
  0.1°, with the UTC and the sun's true azimuth and altitude (as from the
  almanac or the ECDIS). The 3D sun stands where it is: its azimuth and
  height from the date, the time and her position.
- **The book.** The error is the gyro bearing less the true: HIGH when the
  gyro reads more. Enter it in the compass error book.
- **Gyro correction.** Set it: her heading, the autopilot's and every
  repeater's come right, and on the autopilot she comes round by the error.

The debrief grades the error found (within 0.3°, HIGH or LOW right), the
check within 15 minutes, and the gyro left within 0.2° of true. The sun is
NOAA's low-precision solar position, well under 0.01° in azimuth;
refraction lifts the sun but does not move its azimuth.

## Celestial navigation

Choose **Celestial navigation: Sun** or **Stars** in the setup (or `&celestial=sun` / `&celestial=stars`
in a link; solo, on the Mediterranean's open sea or the open ocean, where the horizon is clear all round). The GNSS is lost
and her DR is 3–8 miles out, as after a day on it: the ECDIS runs on dead reckoning. Find her by the sky.

![The sextant's telescope at evening twilight: the star brought down to the horizon in the silvered half](docs/readme/celestial-stars.webp)

- **The sextant.** Take it off the chart table with a click, or press **Sextant**: it comes up to the eye
  beside its telescope. Drag the index arm along the arc for the degrees, turn the micrometer drum with the
  mouse wheel or a drag for the minutes (0.2′ a step, Shift 1′), and drag in the telescope to rock it: the
  star swings along an arc and is on the vertical at its lowest. The dashed line is the star's light, by the
  index mirror and the horizon glass to the telescope. The panel's buttons do the same from the keyboard.
- **Index error.** Raise the **Sextant** on the horizon and bring the reflected horizon into line with the
  horizon itself on the arc and the micrometer drum. The reading is the index error, ON or OFF the arc.
- **Sights.** Pick a body: the list gives its altitude and azimuth from the DR, brightest first. The
  telescope turns to its bearing with the arc set near its altitude; bring the image (the sun's lower or
  upper limb, or the star) down to the horizon and **Mark**. The chronometer gives the UTC.
- **Sun.** The run starts two and a half to three and a half hours before noon: a morning sight, then
  the sun on the meridian. **Noon latitude** takes the highest sight. **Fix** runs the morning line up to
  noon by her DR.
- **Stars.** The run starts with the sun 4° under the horizon; the stars come out as it goes down, and
  the horizon is lost by the end of nautical twilight. Take three or more, spread round the sky.
- **Fix** works each sight from the DR by the intercept method (Hs to Ho with the index error, the dip
  for her height of eye, refraction, the semi-diameter and parallax) and cuts the position lines.
  **Plot on the ECDIS** draws the lines and the fix, and dead reckoning goes on from it.

The sky is the almanac's for the run's date and UTC at her position: the sun, the moon, the planets
and 58 navigational stars, ported from the compass error calculator in
[SHIP-STUFF](https://github.com/MrHakan/SHIP-STUFF). Without the 3D window the horizon glass is
told in words. A sextant (made with Meshy AI) lies on the chart table. The debrief grades the index
error (within 0.3′), the sights and the fix (within 2 miles of her).

![Three star sights worked and the fix plotted on the ECDIS, dead reckoning from it](docs/readme/celestial-fix.webp)

![The sextant on the chart table](docs/readme/celestial-chart-table.webp)

## Amplitude, Polaris, the moon and the planets, an unknown star

The rest of the sky work an officer does, on the same almanac.

- **Compass error by amplitude** (**Compass error: Amplitude**, `&compass=amplitude`; solo, on the open
  sea or the open ocean). The run starts six minutes before the sun's centre reaches the celestial horizon,
  at sunrise or sunset. Its centre is there when its lower limb stands about two thirds of a diameter above
  the visible horizon (Bowditch, *The American Practical Navigator*, vol. 1 §2017); the panel tells how far
  up the lower limb is. Take the **Sun's bearing** then: the gyro repeater's azimuth circle and the standard
  compass both read it, and the line works its true bearing from the amplitude, sin A = sin dec / cos lat.
- **Compass error by Polaris** (**Compass error: Polaris**, `&compass=polaris`; north of 5° N). At night,
  the Pole Star's bearing by the gyro and by the standard compass against its true azimuth from the almanac.
- In both, enter the gyro error (HIGH or LOW) and the standard compass error (E or W) in the book. The
  variation is given; the deviation is what is left, and it is read off the standard compass's deviation
  card on her head by that compass (the card in the owner's compass observation app,
  [SHIP-STUFF](https://github.com/MrHakan/SHIP-STUFF)). The debrief grades the gyro error (within 0.3°), the
  standard compass error (within 0.5°, E or W right) and, by amplitude, the sun's centre within 0.25° of the
  celestial horizon when the bearing was taken.
- **The moon and the planets** come into the celestial navigation drill's pick list when they are up: the
  moon by day with the sun (clear of its glare) and at twilight, Venus, Mars, Jupiter and Saturn at twilight.
  The moon is taken by its lower or upper limb; its horizontal parallax comes from its distance on the day,
  its semi-diameter from that, grown as it climbs (its augmentation). A planet's parallax is small and kept.
  In the 3D sky the moon stands where it is, lit on the sun's side.
- **Latitude by Polaris.** At star time take Polaris and press **Polaris latitude**: its altitude worked with
  the star's place from the almanac (what the Nautical Almanac's Polaris tables do with a0, a1 and a2).
- **An unknown star.** One bright star is listed as **Unknown star**. Take its altitude with the sextant;
  its azimuth is read on the azimuth circle as you mark it. **Identify star** works the triangle backwards,
  as a star finder does: its declination and LHA from the altitude, azimuth and latitude, its SHA from LHA
  Aries, and the catalogue's nearest star names it. Only then does its sight go into the fix.

![The sun's lower limb two thirds of a diameter up at sunrise, its amplitude worked in the compass error panel](docs/readme/amplitude.webp)

The amplitude agrees with the A, B, C azimuth of the SHIP-STUFF calculator to 0.01° at sunrise and
sunset, and with Bowditch's worked examples (1995 edition, §1701, §1702 and §1704); the node tests hold them.

## Tropical cyclone

Choose **Open ocean** by the area map, then **Tropical cyclone: North Atlantic** or **South Pacific** in the
setup (or `?area=ocean&cyclone=atlantic` / `&cyclone=pacific` in a link; solo, on the open ocean only, not
with another drill's panel). She lies stopped at 18°N 51°W, east of the Caribbean, or at 18°S 157°E in the
Coral Sea, about a day's run ahead of a 950 hPa storm moving west at 12 knots that recurves towards the pole.
The seed puts her in the dangerous semicircle, the navigable one or in the path. There is no traffic.

![The storm watch panel: the glass against normal for the hour, the barograph, the wind's shift, the swell and the regional warning centre's warning](docs/readme/cyclone.webp)

- **The signs.** The **Tropical cyclone** panel gives the glass and a twelve-hour barograph against the
  normal for the hour (the tropics' twice-daily pressure tide), and says so when the glass is 3 hPa below
  normal (suspect a storm) and 5 hPa below (consider avoiding action). The true wind and its shift in the
  last three hours, a long low swell from where the storm was, and the sky: cirrus, altostratus, broken
  cumulus, then scud in driving rain.
- **The warnings.** Every six hours the regional warning centre's warning comes in on Inmarsat-C SafetyNET
  (a copy at the NAVTEX receiver): the centre and its pressure, the movement, the strongest wind, the radii
  of 64, 50 and 34 kt winds by quadrant, and the forecast positions at 24, 48 and 72 hours.
- **At relief.** From the wind's shift while she lay stopped, name the semicircle (in the north a veering
  wind puts her in the dangerous semicircle, backing in the navigable one, steady in the path; the other
  way round in the south) and give the bearing of the centre: facing the wind, about 110° to the right in
  the north, to the left in the south. **Log** it.
- **The plot.** **Plot on ECDIS** draws the warning's track and its danger area by the mariner's 1-2-3 rule:
  the largest 34 kt radius at each forecast position, plus 100, 200 and 300 miles at 24, 48 and 72 hours,
  the circles joined by their tangents. A new warning asks for a new plot.
- **The action.** In the dangerous semicircle, all available speed with the wind 10–45° on the starboard
  bow (port bow in the south), turning as it veers (backs); in the path or the navigable semicircle, the
  wind well on the starboard (port) quarter. Keep out of the 34 kt winds.

The storm's wind and pressure are Holland's (1980) profile in gradient balance, turned 20° in towards the
centre and with the storm's own speed added on its right (left) side; its wind, sea and rain are the run's,
so the radar's sea and rain clutter, her motion and the 3D sea follow them, with the swell in the 3D sea.
Time warp goes to ×72: the 30 hours of the watch take 25 minutes. The debrief gives the closest approach to
the centre, the strongest wind and sea met, the time inside the 34 kt winds, the semicircle and the centre's
bearing at relief (within 10°), the plot, and the avoiding course held ten minutes at full ahead before the
34 kt winds reached her.

Sources: The Mariner's Handbook (NP 100, 8th edition), chapter 5, the precursory signs and avoiding tropical
storms; the National Hurricane Center's Marine Safety page (the 34 kt rule and the 1-2-3 rule); its
forecast errors are the 1980s', now over 60% smaller, so the rule over-warns (Mariners Weather Log, August
2016); G. J. Holland (1980), *An Analytic Model of the Wind and Pressure Profiles in Hurricanes*; the
StormR package's model notes for the inflow angle and Chen's (1994) forward-speed taper. The storms,
their tracks and their warnings are the exercise's, not observations or forecasts.

## Coastal navigation

Choose **Coastal navigation: Fix her** in the setup (or `&coastal=drill` in a link; solo, in Istanbul,
Çanakkale, Gibraltar or Singapore, where charted lights and landmarks are in sight from the start). The
GNSS is lost and her DR is two to five cables out: the ECDIS runs on dead reckoning. Fix her by the
charted marks round her, at least every 6 minutes.

![A running fix and a fix by three bearings and a radar bearing and range, plotted on the ECDIS](docs/readme/coastal-fix.webp)

- **Bearings.** **T** takes the bearing of the 3D window's centre; **EBL** takes the radar's EBL (°T).
  Without the 3D window, pick an object in sight by name and take its **Bearing**.
- **Ranges.** **VRM** takes the radar's VRM; **EBL + VRM** takes both on one echo, a fix from one
  object. A click on the radar sets the EBL and VRM on the point.
- **Name what you took.** Each bearing or range waits to be named from the charted objects near it (from
  the DR). A wrong one gives a wrong line, as at sea. By day the lighthouses, towers and landmarks are seen;
  at night only the lights, each within its charted range and the visibility.
- **Fix.** Tick the lines for the fix. **Fix** runs any line taken earlier up to the last one's time by her
  DR (a running fix, R FIX) and crosses them. It gives the angle of cut, the cocked hat of three or more
  lines, and the special cases of two bearings of one object: the angle on the bow doubled (the run
  between is her distance off at the second bearing) and bow and beam (the run is her distance off
  abeam). **Plot on the ECDIS** draws the lines (a range as an arc, a line run up dashed) and the fix,
  and dead reckoning goes on from it.

How far each fix was from her is not shown until the debrief. The debrief checks fixes at least every
6 minutes, an angle of cut between 30° and 150°, a cocked hat under 0.2 miles, each fix within a quarter
of a mile of her, each object named right, and a running fix done. The running fix takes no account of the
current, as at sea. Sources: US Army FM 55-501, *Marine Crewman's Handbook*, Chapter 6 (Piloting):
lines of position and fixes, the 30° rule and three lines spread 60° (6-164 to 6-170), the running fix and
its 30-minute limit (6-171 to 6-177), bow and beam bearings and doubling the angle on the bow (6-190,
6-191). The 6-minute interval, the hat and the fix's error are the exercise's own guides.

## Identify the vessels you see

Choose **Identify: On** in the setup (or `&identify=on` in a link; solo, with the traffic, by day, at
night or in fog; not with another drill's panel). A few vessels of the statuses an examiner asks about
join the traffic round her, made as the traffic makes its own: a trawler and a vessel fishing, a vessel
not under command, one restricted in her ability to manoeuvre, a tug towing, a pilot vessel on duty, a
ship at anchor, one constrained by her draught, a yacht under sail and power-driven vessels over and
under 50 m. The small craft are nearer, for their short-range lights.

![At night through the binoculars: a pilot vessel's white over red, the Identify panel asking what she is and which side of her is seen](docs/readme/identify-night.webp)

- **By sight.** Raise the **Binoculars** (B) and bring a vessel to the middle of the field. When she is
  in sight (her lights in their arcs and Rule 22 ranges at night, her hull and shapes within 4 miles by
  day, inside the visibility) the field shows **IDENTIFY**: press **.** or **Identify** in the panel.
  Say what she is and, when her lights or hull show it, which side of her you see: head-on, her
  starboard side, her port side or her stern. At night she reads the lights, by day the shapes.
- **By ear.** In restricted visibility the fog signals heard (Rule 35) are listed with where they came
  from: say what each one means, without the binoculars.
- **The answer** is checked against what she is and what she shows from where you are: from right astern
  a power-driven vessel, a sailing vessel and a tow all show one white light, and any of them is right.
  The panel says right or wrong and why, with the rule from the rules data ("Red over white all-round,
  in a vertical line; …: a vessel engaged in fishing, other than trawling, Rule 26(c)"). Each vessel is
  answered once and listed.

Without the 3D window, pick a vessel in sight from the panel's list (or on the radar or the ECDIS) and
read her lights or shapes in words. The debrief counts, by lights or shapes and by sound, the vessels
identified right, wrong and in sight but not tried (guide: three or more, 75% right).

## Manoeuvring and warning signals

Vessels in sight of one another talk on the whistle (Rule 34), and the traffic does so in every run, by day and
at night, in clear weather as in fog:

- **Altering course or going astern (Rule 34(a)).** A power-driven vessel that alters for another vessel
  (giving way, or keeping clear) sounds one short blast for starboard, two for port, and three when she
  goes astern to take her way off; following her route round the fairway is not a manoeuvre. She sounds to
  you when you are in sight within a mile. A ship of 50 m or more also flashes her **manoeuvring light**
  with the blasts (Rule 34(b)): an all-round white light, 2 m above her forward masthead light (Annex I
  section 12), flashes of a second a second apart, the signal again 10 s after it ends while she turns.
- **In a narrow channel (Rule 34(c), Rule 9(e)).** In the Istanbul and Çanakkale straits a faster ship
  coming up astern asks before she overtakes: two prolonged and one short blast (on your starboard side) or
  two short (on your port side). Answer with prolonged, short, prolonged, short to agree, or the doubt
  signal.
- **Doubt (Rule 34(d)).** A vessel that should give way to you and has done nothing at a close quarters
  approach is told so with at least five short and rapid blasts; the traffic does the same to you.
- **Bends (Rule 34(e), Rule 9(f)).** Nearing a bend of the strait where the land hides what is coming, a
  vessel sounds one prolonged blast. The bends are the strait's from the chart: where its middle line turns
  45° or more within 1.2 km and the land stands across the straight line 2 km either side: four in the
  Bosphorus, the hard turn off Kandilli among them. The Çanakkale Strait has none by this measure.

Each signal heard goes in the log with its pattern, where it came from and what it means, and on the sound
reception indicator as the fog signals do. Her own: the whistle's **SIGNAL…** list on the bridge sounds a
whole signal, and **M.LT** (a ship of 50 m or more) flashes her manoeuvring light with her short blasts and
the doubt signal. **G** and Shift+G still sound one prolonged or one short blast.

The debrief checks her own signals where the run had the case: one, two or three short blasts when she
altered 15° or more from her heading along the strait (or from a steady heading at sea), or went astern,
with a vessel in sight within 2 miles; the answer to an overtaking request, within a minute; the doubt
signal when a vessel that should give way, or meets her, had not acted within a mile and was to pass under
0.15 miles; and a prolonged blast nearing each bend.

**The drill.** Choose **Signals: Drill** in the setup (or `&signals=drill`; Istanbul or Çanakkale, solo,
not with another drill's panel). On her passage up the strait a container ship comes up astern and asks to
overtake, a bulk carrier sounds beyond the next bend (in the Bosphorus), a ferry crosses from her port bow and gives way, and
a tanker meets her in her own lane and does not keep to her side. The **Signals** panel lists each signal
heard (its blasts, the vessel, where she is) and asks what she signalled and what she means; the log keeps
the meaning back until you answer. It says nothing of the signals she must give herself: those are in the
debrief, with the signals heard and understood (guide: 75% right).

![At night in the Bosphorus: the Signals panel asking about two prolonged and two short blasts from astern, the whistle's signal list on the bridge](docs/readme/signals.webp)

Sources: COLREG 1972 as amended, Rules 9, 32, 34 and Annex I section 12 (the manoeuvring light). The
ranges, angles and times the exercise looks at are its own guide, not COLREG, SOLAS or IMO numbers.

## Parallel indexing

A fixed echo runs across the PPI parallel to her ground track. An index line drawn at the planning stage
runs parallel to the leg at the **cross-index range** (CIR), the reference's distance off the planned track
abeam. While the echo runs along its line she is on her track; inside or outside it, she is set off by that
much. A wheel-over mark on the line, where the echo stands when she is at the wheel-over position, says
when to put the wheel over. This works with or without the GNSS.

![The radar on PLAN in the Istanbul Strait: the first leg's index line through the coast at Ahırkapı and the next leg's, the wheel-over marks across them, and the master asking for the cross-index deviation](docs/readme/parallel-index.webp)

- **In the plan.** On the strait passages (Istanbul, Çanakkale, Gibraltar, Dover, Singapore) the ECDIS's
  **AUTO** Mariner's objects draw a line for each leg. The reference is the nearest good one abeam: a
  charted light, a fixed beacon or a racon, never a buoy. It must lie 0.2 to 3 NM off the track, and one
  near the wheel-over is preferred. Each line is listed as `PI1 Ahırkapı Feneri 002° CIR 0.53 NM P` and
  drawn on the chart: the line, a ring on the reference, its CIR across to the track and **WO** across
  the line. **PI** under Mariner's objects adds a line by hand. The lines follow the route when it is
  edited.
- **On the radar.** **PI**, then **PLAN**, puts the plan's lines for the present leg on the radar's index
  lines, then the next leg's, each with its wheel-over mark as a bar across it. At each wheel-over
  position they step on to the next leg. The references paint as point echoes. **PLAN** off leaves the
  lines to set by hand, as before.
- **The drill.** Choose **Parallel indexing: Drill** in the setup (or `&pindex=drill` in a link; solo, in
  the Istanbul, Çanakkale or Singapore Strait; not with another drill's panel). The GNSS is lost from the
  start and the ECDIS is on dead reckoning. Put the lines up before each leg begins and keep each echo on
  its line. Put the wheel over as the echo reaches its mark. Every five minutes or so the master asks for
  the cross-index deviation: say it in the panel, how far and to which side (0.05 NM either way is right).
  The debrief has rows for:
  - her largest cross-track error by the index, against each leg's limit;
  - the time she was more than 0.05 NM off the line (guide: under 10% of the time on the legs);
  - each wheel-over within 0.1 NM of the planned position;
  - each leg's lines on the radar before it began;
  - the deviations said.

The numbers are this simulator's guides (`PINDEX_GUIDE` in `js/pindex.js`), not IMO values. Position
fixing by bearings and ranges is not part of this drill. Sources: the UK MCA's MGN 379 (M+F) Amendment 1,
§3.8 and §3.8.1 (index lines pre-set and called up leg by leg; the cross-index range); The Nautical
Institute, *The Navigator*, June 2021, "Parallel Indexing and Lines of Position" (the wheel-over mark);
IMO A.893(21), annex section 3 (course alteration points and the method of position fixing in the plan).

## Sea trials

Choose **Sea trials: On** in the setup (or `&trials=on` in a link; solo
only), for any own ship and either hull model. She starts in the open ocean,
in deep, calm water with no wind or traffic, already at full ahead: her test
speed. Pick a trial on the Sea trials panel and run it as MSC/Circ.1053 says:

- **Approach.** Full ahead, steady on a heading with the least helm, for at
  least two minutes. The panel counts it; any trial started sooner is
  reported "not steady on the approach".
- **Turning circle**, to port or starboard. Hard over, the engine left
  alone, until she has turned 360°: the advance and the transfer at 90°,
  the tactical diameter at 180°, and the times.
- **Zig-zag 10°/10° and 20°/20°.** The rudder to starboard; as her heading
  comes the angle off the base course, the panel calls "Execute now" and
  you shift the rudder to the other side, until the second overshoot. It
  measures the first and second overshoots and how far she runs until her
  heading has changed by the angle (the initial turning ability).
- **Crash stop.** Full astern from full ahead, the helm amidships, until she
  is stopped in the water: the track reach, the head reach and the time.

You give every order on the real helm and telegraph. An order more than 5
seconds late or wrong (the side, the angle, the engine) is reported and
the trial is not passed. The panel draws her track (a zig-zag as heading
against time) and sets the figures against MSC.137(76) 5.3 and her
wheelhouse poster: advance 4.5 L, tactical diameter 5 L, 2.5 L run by 10°
of heading change on 10° of rudder, the 10°/10° overshoots by L/V (10° to
20°, then 25° to 40°), the 20°/20° first overshoot 25°, and track reach 15
L (the Administration may allow up to 20 L for large displacement). The
standards apply from 100 m; for smaller craft the figures are for
reference. The debrief lists each trial run. The meters are the ones the
tests' sea trials use.

## Taking over the watch

Choose **Watch handover: On** in the setup (or `&handover=on` in a link;
solo only). The run starts at sea with the second officer handing over the
watch: her position, the course on the autopilot and the engine order, the
traffic, the weather, the gyro error and the master's night orders.

- **Checks.** Tick each handover check as you make it: the master's orders;
  position, course, speed and draught; steering and the engine; traffic by
  eye and on the radar; the navigational equipment and its errors; weather,
  visibility, tides and currents; and by night, eyes adjusted to the dark
  (STCW Code A-VIII/2, part 3-1, abridged).
- **Query.** One run in four everything he says agrees with the bridge.
  Otherwise one thing does not: the course on the autopilot (5–8° off), the
  engine order (one step off) or the steering mode (hand, not the
  autopilot). Pick it and **Query**; he answers in the panel.
- **Take over the watch** when satisfied, not while she is altering course
  (turning over 10°/min): STCW defers the relief until the action is
  completed. **Fold** puts the panel away to see the radar under it.
- Then put right what was wrong within 3 minutes.

The debrief grades the checks made before the takeover, the query, taking
over within 5 minutes, not taking over in a manoeuvre, and the correction.
The times and the rate of turn are this exercise's.

## Steering gear test

SOLAS V/26 asks for the steering gear to be checked and tested within 12 hours
before departure. Choose **Steering gear test: On** in the setup (or
`&steer=test` in a link; solo only): she lies stopped, and the conning panel
gets the steering gear's controls under the helm.

- **Pumps.** **P1** and **P2** start and stop the two steering pumps. With one
  the rudder moves at half its rate; with none it stays where it is.
- **The runs.** With pump 1 alone, pump 2 alone and both, put the rudder hard
  over and across to 30° the other side. Each run is timed from the moment the
  rudder leaves 35°. SOLAS II-1/29.3.2 gives the main steering gear 28 s from
  35° on one side to 30° on the other.
- **Controls.** Move the rudder 10° each way in **NFU**, and let the autopilot
  move it.
- **SG ROOM** calls the steering gear room. It answers with the rudder by its
  local indicator and the pumps running.
- **Report.** Once the three runs are timed, report the result to the master:
  **Ready for sea**, **Pump 1 slow** or **Pump 2 slow**. One run in two has a
  pump at 60 % of its rate, and only the timings show which.

The debrief grades the runs, the controls, the call and whether the report
matches the gear. The slow pump's figure is this exercise's.

## Fire and flooding

Choose **Emergency** in solo setup. Call the master, sound the general alarm
(seven short blasts and one long on the whistle and bells), muster and check
the count. **Silence** quiets the bridge alarms, not the general alarm.

- **Fire** (`&emergency=fire`). The galley circuit has a fault. The engine room
  detector is in alarm. Call the patrol. Stop the fans, shut the dampers and
  fire doors, start the emergency fire pump and cut the oil. She loses her
  engine. No fixed CO₂ until the space is clear and sealed, all hands accounted
  for and the master gives the order. Keep her sealed afterwards.
- **Flooding** (`&emergency=flooding`). Contact forward to starboard. Shut the
  watertight doors and sound both wing spaces. Water already through stays
  there. Watch the list, trim, GM and net UKC. Have the hole patched before
  shifting ballast to port. There may not be enough to bring her upright.

Use **VHF DSC** at the GMDSS station (6). In this exercise, make an all-ships
urgency call for flooding held in check. An oil fire beyond control or water
still spreading aft after a minute calls for immediate help: send distress
with the nature selected, then MAYDAY on 16. The debrief checks the order
and times against the exercise guide, not statutory time limits.

The signal follows LSA Code 7.2.1.1. The CO₂ precautions draw on MCA guidance
for fishing and small vessels (MGN 354 (M+F), 2.4–2.6). Flow through the hole
follows ITTC 7.5-02-07-04.4, eq. (5). Each sounding gives added weight and a
free surface (Derrett and Barrass, *Ship Stability for Masters and Mates*,
6th ed., chapters 2, 12, 14, 16 and 21).
These are small-angle estimates for the drill, not a damage stability booklet.

![Engine room alarm, patrol report and muster on the bridge](docs/readme/emergency-fire.webp)

## Emergency steering drill

SOLAS V/26.4 asks for an emergency steering drill at least once every three
months: direct control within the steering gear compartment, the communications
procedure with the bridge and, where fitted, the alternative power supply.
V/26.6 asks for its date and details to be recorded. Choose **Emergency
steering: On** in the setup (or `&emsteer=drill` in a link; solo only). Some
minutes into the run the bridge loses its steering: HAND, AUTO and NFU no longer
move the rudder, which stays where it was. The **Emergency steering** panel
shows the steering gear room: its rudder angle indicator, the gyro repeater
aft, the two power units and the change-over switch.

- **First.** **Note time**, **Announce** (the master and the engine room), and
  try the **Other system** and NFU.
- **Send aft.** A man is on station a minute or two later, changes over to local
  control and reports ready by telephone.
- **Orders.** Pick a helm order (**Starboard ten**, **Midships**, **Steer**
  a course…) and **Order**. He repeats it back a few seconds later, the rudder
  goes to it at the pumps' rate, and he reports the rudder when it is there. A
  course he steers by the gyro repeater. Now and then the line loses an order
  (nothing comes back) or he asks for it again: give it again. He also runs
  No. 2 power unit on the emergency supply when told.
- **Back.** The engine room finds the fault after a while, or once she has been
  steered from aft for some minutes. Order the change-over to bridge control,
  try HAND and AUTO, then **Log the drill**.

Keep her clear of the traffic all the while. The debrief grades the time noted
and announced, the other system tried before sending aft, the man sent within
3 min, the orders repeated back (any not given again within 20 s), the power
supply tried, and bridge control, HAND, AUTO and the log; her track and the
closest ship are for information. The times are this exercise's.

## Echo sounder

**Sounder** in the **Tools** menu (key U), or a click on the conning panel's
**DEPTH**, opens the echo sounder: the depth under one of two hull
transducers, forward (0.15 L abaft the stem) and aft (0.2 L forward of the
stern), as the set has been set up.

<p><img src="docs/readme/echo-sounder.webp" width="300" alt="The echo sounder drawer: 21.0 m below the keel from the forward transducer, its settings (draught 9.91 m, keel 0.50 m, auto range 50 m, gain 60 %, 200 kHz) and the echogram's bottom trace"></p>

- **Reference.** Depth below the transducer (DBT), below the keel (DBK: less
  the keel offset entered) or below the surface (DBS: plus the draught
  entered). The set knows neither figure by itself: a wrong entry reads wrong.
- **Range and gain.** Scales of 10 to 500 m, or AUTO; a bottom below a manual
  scale is off it. Too little gain loses a soft bottom, or a deep one at
  200 kHz (50 kHz reaches further); past 80% the water fills with clutter, and
  over a firm bottom a second echo shows at twice the depth.
- **Aeration.** Going astern throws the wash under the aft transducer; a
  ballasted bow in a rough sea brings air under the forward one. Either blanks
  the bottom under it.
- **Alarm.** A shallow-depth alarm at a depth in the reference shown, clear
  again 0.3 m above it; **ACK** on the panel acknowledges it.
- **Echogram.** 15 or 30 minutes of soundings, newest on the right, with the
  depth lines in the unit shown, five-minute marks and the alarm depth dashed;
  day, dusk and night dimming.
- **Setup drill.** Choose **Echo sounder: On** in the setup (or
  `&sounder=drill` in a link): the set starts as the last watch left it in
  ballast (feet, DBS on a shallow draught, the alarm off, little gain, a short
  scale). Set it up from the briefing's figures within 10 minutes: metres, DBK
  with the keel offset, the draught at the transducer in use, a range and gain
  that hold the bottom, and the alarm at 2 m below the keel. The debrief grades
  the time, and whether it was still set up at the end.

MSC.74(69) Annex 4 asks for 2 to 200 m under the transducer, a 20 m and a
200 m scale, at least 15 minutes of soundings on the display and a depth
alarm. The rest are this exercise's figures, not a type-approved set.

## GMDSS station: Inmarsat-C, NAVTEX and VHF DSC

Key `6` (or **GMDSS** in the bar) opens the GMDSS station. It holds a generic
Inmarsat-C terminal, a NAVTEX receiver and a VHF DSC set. The terminal has the usual F-key
pages (at the station F1 to F6 are its menu wherever the focus is):

- **F1 Log-in:** pick the ocean region and the LES. Each region's satellite is listed
  with its elevation from her position.
- **F2 Compose:** write a message to the address book.
- **F3 Position report:** a report built from the GNSS fix.
- **F4 EGC SafetyNET inbox:** a distress relay sounds an alarm until it is read.
- **F5 Log:** each message moves through sending, at LES and delivered.
- **F6 PV test:** the performance verification test.

The distress button only works with its cover lifted and has to be held for 3 s.
The alert goes whether the terminal is logged in or not, as long as the
satellite is in view. After a false alert the debrief checks that it was
cancelled the IMO A.814(19) way: a distress-priority message to the RCC through
the same LES. **Compose** has the wording ready. With a person in the water, or
after a collision or a grounding, the alert is not graded as a false one.

The regions are Inmarsat C's since the I-3 to I-4 migration, shown as a
terminal does: AOR-W (AMER, Inmarsat-4 F3 at 98°W), AOR-E (Inmarsat-3 F5 at
54°W), POR (APAC, Inmarsat-4 F1 at 143.5°E) and IOR (EMEA, Alphasat at 25°E).
From the Turkish straits only EMEA is in view; near the Imazu cases' fictional waters
(by the Azores), AOR-E stands highest. The EGC traffic matches the area: NAVAREA III and
METAREA III with MRCC Ankara in Marmara, NAVAREA II and METAREA II with MRCC
Delgada in the Atlantic. Log-in, delivery and test times are this simulator's,
not Inmarsat's.

**Inmarsat-C watch** in New session (solo) starts the terminal still logged in
to the last passage's region, which is out of view here. The drill is to log in
to a region in view within 10 minutes, send the company a position report, pass
the PV test and read every EGC message. The distress relay's alarm should be
answered within a minute.

![The GMDSS station: on the left the Inmarsat-C terminal's EGC inbox with one SafetyNET message, on the right the NAVTEX receiver's printout of a navigational warning about a drifting container in the Istanbul Strait, framed ZCZC DA31 … NNNN](docs/readme/gmdss-navtex.webp)
*The GMDSS station: the Inmarsat-C EGC inbox and the NAVTEX printout of the run's warning.*

### NAVTEX

The receiver listens on 518 kHz. **F1 Messages** lists what it printed, each
message framed `ZCZC B1B2B3B4 … NNNN`: B1 is the station, B2 the subject and
B3B4 the serial. **F2 Setup** picks the stations and subjects to accept. A
(navigational warnings), B (meteorological warnings), D (search and rescue) and
L cannot be rejected, as MSC.1/Circ.1403/Rev.2 requires, and a message
numbered 00 is printed whatever the setting. A D message sounds the alarm until
it is read. In the Bosphorus the receiver is in range of Istanbul (D), Varna
(J), Limnos (L), Izmir (I), Samsun (E) and Antalya (F); in the Dardanelles of all
but Samsun. Their letters and slots come from the ITU list of NAVTEX stations.
Istanbul's broadcast (ISTANBUL TURK RADIO) carries the forecast and the warnings
in force, worded and numbered as Turkish NAVTEX warnings are. The Imazu cases'
fictional waters have a station of their own, X. The 490 kHz national service is not
modelled.

**NAVTEX: maritime safety information** in New session (solo) makes the run's
messages real. A drifting container, partly submerged, is reported beside her
passage plan, close enough that holding the plan passes it too close. It is in
the water, drifting with the current since it was reported. On the radar it is a
weak echo that comes and goes from scan to scan, lost beyond about 2 NM in a
calm sea and nearer as the sea rises. A light on her passage is reported unlit
and is dark in the 3D view; the chart still shows it. A SAR message comes in a
few minutes later, its casualty at sea on the chart. In the open sea there is
no light to report; the container lies ahead on her heading. The drill is off in
familiarisation. The debrief checks that the warning was read before she came
within a mile of the container, that she passed it 150 m or more off (hull to
container), and that the SAR alarm was answered and the message read within 2
minutes.

### VHF DSC

The third unit is a generic Class A VHF DSC set with its radiotelephone. It keeps
the DSC watch on channel 70. Its pages:

- **RT:** pick the channel. The loudspeaker log shows what she hears on it, and
  the handset sends what you type. Ready texts: her MAYDAY, "received MAYDAY" for
  a vessel in distress, the cancellation of a false alert, a call to the coast
  station.
- **Received:** the calls in. For a distress alert the actions are: silence the
  alarm, put the RT on 16, DSC acknowledge, relay to all ships.
- **Call:** an individual call (the coast station or a ship's MMSI) or an
  all-ships call, with category and working channel.
- **Distress:** pick the nature, lift the cover and hold DISTRESS for 3 s. The
  alert repeats every 3.5 to 4.5 minutes until acknowledged (ITU-R M.493).
  **Self-cancel** sends the set's cancellation and puts the RT on 16.
- **Position:** her position and its time, from the GNSS or entered by hand. A
  position over 4 h old is flagged.

Coast stations are Istanbul Radio (002711000), Çanakkale Radio (002714000) and
the other areas' own. Their answer times are this
simulator's. Three drills are under **VHF DSC** in New session (solo):

- **A distress alert received.** A fishing vessel some 4 NM ahead alerts, then
  calls MAYDAY on 16. Answer the alarm and put the RT on 16 within a minute. Then
  follow IMO MSC.1/Circ.1657/Rev.1: send no DSC acknowledgement and no all-ships
  relay. In half the runs the coast station acknowledges; then she keeps the watch
  on 16 for its MAYDAY RELAY and reports to it. If nobody has acknowledged after
  5 minutes, she acknowledges by radiotelephony and informs the RCC (by RT or DSC
  to the coast station, or by Inmarsat-C).
- **Cancel a false alert.** The set sends an alert by mistake as the watch is
  handed over. Self-cancel it within 5 minutes, then cancel it to all stations on
  16 with her name, call sign or MMSI and the alert's UTC time (ITU RR Resolution
  349).
- **No GNSS.** The set has lost its GNSS input. Enter her position and its time
  by hand within 10 minutes, to within 1 NM.

Your own alert in a real emergency (a person in the water, a collision, a
grounding) is graded on the MAYDAY that follows it on 16, not as a false alert.

### VTS reports

In the Istanbul and Çanakkale straits, **VTS reports** in New session (solo) adds
the Turkish Straits VTS. It uses the sectors and working channels of its user's
guide:

- **Istanbul VTS:** Türkeli 11, Kandilli 12, Kadıköy 13, Marmara 14.
- **Çanakkale VTS:** Gelibolu 11, Nara 12, Kumkale 13.

To report:

1. At the start, put the VHF RT on the sector's channel and give a call point
   report to the sector, by name: her name and position (the guide's Annex 4).
   The guide asks for reports on entry and at each change of sector; the report
   at the start of the watch is this simulator's.
2. Do it again on the new sector's channel at every change of sector.
3. Keep the RT on the sector's channel.

The sector answers on its channel: "go ahead" to a call without her name or
position, then "report received". A call on another sector's channel is told
whom to call instead. The handset has the report as a ready text. The sector
changes where her track crosses its limit. Back across it before the report was
due, she is in the old sector again.

The debrief grades:

- each report: within 3 minutes, with her name and position (within 1 NM);
- the listening watch: the RT on the sector's channel 90 % of the time. The
  reporting time is not counted, nor time on 16 once there is distress traffic.

These times are this simulator's.

In the Strait of Gibraltar the same choice adds **GIBREP**, the strait's
reporting system (IMO MSC.300(87)): eastbound, report to Tangier Traffic on
channel 69 on crossing 005°58′W; westbound, to Tarifa Traffic on channel 10 on
crossing 005°15′W; keep the RT on that channel through the area. West of the
area there is no one to report to, and a call is told to report on entering it.

In the Dover Strait it adds **CALDOVREP** (IMO MSC.85(70)): south-west-bound,
report to Dover Coastguard on channel 11 not later than crossing the line from
North Foreland to the French–Belgian border; north-east-bound, to Gris Nez
Traffic on channel 13 before the Royal Sovereign line. A call on the other
station's channel is told which station to call.

In the Singapore Strait it adds **STRAITREP** (IMO MSC.73(69)), sector by
sector to the MPA's VTIS: sector 7 to VTIS West on channel 73 from the start;
across 103°44.5′E, sector 8 to VTIS Central on 14; across 104°02.1′E, sector 9
to VTIS East on 10. A call on the sector behind or ahead is told which station
to call.

## Exercise: briefing, familiarisation, debrief

A run follows the brief → familiarise → run → debrief shape that STCW Code
A-I/12 asks of simulator training.

- **Briefing.** A session from the setup dialog opens with its briefing: the
  objective, the tasks, the performance criteria, the ship's particulars and
  the conditions. The simulation waits, paused, until you start it; *Plan on
  the chart* closes the briefing so you can plan first. **Briefing** in the
  **Tools** menu opens it again.
- **Familiarisation.** The same ship in the same waters with nobody else
  about, unscored. **Start exercise** then starts the scored run with the same
  seed.
- **Training and assessment.** In training mode, short hints appear on
  triggers (each once per run) and new alarms and warnings are also read
  aloud; assessment mode has neither.
- **Debrief.** At the end of a run, or with **Tools → Debrief** at any time, the
  debrief shows each criterion with its value and the moment it refers to,
  each encounter scored with colreg3d's rubric, and a bird's-eye replay of
  the run: scrub the timeline, play it back, or jump to an alert, the closest
  approach, the least clearance or the end. **Run again** repeats the run with
  the same seed.
- **Rewind.** In a single-player run, **Rewind 3 min** in the debrief takes
  the run back three minutes before its end (or before now) and gives you the
  conn there, paused. The run is made again from its seed with every order
  and action the bridge gave up to that moment (`js/rewind.js`), so she, the
  traffic, the judges and the record stand exactly as they stood. The run
  before is kept: the debrief lists each run with how it ended and its
  closest ship, and the replay draws the earlier tracks under this one, each
  ending at a cross. Not in multiplayer, where the other ships run on the
  host's clock, nor in the Mediterranean passage, whose chart tiles come over
  the network as she nears them.
- **VDR and bell book.** In the debrief, **Export VDR (JSON)** saves the run
  the way a voyage data recorder would keep it, in UTC: position, heading, STW
  and SOG, helm order and rudder, steering mode, engine order, UKC, the ships
  about her, and every alarm, acknowledgement, order and note. **Bell book
  (text)** gives each engine order with its time, the order before it, her
  speed and her position.
- **Blind replay.** **Blind replay (JSON)** in the debrief saves the run with
  the ships' names, the scores and the coach's notes taken out: the others are
  Ship A, Ship B … in the order she first had them. **Open a blind replay…** in
  New session plays it on the debrief's plot with own ship's readings and the
  helm and engine orders and alerts by time (later ones dim until the replay
  gets there), so a class can say which rules applied and which failed before
  the rubric is shown. Not for the Mediterranean, whose frame moves along the
  voyage.

  ![The blind replay viewer: own ship's track up the Istanbul Strait in blue with the route dashed, the other ships named Ship A, Ship D, Ship E, Ship G and Ship H, the time slider, her readings and the list of orders](docs/readme/blind-replay.webp)
  *A blind replay: no names and no score, only the tracks, her readings and the orders by time.*

- **End of a run.** A collision, a grounding, the end of the passage, or three
  minutes off the chart (the exercise's guide; a warning shows as soon as she
  leaves it) ends the run. The clock stops for good and the ship takes no more
  orders; the bar says the run is over until **Run again** or **New session**.

![Debrief so far: the bird's-eye replay of the run with the timeline, performance criteria and encounters](docs/readme/exercise-debrief.webp)
*The debrief: replay, criteria and encounters.*

The criteria are this exercise's guides, not STCW, COLREG or IMO numbers, and
the debrief is formative feedback, not a validated assessment of competence.

## Multiplayer

An instructor and trainees on other computers run one exercise together, each
trainee on her own bridge and every ship in the others' traffic.

<p>
  <img src="docs/readme/mp-host.webp" width="49%" alt="The host's container ship bridge window with the guest's ferry ahead">
  <img src="docs/readme/mp-guest.webp" width="49%" alt="The guest's ferry bridge window with the host's container ship ahead">
</p>

*One multiplayer exercise: the host's bridge (left) and the guest's (right).*

- **Host.** In the setup dialog choose *Host a multiplayer exercise*, the area
  and the conditions, your ship and its name for AIS, then *Open the exercise*.
  The muster shows the exercise code and an invite link to share, and who has
  joined. *Start exercise* starts every ship's run at once.
- **Join.** *Join a multiplayer exercise* with the code (or open the invite
  link), your ship and its name. The area and the conditions are the
  instructor's.
- **A bridge team.** *Join as* *Helmsman* or *Officer of the watch* comes
  aboard a ship already in the exercise (her name in *Ship's name*; blank: any
  ship with that place free), not with a ship of your own. The master keeps the
  windows and the engines; with a helmsman aboard his helm keys and buttons give
  SMCP orders ("Port 10", "Steer 090") that show on the helmsman's station, and
  the helmsman reports each one carried out ("Wheel port 10"). The helmsman has
  the wheel alone; the OOW has the radar and the ECDIS, keeps the lookout and
  reports to the master (*Report target* reads out the target picked).
  Everyone aboard can *Say* a word on the bridge. `?crew=helm` or `?crew=oow` on
  an invite link picks the place.
- **Changing places in the muster.** Until the exercise starts, *Your place* in
  the muster changes where you are: your ship's type, loading or name, or
  *Helmsman aboard …* / *Officer of the watch aboard …* any ship with a person on
  her bridge (the instructor's too), and back to a ship of your own if a seat is
  free. A ship whose crew is aboard keeps her master until they leave. The
  instructor changes his own ship there, and the traffic, visibility, sea, rain
  and light under *Conditions*: every station's muster shows the new brief.
- **Ready, and a word in the muster.** Each station presses *I am ready* when
  she is (and again to take it back); the roster's *Ready* column shows the
  master and each of her crew. A station whose place changes loses her mark.
  The instructor can always start: his button says how many are not ready yet,
  *Start exercise (2 not ready)*. Under the roster any station can say one line
  of up to 140 characters to everyone in the muster, under her ship's name; the
  last 30 lines are kept, and none once the exercise starts (the run has its own
  radio).
- **The instructor's hand.** *Arrange* on a trainee's row in the roster opens
  her ship's stations (her master and her crew): *Move her* gives one of them
  another place, the same choices she has herself, and she is told so. *Send
  her out* takes her out of the exercise: she is told why and goes back to her
  set-up, and neither her link nor a reload gets her back in until the
  instructor presses *Let her back*. *Lock the places* keeps every trainee in
  the place she has (her muster says so); the instructor can still move them.
- **Open lobbies.** The instructor of an Internet exercise can tick *List it in
  the site's open lobbies* in the muster: the exercise shows on the open lobby
  list of [mrhakan.github.io](https://mrhakan.github.io) under the instructor's
  ship's name, with its area, until it starts, fills or the instructor leaves.
  A new name for his ship in the muster shows there at once.
  *Join* there opens this page in the site's games window on that exercise.
- **One exercise.** The instructor's station runs the traffic and the clock:
  pause and time warp are the instructor's, and the instructor's station judges
  collisions between ships. Every ship has her seat's MMSI and call sign on
  AIS. The chip in the app bar (code · ships) opens the roster during the run.
  Time warp goes to ×8 on a direct connection and ×4 through the relays.
- **One clock on the Mediterranean.** There the ships may be hundreds of miles
  apart on one clock, so time warp is every ship's: any bridge (the
  instructor's too) asks for it with the warp button or keys, every other
  bridge sees *Agree* or *Refuse*, and it comes on once every ship sailing with
  her station has agreed (an ask lapses after a minute). Any of them has real
  time again at once with ×1. The instructor's station takes the clock back to
  ×1 by itself, saying why, when a risk of collision develops (a ship closing
  to pass within 0.5 NM in 12 minutes), a ship is within 6 minutes of water
  with less than 10 m under her keel, the chart round a ship is still coming,
  the visibility where a ship is gets worse, or a ship joins. Pause stays the
  instructor's.
- **Weather round one ship.** On the Mediterranean the instructor's weather
  change can be for every ship or round one of them: 30 NM round where she is
  (at most eight such places; a newer one over another's centre replaces it).
  Each bridge has the weather where her own ship is, so a ship that sails into
  a fog bank round another meets it then, and one that sails out leaves it.
  The weather for every ship clears them all.
- **Joining late, dropping out, coming back.** A trainee who joins an exercise
  under way starts clear of every ship, on the instructor's clock; in a full
  exercise she takes the ship the instructor's station has steered longest. A
  trainee whose station goes quiet leaves her ship to the instructor's station,
  which keeps her going (in the straits along her traffic lane at up to 10 kn,
  then stopped; elsewhere on her course and speed). Back after a reload in the
  same tab, she has her own ship again, where it is by then.
- **Referee.** The instructor's station checks every ship's reports against
  what she can do; after ten that go beyond it, the ship is the instructor's for
  the rest of the exercise. A ship whose run is over lies stopped, not under
  command, in everyone's traffic.
- **Instructor station** (key 5, the host's). An overview of the area with
  every ship, her name and a 6-minute vector (a ship out of its view, as on the
  Mediterranean, is marked on its edge with her bearing and distance: click the
  mark or her card to bring her into view); a card for each ship (heading,
  speed and course over the ground, rudder, engine order, steering, under-keel
  clearance, who has her); the clock; a **weather** change for every ship (or,
  on the Mediterranean, round one);
  a **man overboard** from a ship on her bridge (port or starboard); a
  **fault** on her (see [Faults](#faults)); an **order to her pilot boat**
  (send it, the ladder to port or starboard, the pilot 5 min late, or recall
  it: her bridge hears the boat on the VHF and rigs the ladder; see
  [Pilot boarding](#pilot-boarding)); **End
  exercise**, and a table of each ship's debrief as it comes in: result, time,
  distance run, closest ship, least UKC and the criteria met.
- **A trainee's ship in the instructor's hands.** On her card, *View* shows the
  3D window from her bridge (a bar names her; *Back* or Esc returns to the
  instructor station; his own radar, ECDIS and conning stay his). *Move*, then
  a click on the overview, puts her there (in water deep enough and clear of
  other ships, as a target is placed) on the heading and at the speed she had,
  on the autopilot. *Respawn* puts her back at a start, stopped, on the
  autopilot; after a grounding, a collision or leaving the area her run goes
  on from there (her debrief put away until it ends again), while a run ended
  by the exercise's end or her own *End* stays over. The instructor's own ship
  has *Move* and *Respawn* too.
- **The instructor as the VTS.** *Take part as: VTS (shore, no ship)* when
  hosting: the instructor has no ship (none in the traffic, no card, no crew,
  no conning) and runs the exercise from the instructor station, the radar
  and the ECDIS, watched from the middle of the chart (a shore radar: no
  heading line, no own-ship symbol). On the air he is the area's VTS centre
  (ISTANBUL VTS, CANAKKALE VTS, TANGIER TRAFFIC, DOVER COASTGUARD, VTIS WEST,
  or plain VTS elsewhere) from a 60 m mast. *VTS service*
  sets the message markers his calls may start with (IMO A.1158(32); SMCP
  A.918(22); IALA G1132): *Information* (INFORMATION, WARNING, QUESTION,
  ANSWER, REQUEST), *Navigational assistance* (and ADVICE), *Traffic
  organisation* (and INSTRUCTION). The VHF has a marker list and VTS phrases
  that say what to achieve, never a helm or engine order (IALA G1089). A
  trainee's debrief has a row for the INSTRUCTIONs that name her: each
  answered on the VHF within 3 minutes, that she complies or why she cannot
  (IMO A.1158(32) 6.1, 6.3; "Unable" alone, or no answer, fails).
- **Target ships.** On the instructor station, *Place a target* with a type,
  her signals (her own; not under command, restricted in her ability to
  manoeuvre, constrained by her draught for a deep ship, towing for a tug,
  fishing for a trawler: her lights, shapes and AIS status; not under command
  or restricted, 5 kn at the most), a course and a speed, then a click on the
  overview puts her there (in water deep enough, 0.5 NM from the trainees' ships and 0.2 NM from the rest; at
  most eight at once). She is in every ship's traffic, AIS and radar like any
  other ship and holds that course and speed: the rules never make her give
  way, though the traffic's own last-moment action may turn or slow her close
  to another ship, and steered at the shore she stops short of it (her row
  then shows what she is making). *Steer* gives her a new course and speed,
  *Move* puts her elsewhere, *Remove* takes her out. Esc leaves a placing.
  *Fishing fleet* puts four trawlers in round the next click, on the form's
  course: two trawling at 3 kn, two fishing at 2 kn, each with her signals.
- **Drifting objects.** Under the targets, *Put in the sea* a floating
  container awash, a life raft, a life raft with its radar SART switched on,
  a life raft with an AIS-SART switched on, drifting wreckage, a debris field (five pieces of wreckage within 120 m),
  an oil slick, a new wreck with its emergency wreck marking buoy, a fog bank
  or a squall, where the next click on the overview
  says (in water, 150 m from every ship; at most sixteen). The
  host drifts each with the current and, by how much of it stands out of the
  water, the wind (a raft 3.5 % of the wind speed, a swamped container 1.2 %;
  IAMSAR Vol II leeway). Every ship has it with the snapshots: a weak, low
  echo on the radar and the object in the 3D window. None is on the chart, and
  none has AIS except an AIS-SART.
  A SART answers every X-band radar within its reach (its radio horizon from
  a metre up, at most 8 NM): a line of twelve dots 0.64 NM apart outward on
  its bearing, the first just beyond it; within about a mile its replies come
  as arcs, and close to it as rings (IMO A.802(19), IEC 61097-1).
  An AIS-SART does not answer the radar. Once a minute it sends a position
  report with the status "AIS-SART active" and the text SART ACTIVE
  (IEC 61097-14), from an antenna about a metre up. Every AIS in VHF reach
  receives it under its own MMSI (970…). It is shown activated from the first
  report and cannot be put to sleep. On the radar and the ECDIS its symbol is
  a red circle with a cross in it, and its course and speed are its drift.
  While it is received, it raises the warning "AIS-SART active" with its
  bearing and range. Five minutes without a report and it is lost.
  The wreck lies on the bottom with 6 m of water over it: no echo, nothing
  to see, and only a ship drawing more strikes it. Its buoy (IALA) is a
  pillar in blue and yellow vertical stripes with a yellow upright cross,
  its light alternating blue and yellow (Al.Bu.Y 3 s); neither drifts.
  An oil slick, about 360 m by 140 m along the form's course, drifts with
  the current and 3 % of the wind and has no echo; going through it is in
  her record and her debrief.
  A fog bank (2 nm by 1.5 nm) and a squall (1.5 nm across) move with the
  wind alone, over land as over the sea. A ship inside one has its weather
  until she is out: fog of about 0.3 nm, or heavy rain of about 0.8 nm with
  the wind gusting 20 kn more; her record notes each. A squall paints on
  every radar as rain clutter all through it, which the rain control thins.
  From outside, the 3D window shows a fog bank low on the water and a
  squall's dark cloud with the rain under it.
  A ship that strikes one has it in her record, and her debrief has a row:
  clear of it by 50 m or more. *Remove* takes it out.
- **VHF.** The exercise's channel, as text: a call goes under the caller's
  AIS name (at most one a second), with a choice of IMO SMCP phrases, to
  every ship within her VHF reach (marked *weak* near its edge), and into the
  debrief of each ship that heard it. The instructor's station hears every
  call.
- **VHF voice.** Hold **V** (or the VHF window's *Talk* key) and speak: the
  set's RT transmits on its channel, at 25 W or 1 W (the window's power key,
  or the set's RT page). One ship talks on a channel at a time, for a minute
  at most (then she is off the air for two seconds). Every other
  ship's set on that channel within reach hears her through a VHF
  loudspeaker: clear to 60 % of the reach, hissing nearer its edge. Now and
  then the air breaks in: a crackle, or a word lost (more often near the edge
  of the reach). The microphone is asked for at the first press and is not used otherwise.
  Voice goes over a direct link (*Internet* or *This browser*), not over the
  relays.
- **VHF reach.** It goes about as far as the two antennas see each other
  over the sea: each antenna's radio horizon, 2.22 NM a square-root metre of
  its height above the water, added up. A ship's antennas are at the top of
  her mast (her air draught), so a bigger ship is heard further and hears
  further: a container ship reaches one like her at some 32 NM, a ferry 26, a
  tug 12, a motor boat 11, and a container ship hears a motor boat at about
  21. At 1 W the reach is under half (the fourth root of 1/25).
- **VHF in the weather.** Rain and fog hardly dim a VHF wave, but the weather
  still tells on the air. Rain striking an antenna charges it (precipitation
  static): more hiss and crackle, so a weak call is lost sooner (rain cuts the
  reach by 6 %, heavy rain by 15 %). A rough sea hides a low antenna in the
  troughs: a motor boat's reach falls by some 15 %, a ship's hardly; and in a
  seaway a weak call fades and swells as the ships roll. Under the temperature
  inversion that brings sea fog the wave bends a little further round the
  curve of the sea (fog +8 %, haze +4 %). An instructor's weather inject
  changes the air at once.
- **GMDSS.** Each ship's VHF DSC set is on the air with her AIS MMSI (and
  Inmarsat-C numbers of her own). Her DSC calls and distress alerts, and what
  she says on the set's RT, are heard by every other ship's set within VHF reach:
  an alert sounds the alarm, its self-cancel silences it, an individual call
  reaches only the MMSI it is to, and RT only a set on that channel. Another
  ship can acknowledge or relay her alert by DSC; an acknowledgement stops its
  repeats and puts her RT on 16. The instructor's VHF log shows every set's
  traffic, each trainee's what her set heard.
- **Sound signals.** Each bridge's fog signal programme and whistle are heard
  on every other ship within their range of audibility, from where her ship
  is: in restricted visibility as fog signals (Rule 35, and Rule 19(e) in the
  debrief), otherwise with their Rule 34 meaning, and in each debrief. A
  trainee's ship gives only what her bridge sounds; a ship the instructor's
  station steers gives the traffic's signals. Her navigational status (under
  way or at anchor) is on the others' AIS.
- **The end.** When the instructor ends the exercise, or her station has been
  gone for 30 s, each trainee's run is over and the debrief has it.
- **Connection.** *Internet* uses the site's netplay: a direct connection
  between the browsers where it can, otherwise public relays. *This browser
  (tabs)* runs an exercise between tabs of one browser.
- **Privacy.** While an exercise runs, its code, the ships' names and their
  positions pass through that connection; nothing is stored and no account is
  needed. The netplay script loads only when you host or join; over the
  Internet it loads PeerJS (from unpkg or jsDelivr), which finds the other
  browsers through the PeerJS broker and public STUN servers. A trainee's
  rejoin key stays in her tab (`sessionStorage`); the instructor's station
  holds only its hash.

## Areas and data

[docs/RULES_BRIEF.md](docs/RULES_BRIEF.md) is the sourced brief of the rules this simulator follows (S-52, SN.1/Circ.243, the ECDIS performance standard and bridge alert management, IALA buoyage, the Turkish Straits traffic regulations); facts marked ⚠ are unverified. [docs/RULES_BRIEF_FOG_CANAKKALE.md](docs/RULES_BRIEF_FOG_CANAKKALE.md) is the second, for restricted visibility, sound signals and the Çanakkale Strait. See [docs/CHARTS.md](docs/CHARTS.md) for how the charts are built, what is
modelled and how to rebuild them. Istanbul, Çanakkale, Gibraltar, Dover, Singapore, Zhoushan,
Gulf of Izmit and Suez Canal data © OpenStreetMap contributors (ODbL 1.0), EMODnet Bathymetry (CC BY 4.0)
and, in the Singapore Strait and off Zhoushan, GEBCO (public domain). The
Çanakkale Strait's traffic separation scheme is the exercise's own, laid along
the mid-channel axis, not the charted one. The Gulf of Izmit's anchorages and
pilot places are the Turkish ports regulation's (Limanlar Yönetmeliği, Ek-1,
as amended in 2019), and the Osmangazi Bridge's figures the published ones.

Besides the aids, the wrecks and the routeing, the chart carries the other
objects OSM's seamarks hold in each area (`scripts/build-areas.mjs`
`CHART_OBJECTS`): submarine cables and pipelines and cable areas (Other, IMO
ALL), restricted areas and marine farms, fairways, dredged areas and inshore
traffic zones, pilot boarding places and obstructions (Standard). Names come up
as the chart closes in, and the pick report names what is under the cursor,
with the cable's or pipeline's kind, the area's restrictions, the pilot's VHF
channel and the charted depth where there is one. Dover and the Singapore
Strait have the most of them; the Turkish Straits have none charted in OSM.

Istanbul (Haydarpaşa), Dover (the Eastern Docks) and Gibraltar (the South Mole)
each have an exercise berth (`js/berths.js`), for the berthing drill (see Berthing): a
quay on the charted coastline, its bollards numbered from one end, the depth
kept alongside, a turning basin and, at Dover and Gibraltar, a channel in from
open water. The model's seabed is shallow against the coast, so the pocket off
the quay, the basin and the channel are dredged to the berth's depth (12, 10 and
11 m); the ECDIS draws them as dredged areas without the soundings they cover.
A berth takes a ship with a tenth of her draught under her keel and her length
and a tenth along the quay: no loaded tanker, bulk carrier or LNG carrier fits,
nor the cruise ship at Dover. The berths are approximate, for the exercise.

Each quay has fenders (`js/fenders.js`): 1.2 m deep, rated to squeeze 0.6 m.
Her waterline is a ring of points; one that reaches the fenders is pushed off
by a spring and damper (lying alongside she has a 20 s period on them,
critically damped), and the quay's friction acts along it. On the MMG hull
these are forces in short contact steps; the steering model is set back onto
the fenders' face. Each landing goes in the record with her speed onto the
fenders, along the quay and her angle to it: under 0.15 m/s across is a
landing, over it a heavy one (a caution), and a landing that would squeeze the
fenders past their rating (about 0.5 m/s across) strikes the quay and ends the
run. The wind onto the quay holds her on them; off it, she drifts away.

The **Strait of Gibraltar** is an eastbound transit from the Atlantic past
Tarifa to Europa Point in the charted scheme, with the east-going current
behind her, across the high-speed craft from Tarifa and Algeciras to Tangier
and Ceuta and the ro-pax to Tanger Med. Tarifa Traffic keeps the VHF DSC watch,
Tarifa NAVTEX (G) the broadcasts and MRCC Tarifa the search and rescue.

The **Dover Strait** is a south-west-bound transit in the busiest traffic
separation scheme in the world, from the CALDOVREP line off North Foreland to
south-west of the Varne, across the ro-pax ferries from Dover to Calais and
Dunkirk, past the Downs anchorage and Boulogne's trawlers. It is the one area
with a **tide**: springs or neaps and the time of high water at Dover come from
the seed, the stream turns during the passage (up to 2.9 kn) and the height of
tide stands over the charted depths (to chart datum), so the Varne, about 4 m
at datum under the lane's centre line, is a matter of timing as well as
planning. Dover Coastguard keeps the VHF DSC watch, Niton NAVTEX (K) the
broadcasts and MRCC Dover the search and rescue.

The **Singapore Strait** is an eastbound transit from west of the Phillip
Channel to past 104°02.1′E in the charted scheme, against a west-going tidal
stream, past the anchorages and across the high-speed ferries from HarbourFront
and Tanah Merah to Batam. Singapore POCC keeps the VHF DSC watch, Singapore
NAVTEX (C) the broadcasts and MRCC Singapore the search and rescue. Its depths
are GEBCO's 15″ grid, coarse among the islands, with the main lanes modelled
deep.

The **Zhoushan fishing grounds** are a passage north on the coastal route along
123°00′E off the Zhoushan archipelago, through China MSA's collision warning
zone 19 (east of Waishuijiao), with zones 17 and 18 charted as caution areas.
It is the one area where the traffic is mostly a **fishing fleet**
(`js/fishing.js`): pair trawlers 200 m apart with one net between them at
3–4 kn, single trawlers turning without warning at the end of short tows, and
drift-netters lying stopped to a kilometre and more of nets. There are 36, 64 or
110 of them by density, more where she has yet to go. They hold their courses
(Rule 18), and many show only lights and shapes: fishing vessels under 15 m
carry no AIS, or Class B. Shanghai MRCC keeps the coast's VHF DSC watch, but
some 90 NM away, out of VHF range. Shanghai NAVTEX (Q) does the broadcasts.
In the window the sea takes the Yangtze plume's yellow-grey and the day haze
is warm grey. A pair's one net is drawn as two warps converging on a single
cod-end. Beyond 1.5 NM (1 NM in Lite FX) the fleet is one instanced low-poly
hull (`js/fishing3d.js`), so a hundred boats cost a few draw calls; at night
their lights 2.5–12 NM off make a band along the horizon.

The **Gulf of Izmit** is a passage east from the Sea of Marmara off Tuzla,
past the Yalova pilot station and through the Dil narrows under the
**Osmangazi Bridge** (64 m under the span, its two towers in the water 1,550 m
apart), across the Eskihisar–Topçular car ferries, to off the Hereke and
Yarımca anchorages (about 18 nm). **Passage** in the set-up also offers the way
out, from off Yarımca to the Marmara, and a free start in the basin off Hereke
with no plan (solo only: a shared exercise takes the passage in), or
[start the passage out](https://mrhakan.github.io/bridge3d/?area=izmit&passage=outbound&seed=3)
(`passage=inbound|outbound|free` in a link). No traffic separation scheme is charted
in the gulf, and none is made up: the traffic keeps to the starboard side on the
exercise's own tracks, which are not drawn, and her plan follows the one her way.
The traffic is the gulf's: tankers for the refinery and the chemical terminals,
vehicle carriers and ro-ros, cargo, bulk and container ships, tows, the narrows
ferry and the Hereke–Karamürsel boats; ships lie in the anchorages of the ports
regulation, as charted. The briefing says what the chart does not carry, as the
exercise's notes, and warns when her air draught will not go under the bridge
(the gas carrier in part load or ballast). Istanbul Radio keeps the VHF DSC
watch, in VHF range west of the narrows, and Istanbul NAVTEX (D) the broadcasts.

<p>
  <img src="docs/readme/izmit.webp" width="100%" alt="The Osmangazi Bridge ahead from the wheelhouse, eastbound in the Dil narrows of the Gulf of Izmit">
</p>

*Eastbound in the Dil narrows of the Gulf of Izmit, the Osmangazi Bridge ahead.*

The **Suez Canal** is the whole canal, from the Port Said anchorage to Port
Tewfik and the Suez anchorage, with the Ballah bypass, Lake Timsah, the 2015
channel and the Great Bitter Lake. She goes in a **convoy**: a southbound and a
northbound one, the ships in line ahead 2,000 m apart (the exercise's own
figure: the Rules give none), at the canal's limit of 16 km/h, or 14 km/h for a
gas carrier and a loaded tanker or bulk carrier over 44 ft (the Suez Canal
Authority's Rules of Navigation, Art. 54). The ship ahead and the ship astern
of her are traffic ships, and she keeps her place by the telegraph. The convoys
pass each other only where the canal has two channels; in a single channel the
other convoy waits, and in the Great Bitter Lake ships lie waiting for it.
**Transit** in the set-up (solo only: a shared exercise takes the first) picks
where she joins: southbound from the Port Said anchorage; under the **El Qantara
bridge** (70 m under the span; the Rules' air-draught limit is 68 m, Art. 52)
into the Ballah bypass; northbound through the 2015 channel past the southbound
convoy; from the Great Bitter Lake south to Suez after the northbound convoy
has passed; northbound from Suez in a gusting wind with the visibility closed
in by dust, through the single channel where a large container ship grounded in
a sandstorm on 23 March 2021; or a free start in the lake with no plan
([under the bridge](https://mrhakan.github.io/bridge3d/?area=suez&passage=bridge&seed=3),
`passage=southbound|bridge|newchannel|bitterlake|dust|free` in a link). The El
Ferdan railway swing bridge stands open. At night and in dust she shows her
searchlight on the bow, split in two beams with a dark sector ahead (Art. 28).
The canal's small ferries cross where OSM has their routes, and wait at their
landing while a convoy ship is near. The debrief adds the canal's rows: her
speed against her limit, her distance to the ship ahead against the spacing,
her largest distance off the canal's axis, her least under-keel clearance and,
under the bridge, her air-draught margin. A channel 300 m wide is finer than the
chart's 125 m grid and GEBCO's cells, so the depths in the canal, its
approaches and the lakes' channels are the Authority's published sections
(depth, bed width and side slopes, Rules of Navigation Art. 79) laid along
OpenStreetMap's canal ways; the sea, the lakes outside the channels and the
Gulf of Suez are EMODnet's. The only signal station charted is the one OSM
places, the traffic control at Port Said; the canal's other stations are not
drawn. No VHF DSC coast station is set for the canal.

<p>
  <img src="docs/readme/suez.webp" width="100%" alt="Southbound in convoy in the Suez Canal from the wheelhouse, the ship ahead and the El Qantara bridge in the distance">
</p>

*Southbound in convoy in the Suez Canal, the El Qantara bridge ahead.*

The **Mediterranean** is the whole basin, from the Strait of Gibraltar to Port
Said and the Çanakkale Strait: a voyage is a long passage (Gibraltar to Port
Said, some 1,900 nm, or Gibraltar to Çanakkale through the Kafireas Strait) or
free sailing from Gibraltar or off Marseille, Malta, Heraklion, Çanakkale or
Port Said with no waypoint to reach. The chart is drawn round her as she goes: GEBCO's 15″
depths in one-degree tiles fetched for the waters near her (`data/med/`, some
9 MB in all, cached as they come), a 1′ overview of the basin for the longer
ranges, and the coast's major lights from OpenStreetMap. Its ECDIS goes past
24 NM to the overview ranges, 48 to 768 NM: the 768 NM range shows the basin
at once, its coarse chart drawn round the tiles' window, only the major
lights from 48 NM and no lights past 96 NM. In the window the land
past the 3D terrain's edge stands on the horizon out to some 100 nm (`js/horizon3d.js`:
one mesh from the overview and the loaded tiles, dropped for the Earth's curvature
with refraction, so a low coast sinks below the horizon while Etna or the Sierra
Nevada still shows; hidden in fog, haze and rain), and the sea and sky take the
colours of the sub-basin she is in: the Alboran and western basin, the Tyrrhenian
and Ionian, the Aegean, and the dustier Levant. Her frame moves with
her, as in the open sea, so a passage of days keeps its precision. It is a
shared sea too: a multiplayer exercise there runs on the host's voyage, each
station moving its own frame with its own ship while every position on the wire
is in the frame the exercise opened in (`js/net/frame.js`), so the ships see one
another where they are on the Earth however far they sail. Its lobby stays on
the site's open list while it runs (*Full* when every seat is taken): a ship
joining under way starts beside the fleet, a mile clear of land, and a trainee
who drops keeps her seat two minutes before a newcomer may take her ship.
Ships hundreds of miles apart each have a sea of their own: the host tops the
traffic up round each group of them (ships within 6 nm share one, until 8 nm
apart), a vessel is for the group whose ship is nearest her and changes group
only once another's is a mile nearer, and the host still runs every vessel
once, so two ships that meet see the same ferry. On the relays a snapshot
keeps to 2 KiB (4 KiB/s): the traffic within 3 nm of a trainee's ship is in
every one, the rest by turns, the one longest unsent first. A station draws the
traffic within 24 nm of her own ship (`js/net/bubbles.js`).

**New session** picks the area on a chart-folio index: the Sea of Marmara with
the Istanbul, Çanakkale and Gulf of Izmit charts framed where they lie, the Straits of
Gibraltar and Dover in insets along its lower-left corner and Singapore's,
Zhoushan's and the Suez Canal's along its upper-left, and an *Open
waters* column with the whole Mediterranean over the open sea, which shows the
chosen Imazu case. On the Mediterranean panel every voyage's start is marked, and
the chosen one is drawn: a passage's route with its direction, a free-sailing
start with her heading; a start is picked by clicking it (again at Gibraltar for
its next voyage). The frames are radio buttons (Tab and the arrow keys). The
chart comes from `data/areas/previews.json`, a 46 kB file built by
`node scripts/build-previews.mjs` from Natural Earth's 1:10m land (public
domain) and the areas' own charts.

In a window wide enough the chart runs across the whole dialog, a long, low
folio with the far straits' insets clear of the Marmara charts; on a phone it
keeps the compact shape. Under it the run is set in two parts. **Ship and
conditions**: her ship, the voyage or Imazu case, the seed, loading, hull model,
traffic, visibility, sea, rain, light, AIS and mode. **Drills**, under four tabs,
one kind at a time: *Emergencies* (man overboard, search and rescue, fire and
flooding, the helicopter, emergency steering, heavy weather, the tropical
cyclone), *Navigation* (the watch handover, echo sounder, compass error,
celestial and coastal navigation, parallel indexing, signals, identify, the
deep-water route), *Shiphandling* (pilot boarding, anchoring, berthing, the
steering gear test, sea trials) and *Radio* (Inmarsat-C, NAVTEX, VHF DSC, VTS
reports). A tab hides when the area has none of its drills; a tab with a drill
chosen shows how many, and the line beside the tabs names every drill chosen,
whichever tab is open. A drill set by a link opens its tab with the dialog.
**Start** stays in reach at the foot of the dialog however far it is scrolled.

![New session in a wide window: the area chart across the top, the ship and conditions under it and the drills under their tabs](docs/readme/new-session.webp)
*New session: the area first, then the ship and conditions, then one tab of drills.*

The short choices (loading, traffic, visibility, sea, rain, light, AIS, mode
and the drills) are rows of small icon buttons under their names, a radio
group each (Tab to the row, the arrow keys to move); a line under a row gives
the choice in full. The drills' tabs are a tab list (Tab to it, the left and
right arrows to move). **Sound**, **Spoken alerts** and **Steady bridge** are
switches at the top right of the dialog; the browser keeps each. **Sound** turns
every sound off at once (the alarms, the sound signals, the telegraph's knock,
the VHF voice heard and the spoken alerts; the microphone still sends), and so
does **R** during a run; a *Sound off* line under the alerts says so, with a
button to turn it back on.
`?sound=off` and `?voice=off` in a link turn them off for that page only.

![Bridge layout in the Çanakkale Strait: the 1915 Çanakkale Bridge out of the window, the OpenStreetMap and EMODnet chart on the ECDIS and the strait on the radar](docs/readme/areas-canakkale.webp)
*The Çanakkale Strait and the 1915 Çanakkale Bridge.*

## Development

Bug reports, ideas and pull requests: [CONTRIBUTING.md](CONTRIBUTING.md). Security problems:
[SECURITY.md](SECURITY.md). Accessibility: [ACCESSIBILITY.md](ACCESSIBILITY.md).

No build step. Serve the folder over HTTP (modules and the service worker do
not run from `file://`):

```sh
npx serve .            # or any static server
npm run check          # syntax, shared-file hashes and node tests
npm run test:browser   # Playwright: setup, both areas, ECDIS, radar, 3D, controls, layouts, offline, two-tab multiplayer
BROWSER_ENGINE=firefox npm run test:browser   # Firefox smoke: the session, the displays, the keys, ECDIS and radar controls
node tests/frame-time.mjs   # by hand, on a real GPU: frame times per FX tier (see Frame time)
```

The page loads the site's netplay from `/games/netplay.js`. The tests serve a
pinned copy (`tests/vendor/netplay.js`, hashed in `tests/vendor/MANIFEST.json`);
after a netplay change on the site, `npm run sync:netplay -- ../mrhakan.github.io`.

`js/colreg/` is an exact copy of colreg3d's modules, locked by
`js/colreg/MANIFEST.json`. Do not edit it here: change colreg3d, then
`npm run sync:colreg -- ../colreg3d`; `npm run check` fails on any drift.

When a shipped file changes, bump `APP_VERSION` in `sw.js`, `js/main.js`,
`index.html` and `package.json` (a test checks they agree), and add new files
to the service worker's `APP_SHELL` (a test walks the imports). Area data
(`data/areas/`, all but `previews.json`) is not in the shell: it is cached on
first use and kept across versions until `AREAS_VERSION` in `sw.js` changes;
after rebuilding an area, set it to the hash `npm test` reports.

| Path | Contents |
|---|---|
| `js/main.js` | App shell: setup, layouts, conning, frame loop |
| `js/sim.js` | Session: fixed 0.25 s steps, own ship, traffic, results, the run's recording (no DOM) |
| `js/exercise.js` | Briefing, recorder, alert events, assessment criteria, training hints (no DOM) |
| `js/replay.js` | The debrief's bird's-eye replay |
| `js/rewind.js` | Rewind: the bridge's inputs logged, and a run made again from its seed up to a moment (no DOM) |
| `js/sar.js` | Search and rescue (IAMSAR): search objects and their leeway, the drifted datums, probable error and the area to search, the track spacing and the SS, VS and PS patterns; sources in `docs/SAR.md` (no DOM) |
| `js/panes.js` | The bridge layout's dividers, and panels in their own windows |
| `js/screens.js` | One-click layouts over one, two or three screens (Window Management API where allowed) |
| `js/input.js`, `js/controls.js` | Key map and controller axes (no DOM); the dialog that changes them |
| `js/steering.js` | Steering modes: hand, non-follow-up, autopilot with off-heading alert (no DOM) |
| `js/passage.js` | Mariner's objects of the passage plan: AUTO's from the route and the safety contour, the alerts, the route check (no DOM) |
| `js/vdr.js` | The run's VDR record (JSON) and bell book (text) for the debrief's exports (no DOM) |
| `js/blind.js` | The blind replay file: the run with names and scores taken out, and read back (no DOM) |
| `js/blind-viewer.js` | The blind replay viewer opened from New session |
| `js/faults.js` | Faults on own ship: steering control, jammed rudder, blackout, GNSS lost or spoofed, a wandering gyro; the steering pumps; the ECDIS position (no DOM) |
| `js/compass-error.js` | The compass error by the sun's azimuth: the sun from the date, the time and her position, the gyro's steady error, the bearings, the compass error book, the correction and the debrief rows (no DOM) |
| `js/almanac.js` | The sky for a date and UTC: the sun, the moon, the planets and 58 navigational stars (GHA, declination, magnitude), ported from SHIP-STUFF's compass error calculator |
| `js/celestial.js` | Sight reduction: altitude and azimuth, the sextant altitude corrections (index error, dip, refraction, semi-diameter, parallax), the intercept, position lines run up, the fix and the noon latitude |
| `js/celestial-drill.js` | The celestial navigation drill: the GNSS lost and her DR out, the run's time for the sky, the sextant's arc and its index error, the sights, the fix, the ECDIS plot and the debrief rows |
| `js/sextant3d.js` | The sextant on the chart table in the celestial navigation drill |
| `js/sextant-tool.js` | The sextant in her hand: the arc, the index arm and the drum worked with the pointer, the rays through it, and how the image swings when it is rocked |
| `js/handover.js` | Taking over the watch: the second officer's handover with one thing that may not agree, the checks, the queries, the takeover and when it should wait, and the debrief rows (no DOM) |
| `js/sea-trials.js` | Sea trials (IMO MSC.137(76)): the turning circle, zig-zag and stop meters the tests share, the standards, the drill's approach and order checks, and its debrief rows (no DOM) |
| `js/steer-test.js` | The steering gear test before departure: the runs timed by the pumps running, NFU and the autopilot, the steering gear room, the report and its debrief rows (no DOM) |
| `js/emergency-steering.js` | The emergency steering drill: the bridge's steering lost, the man sent aft, local control, helm orders by telephone repeated back, the fault cleared, bridge control again, the log and the debrief rows (no DOM) |
| `js/signals.js` | Manoeuvring and warning signals (Rule 34): the patterns and meanings, the traffic's signals and manoeuvring lights, the strait's bends from the chart, her own signals judged, the signals drill and its debrief rows (no DOM) |
| `js/signals3d.js` | The traffic's manoeuvring lights in 3D: a small pool of all-round white lights lent to the ships whose light is flashing |
| `js/identify.js` | Identifying the vessels in sight: the statuses joined to the traffic, what is seen of a vessel (her lights in their arcs and ranges, her shapes, the side of her), the answers by sight and by her fog signal, and the debrief rows (no DOM) |
| `js/areas/areas.js` | Area loading, the Istanbul and Çanakkale scenarios (axis, lanes, current, traffic) |
| `js/berths.js` | The areas' berths: the quay, its bollards, the depth alongside and what ship it takes, the dredged water (no DOM) |
| `js/fenders.js` | A quay's fenders against her hull: their forces, her landings graded, damage past their rating (no DOM) |
| `js/tugs.js` | The tugs on her: bollard pull from her displacement, the master's orders in SMCP, their lines and pull as forces (no DOM) |
| `js/net/towline.js` | A trainee's tug's line to another ship in a multiplayer exercise: passed in reach at her speed, the host's spring with slack and damping, its pull on both hulls, parted when snatched (no DOM) |
| `js/berthing.js` | The berthing drill: her start on the way in, the tugs she is given, alongside and stopped, the debrief rows (no DOM) |
| `js/ecdis.js`, `js/chart/*` | ECDIS station, S-52 rules, chart renderer, projection, contour builder |
| `js/radar.js` | Radar echo model and PPI |
| `js/drag.js` | The chart and the radar picture worked by hand: drag, two fingers, the wheel's steps |
| `js/targets.js`, `js/ais.js`, `js/arpa.js` | CPA/TCPA, AIS transponders and receiver, radar plots, target tracking and AIS–TT association (no DOM) |
| `js/target-symbols.js` | Target symbols and target data shared by the radar and the ECDIS |
| `js/view3d.js`, `js/terrain3d.js` | 3D bridge window and textured coastal terrain material |
| `js/sea3d.js`, `js/sea-short.js` | The sea of full FX in place of colreg3d's water: the grid, the wave tiles worked out on the GPU each frame, foam and light; and its short waves from the wind, with the same sum for what floats (no DOM) |
| `js/land-cover.js`, `js/cover3d.js` | The towns and woods on the land: where they stand (no DOM), and how the 3D window draws them |
| `js/net/*` | Multiplayer: wire formats, the host's world and seats, a station's mirror of the traffic and its clock, the host's and a station's sides of an exercise, the netplay link (no DOM); the instructor's overview, cards and debrief table (`overview.js`) |
| `scripts/` | Chart build, Istanbul and Çanakkale data fetch, colreg3d and netplay sync |
| `js/fx-watch.js` | Full FX too slow for the machine: the frames watched, Lite FX offered once (no DOM) |

### Frame time

The targets, on a laptop GPU at 1366×768:

| FX | Median frame | 95th percentile |
|---|---|---|
| Full | 16.7 ms (60 a second) | 33 ms |
| Lite | 33 ms (30 a second) | 33 ms |

`tests/frame-time.mjs` measures them by hand. It opens the Istanbul Strait by
day and by night, Full and Lite, in the 3D window and in the bridge view (window,
ECDIS, radar and conning), on the machine's GPU: Metal on a Mac, Direct3D 11 on
Windows, OpenGL elsewhere (`--gpu=vulkan` for another back end). It waits for the models, warms up for 5 s, records
20 s of frames and writes `test-results/frame-time-<gpu>.json`. CI does not run
it: CI renders with SwiftShader on a CPU, and its frame times say nothing about a
GPU.

Measured on an Apple M5 Pro (Metal, Chromium 151, a 2× screen), 20 s per row.
Headless Chromium paces frames at the screen's 120 Hz, so the frame column
shows dropped frames but not the headroom. The GPU and CPU columns show it.

| View | FX | Frame median / p95 | GPU, 3D render | CPU, all frame work | Draw calls | Triangles |
|---|---|---|---|---|---|---|
| Window, day | Full | 8.3 / 8.7 ms | 2.6 / 6.8 ms | 1.4 / 2.8 ms | 303 | 666 k |
| Window, day | Lite | 8.3 / 9.2 ms | 1.0 / 2.2 ms | 1.3 / 2.6 ms | 242 | 222 k |
| Window, night | Full | 8.3 / 9.2 ms | 3.0 / 8.5 ms | 1.6 / 3.9 ms | 308 | 665 k |
| Window, night | Lite | 8.3 / 8.8 ms | 1.1 / 1.9 ms | 1.3 / 2.9 ms | 250 | 222 k |
| Bridge, day | Full | 8.3 / 8.5 ms | 2.5 / 6.5 ms | 1.7 / 2.8 ms | 315 | 762 k |
| Bridge, day | Lite | 8.3 / 9.3 ms | 1.2 / 2.0 ms | 1.4 / 2.5 ms | 250 | 252 k |
| Bridge, night | Full | 8.3 / 8.7 ms | 2.9 / 7.2 ms | 1.7 / 2.9 ms | 321 | 762 k |
| Bridge, night | Lite | 8.3 / 9.3 ms | 1.2 / 2.1 ms | 1.6 / 2.7 ms | 258 | 251 k |

The table was measured before 0.84.0 and has not been measured again. Since then only what is in the view and
short of the fog is drawn (`js/cull3d.js`, `js/aids3d.js`). The same start in the window at night, on the
software renderer with its smaller model set: 302 draw calls before and 77 now; in fog 294 and 35. Off Singapore
by day, 1.38 million triangles before and 162,000 now; off Dover 952,000 and 177,000.

The sea of Full FX is new since 0.100.0 and has not been timed on a GPU yet. It draws about as many triangles as the
water before it and more work a pixel: on the software renderer at 1366×768 in the Istanbul Strait by day a picture took
0.78 s against 0.55 s, and its wave tiles 0.05 s. `tests/frame-time.mjs` gives the tiles' GPU time beside the picture's
(`sea tiles`).

At night, Full's p95 is 8.5 ms of GPU time. That is under a 120 Hz frame and
half of the Full target. The same run with `--gpu=swiftshader --dpr=1` is only
a reference: Full takes 0.85 to 1.1 s a frame and Lite 67 to 83 ms in the
window. A software renderer also loads one model set fewer than a GPU: the
standard set in Full, and none in Lite.

Phones and weak laptops were not on hand, so these targets cover only what
could be measured. Two guards hold the line where a GPU is not on hand:

- **CI**: the browser suite's 3D window step checks the whole scene's draw calls
  and triangles per FX tier (`FRAME_BUDGET` in `tests/browser.mjs`), not
  wall time. A PR that needs more raises the budget and quotes the probe's
  numbers in its body.
- **In the page**: when Full draws the 3D view under 30 frames a second, the
  status line offers Lite FX, once per machine. This happens when more than half
  of 5 s of frames are over 33 ms after the first 10 s (`js/fx-watch.js`). A
  URL `fx`, a stored FX choice or a multiplayer exercise turns it off.

## Roadmap

1. **M1** — ECDIS, radar and 3D bridge over both areas.
2. **M2** — IALA buoyage and lights in full, Chart 1 symbol browser.
3. **M3** — Route planning, cross-track distance, ECDIS alarms.
4. **M4** — AIS reports, target tracking (TT/ARPA), Imazu encounters.
5. **M5** — Loading and stability, squat and dynamic UKC.
6. **M6** — Exercise flow: briefing, familiarisation, training and assessment modes, debrief with replay.
7. **M7** — Controls: graded helm orders, NFU and autopilot, engine order against output, bearings from the window, radar trial manoeuvre, BAM alert sounds, keys sheet.
8. **M8** — Resizable panes, and the ECDIS, radar and conning panels in their own windows.
9. **M9** — Keys of the trainee's choice and controllers: helm wheel, engine lever, buttons.
10. **M10** — Restricted visibility: a fog bank, fog signals (Rule 35) and the sound reception indicator, signals heard from the traffic, Rule 19(e) and safe speed in the debrief.
11. **M11** — The Çanakkale Strait: a northbound transit through the Narrows and round Nara Burnu, the exercise's lanes, the south-west going current, the 1915 Çanakkale Bridge.
12. **M12** — Man overboard: the MOB mark, the Williamson, Anderson and Scharnow turns, the rescue boat.
13. **M13** — Weather: rain and heavy rain that close the visibility in, radar rain clutter and the FTC control, rain in the ARPA's plots, and the visibility, sea and rain changed during the run.
14. **M14** — Anchoring: ground tackle from the Equipment Number, the cable as a catenary, the windlass, a drill in a berth and the anchor watch.
15. **M15** — Multiplayer: an instructor and up to six ships in one exercise over the site's netplay, each trainee on her own bridge and every ship in the others' traffic: the muster and the exercise over netplay, joining late, dropping out and coming back, the referee, the end, the instructor station and the VHF, sound signals between the ships, the instructor's target ships, the traffic round each group of ships on a shared sea, one clock by every ship's leave and the weather round one ship.
16. **M16** — From a watchkeeper's notes: the echo sounder and its setup drill, the chart start screen, the GMDSS station (Inmarsat-C, NAVTEX, VHF DSC), VTS reports and a ship constrained by her draught in the Sandettie deep-water route with four scripted crossings.
17. **M17** — Berths: quays with bollards and dredged water, fenders, tugs and the bow thruster, a berthing drill, a trainee's tug on another ship's line in multiplayer, and the quay, the tugs, their lines and their wash in 3D.
18. **M18** — Search and rescue (IAMSAR): the search objects and their drift, SART and AIS-SART on the radar and ECDIS, the ECDIS search planner, the drill and its debrief, on-scene coordination in multiplayer, and the life raft, the person in the water, their lights, flares and sea dye in 3D; and a helicopter MEDEVAC by winch (IAMSAR Vol. III), from the rendezvous call to the stretcher aboard, with the helicopter, its wire and the winching area in 3D.
19. **M19** — Watchkeeping duties: the radar's acquisition zones, the steering gear test before departure (SOLAS V/26), taking over the watch (STCW A-VIII/2) and the compass error by the sun's azimuth, with the sun in 3D where it stands; the compass error by the sun's amplitude and by Polaris, the moon and the planets, Polaris for latitude and an unknown star identified; the manoeuvring and warning signals between vessels in sight (Rule 34), heard from the traffic and given by her, with the manoeuvring light in 3D and a drill in the Bosphorus; parallel indexing, planned with the passage and kept on the radar; coastal navigation, fixing her by bearings and radar ranges with the GNSS lost; and a tropical cyclone watch on the open ocean (the glass, the warnings, the semicircle, the 1-2-3 plot and the avoiding action).
    Heavy weather: handling her in a storm, the master's course and speed plot and a drill on the open sea.
    Bridge emergencies: an engine room fire and flooding after contact.

## License

Bridge 3D is free software under the GNU General Public License, version 3
(see `LICENSE`). Third-party material — Three.js (MIT), colreg3d's adapted
captv89 material (MIT) and Imazu data (CC BY 4.0), OpenStreetMap (ODbL),
EMODnet (CC BY 4.0) and GEBCO (public domain) data, the S-52 colour values — is listed in
`THIRD_PARTY_NOTICES`. The Istanbul, Çanakkale, Gibraltar, Dover, Singapore, Zhoushan, Gulf of Izmit and Suez Canal area
files are derivative databases under the ODbL 1.0.
