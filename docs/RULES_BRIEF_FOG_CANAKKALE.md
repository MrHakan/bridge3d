# Bridge 3D rules brief #2: restricted visibility, sound signals, Çanakkale Strait

Training reference for a simulator. **Not for navigation.** Compiled 2026-12-07.

**Legend.** ✅ = read in the primary text cited (quotes are verbatim). ⚠ = secondary source, partial, or not verifiable from a primary source. Sources are listed at the end ([S…], [T…], [C…], [D…]).

COLREG wording below comes from the *International* column of the USCG Navigation Rules handbook [S1], which reprints COLREG 1972 as amended. The handbook uses US spelling ("maneuver"), and the IMO authentic text spells it "manoeuvre".

---

## A. Restricted visibility and sound signals

### A1. Rule 35: sound signals in restricted visibility ✅ [S1 Rule 35]
Applies "in or near an area of restricted visibility, whether by day or night".

| ¶ | Who | Signal | Interval |
|---|---|---|---|
| (a) | Power-driven vessel **making way** through the water | 1 prolonged | ≤ 2 min |
| (b) | Power-driven vessel underway, **stopped, no way** through the water | 2 prolonged, "interval of about 2 seconds between them" | ≤ 2 min |
| (c) | NUC, RAM, CBD, sailing vessel, fishing, towing or pushing. Sounded *instead of* (a)/(b) | 1 prolonged + 2 short | ≤ 2 min |
| (d) | Fishing vessel at anchor; RAM vessel at anchor carrying out her work. Sounded *instead of* (g) | as (c): 1 prolonged + 2 short | ≤ 2 min (as (c)) |
| (e) | Vessel towed (or the last of the tow), **if manned** | 1 prolonged + 3 short; "when practicable … immediately after the signal made by the towing vessel" | ≤ 2 min |
| (f) | Rigidly connected pushing unit | treated as a power-driven vessel → (a)/(b) | ≤ 2 min |
| (g) | **At anchor** | Bell rung rapidly for about 5 s. **≥ 100 m**: bell in the forepart, then **immediately** the gong rapidly for about 5 s in the after part. *May* add 1 short + 1 prolonged + 1 short "to give warning of her position and of the possibility of collision to an approaching vessel" | ≤ **1 min** |
| (h) | **Aground** | The (g) bell signal (and gong if required), **plus 3 separate and distinct strokes on the bell immediately before and after** the rapid ringing. *May* add "an appropriate whistle signal" | as (g): ≤ 1 min |
| (i) | 12 m ≤ L < 20 m | Not obliged to give the (g)/(h) bell signals; if not, "some other efficient sound signal" | ≤ 2 min |
| (j) | L < 12 m | Not obliged to give the signals above; if not, some other efficient sound signal | ≤ 2 min |
| (k) | Pilot vessel on pilotage duty | *May* add 4 short (identity signal) to (a), (b) or (g) | with the main signal |

**Equipment (Rule 33(a))** ✅ [S1]. A whistle is required at ≥ 12 m, a bell as well at ≥ 20 m, and a gong as well at ≥ 100 m. The gong's tone "cannot be confused with that of the bell". Manual sounding "shall always be possible".

**Bell and gong (Annex III §2)** ✅ [S1]:
- Level: ≥ 110 dB at 1 m.
- Bell mouth diameter: ≥ 300 mm for vessels ≥ 20 m.
- Construction: corrosion-resistant material, "designed to give a clear tone".
- Striker: a power-driven striker is "recommended", but manual operation must be possible. Striker mass ≥ 3 % of the bell's mass.

### A2. Rule 32: definitions ✅ [S1 Rule 32]
- **Short blast**: "a blast of about one second's duration".
- **Prolonged blast**: "a blast of from four to six seconds' duration".
- **Whistle**: any appliance that can produce the prescribed blasts and complies with Annex III.

### A3. Annex III §1: whistles ✅ [S1 Annex III §1(a)–(e)]
- **§1(a).** The fundamental frequency of every whistle lies within 70–700 Hz. Audibility is determined by the frequencies (fundamental and/or harmonics) in two bands: 180–700 Hz (±1 %) for L ≥ 20 m, and 180–2100 Hz (±1 %) for L < 20 m.
- **§1(b): fundamental frequency limits**

| Length L | Fundamental frequency |
|---|---|
| ≥ 200 m | 70–200 Hz |
| 75 m ≤ L < 200 m | 130–350 Hz |
| < 75 m | 250–700 Hz |

