# Security policy

## Supported versions

Only the live site, [mrhakan.github.io/bridge3d](https://mrhakan.github.io/bridge3d), and the `main`
branch. A new version applies itself when the site opens, so there are no older releases to patch.

## What it handles

Bridge 3D is a static page. It has no accounts and no server of its own. A solo run makes no
third-party requests; settings and run logs stay in the browser (localStorage and IndexedDB). A
multiplayer exercise goes through the site's netplay relay, and its messages are checked on arrival
(`js/net/codec.js`).

Useful reports include:

- script injection through a multiplayer message, a ship's name, a VHF line, or an opened blind
  replay file;
- a way for one player to take over or crash another player's page;
- the service worker serving a file from somewhere it should not.

## Reporting

Please do not open a public issue. Use **Report a vulnerability** on the repository's
[Security tab](https://github.com/MrHakan/bridge3d/security/advisories/new). Say what you did, what
happened and the version shown at the top left of the page.

This is a one-person project. Expect an answer within a week; a confirmed problem is fixed in the
next version and credited in the advisory unless you ask otherwise.
