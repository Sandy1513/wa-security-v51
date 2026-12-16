// WA Security dashboard — monokrom, tanpa framework. Semua teks dari server dipasang lewat textContent (anti-XSS).
(() => {
'use strict';
const $app = document.getElementById('app');

// ------------------------------------------------------------------ util
const h = (tag, props, ...kids) => {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') value = v;
    else if (k === 'checked' || k === 'disabled') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  if (value !== undefined) el.value = value;
  return el;
};
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  kids.forEach((k) => el.append(k));
  return el;
};
const GLYPHS = {
  overview: [['rect', { x: 3, y: 3, width: 7, height: 7, rx: 1 }], ['rect', { x: 14, y: 3, width: 7, height: 7, rx: 1 }], ['rect', { x: 3, y: 14, width: 7, height: 7, rx: 1 }], ['rect', { x: 14, y: 14, width: 7, height: 7, rx: 1 }]],
  console: [['path', { d: 'M4 5h16v14H4z' }], ['path', { d: 'm8 10 2 2-2 2m5 0h3' }]],
  whatsapp: [['path', { d: 'M20.2 11.6a8.2 8.2 0 0 1-12.1 7.2L3.5 20l1.2-4.3a8.2 8.2 0 1 1 15.5-4.1Z' }], ['path', { d: 'M8.2 8.3c.4 2.5 2.4 4.7 5.2 5.6l1.5-1.1 2.2 1.1c-.2 1.6-1.4 2.5-3 2.2-3.8-.8-6.8-3.7-7.5-7.2-.3-1.5.7-2.6 2.1-2.8l1.2 2.1-.9 1.3' }]],
  security: [['path', { d: 'M12 3 19 6v5c0 4.8-2.9 8-7 10-4.1-2-7-5.2-7-10V6l7-3Z' }], ['path', { d: 'm9 12 2 2 4-4' }]],
  groups: [['circle', { cx: 9, cy: 8, r: 3 }], ['path', { d: 'M3.5 19v-1.2a5.5 5.5 0 0 1 11 0V19m1.5-13a3 3 0 0 1 0 5.8m1 3.2a4.5 4.5 0 0 1 3.5 4.3V19' }]],
  translate: [['path', { d: 'M4 5h10M9 3v2m4 0c-.5 4.4-3 7.2-7 9m1-6c1 2.8 3.5 5 6 6' }], ['path', { d: 'm14 19 3-8 3 8m-5-2h4' }]],
  stickers: [['rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }], ['path', { d: 'M14 4v6h6M8 14h2m4 0h2m-8 3h8' }]],
  settings: [['circle', { cx: 12, cy: 12, r: 3 }], ['path', { d: 'M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5v.1h-2.6v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1-1.8-1.8.1-.1A1.7 1.7 0 0 0 8 15a1.7 1.7 0 0 0-1.5-1H6.4v-2.6h.1A1.7 1.7 0 0 0 8 10a1.7 1.7 0 0 0-.3-1.9l-.1-.1 1.8-1.8.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5V5h2.6v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.1v2.6h-.1a1.7 1.7 0 0 0-1.5 1Z' }]],
  activity: [['path', { d: 'M3 12h4l2.2-6 4.1 12 2.2-6H21' }]],
  shield: [['path', { d: 'M12 3 19 6v5c0 4.8-2.9 8-7 10-4.1-2-7-5.2-7-10V6l7-3Z' }], ['path', { d: 'm9 12 2 2 4-4' }]],
  clock: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7v5l3 2' }]],
  arrow: [['path', { d: 'M7 17 17 7M8 7h9v9' }]],
  chevron: [['path', { d: 'm15 18-6-6 6-6' }]],
  check: [['path', { d: 'm5 12 4 4L19 6' }]],
  minus: [['path', { d: 'M5 12h14' }]],
  refresh: [['path', { d: 'M20 7v5h-5' }], ['path', { d: 'M20 12a8 8 0 1 1-2.34-5.66L20 9' }]],
};
const icon = (name, size = 16) => {
  const el = s('svg', { class: 'icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' });
  for (const [tag, attrs] of GLYPHS[name] || GLYPHS.activity) el.append(s(tag, attrs));
  return el;
};
const clock = (t) => new Date(t).toLocaleTimeString('id-ID', { hour12: false });
const stamp = (t) => new Date(t).toLocaleString('id-ID', { hour12: false, dateStyle: 'short', timeStyle: 'medium' });
const dur = (ms) => {
  let x = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(x / 86400), hh = Math.floor((x % 86400) / 3600), m = Math.floor((x % 3600) / 60);
  x %= 60;
  return d ? `${d}h ${hh}j ${m}m` : hh ? `${hh}j ${m}m ${x}d` : `${m}m ${x}d`;
};
const num = (n) => Number(n || 0).toLocaleString('id-ID');

async function api(url, body) {
  const r = await fetch(url, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let d;
  try { d = await r.json(); } catch { throw new Error('Respons server tidak valid'); }
  if (!r.ok) throw new Error(d.error || 'Permintaan gagal (' + r.status + ')');
  return d;
}
const toasts = h('div', { class: 'toasts' });
function toast(msg, err) {
  const t = h('div', { class: 'toast' + (err ? ' err' : '') }, msg);
  toasts.append(t);
  setTimeout(() => t.remove(), err ? 6000 : 2600);
}
const safe = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };

// ------------------------------------------------------------------ data bersama
const S = { state: null, health: null, connected: false, groupsSignature: null, refreshPending: false, groupErrorNotified: false, openGroups: [] };
const CON = { lines: [], lastId: 0, live: false, tags: new Set(), warnOnly: false, q: '', paused: false, buffer: 0, auto: true, subs: new Set() };
const notify = (x) => CON.subs.forEach((fn) => fn(x));
function pushLine(l) {
  if (l.id <= CON.lastId) return;
  CON.lastId = l.id;
  CON.lines.push(l);
  if (CON.lines.length > 2000) CON.lines.splice(0, CON.lines.length - 2000);
  notify(l);
}
function connectConsole() {
  const es = new EventSource('/api/console/stream?since=' + CON.lastId);
  es.onopen = () => { CON.live = true; notify('status'); };
  es.onerror = () => { CON.live = false; notify('status'); };
  es.onmessage = (e) => pushLine(JSON.parse(e.data));
  es.addEventListener('clear', () => { CON.lines = []; CON.buffer = 0; notify('clear'); });
}
const rate = () => CON.lines.filter((l) => l.time > Date.now() - 60000).length;

// ------------------------------------------------------------------ komponen kecil
const tag = (t, on) => h('span', { class: 'tag' + (on ? ' on' : '') }, t);
const onoff = (v) => h('span', { class: 'tag state-tag' + (v ? ' on' : '') }, icon(v ? 'check' : 'minus', 12), v ? 'ON' : 'OFF');
const sw = (checked, onchange, disabled) => {
  const i = h('input', { type: 'checkbox', checked, disabled, onchange: () => onchange(i) });
  return h('label', { class: 'sw' }, i, h('span'));
};
const lineEl = (l, mini) => h('div', { class: `ln ${l.level}${mini ? ' mini' : ''}` }, h('time', { class: 'dim' }, clock(l.time)), h('span', { class: 't' }, l.tag), h('span', { class: 'x' }, l.text));
const head = (n, title, sub) => [h('div', { class: 'eyebrow' }, `${n} / ${title}`), h('h1', {}, title), h('p', { class: 'sub' }, sub)];
const NAV_GROUPS = [
  ['Workspace', ['overview', 'console']],
  ['Manage', ['whatsapp', 'security', 'groups']],
  ['Tools', ['translate', 'stickers']],
  ['System', ['settings']],
];

async function saveFeatures(patch) {
  const r = await api('/api/features', { patch });
  if (S.state) S.state.config = r.config;
  return r.config;
}
function toggleRow(label, desc, value, onchange, opt = {}) {
  return h('div', {}, h('div', {}, h('b', {}, label, opt.note ? [' ', tag(opt.note)] : null), desc ? h('small', {}, desc) : null), sw(value, opt.disabled ? () => {} : onchange, opt.disabled));
}
function listEditor(label, items, onsave, placeholder) {
  let list = [...items];
  const chips = h('div', { class: 'chips' });
  const input = h('input', { type: 'text', placeholder });
  const draw = () => chips.replaceChildren(...(list.length ? list.map((x) => h('span', { class: 'chip' }, x, h('button', { title: 'Hapus', onclick: safe(async () => { const next = list.filter((y) => y !== x); list = await onsave(next); draw(); }) }, '×'))) : [h('span', { class: 'dim' }, 'Kosong')]));
  const add = safe(async () => {
    const v = input.value.trim();
    if (!v || list.includes(v)) return;
    list = await onsave([...list, v]);
    input.value = '';
    draw();
  });
  input.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  draw();
  return h('div', { class: 'card-b' }, h('h2', {}, label), h('div', { class: 'space-10' }), chips, h('div', { class: 'row' }, input, h('button', { class: 'btn', onclick: add }, 'Tambah')));
}

// ------------------------------------------------------------------ halaman: Overview
function viewOverview() {
  const v = { checked: h('div', { class: 'v' }, '0'), blocked: h('div', { class: 'v' }, '0'), groups: h('div', { class: 'v' }, '0'), up: h('div', { class: 'v' }, '—') };
  const tile = (k, el, n, glyph) => h('div', { class: 'card tile' }, h('div', { class: 'tile-label' }, h('div', { class: 'k' }, k), icon(glyph, 18)), el, h('div', { class: 'n' }, n));
  const chart = h('div');
  let chartRange = 60;
  let chartPainted = false;
  const rangeButtons = [15, 60].map((range) => h('button', {
    class: `range-btn${range === chartRange ? ' on' : ''}`,
    type: 'button',
    'aria-pressed': String(range === chartRange),
    onclick: () => {
      chartRange = range;
      rangeButtons.forEach((button, index) => {
        const selected = [15, 60][index] === chartRange;
        button.classList.toggle('on', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      paintChart(S.state?.series || [], true);
    },
  }, `${range} mnt`));
  const engine = h('div', { class: 'list' });
  const mini = h('div', { class: 'overview-console-mini' });
  const audit = h('div', { class: 'list' });
  const statusValue = h('strong', {}, 'Memuat status…');
  const statusCard = h('div', { class: 'overview-status' },
    h('span', { class: 'status-orbit', 'aria-hidden': 'true' }),
    h('div', { class: 'status-copy' }, h('span', { class: 'eyebrow' }, 'KONEKSI WHATSAPP'), statusValue, h('small', {}, 'Pembaruan otomatis setiap 4 detik')),
    h('button', { class: 'btn sm', onclick: () => go('whatsapp') }, 'Kelola koneksi', icon('arrow', 14)));
  const el = h('div', { class: 'overview' },
    h('div', { class: 'overview-head' },
      h('div', { class: 'overview-intro' }, h('div', { class: 'eyebrow' }, '01 / SISTEM OPERASI'), h('h1', {}, 'Overview'), h('p', { class: 'sub' }, 'Pantau aktivitas keamanan dan status bot dalam satu tempat.')),
      statusCard,
    ),
    h('div', { class: 'tiles' }, tile('Diperiksa', v.checked, 'pesan sejak start', 'activity'), tile('Ditindak', v.blocked, 'moderasi otomatis', 'shield'), tile('Grup', v.groups, 'dikenal bot', 'groups'), tile('Aktif', v.up, 'sejak proses start', 'clock')),
    h('div', { class: 'two' },
      h('div', {}, h('div', { class: 'card activity-card' }, h('div', { class: 'card-h' }, h('div', {}, h('h2', {}, 'Aktivitas pesan'), h('span', { class: 'card-kicker' }, 'REAL-TIME / PER MENIT')), h('div', { class: 'range-switch', role: 'group', 'aria-label': 'Rentang grafik' }, ...rangeButtons)), h('div', { class: 'card-b' }, chart)),
        h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Console terakhir'), h('button', { class: 'btn sm', onclick: () => go('console') }, 'Buka console', icon('arrow', 14))), mini)),
      h('div', {}, h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Mesin')), engine), h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Tindakan moderasi terbaru')), audit))));
  function paintChart(series, animate = false) {
    const points = series.slice(-chartRange);
    const W = 600, H = 150, max = Math.max(4, ...points.map((x) => x.c));
    const svg = s('svg', { class: `chart${animate ? ' chart-animate' : ''}`, viewBox: `0 0 ${W} ${H + 16}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Grafik aktivitas per menit' });
    for (const f of [0, .5, 1]) svg.append(s('line', { class: 'g', x1: 0, x2: W, y1: H - f * (H - 6), y2: H - f * (H - 6) }));
    points.forEach((x, i) => {
      const ch = (x.c / max) * (H - 6), bh = (x.b / max) * (H - 6), t = s('title');
      t.textContent = `${points.length - i} mnt lalu — diperiksa ${x.c}, ditindak ${x.b}`;
      const step = W / Math.max(points.length, 1), barWidth = Math.max(2, step * .58), barX = i * step + (step - barWidth) / 2;
      svg.append(s('g', {}, s('rect', { class: 'c', x: barX, y: H - ch, width: barWidth, height: Math.max(ch, x.c ? 1.5 : 0) }), s('rect', { class: 'b', x: barX, y: H - bh, width: barWidth, height: Math.max(bh, x.b ? 1.5 : 0) }), t));
    });
    chart.replaceChildren(svg,
      h('div', { class: 'chart-axis' }, h('span', {}, `${chartRange} menit lalu`), h('span', {}, 'sekarang')),
      h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'c' }), 'diperiksa'), h('span', {}, h('i', { class: 'b' }), 'ditindak'), h('span', { class: 'dim' }, `puncak ${max}/mnt`)));
  }
  function paint() {
    const st = S.state;
    if (!st) return;
    const c = st.config;
    statusCard.classList.toggle('is-connected', st.status === 'terhubung');
    statusCard.classList.toggle('is-waiting', st.status === 'menghubungkan' || st.status === 'menunggu kode');
    statusValue.textContent = st.status || 'Status tidak diketahui';
    v.checked.textContent = num(st.checked);
    v.blocked.textContent = num(st.blocked);
    v.groups.textContent = num(st.groupsKnown);
    paintChart(st.series || [], !chartPainted);
    chartPainted = true;
    engine.replaceChildren(
      ...[['Security engine', c.enabled], ['Lockdown global', c.lockdown], ['Auto-kick', c.autoKick], ['Translate', c.translateEnabled], ['Sticker maker', c.stickerEnabled], ['Sound sticker', c.stickerSound]].map(([k, val]) => h('div', {}, h('b', {}, k), onoff(val))));
    audit.replaceChildren(...(st.logs.filter((x) => x.tag === 'mod').slice(0, 6).map((x) => h('div', {}, h('span', {}, x.text), h('span', { class: 'dim mono' }, clock(x.time)))) || []));
    if (!audit.children.length) audit.append(h('div', { class: 'empty' }, 'Belum ada tindakan.'));
  }
  const paintMini = () => mini.replaceChildren(...(CON.lines.length ? CON.lines.slice(-8).map((l) => lineEl(l, true)) : [h('div', { class: 'dim' }, 'Menunggu aktivitas…')]));
  const tick = setInterval(() => { if (S.state) v.up.textContent = dur(Date.now() - S.state.uptime); }, 1000);
  const sub = () => paintMini();
  CON.subs.add(sub);
  paint();
  paintMini();
  return { el, onState: paint, cleanup: () => { clearInterval(tick); CON.subs.delete(sub); } };
}

// ------------------------------------------------------------------ halaman: Console
const TAGS = ['msg', 'cmd', 'mod', 'stk', 'conn', 'tr', 'sys', 'err'];
function viewConsole() {
  const term = h('div', { class: 'term', tabindex: '0', 'aria-live': 'off' });
  const bar = h('div', { class: 'statusbar' });
  const q = h('input', { type: 'search', class: 'console-search', placeholder: 'Cari di console…', value: CON.q });
  const pass = (l) => (!CON.tags.size || CON.tags.has(l.tag)) && (!CON.warnOnly || l.level !== 'info') && (!CON.q || `${l.tag} ${l.text}`.toLowerCase().includes(CON.q));
  const pauseBtn = h('button', { class: 'btn sm' });
  const autoBox = h('input', { type: 'checkbox', checked: CON.auto, onchange: () => { CON.auto = autoBox.checked; if (CON.auto) term.scrollTop = term.scrollHeight; } });
  function stat() {
    pauseBtn.textContent = CON.paused ? `Lanjutkan${CON.buffer ? ` (+${CON.buffer})` : ''}` : 'Jeda';
    bar.replaceChildren(h('span', {}, CON.live ? '■ stream live' : '□ stream terputus — menyambung ulang'), h('span', {}, `${num(CON.lines.length)} baris · ${rate()}/menit`));
  }
  function renderAll() {
    term.replaceChildren(...CON.lines.filter(pass).slice(-500).map((l) => lineEl(l)));
    if (!term.children.length) term.append(h('div', { class: 'ln' }, h('span'), h('span'), h('span', { class: 'dim' }, 'Tidak ada baris yang cocok dengan filter.')));
    if (CON.auto) term.scrollTop = term.scrollHeight;
    stat();
  }
  const chipEls = new Map();
  const syncChips = () => {
    for (const [k, b] of chipEls) b.classList.toggle('on', k === 'semua' ? !CON.tags.size && !CON.warnOnly : k === 'warn+' ? CON.warnOnly : CON.tags.has(k));
  };
  const chip = (key, fn) => {
    const b = h('button', { class: 'chipbtn', onclick: () => { fn(); syncChips(); renderAll(); } }, key);
    chipEls.set(key, b);
    return b;
  };
  const chips = [chip('semua', () => { CON.tags.clear(); CON.warnOnly = false; }),
    ...TAGS.map((t) => chip(t, () => (CON.tags.has(t) ? CON.tags.delete(t) : CON.tags.add(t)))),
    chip('warn+', () => { CON.warnOnly = !CON.warnOnly; })];
  syncChips();
  term.addEventListener('scroll', () => { const atEnd = term.scrollHeight - term.scrollTop - term.clientHeight < 24; if (!atEnd && CON.auto) { CON.auto = false; autoBox.checked = false; } });
  q.addEventListener('input', () => { CON.q = q.value.toLowerCase(); renderAll(); });
  pauseBtn.onclick = () => { CON.paused = !CON.paused; if (!CON.paused) { CON.buffer = 0; renderAll(); } stat(); };
  const showText = h('input', { type: 'checkbox', checked: !!S.state?.config.consoleShowText, onchange: safe(async () => {
    if (showText.checked && !confirm('Isi pesan grup akan tampil di console dan log server. Aktifkan hanya untuk debugging. Lanjutkan?')) { showText.checked = false; return; }
    try { await saveFeatures({ consoleShowText: showText.checked }); toast('Isi pesan: ' + (showText.checked ? 'tampil' : 'disembunyikan')); } catch (e) { showText.checked = !showText.checked; throw e; }
  }) });
  const el = h('div', {}, ...head('02', 'Console', 'Apa yang sedang dikerjakan bot, langsung dari proses: pesan masuk, perintah, moderasi, stiker, dan koneksi.'),
    h('div', { class: 'tools' }, ...chips, q),
    h('div', { class: 'tools' }, pauseBtn, h('label', { class: 'row mut' }, autoBox, 'auto-scroll'), h('label', { class: 'row mut' }, showText, 'tampilkan isi pesan'),
      h('span', { class: 'flex-grow' }), h('button', { class: 'btn sm', onclick: safe(async () => { await api('/api/console/clear', {}); toast('Console dikosongkan'); }) }, 'Bersihkan'), h('a', { class: 'btn sm', href: '/api/console/export', download: '' }, 'Unduh .log')),
    term, bar);
  const sub = (x) => {
    if (x === 'clear' || x === 'status') return x === 'clear' ? renderAll() : stat();
    if (!pass(x)) return;
    if (CON.paused) { CON.buffer++; return stat(); }
    if (term.firstChild && !term.firstChild.querySelector('time')) term.replaceChildren();
    term.append(lineEl(x));
    while (term.children.length > 600) term.firstChild.remove();
    if (CON.auto) term.scrollTop = term.scrollHeight;
    stat();
  };
  CON.subs.add(sub);
  renderAll();
  const t = setInterval(stat, 5000);
  return { el, cleanup: () => { CON.subs.delete(sub); clearInterval(t); } };
}

// ------------------------------------------------------------------ halaman: WhatsApp
function viewWhatsapp() {
  const box = h('div');
  let numberEdited = false;
  const number = h('input', { type: 'text', inputmode: 'numeric', value: S.state?.phoneNumber || '', placeholder: '6281234567890 (dengan kode negara)' });
  number.addEventListener('input', () => { numberEdited = true; });
  const numberField = h('div', { class: 'field pair-number-field' },
    h('label', {}, 'Nomor WhatsApp'), number,
    h('small', {}, 'Tersimpan di database. Agar bertahan saat redeploy, gunakan volume persisten untuk WA_DATA_DIR.'));
  const paint = () => {
    const st = S.state;
    if (!st) return;
    if (!numberEdited) number.value = st.phoneNumber || '';
    box.replaceChildren(
      h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Status koneksi'), tag(st.status, st.status === 'terhubung')),
        st.code ? h('div', { class: 'card-b' }, h('div', { class: 'mut' }, 'Masukkan kode ini di WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon:'), h('div', { class: 'code mono' }, st.code)) : null,
        h('div', { class: 'card-b row wrap' }, numberField, h('button', { class: 'btn solid no-shrink', onclick: safe(async () => {
          const entered = number.value;
          await api('/api/pair', { number: entered });
          number.value = entered.replace(/\D/g, '');
          numberEdited = false;
          toast('Meminta kode pairing… Nomor disimpan.');
        }) }, 'Pairing'),
          h('button', { class: 'btn no-shrink', onclick: safe(async () => { if (confirm('Logout WhatsApp dan hapus sesi?')) { await api('/api/logout', {}); toast('Sesi dihapus'); } }) }, 'Logout'))),
      h('p', { class: 'dim' }, 'Pairing menghapus sesi lama. Pastikan bot dijadikan admin di grup agar dapat menghapus pesan dan mengeluarkan anggota.'));
  };
  paint();
  return { el: h('div', {}, ...head('03', 'WhatsApp', 'Hubungkan satu akun WhatsApp melalui kode perangkat tertaut.'), box), onState: paint };
}

// ------------------------------------------------------------------ halaman: Security
const LABEL = {
  enabled: ['Perlindungan aktif', 'Matikan untuk menghentikan semua pemeriksaan'], lockdown: ['Lockdown', 'Hapus semua pesan anggota non-admin'],
  antiSpam: ['Anti-spam', 'Pesan identik berulang'], antiFlood: ['Anti-flood', 'Pesan bertubi-tubi dalam beberapa detik'], antiLink: ['Anti-link', 'Link di luar domain yang diizinkan'],
  antiInvite: ['Anti invite link', 'Undangan grup WhatsApp'], antiTagAll: ['Anti tag-all', 'Mention massal anggota'], antiStickerSpam: ['Anti sticker spam', ''], antiImageSpam: ['Anti image spam', ''],
  antiVideoSpam: ['Anti video spam', ''], antiAudioSpam: ['Anti audio spam', ''], antiDocumentSpam: ['Anti document spam', ''], antiBadword: ['Anti kata terlarang', 'Memakai daftar kata di bawah'],
  raidProtection: ['Raid protection', 'Belum diimplementasikan'], autoDelete: ['Hapus pesan pelanggar', ''], autoWarn: ['Beri peringatan', ''], autoKick: ['Keluarkan setelah batas peringatan', 'Bot harus admin'],
  translateEnabled: ['Translate', ''], stickerEnabled: ['Stiker', ''], stickerSound: ['Sound sticker', ''],
};
const SECTIONS = [['Master', ['enabled', 'lockdown']], ['Deteksi', ['antiSpam', 'antiFlood', 'antiLink', 'antiInvite', 'antiTagAll', 'antiStickerSpam', 'antiImageSpam', 'antiVideoSpam', 'antiAudioSpam', 'antiDocumentSpam', 'antiBadword', 'raidProtection']], ['Tindakan', ['autoDelete', 'autoWarn', 'autoKick']]];
function viewSecurity() {
  const el = h('div', {}, ...head('04', 'Security', 'Aturan global. Setiap perubahan langsung tersimpan; override per grup ada di halaman Groups.'));
  const c = S.state?.config;
  if (!c) return { el };
  for (const [title, keys] of SECTIONS) {
    el.append(h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, title)),
      h('div', { class: 'grid2' }, ...keys.map((k) => toggleRow(LABEL[k][0], LABEL[k][1], c[k], safe(async (i) => { try { await saveFeatures({ [k]: i.checked }); toast(`${LABEL[k][0]}: ${i.checked ? 'ON' : 'OFF'}`); } catch (e) { i.checked = !i.checked; throw e; } }), { disabled: k === 'raidProtection', note: k === 'raidProtection' ? 'belum aktif' : null })))));
  }
  const thr = h('input', { type: 'number', min: 1, max: 20, value: c.threshold });
  el.append(h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Ambang')), h('div', { class: 'card-b' }, h('div', { class: 'fields' }, h('div', { class: 'field' }, h('label', {}, 'Batas peringatan'), thr, h('small', {}, 'Jumlah peringatan sebelum auto-kick (1–20)'))),
    h('div', { class: 'space-14' }), h('button', { class: 'btn solid', onclick: safe(async () => { await saveFeatures({ threshold: Number(thr.value) }); toast('Ambang disimpan'); }) }, 'Simpan ambang'))));
  const warningMessage = h('textarea', { class: 'warning-template', rows: 5, maxlength: 1500, placeholder: '⚠️ @{{mention}}: {{reason}} terdeteksi. Peringatan {{count}}/{{threshold}}.', value: c.warningMessage || '' });
  el.append(h('div', { class: 'card warning-template-card' },
    h('div', { class: 'card-h' }, h('h2', {}, 'Pengumuman peringatan')),
    h('div', { class: 'card-b' },
      h('div', { class: 'field' }, h('label', {}, 'Teks peringatan'), warningMessage,
        h('small', {}, 'Bisa beberapa baris. Placeholder: {{mention}}, {{reason}}, {{count}} (jumlah warning), {{threshold}} (batas auto-kick), {{group}}. Kosongkan untuk memakai teks bawaan.')),
      h('div', { class: 'space-14' }),
      h('button', { class: 'btn solid', onclick: safe(async () => {
        await saveFeatures({ warningMessage: warningMessage.value });
        toast('Teks peringatan disimpan');
      }) }, 'Simpan teks peringatan'))));
  el.append(h('div', { class: 'card' }, listEditor('Domain yang diizinkan', c.allowDomains, async (l) => (await saveFeatures({ allowDomains: l })).allowDomains, 'contoh.com')),
    h('div', { class: 'card' }, listEditor('Kata terlarang', c.badwords, async (l) => (await saveFeatures({ badwords: l })).badwords, 'kata')));
  return { el };
}

// ------------------------------------------------------------------ halaman: Groups
const GROUP_TOGGLES = ['enabled', 'lockdown', 'antiSpam', 'antiFlood', 'antiLink', 'antiInvite', 'antiTagAll', 'antiBadword', 'autoDelete', 'autoWarn', 'autoKick', 'translateEnabled', 'stickerEnabled', 'stickerSound'];
const MEMBER_MENU_OPTIONS = [
  ['ping', '.ping — Cek koneksi'], ['runtime', '.runtime — Waktu aktif'], ['groupinfo', '.groupinfo — Info grup'],
  ['listadmin', '.listadmin — Daftar admin'], ['tr', '.tr — Terjemahkan teks'], ['ytsearch', '.ytsearch — Cari video YouTube'],
  ['music', '.music — Cari musik Jellyfin'], ['play', '.play — Tambah hasil ke antrean'], ['queue', '.queue — Lihat antrean musik'],
  ['skip', '.skip — Lewati lagu'], ['stop', '.stop — Hentikan antrean'],
  ['s', '.s — Buat stiker'], ['ss', '.ss — Sound sticker'], ['toimg', '.toimg — Ubah stiker ke gambar'], ['brat', '.brat <teks> — Stiker teks'],
];
const ADMIN_MENU_OPTIONS = [
  ...MEMBER_MENU_OPTIONS,
  ['link', '.link — Ambil link grup'],
  ['warn', '.warn — Beri peringatan'], ['warnings', '.warnings — Lihat peringatan'], ['unwarn', '.unwarn — Kurangi peringatan'],
  ['kick', '.kick — Keluarkan anggota'], ['promote', '.promote — Jadikan admin'], ['demote', '.demote — Cabut admin'],
  ['open', '.open — Buka grup'], ['close', '.close — Tutup grup'], ['tagall', '.tagall — Mention semua'],
  ['hidetag', '.hidetag — Mention tersembunyi'], ['lockdown', '.lockdown — Aktifkan lockdown'],
  ['unlockdown', '.unlockdown — Matikan lockdown'], ['setrule', '.setrule — Atur rule grup'],
];
function viewGroups() {
  const box = h('div');
  const el = h('div', {}, ...head('05', 'Groups', 'Grup yang dikenal bot. Ubah satu aturan untuk membuat override khusus grup; "Reset" mengembalikan ke aturan global.'), box);
  const open = new Set(S.openGroups);
  async function load() {
    const list = await api('/api/groups');
    S.groupsSignature = JSON.stringify(list);
    const g = S.state.config;
    box.replaceChildren(...(list.length ? list.map((x) => {
      const ov = x.overrides, n = Object.keys(ov).length;
      const prefixInput = h('input', { class: 'group-prefix', type: 'text', maxlength: 4, value: 'prefix' in ov ? ov.prefix : g.prefix, placeholder: '.' });
      const prefixCard = h('div', { class: 'card prefix-settings-card' },
        h('div', { class: 'card-h' }, h('h2', {}, 'Prefix command grup')),
        h('div', { class: 'card-b' },
          h('div', { class: 'field' }, h('label', {}, 'Prefix'), prefixInput, h('small', {}, 'Gunakan 1–4 simbol tanpa spasi. Default: titik (.). Pengaturan ini hanya berlaku di grup ini.')),
          h('div', { class: 'space-14' }),
          h('button', { class: 'btn solid', onclick: safe(async () => {
            await api('/api/group', { jid: x.jid, patch: { prefix: prefixInput.value } });
            toast('Prefix grup disimpan');
            load();
          }) }, 'Simpan prefix')));
      const toggles = h('div', { class: 'grid2' }, ...GROUP_TOGGLES.map((k) => toggleRow(LABEL[k][0], k in ov ? 'override grup' : 'mengikuti global', k in ov ? ov[k] : g[k], safe(async (i) => {
        try { await api('/api/group', { jid: x.jid, patch: { [k]: i.checked } }); toast(`${LABEL[k][0]}: ${i.checked ? 'ON' : 'OFF'}`); load(); } catch (e) { i.checked = !i.checked; throw e; }
      }))));
      const welcomeEnabled = h('input', { class: 'intro-enabled', type: 'checkbox', checked: 'welcomeEnabled' in ov ? ov.welcomeEnabled : g.welcomeEnabled, 'aria-label': 'Aktifkan intro card otomatis' });
      const welcomeMessage = h('textarea', { class: 'intro-template', rows: 6, maxlength: 1500, placeholder: 'Selamat datang {{mention}} di {{group}}! Silakan perkenalkan diri.', value: 'welcomeMessage' in ov ? ov.welcomeMessage : g.welcomeMessage });
      const welcomeCard = h('div', { class: 'card welcome-card' },
        h('div', { class: 'card-h' }, h('h2', {}, 'Intro card anggota baru')),
        h('div', { class: 'card-b' },
          h('div', { class: 'row welcome-toggle' }, h('label', { class: 'sw' }, welcomeEnabled, h('span')), h('div', {}, h('b', {}, 'Kirim otomatis saat member masuk'), h('small', {}, 'Atur khusus untuk grup ini'))),
          h('div', { class: 'space-14' }),
          h('div', { class: 'field' }, h('label', {}, 'Isi intro card'), welcomeMessage, h('small', {}, 'Bisa tempel beberapa baris. Placeholder: {{mention}} dan {{group}}. Maksimum 1.500 karakter.')),
          h('div', { class: 'space-14' }),
          h('button', { class: 'btn solid', onclick: safe(async () => {
            await api('/api/group', { jid: x.jid, patch: { welcomeEnabled: welcomeEnabled.checked, welcomeMessage: welcomeMessage.value } });
            toast('Intro card disimpan');
            load();
          }) }, 'Simpan intro card')));
      const memberSelected = new Set('memberMenuCommands' in ov ? ov.memberMenuCommands : g.memberMenuCommands);
      const adminSelected = new Set('adminMenuCommands' in ov ? ov.adminMenuCommands : g.adminMenuCommands);
      const memberChoices = MEMBER_MENU_OPTIONS.map(([name, label]) => h('label', { class: 'command-option' },
        h('input', { class: 'member-menu-choice', type: 'checkbox', value: name, checked: memberSelected.has(name) }), h('span', {}, label)));
      const adminChoices = ADMIN_MENU_OPTIONS.map(([name, label]) => h('label', { class: 'command-option' },
        h('input', { class: 'admin-menu-choice', type: 'checkbox', value: name, checked: adminSelected.has(name) }), h('span', {}, label)));
      const menuCard = h('div', { class: 'card menu-settings-card' },
        h('div', { class: 'card-h' }, h('h2', {}, 'Pilihan command menu')),
        h('div', { class: 'card-b' },
          h('p', { class: 'dim' }, 'Pilihan member juga membatasi command yang bisa dijalankan. Admin tetap punya akses penuh; pilihan admin hanya mengatur tampilan menu.'),
          h('div', { class: 'menu-select-grid' },
            h('section', {}, h('h3', {}, 'Menu member'), h('div', { class: 'command-options' }, ...memberChoices)),
            h('section', {}, h('h3', {}, 'Menu admin'), h('div', { class: 'command-options' }, ...adminChoices))),
          h('div', { class: 'space-14' }),
          h('button', { class: 'btn solid', onclick: safe(async () => {
            const memberMenuCommands = [...menuCard.querySelectorAll('.member-menu-choice:checked')].map((i) => i.value);
            const adminMenuCommands = [...menuCard.querySelectorAll('.admin-menu-choice:checked')].map((i) => i.value);
            await api('/api/group', { jid: x.jid, patch: { memberMenuCommands, adminMenuCommands } });
            toast('Pilihan menu disimpan');
            load();
          }) }, 'Simpan pilihan menu')));
      const body = h('div', {}, prefixCard, toggles, welcomeCard, menuCard);
      return h('div', { class: 'card' }, h('div', { class: 'card-h' },
        h('div', {}, h('b', {}, x.name || 'Grup tanpa nama'), h('div', { class: 'dim mono group-jid' }, x.jid)),
        h('div', { class: 'row' }, n ? tag(`${n} override`, true) : tag('global'), n ? h('button', { class: 'btn sm', onclick: safe(async () => { await api('/api/group/reset', { jid: x.jid }); toast('Dikembalikan ke global'); load(); }) }, 'Reset') : null,
          h('button', { class: 'btn sm', onclick: () => { open.has(x.jid) ? open.delete(x.jid) : open.add(x.jid); S.openGroups = [...open]; load(); } }, open.has(x.jid) ? 'Tutup' : 'Atur'))), open.has(x.jid) ? body : null);
    }) : [h('div', { class: 'card empty' }, 'Belum ada grup. Grup muncul setelah bot menerima pesan dari grup.')]));
  }
  safe(load)();
  return { el };
}

// ------------------------------------------------------------------ halaman: Translate & Stickers
const LANG_NAMES = { id: 'Indonesia', en: 'English', ja: '日本語', ko: '한국어', zh: '中文', ar: 'العربية', fr: 'Français', de: 'Deutsch', es: 'Español', pt: 'Português', ru: 'Русский', hi: 'हिन्दी', th: 'ไทย', ms: 'Melayu', it: 'Italiano', nl: 'Nederlands', tr: 'Türkçe', vi: 'Tiếng Việt' };
function form(c, defs, extra, saveLabel = 'Simpan') {
  const inputs = {};
  const body = h('div', { class: 'fields' });
  for (const d of defs) {
    let ctl;
    if (d.type === 'bool') ctl = h('input', { class: d.className, type: 'checkbox', checked: c[d.key] });
    else if (d.type === 'select') ctl = h('select', { class: d.className, value: c[d.key] }, d.options.map(([v, t]) => h('option', { value: v }, t)));
    else ctl = h('input', { class: d.className, type: d.type === 'number' ? 'number' : d.type === 'password' ? 'password' : d.type === 'color' ? 'color' : 'text', value: d.type === 'password' ? '' : c[d.key], min: d.min, max: d.max, placeholder: d.ph });
    inputs[d.key] = ctl;
    body.append(d.type === 'bool'
      ? h('div', { class: 'field' }, h('label', {}, d.label), h('label', { class: 'sw' }, ctl, h('span')), h('small', {}, d.hint || ''))
      : h('div', { class: 'field' }, h('label', {}, d.label), ctl, d.hint ? h('small', {}, d.hint) : null));
  }
  const save = h('button', { class: 'btn solid', onclick: safe(async () => {
    const patch = {};
    for (const d of defs) {
      const el = inputs[d.key];
      const val = d.type === 'bool' ? el.checked : d.type === 'number' ? Number(el.value) : el.value;
      if (d.type === 'password' && !val) continue;
      patch[d.key] = val;
    }
    await saveFeatures(patch);
    toast('Pengaturan disimpan');
  }) }, saveLabel);
  return h('div', { class: 'card' }, h('div', { class: 'card-b' }, body, h('div', { class: 'space-18' }), h('div', { class: 'row' }, save, extra || null)));
}
function viewTranslate() {
  const c = S.state?.config;
  if (!c) return { el: h('div') };
  const clear = h('button', { class: 'btn', onclick: safe(async () => { await saveFeatures({ translateApiKey: '' }); toast('API key dihapus'); go('translate'); }) }, 'Hapus API key');
  return { el: h('div', {}, ...head('06', 'Translate', 'Perintah .tr / .translate; bahasa sumber terdeteksi otomatis. H56 menjadi layanan utama, URL di bawah dipakai sebagai cadangan.'), form(c, [
    { key: 'translateEnabled', type: 'bool', label: 'Aktif' }, { key: 'translateDefault', type: 'select', label: 'Bahasa target default', options: Object.entries(LANG_NAMES) },
    { key: 'translateUrl', type: 'text', label: 'URL layanan cadangan (https)', ph: 'https://api.mymemory.translated.net/get' },
    { key: 'translateApiKey', type: 'password', label: 'API key cadangan', ph: c.translateApiKeySet ? 'tersimpan — kosongkan agar tidak berubah' : 'opsional', hint: 'Dipakai hanya oleh layanan cadangan; tidak pernah ditampilkan kembali maupun masuk ke backup' }], c.translateApiKeySet ? clear : null) ) };
}
function viewStickers() {
  const c = S.state?.config;
  if (!c) return { el: h('div') };
  const builtInFonts = ['Monaspace Neon', 'Arial', 'Georgia', 'Courier New', 'Impact', 'Comic Sans MS'].map((font) => [font, font]);
  const sectionForm = (title, description, fields, className, saveLabel) => {
    const card = form(c, fields, null, saveLabel);
    card.classList.add('sticker-form', className);
    card.insertBefore(h('div', { class: 'card-h sticker-section-heading' }, h('div', {}, h('h2', {}, title), h('p', { class: 'sticker-section-desc' }, description))), card.firstChild);
    return card;
  };
  const textForm = sectionForm('Stiker teks (.brat)', 'Atur tampilan teks yang dibuat dengan command .brat.', [
    { key: 'stickerTextEnabled', type: 'bool', label: 'Fitur aktif', hint: 'Gunakan .brat <teks> di WhatsApp.' },
    { key: 'stickerTextFont', type: 'select', label: 'Font tulisan', options: builtInFonts, className: 'sticker-text-font' },
    { key: 'stickerTextAlign', type: 'select', label: 'Perataan semua baris', options: [['center', 'Tengah'], ['left', 'Kiri'], ['right', 'Kanan']], className: 'sticker-text-align' },
    { key: 'stickerTextFontSize', type: 'number', label: 'Ukuran tulisan', min: 18, max: 72, className: 'sticker-text-size' },
    { key: 'stickerTextBackgroundColor', type: 'color', label: 'Warna latar', className: 'sticker-text-bg' },
    { key: 'stickerTextColor', type: 'color', label: 'Warna tulisan', className: 'sticker-text-color' },
  ], 'sticker-text-form', 'Simpan tampilan teks');
  const actualFontSelect = textForm.querySelector('.sticker-text-font');
  const customFontList = h('div', { class: 'custom-font-list', 'aria-live': 'polite' }, h('span', { class: 'dim' }, 'Memuat daftar font…'));
  async function loadFonts(selected = actualFontSelect.value) {
    const fonts = await api('/api/fonts');
    actualFontSelect.replaceChildren(...fonts.map((font) => h('option', { value: font.id }, font.name + (font.custom ? ' · diunggah' : ''))));
    actualFontSelect.value = fonts.some((font) => font.id === selected) ? selected : 'Monaspace Neon';
    const uploaded = fonts.filter((font) => font.custom);
    customFontList.replaceChildren(...(uploaded.length
      ? uploaded.map((font) => h('span', { class: 'font-chip' }, font.name))
      : [h('span', { class: 'dim' }, 'Belum ada font tambahan.')]));
    return fonts;
  }
  const fontFile = h('input', { class: 'font-upload-input', type: 'file', accept: '.ttf,.otf,font/ttf,font/otf', 'aria-label': 'Pilih file font TTF atau OTF' });
  const uploadButton = h('button', { class: 'btn solid', type: 'button', onclick: safe(async () => {
    const file = fontFile.files?.[0];
    if (!file) throw new Error('Pilih file font TTF atau OTF terlebih dahulu.');
    if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran font maksimal 5 MB.');
    const response = await fetch('/api/fonts?name=' + encodeURIComponent(file.name), {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
    });
    let result;
    try { result = await response.json(); } catch { throw new Error('Respons server saat upload font tidak valid.'); }
    if (!response.ok) throw new Error(result.error || 'Font gagal diunggah.');
    await loadFonts(result.id);
    toast(`Font ${result.name} berhasil diunggah. Simpan pengaturan untuk menerapkannya.`);
  }) }, 'Unggah font');
  const uploadCard = h('section', { class: 'card sticker-font-card' },
    h('div', { class: 'card-h sticker-section-heading' }, h('div', {}, h('h2', {}, 'Font milik sendiri'), h('p', { class: 'sticker-section-desc' }, 'Unggah font TTF atau OTF hingga 5 MB. File disimpan di server bot.'))),
    h('div', { class: 'card-b' },
      h('div', { class: 'font-upload-control' }, fontFile, uploadButton),
      customFontList));
  const page = h('div', { class: 'sticker-page' },
    ...head('07', 'Stickers', 'Atur kualitas media, tampilan .brat, dan identitas pack stiker.'),
    sectionForm('Pengaturan media', 'Batas dan kualitas untuk stiker gambar, video, dan animasi.', [
      { key: 'stickerEnabled', type: 'bool', label: 'Stiker aktif' },
      { key: 'stickerAudio', type: 'bool', label: 'Audio video terpisah', hint: '.s pada video juga mengirim voice note.' },
      { key: 'stickerSound', type: 'bool', label: 'Sound sticker (.ss)', hint: 'Format tidak resmi.' },
      { key: 'stickerMaxSeconds', type: 'number', label: 'Durasi maks (detik)', min: 1, max: 60 },
      { key: 'stickerMaxInputMB', type: 'number', label: 'Media masuk maks (MB)', min: 1, max: 100 },
      { key: 'stickerMaxKB', type: 'number', label: 'Ukuran stiker maks (KB)', min: 50, max: 2048 },
      { key: 'stickerFps', type: 'number', label: 'FPS animasi', min: 1, max: 30 },
      { key: 'stickerQuality', type: 'number', label: 'Kualitas WebP', min: 10, max: 100 },
    ], 'sticker-media-form', 'Simpan pengaturan media'),
    textForm,
    uploadCard,
    sectionForm('Identitas pack', 'Nama ini disimpan di metadata stiker yang dikirim.', [
      { key: 'stickerPack', type: 'text', label: 'Nama pack' },
      { key: 'stickerAuthor', type: 'text', label: 'Pembuat pack' },
    ], 'sticker-pack-form', 'Simpan identitas pack'));
  loadFonts(c.stickerTextFont).catch((error) => toast('Gagal memuat font: ' + error.message, true));
  return { el: page };
}

// ------------------------------------------------------------------ halaman: Settings
function viewSettings() {
  const out = h('pre', { class: 'mono dim settings-output' });
  return { el: h('div', {}, ...head('08', 'Settings', 'Tampilan, cadangan, dan pemeriksaan sistem.'),
    h('div', { class: 'card list' },
      h('div', {}, h('div', {}, h('b', {}, 'Tema'), h('small', {}, 'Gelap atau terang (tetap monokrom)')), h('button', { class: 'btn sm', onclick: () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('wa-theme', t); } catch (e) { /* abaikan */ } } }, 'Ganti tema')),
      h('div', {}, h('div', {}, h('b', {}, 'Cadangan konfigurasi'), h('small', {}, 'JSON, tanpa API key')), h('a', { class: 'btn sm', href: '/api/backup', download: '' }, 'Unduh')),
      h('div', {}, h('div', {}, h('b', {}, 'Pemeriksaan sistem'), h('small', {}, 'Node.js, FFmpeg, memori')), h('button', { class: 'btn sm', onclick: safe(async () => { const r = await api('/api/health'); out.textContent = `node    ${r.node}\nffmpeg  ${r.ffmpeg ? 'tersedia' : 'TIDAK ADA — ' + r.ffmpegVersion}\nmemori  ${r.rssMb} MB`; }) }, 'Periksa'))),
    out) };
}

// ------------------------------------------------------------------ kerangka & routing
const VIEWS = { overview: viewOverview, console: viewConsole, whatsapp: viewWhatsapp, security: viewSecurity, groups: viewGroups, translate: viewTranslate, stickers: viewStickers, settings: viewSettings };
const NAMES = { overview: 'Overview', console: 'Console', whatsapp: 'WhatsApp', security: 'Security', groups: 'Groups', translate: 'Translate', stickers: 'Stickers', settings: 'Settings' };
const CONFIG_VIEWS = new Set(['security', 'groups', 'translate', 'stickers']);
let main, pageHost, nav, live, syncStatus, syncText, refreshButton, pageTitle, cur = null;
function go(tab) {
  if (location.hash !== '#' + tab) { location.hash = '#' + tab; return; }
  cur?.cleanup?.();
  cur = VIEWS[tab]();
  cur.el.classList.add('page-enter');
  pageHost.replaceChildren(cur.el);
  main.setAttribute('aria-busy', 'false');
  pageTitle.textContent = NAMES[tab];
  nav.querySelectorAll('button').forEach((b) => {
    const active = b.dataset.tab === tab;
    b.classList.toggle('on', active);
    if (active) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.title = `${NAMES[tab]} · WA Security`;
}
const route = () => { const t = location.hash.slice(1); go(VIEWS[t] ? t : 'overview'); };
function paintRail() {
  const st = S.state;
  const ok = st?.status === 'terhubung';
  const status = st ? st.status : 'memuat…';
  live.className = 'live ' + (ok ? 'ok' : st?.status === 'menghubungkan' || st?.status === 'menunggu kode' ? 'wait' : '');
  live.setAttribute('aria-label', `Status WhatsApp: ${status}`);
  live.replaceChildren(h('span', { class: 'sq' }), h('span', { class: 'live-text' }, status));
}
function paintSync() {
  if (!syncStatus) return;
  const pending = S.refreshPending;
  syncStatus.className = `sync-status${S.connected ? ' connected' : ' disconnected'}${pending ? ' pending' : ''}`;
  syncText.textContent = pending ? 'Perubahan tersedia' : S.connected ? 'Auto-refresh aktif' : 'Menyambungkan ulang…';
  refreshButton.setAttribute('aria-label', pending ? 'Muat perubahan dashboard' : 'Segarkan dashboard');
  refreshButton.title = pending ? 'Muat perubahan dari perangkat lain' : 'Segarkan sekarang';
  refreshButton.classList.toggle('has-update', pending);
  refreshButton.replaceChildren(icon('refresh', 14), h('span', {}, pending ? 'Muat perubahan' : 'Segarkan'));
}
async function poll(force = false) {
  const previousConfig = S.state?.config ? JSON.stringify(S.state.config) : null;
  const wasConnected = S.connected;
  try {
    S.state = await api('/api/state');
    S.connected = true;
    paintRail();
    const tab = location.hash.slice(1);
    const configChanged = previousConfig !== null && previousConfig !== JSON.stringify(S.state.config);
    let groupsChanged = false;
    if (tab === 'groups') {
      try {
        const groups = await api('/api/groups');
        const signature = JSON.stringify(groups);
        groupsChanged = S.groupsSignature !== null && S.groupsSignature !== signature;
        S.groupsSignature = signature;
        S.groupErrorNotified = false;
      } catch (e) {
        if (!S.groupErrorNotified) {
          toast('Gagal memperbarui daftar grup: ' + e.message, true);
          S.groupErrorNotified = true;
        }
      }
    }
    const shouldRefresh = (configChanged && CONFIG_VIEWS.has(tab)) || groupsChanged;
    if (shouldRefresh || (force && S.refreshPending) || (!wasConnected && cur && CONFIG_VIEWS.has(tab))) {
      const focusedEditor = main.contains(document.activeElement) && document.activeElement.matches('input, select, textarea');
      if (focusedEditor && !force) {
        if (!S.refreshPending) toast('Ada perubahan dari perangkat lain. Simpan atau pilih “Muat perubahan” untuk memperbarui halaman.');
        S.refreshPending = true;
      } else {
        S.refreshPending = false;
        route();
        if (shouldRefresh) toast('Dashboard diperbarui dari perangkat lain');
      }
    } else cur?.onState?.();
    paintSync();
  } catch (e) {
    S.connected = false;
    paintRail();
    paintSync();
    if (wasConnected) toast('Koneksi dashboard terputus; mencoba kembali otomatis. ' + e.message, true);
  }
}
async function boot() {
  const navButton = (k) => h('button', { 'data-tab': k, 'aria-label': NAMES[k], title: NAMES[k], onclick: () => go(k) }, icon(k), h('span', {}, NAMES[k]));
  nav = h('nav', { id: 'primary-navigation', class: 'nav', 'aria-label': 'Navigasi utama' },
    NAV_GROUPS.map(([label, tabs]) => h('div', { class: 'nav-group' }, h('div', { class: 'nav-group-label' }, label), tabs.map(navButton))));
  live = h('div', { class: 'live' });
  syncText = h('span', {}, 'Menyiapkan sinkronisasi…');
  syncStatus = h('div', { class: 'sync-status', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'sync-dot' }), syncText);
  refreshButton = h('button', { class: 'btn sm refresh-btn', type: 'button', onclick: () => poll(true) }, icon('refresh', 14), h('span', {}, 'Segarkan'));
  pageTitle = h('strong', { class: 'topbar-title', 'aria-live': 'polite', 'aria-atomic': 'true' }, 'Overview');
  pageHost = h('div', { class: 'page-host' },
    h('div', { class: 'loading-screen', role: 'status' },
      h('div', { class: 'loading-copy' }, h('span', { class: 'loading-spinner' }), h('span', {}, 'Menyiapkan dashboard…')),
      h('div', { class: 'skeleton-grid' }, ...Array.from({ length: 4 }, () => h('div', { class: 'skeleton-card' }))),
      h('div', { class: 'skeleton-panel' })));
  main = h('main', { 'aria-label': 'Konten dashboard', 'aria-busy': 'true' },
    h('header', { class: 'topbar' },
      h('div', { class: 'topbar-heading' }, h('span', { class: 'topbar-eyebrow' }, 'WA SECURITY / WORKSPACE'), pageTitle),
      h('div', { class: 'topbar-actions' }, syncStatus, refreshButton)),
    pageHost);
  const app = h('div', { class: 'app' });
  const collapse = h('button', {
    class: 'btn sm rail-toggle',
    type: 'button',
    title: 'Ciutkan sidebar',
    'aria-label': 'Ciutkan sidebar',
    'aria-controls': 'primary-navigation',
    'aria-expanded': 'true',
    onclick: () => setSidebarCollapsed(!app.classList.contains('rail-collapsed')),
  }, icon('chevron', 16));
  const setSidebarCollapsed = (collapsed, persist = true) => {
    app.classList.toggle('rail-collapsed', collapsed);
    const label = collapsed ? 'Lebarkan sidebar' : 'Ciutkan sidebar';
    collapse.setAttribute('aria-label', label);
    collapse.title = label;
    collapse.setAttribute('aria-expanded', String(!collapsed));
    if (persist) {
      try { localStorage.setItem('wa-sidebar', collapsed ? 'collapsed' : 'expanded'); } catch (e) { /* penyimpanan opsional */ }
    }
  };
  let sidebarCollapsed = false;
  try { sidebarCollapsed = localStorage.getItem('wa-sidebar') === 'collapsed'; } catch (e) { /* preferensi bawaan */ }
  setSidebarCollapsed(sidebarCollapsed, false);
  app.append(
    h('aside', { class: 'rail' }, h('div', { class: 'mark' }, h('b', { title: 'WA Security' }, h('span', { class: 'brand-name' }, 'WA·SEC')), collapse, h('span', {}, 'v5.1')), nav, h('div', { class: 'rail-foot' }, live)),
    main,
  );
  $app.replaceChildren(app, toasts);
  try {
    CON.lines = await api('/api/console?limit=500');
    CON.lastId = CON.lines.length ? CON.lines[CON.lines.length - 1].id : 0;
  } catch (e) { toast('Riwayat console belum dapat dimuat: ' + e.message, true); }
  await poll();
  connectConsole();
  window.addEventListener('hashchange', route);
  route();
  setInterval(() => { if (!document.hidden) poll(); }, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  window.addEventListener('online', () => poll(true));
}
boot();
})();
