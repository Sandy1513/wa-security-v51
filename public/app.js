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
const S = { state: null, health: null };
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
const onoff = (v) => tag(v ? 'ON' : 'OFF', v);
const sw = (checked, onchange, disabled) => {
  const i = h('input', { type: 'checkbox', checked, disabled, onchange: () => onchange(i) });
  return h('label', { class: 'sw' }, i, h('span'));
};
const lineEl = (l, mini) => h('div', { class: `ln ${l.level}${mini ? ' mini' : ''}` }, h('time', { class: 'dim' }, clock(l.time)), h('span', { class: 't' }, l.tag), h('span', { class: 'x' }, l.text));
const head = (n, title, sub) => [h('div', { class: 'eyebrow' }, `${n} / ${title}`), h('h1', {}, title), h('p', { class: 'sub' }, sub)];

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
  return h('div', { class: 'card-b' }, h('h2', {}, label), h('div', { style: 'height:10px' }), chips, h('div', { class: 'row' }, input, h('button', { class: 'btn', onclick: add }, 'Tambah')));
}

// ------------------------------------------------------------------ halaman: Overview
function viewOverview() {
  const v = { checked: h('div', { class: 'v' }, '0'), blocked: h('div', { class: 'v' }, '0'), groups: h('div', { class: 'v' }, '0'), up: h('div', { class: 'v' }, '—') };
  const tile = (k, el, n) => h('div', { class: 'card tile' }, h('div', { class: 'k' }, k), el, h('div', { class: 'n' }, n));
  const chart = h('div');
  const engine = h('div', { class: 'list' });
  const mini = h('div', { style: 'padding:8px 14px;font:12.5px/1.6 var(--mono)' });
  const audit = h('div', { class: 'list' });
  const el = h('div', {}, ...head('01', 'Overview', 'Ringkasan kerja bot: pemeriksaan pesan, tindakan moderasi, dan aktivitas terbaru.'),
    h('div', { class: 'tiles' }, tile('Diperiksa', v.checked, 'pesan sejak start'), tile('Ditindak', v.blocked, 'moderasi otomatis'), tile('Grup', v.groups, 'dikenal bot'), tile('Aktif', v.up, 'sejak proses start')),
    h('div', { class: 'two' },
      h('div', {}, h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Aktivitas 60 menit terakhir')), h('div', { class: 'card-b' }, chart)),
        h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Console terakhir'), h('button', { class: 'btn sm', onclick: () => go('console') }, 'Buka console')), mini)),
      h('div', {}, h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Mesin')), engine), h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Tindakan moderasi terbaru')), audit))));
  function paintChart(series) {
    const W = 600, H = 150, max = Math.max(4, ...series.map((x) => x.c));
    const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H + 16}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Grafik aktivitas per menit' });
    for (const f of [0, .5, 1]) svg.append(s('line', { class: 'g', x1: 0, x2: W, y1: H - f * (H - 6), y2: H - f * (H - 6) }));
    series.forEach((x, i) => {
      const ch = (x.c / max) * (H - 6), bh = (x.b / max) * (H - 6), t = s('title');
      t.textContent = `${60 - i} mnt lalu — diperiksa ${x.c}, ditindak ${x.b}`;
      svg.append(s('g', {}, s('rect', { class: 'c', x: i * 10 + 1, y: H - ch, width: 8, height: Math.max(ch, x.c ? 1.5 : 0) }), s('rect', { class: 'b', x: i * 10 + 1, y: H - bh, width: 8, height: Math.max(bh, x.b ? 1.5 : 0) }), t));
    });
    chart.replaceChildren(svg, h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'c' }), 'diperiksa'), h('span', {}, h('i', { class: 'b' }), 'ditindak'), h('span', { class: 'dim' }, `puncak ${max}/mnt`)));
  }
  function paint() {
    const st = S.state;
    if (!st) return;
    const c = st.config;
    v.checked.textContent = num(st.checked);
    v.blocked.textContent = num(st.blocked);
    v.groups.textContent = num(st.groupsKnown);
    paintChart(st.series || []);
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
  const q = h('input', { type: 'search', placeholder: 'Cari di console…', value: CON.q, style: 'max-width:240px' });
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
      h('span', { style: 'flex:1' }), h('button', { class: 'btn sm', onclick: safe(async () => { await api('/api/console/clear', {}); toast('Console dikosongkan'); }) }, 'Bersihkan'), h('a', { class: 'btn sm', href: '/api/console/export', download: '' }, 'Unduh .log')),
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
  const number = h('input', { type: 'text', inputmode: 'numeric', placeholder: '6281234567890 (dengan kode negara)' });
  const paint = () => {
    const st = S.state;
    if (!st) return;
    box.replaceChildren(
      h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Status koneksi'), tag(st.status, st.status === 'terhubung')),
        st.code ? h('div', { class: 'card-b' }, h('div', { class: 'mut' }, 'Masukkan kode ini di WhatsApp → Perangkat tertaut → Tautkan dengan nomor telepon:'), h('div', { class: 'code mono' }, st.code)) : null,
        h('div', { class: 'card-b row wrap' }, number, h('button', { class: 'btn solid', style: 'flex:none', onclick: safe(async () => { await api('/api/pair', { number: number.value }); toast('Meminta kode pairing…'); }) }, 'Pairing'),
          h('button', { class: 'btn', style: 'flex:none', onclick: safe(async () => { if (confirm('Logout WhatsApp dan hapus sesi?')) { await api('/api/logout', {}); toast('Sesi dihapus'); } }) }, 'Logout'))),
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
    h('div', { style: 'height:14px' }), h('button', { class: 'btn solid', onclick: safe(async () => { await saveFeatures({ threshold: Number(thr.value) }); toast('Ambang disimpan'); }) }, 'Simpan ambang'))));
  el.append(h('div', { class: 'card' }, listEditor('Domain yang diizinkan', c.allowDomains, async (l) => (await saveFeatures({ allowDomains: l })).allowDomains, 'contoh.com')),
    h('div', { class: 'card' }, listEditor('Kata terlarang', c.badwords, async (l) => (await saveFeatures({ badwords: l })).badwords, 'kata')));
  return { el };
}