- **§1(c): intensity and audibility range.** Measured on the axis of maximum intensity at 1 m, in at least one 1/3-octave band.

| Length L | 1/3-octave band level at 1 m (dB re 2×10⁻⁵ N/m²) | Audibility range (nm) |
|---|---|---|
| ≥ 200 m | 143 | 2 |
| 75 m ≤ L < 200 m | 138 | 1.5 |
| 20 m ≤ L < 75 m | 130 | 1 |
| < 20 m | 120 (180–450 Hz) · 115 (450–800 Hz) · 111 (800–2100 Hz) | 0.5 |

- **Caveat (Note to §1(c), verbatim).** "The range of audibility in the table above is for information and is approximately the range at which a whistle may be heard on its forward axis with 90 percent probability in conditions of still air on board a vessel having average background noise level at the listening posts (taken to be 68 dB in the octave band centered on 250 Hz and 63 dB in the octave band centered on 500 Hz). In practice the range at which a whistle may be heard is extremely variable and depends critically on weather conditions; the values given can be regarded as typical but under conditions of strong wind or high ambient noise level at the listening post the range may be much reduced."
- **Obstructions.** §1(e) says to place the whistle "as high as practicable … in order to reduce interception of the emitted sound by obstructions". This is the only text in Annex III §1 that mentions obstructions.
- **§1(d) directional whistles.** Level is ≤ 4 dB below the on-axis level within ±45°, and ≤ 10 dB below in any other horizontal direction, "so that the range in any direction will be at least half the range on the forward axis".
- **§1(e) own-ship level.** "The sound pressure level of the vessel's own signal at listening posts shall not exceed 110 dB(A) and so far as practicable should not exceed 100 dB(A)". This is a useful ceiling for the sim's own-whistle mix.

### A4. Rule 19 (b), (d), (e) and Rule 6 ✅ [S1]
**Rule 19(a)** gives the scope: vessels "not in sight of one another when navigating in or near an area of restricted visibility".

> **19(b)** Every vessel shall proceed at a safe speed adapted to the prevailing circumstances and conditions of restricted visibility. A power-driven vessel shall have her engines ready for immediate maneuver.

> **19(d)** A vessel which detects by radar alone the presence of another vessel shall determine if a close-quarters situation is developing and/or risk of collision exists. If so, she shall take avoiding action in ample time, provided that when such action consists of an alteration of course, so far as possible the following shall be avoided: (i) an alteration of course to port for a vessel forward of the beam, other than for a vessel being overtaken; (ii) an alteration of course towards a vessel abeam or abaft the beam.

> **19(e)** Except where it has been determined that a risk of collision does not exist, every vessel which hears apparently forward of her beam the fog signal of another vessel, or which cannot avoid a close-quarters situation with another vessel forward of her beam, shall reduce her speed to the minimum at which she can be kept on her course. She shall if necessary take all her way off and in any event navigate with extreme caution until danger of collision is over.

**Rule 6, safe speed.**
- **(a) Factors for all vessels:**
  - (i) the state of visibility;
  - (ii) traffic density, including concentrations of fishing vessels;
  - (iii) manoeuvrability, "with special reference to stopping distance and turning ability in the prevailing conditions";
  - (iv) background light at night;
  - (v) wind, sea and current, and the proximity of navigational hazards;
  - (vi) draught in relation to the available depth.
- **(b) Additional factors for vessels with operational radar:**
  - (i) the characteristics, efficiency and limitations of the radar;
  - (ii) constraints of the range scale in use;
  - (iii) the effect of sea state, weather and interference on detection;
  - (iv) small vessels, ice and floating objects that may not be detected at an adequate range;
  - (v) the number, location and movement of radar targets;
  - (vi) "the more exact assessment of the visibility that may be possible when radar is used to determine the range of vessels or other objects in the vicinity".

### A5. Sound reception systems
**SOLAS V/19 §2.1.8** ✅ [S3]. This sits under §2.1, "All ships, irrespective of size, shall have:"
> ".8 when the ship's bridge is totally enclosed and unless the Administration determines otherwise, a sound reception system, or other means, to enable the officer in charge of the navigational watch to hear sound signals and determine their direction;"

