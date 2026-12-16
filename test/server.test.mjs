// Uji dashboard: keamanan HTTP, API, console langsung (SSE), dan logika halaman (jsdom).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const PORT = 39000 + Math.floor(Math.random() * 900);
const PASS = 'kata-sandi-uji-yang-panjang';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-srv-'));
Object.assign(process.env, { WA_DATA_DIR: tmp, PORT: String(PORT), DASH_PASSWORD: PASS, HOST: '127.0.0.1' });
const require = createRequire(import.meta.url);
const bot = require('../bot.js');
const { server } = require('../server.js');
await new Promise((r) => setTimeout(r, 300));
const base = `http://127.0.0.1:${PORT}`;
const auth = 'Basic ' + Buffer.from('owner:' + PASS).toString('base64');
const call = async (p, { method = 'GET', body, headers = {}, noAuth, raw } = {}) => {
  const r = await fetch(base + p, { method, headers: { ...(noAuth ? {} : { Authorization: auth }), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return r;
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
};
let n = 0;
const ok = (t) => console.log(`  ✓ ${t}`, ++n && '');

// ---- keamanan
assert.equal((await call('/api/state', { noAuth: true })).status, 401);
assert.equal((await call('/api/state', { headers: { Authorization: 'Basic ' + Buffer.from('owner:salah').toString('base64') }, noAuth: true })).status, 401);
const idx = await call('/');
assert.equal(idx.status, 200);
assert.match(idx.headers.get('content-security-policy'), /script-src 'self'/);
assert.equal(idx.headers.get('x-frame-options'), 'DENY');
assert.ok(!/<script(?![^>]*\bsrc=)/i.test(idx.data), 'tidak ada skrip inline');
assert.ok(!/ style=/i.test(idx.data), 'tidak ada style inline');
assert.equal((await call('/api/features', { method: 'POST', body: { patch: { antiLink: false } }, headers: { Origin: 'http://evil.example' } })).status, 403);
assert.equal((await call('/api/features', { method: 'POST', body: { patch: { antiLink: false } }, headers: { Origin: base } })).status, 200);
assert.equal((await call('/api/features', { method: 'POST', body: { patch: { antiLink: true } } })).status, 200);
assert.equal((await call('/api/command', { method: 'POST', body: {} })).status, 404, 'stub /api/command dihapus');
ok('autentikasi, CSP tanpa inline, header keamanan, cek Origin');

// ---- API
const st = (await call('/api/state')).data;
assert.ok(!('groups' in st) && Array.isArray(st.series) && st.series.length === 60 && 'config' in st);
const bad = await call('/api/features', { method: 'POST', body: { patch: { threshold: 999 } } });
assert.equal(bad.status, 400);
assert.match(bad.data.error, /angka/);
assert.equal((await call('/api/features', { method: 'POST', body: { patch: { unknownKey: 1 } } })).status, 400);
assert.equal((await call('/api/features', { method: 'POST', body: '{rusak', headers: { 'Content-Type': 'application/json' } })).status, 400);
await call('/api/features', { method: 'POST', body: { patch: { translateApiKey: 'RAHASIA999', allowDomains: ['Good.com'] } } });
const st2 = (await call('/api/state')).data;
assert.equal(st2.config.translateApiKey, '');
assert.equal(st2.config.translateApiKeySet, true);
assert.deepEqual(st2.config.allowDomains, ['good.com']);
assert.ok(!JSON.stringify((await call('/api/backup')).data).includes('RAHASIA999'));
const G = '120363222@g.us';
assert.equal((await call('/api/group', { method: 'POST', body: { jid: G, patch: { antiLink: false } } })).status, 200);
assert.equal((await call('/api/group', { method: 'POST', body: { jid: 'x', patch: {} } })).status, 400);
assert.equal((await call('/api/group', { method: 'POST', body: { jid: G, patch: { translateApiKey: 'x' } } })).status, 400);
assert.equal((await call('/api/group', { method: 'POST', body: { jid: G, patch: { welcomeEnabled: true } } })).status, 400);
assert.equal((await call('/api/groups')).data[0].jid, G);
const health = (await call('/api/health')).data;
assert.equal(typeof health.ffmpeg, 'boolean');
ok('API: state ramping, validasi ketat, API key tidak bocor, grup, health');

// ---- console: riwayat, export, clear, SSE
bot.console.emit('msg', 'baris satu');
bot.console.emit('mod', 'Link: ditindak', 'warn');
const hist = (await call('/api/console?limit=50')).data;
assert.ok(hist.some((l) => l.text === 'baris satu') && hist.at(-1).level === 'warn');
const since = hist.at(-1).id;
assert.equal((await call(`/api/console?since=${since}`)).data.length, 0);
const exp = await call('/api/console/export');
assert.match(exp.headers.get('content-type'), /text\/plain/);
assert.match(exp.data, /WARN\s+mod\s+Link: ditindak/);
const res = await call(`/api/console/stream?since=${since}`, { raw: true });
assert.match(res.headers.get('content-type'), /event-stream/);
const rd = res.body.getReader();
let buf = '';
const dec = new TextDecoder();
const wait = async (re) => { const t = Date.now(); while (!re.test(buf) && Date.now() - t < 3000) { const { value } = await Promise.race([rd.read(), new Promise((r) => setTimeout(() => r({}), 400))]); if (value) buf += dec.decode(value); } return re.test(buf); };
bot.console.emit('cmd', '.menu oleh 628 di Grup');
assert.ok(await wait(/\.menu oleh 628 di Grup/), 'baris baru sampai lewat SSE');
await call('/api/console/clear', { method: 'POST', body: {} });
assert.ok(await wait(/event: clear/), 'clear disiarkan');
await rd.cancel();
ok('console: riwayat, since, export .log, siaran langsung SSE, clear');

// ---- tampilan (jsdom)
bot.console.emit('sys', 'riwayat awal satu');
bot.console.emit('conn', 'riwayat awal dua');
const { JSDOM } = await import('jsdom');
const html = (await call('/')).data;
const dom = new JSDOM(html, { url: base + '/', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
w.fetch = (u, o = {}) => fetch(new URL(u, base), { ...o, headers: { ...(o.headers || {}), Authorization: auth } });
w.confirm = () => true;
const sources = [];
w.EventSource = class { constructor(u) { this.url = u; this.ls = {}; sources.push(this); setTimeout(() => this.onopen?.(), 0); } addEventListener(e, fn) { (this.ls[e] ||= []).push(fn); } };
for (const f of ['theme.js', 'app.js']) w.eval((await call('/' + f)).data);
const tick = (ms = 120) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = fn(); if (v) return v; } catch { /* ulangi */ } await tick(40); } throw new Error('timeout menunggu tampilan: ' + fn); };
const $ = (s) => w.document.querySelector(s);
const $$ = (s) => [...w.document.querySelectorAll(s)];
const push = (l) => sources.at(-1).onmessage({ data: JSON.stringify(l) });
const tabs = async (name) => { $(`[data-tab="${name}"]`).click(); await tick(150); };

await until(() => $$('.nav button').length === 8);
await until(() => $('.tile .v'));
assert.equal($$('.tile').length, 4);
assert.equal($$('.nav .icon').length, 8, 'ikon dekoratif tersedia pada semua halaman');
assert.equal($$('.tile-label .icon').length, 4, 'metrik overview memiliki ikon');
assert.ok($('.overview.page-enter'), 'halaman memakai state transisi saat dibuka');
const sidebarToggle = $('.rail-toggle');
sidebarToggle.click();
assert.ok($('.app').classList.contains('rail-collapsed'), 'sidebar dapat diciutkan');
assert.equal(sidebarToggle.getAttribute('aria-expanded'), 'false');
assert.equal(w.localStorage.getItem('wa-sidebar'), 'collapsed');
sidebarToggle.click();
assert.ok(!$('.app').classList.contains('rail-collapsed'), 'sidebar dapat dilebarkan kembali');
assert.ok($('svg.chart'), 'grafik tampil');
assert.equal($$('svg.chart g').length, 60, 'grafik awal mencakup 60 menit');
const range15 = $$('.range-btn').find((b) => b.textContent === '15 mnt');
const range60 = $$('.range-btn').find((b) => b.textContent === '60 mnt');
range15.click();
assert.equal($$('svg.chart g').length, 15, 'rentang pendek menampilkan 15 menit terakhir');
assert.equal(range15.getAttribute('aria-pressed'), 'true');
range60.click();
assert.equal($$('svg.chart g').length, 60, 'rentang penuh dapat dipulihkan');
assert.equal($$('[style]').length, 0, 'markup dashboard tetap kompatibel dengan CSP tanpa inline style');
$('.overview-status .btn').click();
await until(() => $('[data-tab="whatsapp"]').classList.contains('on'));
await tabs('overview');
assert.ok(!/color|#[0-9a-f]{3,6}\b/i.test(w.document.querySelector('style')?.textContent || ''), 'tanpa style inline');

// console
await tabs('console');
await until(() => $('.term'));
assert.ok($$('.term .ln').length >= 2, 'riwayat console dimuat');
const lastId = Number(bot.console.lines(0, 1).at(-1).id);
push({ id: lastId + 1, time: Date.now(), tag: 'mod', level: 'error', text: 'Moderasi gagal: contoh' });
push({ id: lastId + 2, time: Date.now(), tag: 'cmd', level: 'info', text: '.ping oleh 628 di Grup' });
await until(() => $$('.term .ln.error').length === 1);
assert.match($('.term .ln.error .x').textContent, /Moderasi gagal/);
const chipOf = (label) => $$('.chipbtn').find((b) => b.textContent === label);
chipOf('mod').click();
await tick();
assert.ok($$('.term .ln').every((l) => l.querySelector('.t').textContent === 'mod'), 'filter tag');
chipOf('semua').click();
await tick();
$('input[type=search]').value = '.ping';
$('input[type=search]').dispatchEvent(new w.Event('input'));
await tick();
assert.equal($$('.term .ln').length, 1, 'pencarian');
$('input[type=search]').value = '';
$('input[type=search]').dispatchEvent(new w.Event('input'));
await tick();
const pauseBtn = $$('.btn').find((b) => b.textContent.startsWith('Jeda'));
pauseBtn.click();
const cnt = $$('.term .ln').length;
push({ id: lastId + 3, time: Date.now(), tag: 'msg', level: 'info', text: 'saat dijeda' });
await tick();
assert.equal($$('.term .ln').length, cnt, 'jeda menahan baris baru');
assert.match(pauseBtn.textContent, /Lanjutkan \(\+1\)/);
pauseBtn.click();
await until(() => $$('.term .ln').some((l) => l.textContent.includes('saat dijeda')));
ok('tampilan console: riwayat, baris langsung, level, filter, cari, jeda');

// security
await tabs('security');
await until(() => $$('.sw input').length > 10);
const rows = $$('.grid2 > div');
const row = (label) => rows.find((r) => r.textContent.startsWith(label));
const link = row('Anti-link').querySelector('input');
assert.equal(link.checked, true);
link.checked = false;
link.dispatchEvent(new w.Event('change'));
await until(() => bot.snapshot().config.antiLink === false);
assert.ok(row('Raid protection').querySelector('input').disabled, 'raid protection ditandai belum aktif');
const thr = $('input[type=number]');
thr.value = '99';
$$('.btn.solid').find((b) => b.textContent === 'Simpan ambang').click();
await until(() => $('.toast.err'));
assert.equal(bot.snapshot().config.threshold, 3, 'ambang tidak berubah bila ditolak server');
const dom1 = $$('input[type=text]').find((i) => i.placeholder === 'contoh.com');
dom1.value = 'Github.com';
dom1.parentElement.querySelector('button').click();
await until(() => $$('.chip').some((c) => c.textContent.includes('github.com')));
assert.ok(bot.snapshot().config.allowDomains.includes('github.com'));
ok('tampilan security: saklar tersimpan ke server, ambang ditolak, daftar domain');

// groups
await tabs('groups');
await until(() => $('.card-h .tag'));
assert.match($('.card').textContent, /120363222@g\.us/);
$$('.btn.sm').find((b) => b.textContent === 'Atur').click();
await until(() => $('.intro-template'));
$('.intro-enabled').checked = true;
$('.intro-template').value = 'Welcome {{mention}} to {{group}}!';
$$('.btn').find((b) => b.textContent === 'Simpan intro card').click();
await until(() => bot.__test.db.groups[G]?.welcomeEnabled);
assert.equal(bot.__test.db.groups[G].welcomeMessage, 'Welcome {{mention}} to {{group}}!');
assert.equal($('.intro-template').value, 'Welcome {{mention}} to {{group}}!', 'template tetap tampil setelah disimpan');
$$('.member-menu-choice').find((i) => i.value === 'groupinfo').checked = false;
$$('.admin-menu-choice').find((i) => i.value === 'warn').checked = false;
$$('.btn').find((b) => b.textContent === 'Simpan pilihan menu').click();
await until(() => bot.__test.db.groups[G]?.memberMenuCommands && !bot.__test.db.groups[G].memberMenuCommands.includes('groupinfo'));
assert.ok(!bot.__test.db.groups[G].adminMenuCommands.includes('warn'), 'pilihan admin tersimpan');
$$('.btn.sm').find((b) => b.textContent === 'Reset').click();
await until(() => !bot.__test.db.groups[G]);
ok('tampilan groups: override, intro card, pilihan menu member/admin, reset ke global');

// ---- batas login gagal (terakhir)
let last;
for (let i = 0; i < 11; i++) last = await call('/api/state', { headers: { Authorization: 'Basic ' + Buffer.from('x:salah' + i).toString('base64') }, noAuth: true });
assert.equal(last.status, 429);
ok('pembatasan percobaan login gagal');

server.closeAllConnections?.();
await bot.flush();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nSemua ${n} kelompok uji dashboard lulus.`);
process.exit(0);