// ------------------------------------------------------------------ halaman: Groups
const GROUP_TOGGLES = ['enabled', 'lockdown', 'antiSpam', 'antiFlood', 'antiLink', 'antiInvite', 'antiTagAll', 'antiBadword', 'autoDelete', 'autoWarn', 'autoKick', 'translateEnabled', 'stickerEnabled', 'stickerSound'];
function viewGroups() {
  const box = h('div');
  const el = h('div', {}, ...head('05', 'Groups', 'Grup yang dikenal bot. Ubah satu aturan untuk membuat override khusus grup; "Reset" mengembalikan ke aturan global.'), box);
  const open = new Set();
  async function load() {
    const list = await api('/api/groups');
    const g = S.state.config;
    box.replaceChildren(...(list.length ? list.map((x) => {
      const ov = x.overrides, n = Object.keys(ov).length;
      const body = h('div', { class: 'grid2' }, ...GROUP_TOGGLES.map((k) => toggleRow(LABEL[k][0], k in ov ? 'override grup' : 'mengikuti global', k in ov ? ov[k] : g[k], safe(async (i) => {
        try { await api('/api/group', { jid: x.jid, patch: { [k]: i.checked } }); toast(`${LABEL[k][0]}: ${i.checked ? 'ON' : 'OFF'}`); load(); } catch (e) { i.checked = !i.checked; throw e; }
      }))));
      return h('div', { class: 'card' }, h('div', { class: 'card-h' },
        h('div', {}, h('b', {}, x.name || 'Grup tanpa nama'), h('div', { class: 'dim mono', style: 'font-size:11px' }, x.jid)),
        h('div', { class: 'row' }, n ? tag(`${n} override`, true) : tag('global'), n ? h('button', { class: 'btn sm', onclick: safe(async () => { await api('/api/group/reset', { jid: x.jid }); toast('Dikembalikan ke global'); load(); }) }, 'Reset') : null,
          h('button', { class: 'btn sm', onclick: () => { open.has(x.jid) ? open.delete(x.jid) : open.add(x.jid); load(); } }, open.has(x.jid) ? 'Tutup' : 'Atur'))), open.has(x.jid) ? body : null);
    }) : [h('div', { class: 'card empty' }, 'Belum ada grup. Grup muncul setelah bot menerima pesan dari grup.')]));
  }
  safe(load)();
  return { el };
}