So the trigger is a **totally enclosed bridge**. There is no size or tonnage threshold, and the Administration may decide otherwise. ⚠ [S3] is a flag-state (LISCR) reproduction of the SOLAS text. I did not read IMO's consolidated SOLAS, which is a paid publication.

**IMO performance standard: MSC.86(70) Annex 1** ✅ [S2]. Adopted 8 Dec 1998. It applies to systems installed on or after 1 Jan 2000 (resolution op. ¶3.1). Your guess of the reference is correct.

| Item | Requirement | ¶ |
|---|---|---|
| Purpose | Lets the OOW "hear outside sound signals inside a totally enclosed bridge" for the look-out under COLREG | 1.1 |
| Frequency band | Receive sound signals "from all directions in the audio band **70 Hz – 820 Hz**" | 2.1.1 |
| Audible output | Reproduce signals acoustically inside the bridge through **at least one loudspeaker**. Speakers must be audible at all positions on the bridge | 2.1.2, 3.1, 4.3 |
| Direction precision | "**approximate** direction … to determine **at least whether** the sound signal … is **forward or abaft of the beam** and from **which side** of the ship". That is **quadrant-level** precision. No degree accuracy is specified | 2.1.3 |
| Visual indication | Display shows incoming signals "and their approximate direction" for **at least 3 s**. It must be visible at least from the conning position | 3.3, 4.2 |
| Microphones | Footnote: direction indication "may be accomplished by means of at least four microphones and separate reception channels" | fn to 2.1.3 / 3.3 |
| Volume | **One** volume control only. It must be settable so that an incoming signal is at least **10 dB(A) above bridge noise** | 3.2 |
| Noise | Suppress unwanted background noise. Microphones are installed away from ship noise sources, with reduced wind noise and vibration | 2.1.4, 4.1 |

⚠ I did not consult the IEC type-test standard, which may add test tolerances.

### A6. "Safe speed in fog" teaching guidance (guidance and case law, **not** a COLREG rule)
- **The US "half-distance rule"** ✅ [S4]. The US Supreme Court, in *Union Oil Co. v. The San Jacinto*, 409 U.S. 140 (1972), discusses "the half-distance rule". It was a judicial gloss on the "moderate speed in fog" article of the old US Inland Rules (Art. 16). The Court quotes *The Nacoochee* (1890): moderate speed is the "rate of speed as would enable [the vessel] to come to a standstill, by reversing her engines at full speed, before she should collide with a vessel which she should see through the fog". In that case the Court also held the rule's assumption of intersecting courses "totally unrealistic" on the facts. *Status: historical US case law.* COLREG Rule 6 sets **no numeric stopping distance**.
- ⚠ **RYA (UK Royal Yachting Association), "Top tips: dealing with fog".** The text attributes to Lord Justice Scrutton (1933) the idea that "you should be able to stop in half the distance that you can see". It also says later cases treat this as "only a rough guide", too severe for very large ships and too lax for fast craft. I saw this text only in a search index; the page returned HTTP 404 when I fetched it directly. [S5]
- **Local practice** ✅ [T2 §7.4]. The Turkish Straits VTS guide says a "safe speed" under COLREG Rule 6 "can be determined and applied … after the mutual agreement between the passing ships and the TSVTS Center".

---

## B. Çanakkale Strait (Dardanelles)

### B0. Legal basis (correcting the "1998" premise)
- The 1998 Turkish Straits Maritime Traffic Regulations were **replaced in 2019**. The current text is the **Türk Boğazları Deniz Trafik Düzeni Yönetmeliği**: Presidential Decision **1426** of 14/08/2019, published in RG **15/08/2019** No. **30859**. It was amended by Presidential Decision **3305**, RG 16/12/2020 No. 31336, which changed TSS points (83), (101) and (104) and Art. 26(4). ✅ [T1, header and footnotes]
- The IMO layer is **A.827(19) Annex 2**, "Rules and Recommendations on Navigation through the Strait of Istanbul, the Strait of Çanakkale and the Marmara Sea". ✅ [T3]
- Under Art. 4, the TSS is "adopted by IMO" and laid out per COLREG Rule 10, with WGS 84 coordinates in Annex Ek-1 ✅ [T1 Art. 4]. ⚠ The IMO *Ships' Routeing* volume (paid) was not consulted.

### B1. Rules for the Çanakkale Strait

