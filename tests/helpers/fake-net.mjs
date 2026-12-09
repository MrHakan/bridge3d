// An in-memory netplay for the tests: one host and its guests, with the subset of netplay's Session
// that js/net/session.js uses (on, send, sendToHost, id, hostId, transport.kind). Messages wait in a
// queue until `flush`, and go through JSON as they would on the wire.

export function createHub({ kind = 'peer' } = {}) {
  const links = new Map();
  const queue = [];
  let hostId = null;
  /** A lossy link: a message `drop({to, type, from, data})` says true of is lost. */
  let drop = null;

  function makeLink(id, isHost) {
    const handlers = new Map();
    const link = {
      id, isHost, players: [], transport: { kind },
      get hostId() { return isHost ? id : hostId; },
      on(type, fn) {
        (handlers.get(type) ?? handlers.set(type, []).get(type)).push(fn);
        return () => { const a = handlers.get(type); a.splice(a.indexOf(fn), 1); };
      },
      emit(type, data, from) { for (const fn of [...(handlers.get(type) ?? [])]) fn(data, from); },
      send(type, data, to) {
        const env = JSON.stringify({ t: type, d: data, f: id });
        if (!isHost) { queue.push({ to: hostId, env }); return; }
        if (to && to !== '*') queue.push({ to, env });
        else for (const other of links.keys()) if (other !== id) queue.push({ to: other, env });
      },
      sendToHost(type, data) { link.send(type, data, hostId); },
      leave() { links.delete(id); links.get(hostId)?.emit('player-leave', { id }); }
    };
    links.set(id, link);
    return link;
  }

  return {
    host(id = 'host') { hostId = id; return makeLink(id, true); },
    guest(id) { return makeLink(id, false); },
    /** Delivers what is queued (and what that sends in turn), up to `max` messages. */
    flush(max = 10000) {
      let n = 0;
      while (queue.length && n++ < max) {
        const { to, env } = queue.shift();
        const m = JSON.parse(env);
        if (drop?.({ to, type: m.t, from: m.f, data: m.d })) continue;
        links.get(to)?.emit(m.t, m.d, { id: m.f, name: m.f });
      }
      return n;
    },
    /** A message as a guest would forge it, to `to`. */
    forge(from, to, type, data) { queue.push({ to, env: JSON.stringify({ t: type, d: data, f: from }) }); },
    get pending() { return queue.length; },
    set drop(fn) { drop = fn; }
  };
}
