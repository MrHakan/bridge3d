# bridge3d: rules brief (sourced)

Compiled 2026-12-05 by @ai-research-hub. Each fact was read in the primary text listed under **Sources** for its topic, unless it carries ⚠, which means unverified, from a secondary source, or our own inference. All symbol and colour rules here are descriptions, not artwork: draw your own symbols and copy no vendor (Furuno etc.) graphics or trademarks.

---

## 1. IHO S-52: chart presentation

**Colour tables (S-52 §4.2.5–4.2.6).** An ECDIS must offer three tables:
- **DAY** has a white background, chosen because maximum background luminance gives the best contrast in near-washout sun.
- **DUSK** has a black background. The mariner may also use it by day.
- **NIGHT** must emit strictly limited light. An optional 0.9 ND filter (8× attenuation) is allowed.
- When to use each: Day in bright sun, Day or Dusk for general daylight, Dusk at twilight, Night on a darkened bridge. Never dim the Day table for night use, because chart information disappears.
- Test ambient light levels (§5.2.3.3): Day 200 cd/m², Dusk 10 cd/m², Night darkness.
- The operational CIE x,y,L values are in **PresLib Annex A**. S-52 Table 2 is a condensed version "for explanation only". ⚠ We have not extracted the exact values; convert xyL to sRGB ourselves.

**Colour tokens (S-52 Table 3).** Use these as palette keys:

| Token | Colour | Use |
|---|---|---|
| DEPDW / DEPMD / DEPMS / DEPVS | white(day)/black · blue · blue · blue | Deep, medium-deep, medium-shallow, very-shallow water fill |
| DEPIT | yellow-green | Intertidal (drying) |
| DEPSC / DEPCN | grey conspic / grey | Own-ship safety contour / other contours |
| NODTA | grey | No-data area. It is drawn first over the whole screen, with the AP(NODATA03) pattern |
| LANDA / CSTLN | brown / grey conspic | Land / coastline (high-water line) |
| ISDNG / DNGHL | magenta conspic / red | Isolated danger (automatic) / danger highlight set by the mariner |
| CHMGD, CHMGF / TRFCD, TRFCF | magenta | Dangers / routeing features (conspic, faint) |
| LITRD / LITGN / LITYW | red / green / yellow | Light flares and sectors |
| SHIPS / PSTRK / SYTRK | black-white / black-white / grey | Own ship and vectors / past track, primary / past track, secondary |
| PLRTE / APLRT | red conspic / orange | Planned route / alternate route |
| CURSR | orange | Cursor, EBLs and VRMs |
| ARPAT / RESBL | blue-green / blue | ARPA target and vector / reserved for AIS and VTS |
| NINFO / ADINF / CHCOR | orange / yellow / orange | Navigator's info / added info / manual chart corrections |
| SNDG1 / SNDG2 | grey / black-white | Soundings deeper than the safety depth / equal to or shallower than it |
| RADHI / RADLO | green | Radar video, high / low echo |

**Display categories (S-52 §2.3.3–2.3.3a + MSC.530(106) App. 2).**
- **Display Base** is never removable. It is *not* sufficient on its own, so there must be no "Display Base only" option. It contains: coastline (HW); own-ship safety contour; isolated underwater dangers shallower than the safety contour that lie in safe water; isolated dangers in safe water (fixed structures, overhead wires); scale, range and north arrow; units of depth and height; display mode.
- **Standard Display** is Display Base plus: drying line; buoys, beacons, other AtoN and fixed structures; fairway and channel limits; visual and radar-conspicuous features; prohibited and restricted areas; chart-scale boundaries; cautionary-note indication; routeing systems and ferry routes; archipelagic sea lanes.
- **All Other Information** is shown on demand, e.g. spot soundings, cables and pipelines, details of isolated dangers.
- The mariner may remove anything except Display Base and may add from Other. Once the selection changes, the screen "no longer shows the IMO Standard Display", which triggers the indication *Customized display* (MSC.530 App. 5). The category of each object comes from PresLib look-up table field 6. Only categories of mariner's objects may be overridden.
- The north arrow goes at the top left, just clear of the scale bar.

