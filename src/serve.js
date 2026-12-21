'use strict';
// nudge's window: a small web page served on this computer only
// (http://127.0.0.1:8722), and the few buttons it can press.

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const Look = require('./look');
const Store = require('./store');

const WEB = path.join(__dirname, '..', 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const FILES = new Set(['nudge.css', 'nudge.js', 'scene.js', 'sprites.js', 'favicon.svg']);
const PORT = 8722;

function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolve({}); } });
    req.on('error', reject);
  });
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const fail = (e) => { server.off('listening', ok); reject(e); };
    const ok = () => { server.off('error', fail); resolve(server.address().port); };
    server.once('error', fail);
    server.once('listening', ok);
    server.listen(port, '127.0.0.1');
  });
}

/** What the window's buttons do (the web page's and the Windows window's alike). Throws when it can't. */
async function act(session, body) {
  const a = String((body && body.action) || '');
  if (a === 'start') await session.start(body.settings || {});
  else if (a === 'set') await session.set(body.settings || {});
  else if (a === 'pause') session.pause();
  else if (a === 'resume') session.resume();
  else if (a === 'stop') session.stop();
  else if (a === 'now') await session.nudgeNow();
  else if (a === 'cancel') session.cancelAfter();
  else if (a === 'after-now') session.afterNow();
  else if (a === 'permission') { await session.driver.openSetting(); await session.check({ force: true }); }
  else if (a === 'recheck') await session.check({ force: true });
  else throw new Error("nudge doesn't know that.");
}

/** Start the window's server. → { port, token, close() } */
async function serve({ session, port = Number(process.env.NUDGE_PORT) || PORT, onQuit = () => {}, onFront = null } = {}) {
  const token = crypto.randomBytes(18).toString('base64url');
  let bound = port;

  async function handle(req, res) {
    // Only this computer's own page may talk to nudge.
    if (![`127.0.0.1:${bound}`, `localhost:${bound}`].includes(String(req.headers.host || '').toLowerCase())) return send(res, 403, 'Not here.\n', 'text/plain');
    const url = new URL(req.url, `http://127.0.0.1:${bound}`);
    const p = url.pathname;

    if (p === '/version') return send(res, 200, `nudge ${Store.VERSION}\n`, 'text/plain');
    if (req.method === 'GET' && p === '/look.js') return send(res, 200, Look.body(Look.read(), '/__look'), TYPES['.js']);
    if (req.method === 'GET' && p === '/__look') return send(res, 200, JSON.stringify({ look: Look.read() }));
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      const page = Look.inject(fs.readFileSync(path.join(WEB, 'nudge.html'), 'utf8'), Look.read(), '', '/look.js')
        .replace('__CONFIG__', () => JSON.stringify({ token }).replace(/</g, '\\u003c'));
      return send(res, 200, page, TYPES['.html'], {
        'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
    }
    if (req.method === 'GET' && FILES.has(p.slice(1))) return send(res, 200, fs.readFileSync(path.join(WEB, p.slice(1))), TYPES[path.extname(p)]);
    if (!p.startsWith('/api/')) return send(res, 404, 'Not found.\n', 'text/plain');

    // The rest needs the page's token, and no other website may call it.
    const origin = req.headers.origin;
    if ((origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) || req.headers['x-nudge'] !== token) return send(res, 403, { error: 'Not allowed.' });

    if (p === '/api/state' && req.method === 'GET') {
      if (session.problem) await session.check();
      return send(res, 200, session.state());
    }
    // (nudge typed again in another terminal: bring the Windows window back)
    if (p === '/api/front' && req.method === 'POST') {
      if (!onFront) return send(res, 404, { error: 'Not found.' });
      return send(res, 200, { ok: !!(await onFront()) });
    }
    if (p === '/api/do' && req.method === 'POST') {
      const body = await readBody(req).catch(() => ({}));
      if (String(body.action || '') === 'quit') { send(res, 200, { ok: true }); setTimeout(onQuit, 150); return undefined; }
      try {
        await act(session, body);
        return send(res, 200, { ok: true, state: session.state() });
      } catch (e) {
        return send(res, 400, { error: e.message, state: session.state() });
      }
    }
    return send(res, 404, { error: 'Not found.' });
  }

  const server = http.createServer((req, res) => { handle(req, res).catch((e) => send(res, 500, { error: e.message })); });
  try {
    bound = await listen(server, port);
  } catch (e) {
    if (e.code !== 'EADDRINUSE' || !port) throw e;
    bound = await listen(server, 0); // something else has nudge's usual port: any free one will do
  }
  return { port: bound, token, server, close: () => new Promise((r) => server.close(() => r())) };
}

module.exports = { serve, act, PORT };
