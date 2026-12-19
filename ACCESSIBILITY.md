# Accessibility

Bridge 3D should be usable by every trainee who can stand a watch. This page says what works today,
what does not, and how to report a barrier.

## Supported

- **Desktop browsers** with WebGL. CI tests in Chromium (Chrome, Edge); Firefox and Safari are not
  tested. Phones and tablets are not supported: the bridge needs a keyboard and a screen of about
  1366×768 or more.
- **Keyboard and controller.** The ship is conned from the keyboard: helm, steering modes, engine
  telegraph, bearings, looking round, pause and time warp. **F1** or **?** opens the keys sheet, where
  each order can go on two keys of your choice and on a game controller's button or axis. The full
  list is in the README under *Controls*.
- **Screen readers.** Most buttons, switches and panels carry labels. The changing readouts are live
  regions read out politely: the alerts, the bridge log, the VHF log, the signal lamp, the sound
  signals heard, the anchor and tug reports, and the coach's hints. A light signal is read out once
  per signal.
- **Reduced motion.** *Steady bridge* in the setup cuts her roll, pitch and heave to a fifth. It
  follows the system's reduce-motion setting until changed, and is kept in the browser. With reduce
  motion on, the wipers do not sweep, rain on the glass stays still and the man-overboard scene is
  one still picture.
- **Low light and contrast.** The ECDIS has the S-52 day, dusk and night palettes, and **BRILL**
  brightens dusk and night in steps. The night palettes have no white, to keep night vision.
- **Sound.** Alarms also show in the alert list, and the sound signals heard are written out in the
  sound reception panel. *Sound* in the setup, or **R** during a run, turns every sound off at once;
  *Spoken alerts* turns off only the spoken ones. In multiplayer, the VHF also runs as text.

## Known limits

- The 3D window, the radar picture and the chart are drawn on canvases. A screen reader cannot read
  what is in them. The alerts, the readouts and the logs give part of it as text.
- Some chart and radar information is told apart by colour only, as on the real equipment
  (S-52 colours, radar echo trails).
- The window view needs a GPU for full FX. Lite FX and a software renderer work, slower.
- There is no volume control: sound is on or off.
- Time pressure is part of the exercise. Pause (**Space**) stops it in solo; in multiplayer the
  instructor controls the clock.

## Reporting a barrier

Open an issue with the bug form and say what you were doing, what you use (browser, screen reader, keyboard only,
zoom level) and what got in the way. A barrier is treated as a bug.