| Topic | Rule | Source |
|---|---|---|
| Strait limits | South: line from Mehmetçik Burnu Lt to Kumkale Lt. North: the meridian through Zincirbozan Lt | ✅ T1 Art. 3(1)(c)(ç) |
| TSS outer limits | North: 40°37.670'N 27°10.740'E – 40°27.081'N 27°09.263'E. South: polyline 40°05.021'N 26°11.394'E → 40°01.940'N 25°54.970'E → 39°49.940'N 25°52.970'E → 39°43.940'N 25°54.970'E → 39°43.940'N 26°09.129'E | ✅ T1 Art. 42 |
| **Lane layout** | Two opposing lanes between the line Mehmetçik Lt–Kumkale Lt (SW) and the line Gelibolu Lt–Çardak Lt (NE). **Inside the strait the lanes are divided by a centre line ("orta hat")**, not a zone: points (62), (82)–(91). The east boundary is (92)–(102), (75); the west boundary is (74), (103)–(115). All WGS 84 | ✅ T1 Ek-1.4 ¶1–3 |
| **Separation zone** | A zone begins only at the southern exit: (91) 40°02.531'N 26°15.420'E, (116) 40°01.460'N 26°11.150'E, (121) 40°01.220'N 26°11.380'E, (122) 40°01.840'N 26°14.290'E. It continues as the **SW approach** zone (116)–(121), with north boundary (115)–(123) and south boundary (92)–(124)–(125) | ✅ T1 Ek-1.4 ¶3(I)(b), Ek-1.5 |
| Precautionary areas | **None named for Çanakkale** in Ek-1.4/1.5. A search for "önlem bölgesi / ihtiyat / precautionary" found nothing. Art. 23(3) does refer to TSS "crossing and junction points" (kesişme ve kavşak noktaları) | ⚠ absence finding; IMO routeing text not checked |
| **Speed** | Transit speed is **10 kn over ground** ("karaya göre saatte 10 deniz mili"). It may be exceeded only when steerage cannot be maintained, with the VTS informed and care taken not to cause collision or harmful wash | ✅ T1 Art. 14; T2 §7.4 |
| Overtaking | No overtaking unless necessary (15/1). Keep **≥ 8 cables** between ships going the same way; VTS may increase this (15/2). Warn following ships before slowing down (15/3). Slow ships keep to the starboard side of their lane and let faster ships pass (15/4). Before overtaking, get the traffic picture from VTS and inform the ship ahead (15/5) | ✅ T1 Art. 15(1)–(5) |
| **Nara–Kilitbahir** | "Çanakkale Boğazı'nda **Nara ve Kilitbahir Burnu arasında** ve … köprü ayak bölgelerinde önde seyreden gemi geçilmeyecektir": **no overtaking between Nara and Kilitbahir Burnu, nor near the Çanakkale bridge piers** | ✅ T1 Art. 15(6); T2 §7.5 |
| One-way traffic? | **There is no standing one-way rule for all large ships.** (1) Dangerous-cargo ships (container and Ro-Ro excepted) of the Art. 26(1)/(2) size class: no other ship of that class is admitted until the leading ship has **left the Nara Burnu area**. Temporary traffic planning may allow ≥ **6 nm** spacing instead. (2) **Visibility ≤ 1 nm → traffic one-way only** (B1 visibility row). (3) VTS may suspend the TSS for these ships (26/3), and the authority may impose one-way traffic for ships that cannot comply (A.827 Ann. 2 §1.3) | ✅ T1 Art. 26(3)–(4), 45(3); T3 Ann. 2 §1.3 |
| Size classes | Large ship: LOA ≥ **200 m**. Deep-draught ship: max draught ≥ **15 m** | ✅ T1 Art. 3(1)(b)(d) |
| Deep-draught signal | **3 red all-round lights** in a vertical line by night, a **cylinder** by day. Other ships give them room and keep out of their way at TSS crossing and junction points | ✅ T1 Art. 23 |
| Daylight | **Advised** daylight transit for draught ≥ 15 m or LOA > 200 m (recommendation) | ✅ T3 Ann. 2 §4 |
| Current limits | Upper-layer current **> 4 kn**: dangerous-cargo, large and deep-draught ships with manoeuvring speed ≤ 10 kn do not enter; other ships may transit with tugs as VTS advises. **> 6 kn**: those three classes do not enter at any speed | ✅ T1 Art. 44(1)–(2) |
| Visibility | **≤ 2 nm**: radar on continuously; on a 2-radar ship, one radar is given to the pilot. **≤ 1 nm**: one-way traffic, and dangerous-cargo, large and deep-draught ships do not enter. **≤ 0.5 nm**: strait closed in both directions | ✅ T1 Art. 45(2)–(4); T2 §7.8 |
| Air draught | Ships with air draught **≥ 70 m** may not transit Çanakkale. **66–70 m**: tug escort as required by the Administration | ✅ T1 Art. 33(2)–(3) |
| Local traffic | Cross-strait ferries and other local craft cross the lanes by the shortest route and keep clear of through traffic. COLREG applies if there is risk of collision | ✅ T1 Art. 43 |
| Prohibitions in TSS | No sailing, rowing, swimming or fishing (31). No anchoring except in great danger, which must be reported to VTS at once (29/2) | ✅ T1 Art. 29, 31 |
| Pilot boarding (WGS 84) | Aegean side: embark 40°00.390'N 26°08.120'E, disembark 40°01.490'N 26°08.170'E. Marmara side: embark 40°25.642'N 26°44.121'E, disembark 40°24.991'N 26°44.071'E. Pilotage is "strongly recommended" for through-transits | ✅ T1 Art. 46, 28 |