// ------------------------------------------------------------------ halaman: Translate & Stickers
const LANG_NAMES = { id: 'Indonesia', en: 'English', ja: '日本語', ko: '한국어', zh: '中文', ar: 'العربية', fr: 'Français', de: 'Deutsch', es: 'Español', pt: 'Português', ru: 'Русский', hi: 'हिन्दी', th: 'ไทย', ms: 'Melayu', it: 'Italiano', nl: 'Nederlands', tr: 'Türkçe', vi: 'Tiếng Việt' };
function form(c, defs, extra) {
  const inputs = {};
  const body = h('div', { class: 'fields' });
  for (const d of defs) {
    let ctl;
    if (d.type === 'bool') ctl = h('input', { type: 'checkbox', checked: c[d.key] });
    else if (d.type === 'select') ctl = h('select', { value: c[d.key] }, d.options.map(([v, t]) => h('option', { value: v }, t)));
    else ctl = h('input', { type: d.type === 'number' ? 'number' : d.type === 'password' ? 'password' : 'text', value: d.type === 'password' ? '' : c[d.key], min: d.min, max: d.max, placeholder: d.ph });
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
  }) }, 'Simpan');
  return h('div', { class: 'card' }, h('div', { class: 'card-b' }, body, h('div', { style: 'height:18px' }), h('div', { class: 'row' }, save, extra || null)));
}
function viewTranslate() {
  const c = S.state?.config;
  if (!c) return { el: h('div') };
  const clear = h('button', { class: 'btn', onclick: safe(async () => { await saveFeatures({ translateApiKey: '' }); toast('API key dihapus'); go('translate'); }) }, 'Hapus API key');
  return { el: h('div', {}, ...head('06', 'Translate', 'Perintah .tr id teks — atau balas pesan lalu ketik .tr id.'), form(c, [
    { key: 'translateEnabled', type: 'bool', label: 'Aktif' }, { key: 'translateDefault', type: 'select', label: 'Bahasa default', options: Object.entries(LANG_NAMES) },
    { key: 'translateUrl', type: 'text', label: 'URL layanan (https)', ph: 'https://api.mymemory.translated.net/get' },
    { key: 'translateApiKey', type: 'password', label: 'API key', ph: c.translateApiKeySet ? 'tersimpan — kosongkan agar tidak berubah' : 'opsional', hint: 'Tidak pernah ditampilkan kembali maupun masuk ke backup' }], c.translateApiKeySet ? clear : null) ) };
}
function viewStickers() {
  const c = S.state?.config;
  if (!c) return { el: h('div') };
  return { el: h('div', {}, ...head('07', 'Stickers', 'Perintah .s, .s full, .s silent, .ss (sound sticker eksperimental), .toimg. Memerlukan FFmpeg.'), form(c, [
    { key: 'stickerEnabled', type: 'bool', label: 'Stiker aktif' }, { key: 'stickerAudio', type: 'bool', label: 'Audio video terpisah', hint: '.s pada video juga kirim voice note' }, { key: 'stickerSound', type: 'bool', label: 'Sound sticker (.ss)', hint: 'Format tidak resmi' },
    { key: 'stickerMaxSeconds', type: 'number', label: 'Durasi maks (detik)', min: 1, max: 60 }, { key: 'stickerMaxInputMB', type: 'number', label: 'Media masuk maks (MB)', min: 1, max: 100 },
    { key: 'stickerMaxKB', type: 'number', label: 'Ukuran stiker maks (KB)', min: 50, max: 2048 }, { key: 'stickerFps', type: 'number', label: 'FPS animasi', min: 1, max: 30 }, { key: 'stickerQuality', type: 'number', label: 'Kualitas WebP', min: 10, max: 100 },
    { key: 'stickerPack', type: 'text', label: 'Nama pack' }, { key: 'stickerAuthor', type: 'text', label: 'Pembuat pack' }]) ) };
}

// ------------------------------------------------------------------ halaman: Settings
function viewSettings() {
  const out = h('pre', { class: 'mono dim', style: 'margin:12px 0 0;white-space:pre-wrap' });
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
let main, nav, live, cur = null;
function go(tab) {
  if (location.hash !== '#' + tab) { location.hash = '#' + tab; return; }
  cur?.cleanup?.();
  cur = VIEWS[tab]();
  main.replaceChildren(cur.el);
  nav.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  document.title = `${NAMES[tab]} · WA Security`;
}
const route = () => { const t = location.hash.slice(1); go(VIEWS[t] ? t : 'overview'); };
function paintRail() {
  const st = S.state;
  const ok = st?.status === 'terhubung';
  live.className = 'live ' + (ok ? 'ok' : st?.status === 'menghubungkan' || st?.status === 'menunggu kode' ? 'wait' : '');
  live.replaceChildren(h('span', { class: 'sq' }), st ? st.status : 'memuat…');
}
async function poll() {
  try {
    S.state = await api('/api/state');
    paintRail();
    cur?.onState?.();
  } catch { /* coba lagi pada giliran berikutnya */ }
}
async function boot() {
  nav = h('nav', { class: 'nav' }, Object.keys(VIEWS).map((k, i) => h('button', { 'data-tab': k, onclick: () => go(k) }, h('i', {}, String(i + 1).padStart(2, '0')), NAMES[k])));
  live = h('div', { class: 'live' });
  main = h('main');
  $app.replaceChildren(h('div', { class: 'app' }, h('aside', { class: 'rail' }, h('div', { class: 'mark' }, h('b', {}, 'WA·SEC'), h('span', {}, 'v5.1')), nav, h('div', { class: 'rail-foot' }, live)), main), toasts);
  try {
    CON.lines = await api('/api/console?limit=500');
    CON.lastId = CON.lines.length ? CON.lines[CON.lines.length - 1].id : 0;
  } catch { /* stream akan mengisi */ }
  await poll();
  connectConsole();
  window.addEventListener('hashchange', route);
  route();
  setInterval(poll, 4000);
}
boot();
})();
