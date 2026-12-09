// A timer for a hidden page (M15c): a browser slows a hidden page's own timers to one a second, and
// after a few minutes to one a minute; a worker's run on. The page asks for a tick every `ms`
// (0 stops it) and draws a frame on each while it is hidden.
let id = null;
self.onmessage = (ev) => {
  clearInterval(id);
  const ms = Number(ev.data);
  id = ms > 0 ? setInterval(() => self.postMessage(0), Math.max(50, ms)) : null;
};