**Çanakkale VTS (TSVTS)** ✅ [T2 §4.2, Table 3; §2–3; Annex-9]

| Sector | VHF working ch. | Call sign | Southern limit |
|---|---|---|---|
| GELİBOLU (north) | **11** | SECTOR GELIBOLU | 40°21.56'N 026°37.65'E – 40°20.15'N 026°39.75'E |
| NARA | **12** | SECTOR NARA | 40°06.8'N 026°20.2'E – 40°05.7'N 026°21.75'E |
| KUMKALE (south) | **13** | SECTOR KUMKALE | southern limit of Çanakkale VTS |

**Reports** ✅ [T1 Art. 7, 26; T2 §2.3–2.5]
- **SP-1**: for dangerous cargo and ≥ 500 GT. Lead time is ≥ 24 h for 150–200 m or 10–15 m draught, ≥ 48 h for 200–300 m or > 15 m draught, and ≥ 72 h for ≥ 300 m.
- **SP-2**: **2 h or 20 nm before entry, whichever comes first**, to the sector of entry.
- **Position Report**: ships **≥ 20 m**, **5 nm** before the entrance.
- **Call Point Report**: ships ≥ 20 m, at designated points (system entry and exit), **and on every sector change**.

**Communications**
- Language: English with **SMCP**. Turkish is allowed with Turkish ships and ships with a pilot embarked.
- Other channels (Annex-9): **06** emergency/SAR, **16** distress and calling, **67** meteorology, **71** pilot station.

⚠ The guide does not list call-point coordinates in text, and the outer VTS limits appear only in its Figure 3. I could not verify either.

### B2. Current regime
- **Two-layer flow** ✅ [C1, abstract]. A brackish upper layer flows roughly **south-west (Marmara → Aegean)** over a saline lower layer flowing **north-east**. On synoptic time scales (days), the northern section shows near-simultaneous **reversals in both layers**. The southern section sometimes shows a **three-layer** structure lasting 1 day to 1 week.
- **Measured speeds**, from NRL moorings at each end of the strait, Aug 2008 – Oct 2009 ✅ [C1 §4.1 ¶14, ¶17]:

| Location | Upper-layer mean | Typical high | Max recorded |
|---|---|---|---|
| Northern Dardanelles (Gelibolu end) | ~40 cm/s (**≈ 0.8 kn**) | n/a | n/a |
| Southern Dardanelles (Aegean end) | > 70 cm/s (**≈ 1.4 kn**) | "often over 90 cm/s" (**≈ 1.7 kn**) | **130 cm/s (≈ 2.5 kn)** |
| Lower layer, south | ~30 cm/s (≈ 0.6 kn) | n/a | 40 cm/s |

- **Nara Pass** ✅ [C2 p. 12, Fig. 5c]. "surface currents of about 1 m/s [≈ 1.9 kn] occur past the narrows (Nara Pass)". The source is a ship ADCP survey on 22 Mar 1999, so treat it as **one snapshot, not a climatology**. Nara Pass is the strait's narrowest section, at a sharp bend [C1 ¶2].
- **Wind** ✅ [C1]. Upper-layer variability is "partly related to … the along-strait wind stress". Moderate to strong **north-easterlies thicken the upper layer**. [C3] (an ITU PhD thesis by a Turkish Straits pilot, abstract only) states the following for the Turkish Straits in general:
  - the **southbound surface current strengthens with northerly winds**;
  - **southerly winds pile water at the southern entrances and can set up a northbound current** inside;
  - **eddies ("anafor") form in bays and behind headlands**;
  - there are **counter-currents at depth**.