**Safety contour and depth (S-52 §3.2.2).**
- The mariner picks the safety contour *from the contours present in the SENC*. It is double-coded: a thick DEPSC line plus a change of depth shade.
- If the chosen value is not in the SENC, use the **next deeper contour** and tell the mariner. Repeat this every time the ship moves onto a new chart.
- If the mariner selects nothing, the safety contour **defaults to 30 m**. This raises the indication *Default safety contour* (MSC.530 App. 5, §5.8.3).
- The safety depth is used when no suitable contour exists: soundings at or below it use SNDG2, deeper ones SNDG1.
- Isolated dangers at or shallower than the safety contour that lie in safe water get the magenta ISDNG symbol. The mariner may extend this to the water between the safety contour and 0 m.
- The logic is in PresLib Part I §13, conditional procedures **DEPCNTnn** and **SEABEDnn**.

**Two-shade vs four-shade.**
- Two-shade: DEPDW deeper than the safety contour, DEPVS shallower, DEPIT drying. At night only these three can be told apart, and only by contrast with each other, so the "depth less than safety contour" pattern is optional but *strongly recommended* (it is a mariner's option).
- Four-shade is an optional PresLib feature, not required by IMO or IEC. It adds a mariner-selected deep and shallow contour: DEPDW deeper than the deep contour, DEPMD from deep contour to safety contour, DEPMS from safety contour to shallow contour, DEPVS from shallow contour to 0 m, plus DEPIT.
- Suggested defaults: **deep contour 30 m, shallow contour 2 m** (0–2 m is "water accessible to small craft").

Sources: **IHO S-52**, *Specifications for Chart Content and Display Aspects of ECDIS*, Ed. 6.1(.1), Oct 2014 with clarifications to June 2015. https://iho.int/uploads/user/pubs/standards/s-52/S-52%20Edition%206.1.1%20-%20June%202015.pdf · **IMO MSC.530(106)**, App. 2 & 5 (see §3).

---

## 2. Symbols: SN.1/Circ.243/Rev.2 (as carried into IEC 62288)

IEC 62288 Ed. 3.0 (2021-12, +AMD1:2024) supports MSC.191(79) and SN.1/Circ.243 (rev. June 2019). Its Annex A follows the circular's symbols, and Ed. 3 moved alert indications to IEC 62923-1. ⚠ We did not read the paid IEC text. Everything below comes from the free IMO circular and MSC.191(79), so IEC-only pixel sizes and line widths are **not** covered.

**Own ship (Table 1).**
- True-scale outline at the reference position, oriented by heading. Used at small ranges.
- **Double circle** at the reference position. This is optional if the heading line plus beam line are shown.
- Radar antenna position: a cross on the outline.
- Heading line: solid, thinner than the speed vector, drawn to the bearing ring.
- Beam line: solid, fixed length (optionally adjustable), centred on the reference point.
- Speed vector: **dashed** (short dashes, gaps about 2× the line width). **Time ticks** may be marked as short crossing lines. Optionally one arrowhead means water-stabilised and two mean ground-stabilised. A curved path predictor is allowed.
- Past track: a thick line for the primary position source, a thin line for the secondary. Time marks are optional.

**Radar tracked targets (Table 2).**
- Tracked target: a filled or open circle with a dashed vector (time ticks optional).
- Dangerous: a **bold red** solid circle with its vector, **flashing until acknowledged**.
- In acquisition: circle segments. Auto-acquired targets get bold red segments that flash until acknowledged.
- Lost: bold lines across the circle, flashing until acknowledged.
- Selected: a square drawn by its corners.
- Past positions: dots equally spaced in time.
- Reference target: a large **R** (R1, R2…).
- Test target: a large **X**.

**AIS (Table 3).**
- *Sleeping*: an acute isosceles triangle oriented by heading (COG if there is no heading). The reported position sits at the centre, half-way up the triangle. It is smaller than the activated symbol. With neither heading nor COG, the triangle points screen-up with one line crossed through it.
- *Activated*: the same triangle plus a dashed COG/SOG vector (time ticks optional). The solid heading line is 2× the triangle length and starts at the apex. A fixed-length **turn flag** shows rate of turn. A curved path predictor is optional.
- *Dangerous*: a bold red solid triangle with its vector, flashing until acknowledged.
- *Lost*: the triangle with a bold solid cross, oriented to the last known value, with the cross in fixed orientation. It flashes until acknowledged and has no vector, heading or ROT.
- Selected: a corner-square. A true-scale outline may be added at low ranges.
- Associated AIS and radar targets: by default show the **activated AIS** symbol and AIS data. The user may switch to the radar symbol (MSC.191 §6.4.8.1).
- Lost-target behaviour: the symbol disappears when the signal returns or after the alarm is acknowledged (MSC.191 §6.4.7.4). A CPA/TCPA alarm means the target gets the dangerous symbol (§6.4.7.2).

**Other (Table 5).**
- **EBL**: a dashed line. **VRM**: a circle. Each additional EBL or VRM must look different from the primary one.
- **Cursor**: a crosshair, in two variants, one with an open centre.
- Range rings: solid circles.
- Monitored route: a dashed bold line with waypoints as circles. Planned or alternate route: a dotted line with waypoints as circles.
- Trial manoeuvre: a large **T**. **Simulation mode: a large S on screen.** Since bridge3d is a simulator, consider showing it.

**Colour coding (MSC.191(79) §5.5–5.7).**
- Red is reserved for alarm-related information, and flashing is reserved for *unacknowledged alarms*. Colour must always be combined with shape or size.
- Low integrity is yellow; invalid is red.
- States: unacknowledged alarm is red, flashing and audible; acknowledged alarm is red and steady, audible suppressed; warning (important indication) is yellow and silent; normal shows nothing or, optionally, green.

Sources: **IMO SN.1/Circ.243/Rev.2**, 14 Jun 2019 (+Corr.1). https://wwwcdn.imo.org/localresources/en/OurWork/Safety/Documents/IMO%20Documents%20related%20to/SN.1-Circ.243-Rev.2%20+%20Corr.1.pdf · **IMO MSC.191(79)**, adopted 6 Dec 2004. https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MSCResolutions/MSC.191%2879%29.pdf · **IEC 62288:2021** Ed. 3.0 (scope only). https://webstore.iec.ch/en/publication/64659

---

## 3. ECDIS performance standard + bridge alert management

**Which ECDIS PS applies.**
- **MSC.232(82)** covers ECDIS installed from 1 Jan 2009 to before 1 Jan 2026.
- **MSC.530(106)**, adopted 7 Nov 2022, may be used from 1 Jan 2026 and is required from 1 Jan 2029.
- → Implement **MSC.530**, which is aligned with BAM. The table also shows the older 232 priorities.

Paragraph numbers are MSC.530(106). MSC.232 numbers some of these differently (its App. 5: 11.4.8–11.4.10).

| Condition | MSC.530(106) | MSC.232(82) |
|---|---|---|
| Safety contour (11.4.3): within a time **or distance** set by the mariner, own ship will pass closer than a user-set distance to it. A permanent indication shows if this alarm is deselected | **Alarm** | Alarm ("will cross safety contour" within a set time) |
| Area with special conditions (11.4.4; list below). A permanent indication shows any deselected category | Warning / caution / indication (mariner's choice) | Alarm or indication |
| Deviation from route: cross-track (XTD) limit exceeded (11.4.5) | **Alarm** | Alarm |
| Danger on present course and speed: obstruction, wreck or rock shallower than the safety contour, or an AtoN, within the set time/distance (11.4.6) | Warning / caution / indication | Indication |
| Position, heading or speed input lost (11.4.11) | Warning | Alarm |
| Approach to critical point (11.4.12) | Warning | Alarm |
| Different geodetic datum (11.4.13) | Warning | Alarm |
| ECDIS malfunction (13.2) | Warning or indication | Alarm or indication |

- **Indications (MSC.530 App. 5):** default safety contour; information overscale; larger-scale ENC available; info not shown due to scale minimum; different reference system; no ENC available; customized display; planned route closer than the set distance to the safety contour or to a specified area; monitored route (current or next leg) closer than the set distance; system test failure.
- **Areas with special conditions (App. 4):** traffic separation zone; inshore traffic zone; restricted area; caution area; offshore production area; areas to be avoided (charted and user-defined); military practice area; seaplane landing area; submarine transit lane; anchorage area; marine farm/aquaculture; PSSA.
- **Look-ahead.** Both the trigger time and distance are set by the mariner. ⚠ The IMO text does not define the look-ahead *geometry* (sector, cone or corridor), so that is our design choice. When the operator scrolls away to look ahead during route monitoring, all automatic functions must keep running, and one action must bring the view back to own ship (11.4.2).

**BAM, MSC.302(87) (adopted 17 May 2010).**
- **Priorities**: emergency alarm > **alarm** > **warning** > **caution**.
  - Alarm: needs immediate attention *and action* to avoid a hazard. An unacknowledged warning can also escalate into an alarm.
  - Warning: needs immediate attention for precautionary reasons; not hazardous yet, but may become so.
  - Caution: awareness of a condition that still needs attention beyond ordinary consideration.
- **Categories**:
  - A: decision support is needed at the task station, e.g. danger of collision or of **grounding**. So the anti-grounding alerts are Cat A, and the operator acknowledges them at the ECDIS.
  - B: the CAM-HMI shows enough information.
  - C: cannot be acknowledged on the bridge.
- **Alarm**: when it starts, sound an audible signal, show the visual flashing, and give a detailed message. Acknowledging it makes the visual **steady** until the condition is rectified. The audible stops on acknowledgement or rectification. It may be **temporarily silenced**, but if a Cat A/B alarm is still unacknowledged after **30 s** the sound restarts. For CPA/TCPA alarms the visual may stop once the condition is rectified.
- **Warning**: a *momentary* audible signal plus flashing visual. Once acknowledged it stays steady until rectified. If it stays unacknowledged it must be repeated, or escalated to an alarm, within **≤5 min**.
- **Caution**: a steady visual with a message. It needs no acknowledgement and clears itself when the condition is rectified.
- **Acknowledgement and silence**: only one alert can be acknowledged at a time (§9.9). A single action silences all audible signals (§9.10). The CAM-HMI shows at least 20 recent alerts (§9.11).
- **Colours**: alarm red, warning yellow (MSC.191 §5.7.1). ⚠ The caution colour and the BAM icon set are in IEC 62923-1/-2, which we did not read.

Sources: **IMO MSC.530(106)**, 7 Nov 2022. https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MSCResolutions/MSC.530%28106%29.pdf · **IMO MSC.232(82)**, 5 Dec 2006. https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MSCResolutions/MSC.232%2882%29.pdf · **IMO MSC.302(87)**, 17 May 2010. https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MSCResolutions/MSC.302%2887%29.pdf

---

## 4. IALA Maritime Buoyage System

**Regions.**
- Lateral marks use **red = port and green = starboard** in **Region A**. **Region B** reverses this.
- The conventional direction of buoyage is either the direction taken when approaching from seaward, or a direction set by the competent authority (generally clockwise around land masses). Charts must show it. Numbering: even numbers on red marks, odd on green.
- ⚠ R1001 shows the region boundaries only on a map, which we did not extract. The usual reading: Region B = the Americas, Japan, Republic of Korea and the Philippines; Türkiye is in Region A.

| Mark | Colour | Shape | Topmark | Light |
|---|---|---|---|---|
| Port (A) | Red | Can, pillar or spar | Red can | Red, any rhythm except Fl(2+1) |
| Starboard (A) | Green | Cone, pillar or spar | Green cone, point up | Green, any rhythm except Fl(2+1) |
| Preferred channel to starboard (A) | Red, one broad green band | Can/pillar/spar | Red can | Red Fl(2+1) |
| Preferred channel to port (A) | Green, one broad red band | Cone/pillar/spar | Green cone | Green Fl(2+1) |
| North cardinal | Black over yellow | Pillar/spar | 2 black cones, points up | W VQ or Q |
| East cardinal | Black, yellow band | Pillar/spar | 2 cones base-to-base | W VQ(3) 5s or Q(3) 10s |
| South cardinal | Yellow over black | Pillar/spar | 2 cones, points down | W VQ(6)+LFl 10s or Q(6)+LFl 15s |
| West cardinal | Yellow, black band | Pillar/spar | 2 cones point-to-point | W VQ(9) 10s or Q(9) 15s |
| Isolated danger | Black, one or more broad red bands | Pillar/spar preferred | 2 black spheres | W Fl(2) |
| Safe water | Red/white vertical stripes | Spherical, or pillar/spar with sphere topmark | Single red sphere | W Iso, Oc, LFl 10s or Mo(A) |
| Special | Yellow | Optional (must not be confused with lateral) | Yellow X | Yellow, any rhythm not reserved for cardinal, isolated danger, MAtoN or safe water |
| Emergency wreck | Blue/yellow vertical stripes (4–8) | Pillar/spar | Upright yellow cross | Bu/Y alternating: 1 s blue, 1 s yellow, 0.5 s eclipse; racon Morse "D" |

- Flash rates: VQ = 120 or 100 flashes/min; Q = 60 or 50 flashes/min.
- In Region B, swap red and green for lateral and preferred-channel marks (Tables 2 and 4).

Source: **IALA R1001**, *The IALA Maritime Buoyage System*, Ed. 2.0, June 2023. https://www.iala.int/product/r1001/ (PDF copy read: https://raw.githubusercontent.com/IALAPublications/Recommendations/main/R1001%20Ed2.0%20The%20IALA%20Maritime%20Buoyage%20System%2C%20June%202023.pdf)

---

## 5. Istanbul Strait (Bosphorus)

**Legal basis.**
- The 1998 *Türk Boğazları Deniz Trafik Düzeni Tüzüğü* (BKK 98/11860 of 8 Oct 1998, RG 6 Nov 1998 No. 23515) was **repealed**.
- It was replaced by the *Türk Boğazları Deniz Trafik Düzeni Yönetmeliği* (Presidential Decision 1426, RG **15 Aug 2019** No. 30859), amended by Decision 3305 (RG 16 Dec 2020; Arts 26, 37, Annex 1.4, Annex 2(2), Map 9).
- ⚠ We did not read the Operational Instructions dated 7 May 2020, which the VTS guide references. The 2024 version URL on denizcilik.uab.gov.tr returned 404.

**Definitions (Art. 3).**
- *Large vessel*: LOA ≥ 200 m.
- *Deep-draught vessel*: draught ≥ 15 m.
- *Difficulty navigating in the lanes*: LOA ≥ 150 m or draught ≥ 10 m.
- Strait limits: north is the line from Anadolu Feneri to Türkeli Feneri; south is the line from Ahırkapı Feneri to the Kadıköy İnciburnu breakwater light.

**TSS (Arts 4, 34, Annex 1).**
- The scheme is laid out under COLREG Rule 10, adopted by IMO, and uses WGS 84.
- Northern TSS boundary: 41°16.330'N 028°54.974'E → 41°20.944'N 028°54.974'E → 41°20.944'N 029°15.974'E → 41°13.830'N 029°15.974'E.
- Southern boundary: a line from a point 2 nm south of Büyükçekmece Bababurnu to Yelkenkaya Light.
- The lane polygons are listed in Annex 1.1 and onward; extract them from the mevzuat PDF.

**Traffic rules.**
- **Speed (Art. 14)**: 10 kn over ground. A ship may go faster if it cannot otherwise keep steerage, after informing VTS and while avoiding damaging wash.
- **Overtaking (Art. 15)**:
  - Don't overtake unless it is necessary. Ships going the same way keep **≥ 8 cables** apart (VTS may increase this).
  - Slow ships keep to the starboard side of their lane and let faster ships pass.
  - An overtaking ship first asks VTS, then informs the ship ahead, and completes the pass on one course.
  - **No overtaking between Vaniköy and Kanlıca.**
- **Lanes (Art. 22)**: keep in the lane for your direction. **Deep-draught ships** show 3 all-round red lights in a vertical line by night and a cylinder by day. Other ships give way to them at crossings and junctions (Art. 23).
- **Local traffic (Art. 35)**: inside the strait limits, ferries and local craft cross the lanes by the shortest route and keep out of the way of transiting ships. COLREG still applies if there is risk of collision.
- **Current (Art. 36)**:
  - Surface current **> 4 kn**, or *orkoz* (counter-currents caused by the lodos, the SW wind): ships carrying dangerous cargo, large ships and deep-draught ships whose manoeuvring speed is ≤ 10 kn must wait.
  - **> 6 kn**, or strong orkoz: those same categories must wait whatever their speed.
  - Other ships may pass with tugs as VTS directs.
- **Visibility (Art. 37)**:
  - ≤ 2 nm: radars on.
  - ≤ 1 nm: traffic one way only, and dangerous-cargo, large and deep-draught ships are not admitted.
  - ≤ 0.5 nm: the strait is closed in both directions.
- **Air draught (Art. 33)**: ships with ≥ 58 m may not pass; ships with 54–58 m get a tug escort.
- **Steering light (Art. 13)**: ships whose bridge is more than 150 m from the stem carry a screened, non-white bow steering light visible only from the bridge.

**VTS sectors (TSVTS User's Guide, DG Coastal Safety, rev. 2020).** From north to south:

| Sector | Ch | Southern limit |
|---|---|---|
| Türkeli | 11 | Line from Anadolu Kavağı (41°10.71'N 029°05.19'E) to Dikilitaş Lt (41°10.97'N 029°04.73'E) |
| Kandilli | 12 | 15 July Martyrs' Bridge |
| Kadıköy | 13 | 40°52.5'N 029°13.8'E – 40°48.5'N 029°09.0'E – 40°50.3'N 028°52.0'E – 40°55.1'N 028°43.4'E – 40°58.2'N 028°43.4'E |
| Marmara | 14 | Western limit 40°41.0'N–40°51.6'N along 028°10.0'E |

- Other channels: VHF 06 emergency, 67 weather and general broadcasts, 71 pilotage.
- Ships of 20 m or more give a position report 5 nm before the entrance and call-point reports at the designated points.
- ⚠ Older guides list a "Kavak" sector; use the 2020 layout.

**Surface current.**
- The strait has a two-layer exchange: brackish Black Sea water flows **south** at the surface and saline Marmara water flows north underneath.
- ADCP measurements from 2008–09: near-surface current **often > 2.0 m/s (≈ 3.9 kn) in the south**, generally < 0.3 m/s in the north. The upper layer is about 39 m thick in the north and about 14 m in the south. The upper layer reversed during strong southerly winds (Jarosz et al. 2011).
- Review figure: typically 2–4 kn, up to 7 kn in strong northerlies. Strong southerlies weaken or reverse it ("Orkoz") (Essiz & Dagkiran 2017).
- ⚠ Trade press and pilot lore (SeaNews 2015), unverified. Use these as simulation parameters only:
  - The strongest set is at the Kandilli–Aşiyan narrows (≈ 698 m wide, ≈ 109 m deep off Kandilli) and around Akıntıburnu (the "Devil's Current").
  - North of Kandilli the current roughly halves, to about 2 kn.
  - Inshore northbound counter-currents run off Dolmabahçe/Beşiktaş toward Akıntıburnu, from İstinye to Köybaşı, and near Hünkar İskelesi. Eddies form where they meet the main stream (the Yeniköy/Köybaşı ~80° turn).
  - Orkoz occurs 3–4×/month from Dec to Mar and can reach 6–7 kn.
  - Verify against Admiralty NP24 or the Turkish Navy Office of Navigation, Hydrography and Oceanography (ŞHOD) pilot before treating any of this as fact.

**Lights (Directorate General of Coastal Safety (KEGM) light pages, read 2026-12-05).** Each entry gives character, nominal range and height above sea level.

| Light | Shore | Character | Range | Height |
|---|---|---|---|---|
| Türkeli (Rumeli) Feneri | EU | Fl(2) W 12s | 18 M | 58 m |
| Anadolu Feneri | AS | Fl W 20s | 20 M | 75 m |
| Dikilikaya | EU | Fl(2) G 10s | 10 M | 8 m |
| Anadolukavağı Kavak Burnu | AS | Fl(3) R 15s | 8 M | 16 m |
| Büyükdere | EU | Fl G 3s | 9 M | 10 m |
| Kireçburnu | EU | Fl(3) G 15s | 8 M | 11 m |
| Umurbank N buoy | — | VQ W 1s | 5 M | — |
| Paşabahçe | AS | Fl(3) R 15s | 9 M | 14 m |
| **Yeniköy** | EU | **Q(3) W 10s**, east-cardinal topmark | 6 M | 6 m |
| İstinye | EU | Fl(2) G 10s | 8 M | 14 m |
| Kanlıca | AS | Fl(2) R 10s | 8 M | 28 m |
| Rumeli Hisarı (Aşiyanburnu) | EU | Fl(3) G 15s | 10 M | 7 m |
| **Kandilli** | AS | **Fl R 3s** | 5 M | 27 m |
| Bebek | EU | Fl(2) G 10s | 5 M | 5 m |
| Arnavutköy (Akıntıburnu) | EU | Fl G 3s | 10 M | 11 m |
| Kuruçeşme | EU | Fl(3) G 16s | 10 M | 7 m |
| Çengelköy | AS | Fl(3) R 15s | 9 M | 13 m |
| Beylerbeyi | AS | Fl(2) R 10s | 10 M | 10 m |
| Defterdarburnu (Ortaköy) | EU | Fl(2) G 12s | 7 M | 13 m |
| Salıpazarı | EU | Fl(3) G 10s | 7 M | 13 m |
| **Kızkulesi** | — | **Fl WR 3s** (sectored; ⚠ sector bearings not published on the page) | 10 M | 11 m |
| **Ahırkapı** | EU | **Fl W 6s** | 15 M (⚠ the page's prose says 16 M) | 36 m |
| İnciburnu (Kadıköy) | AS | Iso W 4s | 13 M | 14 m |
| Fenerbahçe | AS | Fl(2) W 12s | 15 M | 25 m |
| Separation (TSS) buoy | — | Mo(A) W 8s | 7 M | 7 m |

- Pattern: European-shore lights are green and Asian-shore lights red. ⚠ Our inference: with Region A rules this means the conventional direction of buoyage runs **southbound, from the Black Sea**. Confirm on a chart.

Sources: **Türk Boğazları Deniz Trafik Düzeni Yönetmeliği** (2019, consolidated with the 2020 amendment). https://mevzuat.gov.tr/MevzuatMetin/21.5.1426.pdf · repeal of the 1998 Tüzük is stated in the preamble of Decision 1426 (same PDF); comparison note: https://denizhukuku.bilgi.edu.tr/media/document/2020/04/28/turk-bogazlari-deniz-trafik-duzeni-yonetmeligine-iliskin-bilgi-notu.pdf · **User's Guide of Turkish Straits VTS**, DG Coastal Safety, rev. 20 May 2020 (third-party mirror): https://www.mastership.com/upload/doc/vts-guide-revise-on-20th-may-2020.pdf · **Jarosz, Teague, Book & Beşiktepe (2011)**, "On flow variability in the Bosphorus Strait", *JGR Oceans* 116, doi:10.1029/2010JC006861 · **Essiz & Dagkiran (2017)**, IOP Conf. Ser. EES 95 042042, doi:10.1088/1755-1315/95/4/042042 · ⚠ SeaNews, "Currents of the Strait of Istanbul" (2015): https://www.seanews.com.tr/article/currents-of-the-strait-of-istanbul · **KEGM light pages** (IDs 114–164), e.g. https://www.kiyiemniyeti.gov.tr/yer-detay/114/TURKELI-(RUMELI)-FENERI · ⚠ The NGA Pub. 113 List of Lights (2026) cross-check was not possible because msi.nga.mil returned 503.
