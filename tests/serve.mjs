// Static file server for the browser tests: serves the repository root on a free port. The site's
// netplay (/games/netplay.js on mrhakan.github.io) is served from the tests' pinned copy.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.bin': 'application/octet-stream'
};

// Netplay also reads the site's settings (data/site.json): the tests give it none, so it uses only the
// transport the page asks for.
const ALIASES = { '/games/netplay.js': '/tests/vendor/netplay.js', '/data/site.json': '/tests/vendor/site.json' };

export async function serve(root, port = 0) {
  // A step can serve a changed copy of a file (a new sw.js build) with override(path, fn); fn(null) ends it.
  // An fn that returns false fails that request (503), as a busy server or a dropped connection would.
  const overrides = new Map();
  const server = createServer(async (req, res) => {
    try {
      let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (path.endsWith('/')) path += 'index.html';
      path = ALIASES[path] ?? path;
      const file = normalize(join(root, path));
      if (!file.startsWith(normalize(root))) { res.writeHead(403).end(); return; }
      if (!(await stat(file)).isFile()) throw new Error('not a file');
      const body = await readFile(file);
      const change = overrides.get(path);
      const out = change ? change(body.toString('utf8')) : body;
      if (out === false) { res.writeHead(503, { 'Cache-Control': 'no-store' }).end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(out);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    server, url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((r) => server.close(r)),
    override: (path, fn) => (fn ? overrides.set(path, fn) : overrides.delete(path))
  };
}