- ⚠ **Shore counter-current speeds in Çanakkale are not verified.** No primary source with numbers was found. NGA Pub. 132 (US Sailing Directions) returned HTTP 503. UKHO pilots are copyrighted. Art. 44's 4 kn and 6 kn thresholds show the authority expects the upper current to exceed 4 kn at times, but they are **regulatory triggers, not typical values**.

### B3. Open data you can legally use
- **TSS geometry: use the regulation itself.** The Ek-1.4/1.5 coordinates (WGS 84) in [T1] are the best open source. Under Turkish copyright law **FSEK Art. 31**, officially published regulations may be freely reproduced, adapted and used. ⚠ I read FSEK Art. 31 via the Wikisource copy, not the official mevzuat.gov.tr text [D4].
- **OpenStreetMap (ODbL)** ✅ [D1].
  - Licence terms: credit "OpenStreetMap contributors", state that the data is under ODbL, and share alike any derived database you distribute.
  - Overpass query, bbox 39.95–40.45 N / 26.10–26.80 E, database at **2026-12-07 18:48 UTC**: **48 seamark objects**. These are 31 `light_minor`, 6 `light_major`, 3 `beacon_lateral`, 2 `beacon_special_purpose`, 1 `beacon_cardinal`, 1 `harbour`, 1 `wreck`, 1 `separation_zone` and 2 `separation_boundary`. **No buoys were tagged** in that box.
  - TSS coverage is **partial**. Way **964569473** (`separation_zone`, a thin polygon) traces the centre line from about point (82) to point (84), i.e. Gelibolu side to north of Nara. Ways **964569474** and **964569475** (`separation_boundary`) are short partial lane edges. All three were added by one mapper on 2021-07-15.
  - **Nothing is mapped south of about 40°13'N**: the Nara–Kilitbahir–Kumkale stretch and the SW approach are missing.
  - The data is fine for lights and beacons (with attribution), but **don't rely on OSM for the TSS**.
- **EMODnet Bathymetry DTM 2024 (CC BY 4.0)** ✅ [D2].
  - Owned by the EU and licensed CC BY 4.0. The required acknowledgement wording is on the Terms of Use page.
  - Grid is 1/16 arc-min (≈ 115 m), depths to **LAT**. The metadata says "**DO NOT USE FOR NAVIGATION**". Areas without surveys are "completed by integrating **GEBCO 2024**".
  - **Coverage check.** I ran the EMODnet `depth_sample` REST service at 5 centre-line points from Ek-1.4 plus one point near the Narrows. **All 6 report source `GEBCO2024`.** There are no EMODnet survey cells at these points, so the effective resolution in the strait is GEBCO's 15″ grid.

| Point | Lat, Lon | avg depth (m) | source |
|---|---|---|---|
| (62) N end | 40.4324, 26.7537 | −59.8 | GEBCO2024 |
| (84) | 40.2224, 26.4628 | −36.6 | GEBCO2024 |
| (85) near Nara | 40.2009, 26.3912 | −34.3 | GEBCO2024 |
| ~1 km E of (89), Narrows | 40.1350, 26.3960 | −7.9 | GEBCO2024 |
| (90) | 40.0699, 26.3085 | −51.0 | GEBCO2024 |
| (91) S exit | 40.0422, 26.2570 | −69.5 | GEBCO2024 |

  Treat these values as **coarse**. ⚠ Real fairway depths at Nara and the Narrows are not verified from a primary source, so tune the sim's UKC/squat behaviour with care.
- **GEBCO 2024** ✅ [D3]. "Placed in the public domain and may be used free of charge". You must acknowledge the source and must not imply endorsement. It is "NOT to be used for navigation". Cite as: GEBCO Compilation Group (2024) GEBCO 2024 Grid, doi:10.5285/1c44ce99-0a0d-5f4f-e063-7086abc0ea0f.
- **No ENC data** was used or is needed for the above.

---

