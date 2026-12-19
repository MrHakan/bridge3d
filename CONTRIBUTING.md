# Contributing

Bug reports, ideas and pull requests are welcome. Bridge 3D is a training simulator, so the bar is the
real thing: a type-approved ECDIS or radar, the COLREGs, IAMSAR, the LSA Code. A change that cites its
source (a regulation, an equipment manual, real practice on the bridge) is the easiest to accept.

## Reporting

- **A bug:** open an issue with the bug form. The version is at the top left, next to the name
  (e.g. `v0.78.1`). The page address with its `area`, `seed` and other parameters usually brings back
  the same run.
- **An idea:** open an issue with the idea form, or start a thread in
  [Discussions](https://github.com/MrHakan/bridge3d/discussions) if it is still a question.
- **A security problem:** not in an issue. See [SECURITY.md](SECURITY.md).
- **Something hard to use** with a keyboard, a screen reader, reduced motion or low vision: see
  [ACCESSIBILITY.md](ACCESSIBILITY.md).

## Running it

No build step. Serve the folder over HTTP:

```sh
npm ci
npx serve .            # or any static server
npm run check          # syntax, shared-file hashes and node tests
npm run test:browser   # Playwright: setup, areas, ECDIS, radar, 3D, multiplayer
```

## Rules for a pull request

- **One topic per pull request**, based on `main`. CI runs the checks and the browser suite in four
  groups; it has to be green before a merge.
- **English** for code, comments, commit messages, UI text and docs.
- **No bundler, no framework.** Plain ES modules, served as they are.
- **`js/colreg/` is locked.** It is an exact copy of [colreg3d](https://github.com/MrHakan/colreg3d)'s
  modules. Change colreg3d first, then `npm run sync:colreg -- ../colreg3d`.
- **Version.** When a shipped file changes, bump `APP_VERSION` in `sw.js`, `js/main.js`, `index.html`
  and `package.json` (a test checks they agree). A new module goes in `sw.js`'s `APP_SHELL`. A pull
  request that changes only tests or docs keeps the version.
- **Tests.** New behaviour gets a node test in `tests/`; a new control or panel gets a step in
  `tests/browser.mjs`.
- **Frame time.** Nothing allocated per frame, no shadow maps, no CSS filters or gradients drawn every
  frame. A change that adds draw calls says how many in the pull request and raises `FRAME_BUDGET` in
  `tests/browser.mjs` if it has to. Lite FX gets a cheaper version of any new effect.
- **Night palettes have no white.** Use the CSS variables and the S-52 colour tables.
- **Data.** Chart and depth data come from open sources with their licence in `THIRD_PARTY_NOTICES`.
  Never add data you may not share.

The pull request template asks for the why, the what and what you checked locally.

## Licence

Bridge 3D is GPL-3.0. A contribution is published under the same licence.

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
