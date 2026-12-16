'use strict';
const fs = require('fs');
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const envFile = path.join(__dirname, '.env');
if (typeof process.loadEnvFile === 'function' && fs.existsSync(envFile)) process.loadEnvFile(envFile);
const bot = require('./bot');
const customFonts = require('./lib/custom-fonts.cjs');
const { TEXT_STICKER_FONTS } = require('./lib/schema');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PASS = process.env.DASH_PASSWORD || '';
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1');
app.use(express.json({ limit: '32kb' }));

// ---- header keamanan + CSP ketat (tanpa skrip/gaya inline)
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store',
  });
  next();
});

// ---- batas permintaan umum + batas kegagalan login (per IP)
const hits = new Map();
const fails = new Map();
const bump = (map, key, windowMs) => {
  const now = Date.now();
  const b = map.get(key);
  if (!b || now - b.t > windowMs) { map.set(key, { n: 1, t: now }); return 1; }
  return ++b.n;
};
setInterval(() => {
  const now = Date.now();
  for (const m of [hits, fails]) for (const [k, b] of m) if (now - b.t > 600000) m.delete(k);
}, 60000).unref();
app.use((req, res, next) => {
  if (bump(hits, req.ip, 60000) > 300) return res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });
  next();
});

// ---- autentikasi (HTTP Basic, owner-only), perbandingan waktu-konstan
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
app.use((req, res, next) => {
  if (!PASS) return res.status(503).send('Dashboard belum dikunci. Atur environment variable DASH_PASSWORD.');
  if ((fails.get(req.ip)?.n || 0) >= 10 && Date.now() - fails.get(req.ip).t < 600000) return res.status(429).json({ error: 'Terlalu banyak percobaan login.' });
  const h = req.headers.authorization || '';
  let supplied = '';
  if (h.startsWith('Basic ')) {
    try { supplied = Buffer.from(h.slice(6), 'base64').toString('utf8').split(':').slice(1).join(':'); } catch { /* abaikan */ }
  }
  if (!same(supplied, PASS)) {
    if (h) bump(fails, req.ip, 600000);
    res.set('WWW-Authenticate', 'Basic realm="WA Security Owner"');
    return res.sendStatus(401);
  }
  fails.delete(req.ip);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.get('origin');
    if (origin && origin !== `${req.protocol}://${req.get('host')}`) return res.status(403).json({ error: 'Origin tidak diizinkan' });
  }
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

const wrap = (fn) => async (req, res) => {
  try { res.json((await fn(req, res)) || { ok: true }); } catch (e) { res.status(400).json({ error: e.message || 'Request failed' }); }
};

// ---- status & konfigurasi
app.get('/api/state', (req, res) => res.json(bot.snapshot()));
app.get('/api/groups', (req, res) => res.json(bot.groupList()));
app.get('/api/fonts', (req, res) => res.json([
  ...TEXT_STICKER_FONTS.filter((font) => !font.startsWith('custom:')).map((font) => ({ id: font, name: font, custom: false })),
  ...customFonts.list().map(({ id, name }) => ({ id, name, custom: true })),
]));
app.post('/api/fonts', express.raw({ type: 'application/octet-stream', limit: customFonts.MAX_FONT_BYTES }), (req, res) => {
  try {
    const font = customFonts.add(req.body, req.query.name);
    if (!TEXT_STICKER_FONTS.includes(font.id)) TEXT_STICKER_FONTS.push(font.id);
    res.status(201).json({ id: font.id, name: font.name });
  } catch (error) {
    res.status(error.statusCode || 400).json({ error: error.message || 'Font gagal diunggah.' });
  }
});
app.get('/api/health', async (req, res) => {
  const { checkFfmpeg } = await import('./sticker/media.mjs');
  const ff = await checkFfmpeg();
  res.json({ ok: true, node: process.version, ffmpeg: ff.ok, ffmpegVersion: ff.ok ? 'tersedia' : ff.message, rssMb: Math.round(process.memoryUsage().rss / 1048576) });
});
app.post('/api/pair', wrap((req) => bot.pair(req.body.number)));
app.post('/api/logout', wrap(() => bot.logout()));
app.post('/api/group', wrap(async (req) => { const result = bot.updateGroup(req.body.jid, req.body.patch); await bot.flush(); return result; }));
app.post('/api/group/reset', wrap(async (req) => { const result = bot.resetGroup(req.body.jid); await bot.flush(); return result; }));
app.post('/api/features', wrap(async (req) => { const result = bot.updateFeatures(req.body.patch); await bot.flush(); return result; }));
app.get('/api/backup', (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="wa-security-backup.json"');
  res.send(bot.backup());
});

// ---- console: riwayat, siaran langsung (SSE), kosongkan, unduh
const con = bot.console;
app.get('/api/console', (req, res) => res.json(con.lines(Number(req.query.since) || 0, Math.min(Number(req.query.limit) || 300, 1000))));
app.post('/api/console/clear', wrap(() => { con.clear(); }));
app.get('/api/console/export', (req, res) => {
  const t = (x) => new Date(x.time).toISOString();
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="wa-security-console.log"');
  res.send(con.lines(0, 1000).map((l) => `${t(l)} ${l.level.toUpperCase().padEnd(5)} ${l.tag.padEnd(4)} ${l.text}`).join('\n') + '\n');
});
let sse = 0;
app.get('/api/console/stream', (req, res) => {
  if (sse >= 10) return res.status(503).json({ error: 'Terlalu banyak koneksi console.' });
  sse++;
  res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  const send = (l) => res.write(`id: ${l.id}\ndata: ${JSON.stringify(l)}\n\n`);
  const onClear = () => res.write('event: clear\ndata: {}\n\n');
  const since = Number(req.get('last-event-id')) || Number(req.query.since) || 0;
  for (const l of con.lines(since, 1000)) send(l);
  con.bus.on('line', send);
  con.bus.on('clear', onClear);
  const hb = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => { clearInterval(hb); con.bus.off('line', send); con.bus.off('clear', onClear); sse--; });
});

app.use((req, res) => res.status(404).json({ error: 'Tidak ditemukan' }));
app.use((err, req, res, next) => res.status(err.status || 400).json({ error: err.type === 'entity.parse.failed' ? 'JSON tidak valid' : err.message || 'Request failed' }));

const server = app.listen(PORT, HOST, () => {
  console.log(`WA Security dashboard listening on ${HOST}:${PORT}`);
  bot.resume();
});
async function shutdown() {
  await bot.flush().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
module.exports = { app, server };