## Sources
- **[S1]** USCG, *Navigation Rules and Regulations Handbook* (International = COLREG 1972 as amended): Rules 6, 19, 32, 33, 35; Annex III §§1–2. https://www.navcen.uscg.gov/sites/default/files/pdf/navRules/navrules.pdf
- **[S2]** IMO Res. **MSC.86(70)**, Annex 1, *Performance Standards for Sound Reception Systems* (8 Dec 1998). https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/MSCResolutions/MSC.86%2870%29.pdf
- **[S3]** SOLAS Ch. V Reg. 19 §2.1.8, reproduced by LISCR ⚠ (secondary reproduction). https://media.liscr.com/marketing/liscr/media/liscr/online%20library/maritime/solas%20v_reg19.pdf
- **[S4]** *Union Oil Co. v. The San Jacinto*, 409 U.S. 140 (1972). https://supreme.justia.com/cases/federal/us/409/140/
- **[S5]** ⚠ RYA, "Top tips: dealing with fog" (search-index text; 404 on direct fetch). https://rya.org.uk/e-news/up-to-speed/top-tips-dealing-with-fog
- **[T1]** *Türk Boğazları Deniz Trafik Düzeni Yönetmeliği* (CB Kararı 1426, RG 15/08/2019 No. 30859; am. CB Kararı 3305, RG 16/12/2020 No. 31336): Arts. 3, 4, 7, 14, 15, 23, 26, 28, 29, 31, 33, 42–46; Ek-1.4, Ek-1.5. https://mevzuat.gov.tr/MevzuatMetin/21.5.1426.pdf
- **[T2]** Directorate General of Coastal Safety, *User's Guide of Turkish Straits* (rev. 20 May 2020), §§2.3–2.5, 3.1, 4.2 (Table 3), 7.4–7.8, Annex-9. Copy hosted by an agency site. https://www.mastership.com/upload/doc/vts-guide-revise-on-20th-may-2020.pdf
- **[T3]** IMO Res. **A.827(19)**, Annex 2, §§1–4. https://wwwcdn.imo.org/localresources/en/KnowledgeCentre/IndexofIMOResolutions/AssemblyDocuments/A.827%2819%29.pdf
- **[C1]** Jarosz, E. et al. (2012), "Observations on the characteristics of the exchange flow in the Dardanelles Strait", *J. Geophys. Res.* 117, doi:10.1029/2012JC008348, abstract, ¶2, §4.1 ¶14, ¶17. https://agupubs.onlinelibrary.wiley.com/doi/full/10.1029/2012JC008348
- **[C2]** Özsoy, E. (PI) et al. (2015), *Dynamics of High Energy Environment: Processes at the Turkish Strait System (DEEP)*, TÜBİTAK project 111Y308 final report, p. 12, Fig. 5. https://open.metu.edu.tr/bitstream/handle/11511/49585/TVRVeU16UTA.pdf
- **[C3]** Cömert, A. (2013), *Türk Boğazları İçin Bir Seyir Modeli Geliştirilmesi*, PhD thesis, İTÜ (adv. O. K. Sağ), abstract only. https://polen.itu.edu.tr/entities/publication/723518b9-dae1-4d1a-82a3-65f154402c91
- **[D1]** OpenStreetMap copyright and ODbL: https://www.openstreetmap.org/copyright. Overpass API query result, 2026-12-07.
- **[D2]** EMODnet Terms of Use: https://emodnet.ec.europa.eu/en/terms-use-emodnet-online-services-data-and-data-products. DTM 2024 metadata (doi:10.12770/cf51df64-56f9-4a99-b1aa-36b8d7b743a1): https://emodnet.ec.europa.eu/geonetwork/srv/api/records/cf51df64-56f9-4a99-b1aa-36b8d7b743a1. REST: https://rest.emodnet-bathymetry.eu/depth_sample
- **[D3]** GEBCO terms of use: https://www.gebco.net/data-products/gridded-bathymetry/terms-of-use
- **[D4]** ⚠ Law 5846 (FSEK) Art. 31, Wikisource copy: https://tr.wikisource.org/wiki/Vikikaynak:FSEK

### Not verified / gaps
1. IMO *Ships' Routeing* text for the Çanakkale TSS (paid). Precautionary areas, if any, are unconfirmed.
2. Çanakkale VTS call-point coordinates and outer VTS limits (given only in a figure).
3. Numeric shore counter-current speeds and fairway depths at Nara and the Narrows.
4. IEC type-test details for sound reception systems.
5. The RYA "half the distance you can see" page (404).
