'use strict';
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const youtubeSearchApi = require('youtube-search-api');
const { translate: h56Translate } = require('h56-translator');
const { DEFAULTS, SCHEMA, GROUP_KEYS, FEATURE_KEYS, LANGS, validatePatch } = require('./lib/schema');
const { createConsole } = require('./lib/console');
const jellyfin = require('./lib/jellyfin.cjs');

const DATA = process.env.WA_DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });
const SESSION = path.join(DATA, 'session');
const con = createConsole();

// ------------------------------------------------------------------ penyimpanan
let db = { groups: {}, warnings: {}, blacklist: [], whitelist: [], logs: [], features: {}, names: {}, phoneNumber: '' };
let number = '';
let store = null;
const storeReady = require('./storage.cjs').createStore(DATA, db).then((s) => {
  store = s;
  db = { ...db, ...s.state };
  for (const k of ['groups', 'warnings', 'features', 'names']) db[k] = db[k] || {};
  for (const k of ['blacklist', 'whitelist', 'logs']) db[k] = db[k] || [];
  const savedNumber = String(db.phoneNumber || '').replace(/\D/g, '');
  number = /^\d{9,15}$/.test(savedNumber) ? savedNumber : '';
  db.phoneNumber = number;
  return s;
});
const save = () => (store ? store.save(db) : storeReady.then(() => store.save(db)));

// ------------------------------------------------------------------ log & console
const state = { status: 'terputus', code: null, checked: 0, blocked: 0, uptime: Date.now() };
/** Log penting: tampil di console DAN tersimpan di "Recent activity" (penulisan disk ditunda). */
function log(text, tag = 'sys', level = 'info') {
  const line = con.emit(tag, text, level);
  db.logs.unshift({ time: line.time, text: line.text, tag, level });
  if (db.logs.length > 500) db.logs.length = 500;
  save();
  return line;
}
/** Jejak aktivitas: hanya console (memori), tidak ditulis ke disk. */
const trace = (tag, text, level = 'info') => con.emit(tag, text, level);
function setStatus(x) {
  if (state.status !== x) {
    state.status = x;
    trace('conn', 'status: ' + x);
  }
}

// ------------------------------------------------------------------ util
let sock = null;
let starting = false;
let wantRun = false;
let retry = null;
let attempts = 0;
const windows = new Map();
const musicQueues = new Map();
const musicSearches = new Map();
const jidUser = (j) => String(j || '').split('@')[0].split(':')[0];
const cfg = (j) => ({ ...DEFAULTS, ...db.features, ...(db.groups[j] || {}) });
const unwrap = (m) => {
  let x = m || {};
  while (x.ephemeralMessage || x.viewOnceMessage || x.viewOnceMessageV2 || x.viewOnceMessageV2Extension) {
    x = x.ephemeralMessage?.message || x.viewOnceMessage?.message || x.viewOnceMessageV2?.message || x.viewOnceMessageV2Extension?.message || x;
  }
  return x;
};
const textOf = (m) => {
  const x = unwrap(m.message);
  return x.conversation || x.extendedTextMessage?.text || x.imageMessage?.caption || x.videoMessage?.caption || x.documentMessage?.caption || '';
};
function quotedMessage(message) {
  const x = unwrap(message);
  const ci = x.extendedTextMessage?.contextInfo || x.imageMessage?.contextInfo || x.videoMessage?.contextInfo;
  return ci?.quotedMessage ? unwrap(ci.quotedMessage) : null;
}

const mdCache = new Map();
async function metadata(j) {
  const c = mdCache.get(j);
  if (c && Date.now() - c.t < 60000) return c.md;
  if (!sock) throw Error('Bot belum terhubung ke WhatsApp');
  const md = await sock.groupMetadata(j);
  mdCache.set(j, { t: Date.now(), md });
  if (mdCache.size > 300) mdCache.delete(mdCache.keys().next().value);
  if (db.names[j] !== md.subject) {
    db.names[j] = md.subject;
    if (Object.keys(db.names).length > 1000) delete db.names[Object.keys(db.names)[0]];
    save();
  }
  return md;
}
const gname = (j) => (j.endsWith('@g.us') ? mdCache.get(j)?.md.subject || db.names[j] || jidUser(j) : 'chat pribadi');
const welcomeBatches = new Map();
let welcomeBatchDelay = 1000;
async function welcomeNewMembers(s, j, participants) {
  if (s !== sock || !j?.endsWith('@g.us') || !Array.isArray(participants)) return;
  const c = cfg(j);
  if (!c.welcomeEnabled) return;
  const template = String(c.welcomeMessage || '').trim();
  if (!template) {
    log('Intro card aktif tanpa isi di ' + gname(j), 'welcome', 'warn');
    return;
  }
  const botUsers = new Set([s.user?.id, s.user?.lid].filter(Boolean).map(jidUser));
  const uniqueMembers = new Map();
  for (const item of participants) {
    const member = typeof item === 'string' ? item : item?.id;
    if (typeof member === 'string' && member.includes('@') && !uniqueMembers.has(jidUser(member))) uniqueMembers.set(jidUser(member), member);
  }
  const members = [...uniqueMembers.values()].filter((p) => !botUsers.has(jidUser(p)));
  if (!members.length) return;
  let groupName = gname(j);
  try { groupName = (await metadata(j)).subject || groupName; }
  catch (e) { log('Nama grup intro card gagal dibaca: ' + e.message, 'welcome', 'warn'); }
  const mention = members.map((p) => '@' + jidUser(p)).join(' ');
  const hasMention = /\{\{mention\}\}/.test(template);
  let text = template.replace(/\{\{mention\}\}/g, mention).replace(/\{\{group\}\}/g, groupName);
  if (!hasMention) text = mention + '\n' + text;
  await s.sendMessage(j, { text, mentions: members });
  log(`Intro card dikirim untuk ${members.length} anggota baru di ${groupName}`, 'welcome');
}
function queueWelcome(s, j, participants) {
  if (s !== sock || !j?.endsWith('@g.us') || !Array.isArray(participants) || !cfg(j).welcomeEnabled) return;
  let batch = welcomeBatches.get(j);
  if (!batch || batch.sock !== s) {
    if (batch) clearTimeout(batch.timer);
    batch = { sock: s, participants: [], timer: null };
    welcomeBatches.set(j, batch);
  }
  batch.participants.push(...participants);
  clearTimeout(batch.timer);
  batch.timer = setTimeout(() => {
    welcomeBatches.delete(j);
    welcomeNewMembers(s, j, batch.participants).catch((e) => log('Intro card gagal: ' + e.message, 'welcome', 'error'));
  }, welcomeBatchDelay);
  batch.timer.unref?.();
}
async function onGroupParticipantsUpdate(s, update = {}) {
  const { id, action, participants = [] } = update || {};
  if (id) mdCache.delete(id);
  if (action === 'add') queueWelcome(s, id, participants);
}
/** Cocokkan terhadap id/lid/nomor telepon (grup dengan alamat LID). */
async function isAdmin(j, ids) {
  const want = new Set([].concat(ids).filter(Boolean).map(jidUser));
  const md = await metadata(j);
  return md.participants.some((p) => !!p.admin && [p.id, p.lid, p.phoneNumber].filter(Boolean).some((x) => want.has(jidUser(x))));
}
const botIds = (s) => [s.user?.id, s.user?.lid];

async function warn(j, u) {
  const k = j + '|' + jidUser(u);
  db.warnings[k] = (db.warnings[k] || 0) + 1;
  save();
  return db.warnings[k];
}

function formatWarning(c, j, u, reason, count, fallback) {
  const template = String(c.warningMessage || '').trim() || fallback;
  const values = {
    mention: jidUser(u),
    reason,
    count: String(count),
    threshold: String(c.threshold),
    group: gname(j),
  };
  return template.replace(/\{\{(mention|reason|count|threshold|group)\}\}/g, (_, key) => values[key]);
}

// ------------------------------------------------------------------ moderasi
/** Setiap langkah berdiri sendiri: gagal menghapus pesan tidak boleh membatalkan peringatan atau kick. */
async function moderate(s, m, j, why, c) {
  const u = m.key.participant || m.key.remoteJid;
  if (db.whitelist.includes(jidUser(u))) return;
  state.blocked++;
  con.bump('b');
  const errors = [];
  const step = async (name, fn) => {
    try {
      return { ok: true, value: await fn() };
    } catch (e) {
      errors.push(`${name}: ${e.message}`);
      return { ok: false };
    }
  };
  if (c.autoDelete) await step('hapus pesan', () => s.sendMessage(j, { delete: m.key }));
  const n = c.autoWarn ? await warn(j, u) : 0;
  const warningCount = c.autoWarn ? n : (db.warnings[j + '|' + jidUser(u)] || 0);
  const fallback = `⚠️ @{{mention}}: {{reason}} terdeteksi.${c.autoWarn ? ` Peringatan {{count}}/{{threshold}}.` : ''}`;
  const warning = formatWarning(c, j, u, why, warningCount, fallback);
  await step('kirim peringatan', () => s.sendMessage(j, { text: warning, mentions: [u] }));
  let kicked = false;
  if (c.autoKick && n >= c.threshold) {
    if (await isAdmin(j, botIds(s)).catch(() => false)) {
      kicked = (await step('kick', () => s.groupParticipantsUpdate(j, [u], 'remove'))).ok;
    } else errors.push('kick: bot bukan admin');
  }
  log(`${why}: ${jidUser(u)} di ${gname(j)}${kicked ? ' (dikeluarkan)' : ''}${errors.length ? ` — sebagian gagal (${errors.join('; ')})` : ''}`, 'mod', errors.length ? 'warn' : 'info');
}

const hostOf = (l) => {
  try {
    return new URL(/^https?:/i.test(l) ? l : 'http://' + l).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};
const domainAllowed = (link, list) => {
  const h = hostOf(link);
  return !!h && list.some((d) => {
    d = String(d).toLowerCase().replace(/^www\./, '');
    return h === d || h.endsWith('.' + d);
  });
};

async function guard(s, m, j, t) {
  state.checked++;
  con.bump('c');
  const c = cfg(j);
  const u = m.key.participant || '';
  const id = j + '|' + jidUser(u);
  const now = Date.now();
  const commandName = t.startsWith(c.prefix) ? t.slice(c.prefix.length).trim().split(/\s+/, 1)[0] : '';
  const isCommand = COMMANDS.has(commandName);
  if (!c.enabled || !u || (await isAdmin(j, [u, m.key.participantAlt]).catch(() => false)) || db.whitelist.includes(jidUser(u))) return false;
  if (db.blacklist.includes(jidUser(u))) {
    await moderate(s, m, j, 'Blacklist', c);
    return true;
  }
  const arr = (windows.get(id) || []).filter((x) => now - x.t < 30000);
  const mm = m.message || {};
  const media = mm.stickerMessage ? 'sticker' : mm.imageMessage ? 'image' : mm.videoMessage ? 'video' : mm.audioMessage || mm.pttMessage ? 'audio' : mm.documentMessage ? 'document' : null;
  arr.push({ t: now, text: t, media, command: isCommand });
  windows.set(id, arr);
  const count = (type) => arr.filter((x) => x.media === type).length;
  const links = t.match(/https?:\/\/\S+|www\.\S+/gi) || [];
  const allowed = links.length > 0 && links.every((l) => domainAllowed(l, c.allowDomains || []));
  const isTtCommand = t.startsWith(c.prefix) && /^tt(asli)?\s/i.test(t.slice(c.prefix.length));
  let why = null;
  if (c.lockdown) why = 'Lockdown';
  else if (c.antiInvite && /chat\.whatsapp\.com\//i.test(t)) why = 'Invite link';
  else if (c.antiLink && links.length && !allowed && !isTtCommand) why = 'Link';
  else if (c.antiTagAll && (mm.extendedTextMessage?.contextInfo?.mentionedJid || []).length >= Math.max(5, Math.floor(((await metadata(j).catch(() => null))?.participants.length || 0) * 0.5))) why = 'Tag all';
  else if (c.antiFlood && arr.filter((x) => !!x.command === isCommand && now - x.t < 8000).length >= 6) why = 'Flood';
  else if (c.antiSpam && !isCommand && t && arr.filter((x) => !x.command && x.text === t).length >= 3) why = 'Spam';
  else if (c.antiStickerSpam && mm.stickerMessage && count('sticker') >= 4) why = 'Sticker spam';
  else if (c.antiImageSpam && mm.imageMessage && count('image') >= 4) why = 'Image spam';
  else if (c.antiVideoSpam && mm.videoMessage && count('video') >= 3) why = 'Video spam';
  else if (c.antiAudioSpam && (mm.audioMessage || mm.pttMessage) && count('audio') >= 4) why = 'Audio spam';
  else if (c.antiDocumentSpam && mm.documentMessage && count('document') >= 3) why = 'Document spam';
  else if (c.antiBadword && (c.badwords || []).some((w) => w && t.toLowerCase().includes(w.toLowerCase()))) why = 'Badword';
  if (why) {
    await moderate(s, m, j, why, c);
    return true;
  }
  return false;
}
// bersihkan jendela anti-spam milik anggota yang sudah diam
setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of windows) if (!arr.length || now - arr[arr.length - 1].t > 30000) windows.delete(k);
}, 60000).unref();

// ------------------------------------------------------------------ stiker (modul dimuat saat dibutuhkan)
let stickerMod;
async function runSticker(name, s, m, j, t, u, group) {
  stickerMod = stickerMod || import('./sticker/index.mjs');
  const mod = await stickerMod;
  const priv = group ? await isAdmin(j, [u, m.key.participantAlt]).catch(() => false) : true;
  const c = cfg(j);
  const t0 = Date.now();
  try {
    return await mod.run(name, { s, m, j, t, c, prefix: group ? c.prefix : DEFAULTS.prefix, log: (x) => log(x, 'stk', /gagal|tidak/i.test(x) ? 'error' : 'info'), priv, sender: jidUser(u) });
  } finally {
    trace('stk', `.${name} selesai ${Date.now() - t0} ms`);
  }
}

// ------------------------------------------------------------------ translate (cache + retry)
const trCache = new Map();
const trCool = new Map();
let translateWithH56 = h56Translate;
async function fetchJsonRetry(url, tries = 2) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      if (r.status >= 500 || r.status === 429) throw Error('Layanan translate sibuk (HTTP ' + r.status + ')');
      if (!r.ok) {
        err = Error('Layanan translate merespons HTTP ' + r.status);
        break; // kesalahan klien: tidak perlu diulang
      }
      return await r.json();
    } catch (e) {
      err = e;
      if (i < tries - 1) await new Promise((x) => setTimeout(x, 800));
    }
  }
  throw err;
}
async function translateText(query, lang, c) {
  let primaryError;
  let timer;
  try {
    const result = await Promise.race([
      translateWithH56(query, lang),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Error('timeout')), 12000); }),
    ]);
    if (result?.serviceStatus === 'error') throw Error(result.error?.message || 'API menolak permintaan.');
    const text = typeof result?.translatedText === 'string' ? result.translatedText.trim() : '';
    if (!text) throw Error('Hasil terjemahan kosong.');
    return text;
  } catch (e) {
    primaryError = e;
    trace('tr', 'H56 translate gagal; memakai layanan cadangan: ' + e.message, 'warn');
  } finally {
    clearTimeout(timer);
  }

  let url;
  try {
    url = new URL(c.translateUrl || DEFAULTS.translateUrl);
  } catch {
    throw Error('URL layanan translate cadangan tidak valid.');
  }
  url.searchParams.set('q', query);
  url.searchParams.set('langpair', 'autodetect|' + lang);
  if (c.translateApiKey) url.searchParams.set('key', c.translateApiKey);
  try {
    const data = await fetchJsonRetry(url);
    if (data.responseStatus && Number(data.responseStatus) >= 400) throw Error(data.responseDetails || 'Permintaan ditolak.');
    const text = data.responseData?.translatedText || data.translatedText || data.translation;
    if (!text || typeof text !== 'string') throw Error('Hasil terjemahan kosong.');
    return text;
  } catch (e) {
    throw Error(`Layanan translate utama gagal (${primaryError.message}); cadangan gagal (${e.message}).`);
  }
}
async function translateCommand(s, m, j, t) {
  const c = cfg(j);
  const prefix = c.prefix || DEFAULTS.prefix;
  const say = (text) => s.sendMessage(j, { text }, { quoted: m });
  if (!c.translateEnabled) return say('Fitur translate sedang dinonaktifkan.');
  const parts = t.trim().split(/\s+/);
  const target = parts[1]?.toLowerCase();
  const hasTarget = !!target && /^[a-z]{2}$/.test(target);
  if (hasTarget && !LANGS.includes(target)) return say(`Bahasa belum didukung. Contoh: ${prefix}tr id hello atau ${prefix}tr hello (bahasa default)`);
  const lang = hasTarget ? target : c.translateDefault || 'id';
  let query = parts.slice(hasTarget ? 2 : 1).join(' ');
  if (!query) {
    const q = quotedMessage(m.message);
    query = q?.conversation || q?.extendedTextMessage?.text || q?.imageMessage?.caption || q?.videoMessage?.caption || '';
  }
  if (!query) return say(`Gunakan ${prefix}tr id teks, ${prefix}tr teks untuk bahasa default, atau balas pesan lalu ketik ${prefix}tr`);
  if (query.length > 4500) return say('Teks terlalu panjang (maksimum 4.500 karakter).');
  const who = j + '|' + jidUser(m.key.participant || j);
  if (Date.now() - (trCool.get(who) || 0) < 3000) return;
  trCool.set(who, Date.now());
  if (trCool.size > 1000) trCool.delete(trCool.keys().next().value);
  const key = lang + '|' + query;
  const hit = trCache.get(key);
  let translated = hit && Date.now() - hit.t < 600000 ? hit.v : null;
  if (!translated) {
    translated = await translateText(query, lang, c);
    trCache.set(key, { t: Date.now(), v: translated });
    if (trCache.size > 200) trCache.delete(trCache.keys().next().value);
  }
  return say(`🌐 Terjemahan (${lang})\n${translated}`);
}

// ------------------------------------------------------------------ music search + Jellyfin queue
const musicCool = new Map();
let musicSearch = (query) => jellyfin.searchAudio(query);
let downloadMusic = (id, options) => jellyfin.downloadAudio(id, options);
let youtubeSearchFn = (query) => youtubeSearchApi.GetListByKeyword(query.replace(/[&?#]/g, ' '), false, 5, [{ type: 'video' }]);
function cleanMusicText(value, maxLength) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}
async function youtubeSearchCommand(s, m, j, t) {
  const prefix = cfg(j).prefix || DEFAULTS.prefix;
  const say = (text) => s.sendMessage(j, { text }, { quoted: m });
  const query = t.trim().split(/\s+/).slice(1).join(' ');
  if (!query) return say(`Gunakan: ${prefix}ytsearch kata kunci. Hasil berisi tautan YouTube; bot tidak mengunduh audio.`);
  if (query.length > 100) return say('Kata kunci terlalu panjang (maksimum 100 karakter).');
  const who = j + '|' + jidUser(m.key.participant || j);
  if (Date.now() - (musicCool.get(who) || 0) < 3000) return;
  musicCool.set(who, Date.now());
  if (musicCool.size > 1000) musicCool.delete(musicCool.keys().next().value);

  const result = await youtubeSearchFn(query);
  if (!Array.isArray(result?.items)) throw Error('Layanan pencarian mengembalikan respons tidak valid.');
  const videos = result.items.filter((video) => video?.type === 'video' && typeof video.id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(video.id) && cleanMusicText(video.title, 120)).slice(0, 5);
  if (!videos.length) return say(`Tidak ada hasil untuk "${cleanMusicText(query, 100)}".`);
  const lines = videos.map((video, index) => {
    const title = cleanMusicText(video.title, 120);
    const artist = cleanMusicText(video.channelTitle, 60);
    const rawDuration = typeof video.length === 'string' ? video.length : video.length?.simpleText || video.length?.runs?.map((part) => part.text).join('') || '';
    const duration = cleanMusicText(rawDuration, 15);
    return `${index + 1}. ${title}${artist ? ` — ${artist}` : ''}${duration ? ` (${duration})` : ''}\nhttps://www.youtube.com/watch?v=${video.id}`;
  });
  return say(`🎵 Hasil pencarian: ${cleanMusicText(query, 100)}\n\n${lines.join('\n\n')}`);
}

function musicSearchKey(j, sender) {
  return `${j}|${jidUser(sender)}`;
}
async function jellyfinMusicCommand(s, m, j, t) {
  const prefix = cfg(j).prefix || DEFAULTS.prefix;
  const say = (text) => s.sendMessage(j, { text }, { quoted: m });
  const query = t.trim().split(/\s+/).slice(1).join(' ');
  if (!query) return say(`Gunakan ${prefix}music judul lagu untuk mencari audio di Jellyfin.`);
  if (query.length > 100) return say('Kata kunci terlalu panjang (maksimum 100 karakter).');
  const who = musicSearchKey(j, m.key.participant || j);
  if (Date.now() - (musicCool.get(who) || 0) < 3000) return;
  musicCool.set(who, Date.now());
  if (musicCool.size > 1000) musicCool.delete(musicCool.keys().next().value);

  const tracks = await musicSearch(query);
  if (!Array.isArray(tracks)) throw Error('Pencarian Jellyfin mengembalikan respons tidak valid.');
  const safeTracks = tracks.slice(0, 5).filter((track) =>
    track && typeof track.id === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(track.id) &&
    cleanMusicText(track.title, 120),
  );
  if (!safeTracks.length) return say(`Tidak ada audio untuk "${cleanMusicText(query, 100)}" di Jellyfin.`);
  musicSearches.set(who, { tracks: safeTracks, expires: Date.now() + 5 * 60 * 1000 });
  if (musicSearches.size > 500) musicSearches.delete(musicSearches.keys().next().value);
  const lines = safeTracks.map((track, i) => {
    const title = cleanMusicText(track.title, 120);
    const artist = cleanMusicText(track.artist, 80);
    const album = cleanMusicText(track.album, 80);
    const duration = cleanMusicText(track.duration, 15);
    return `${i + 1}. ${title}${artist ? ` — ${artist}` : ''}${duration ? ` (${duration})` : ''}${album ? `\n   Album: ${album}` : ''}`;
  });
  return say(`🎵 Hasil Jellyfin: ${cleanMusicText(query, 100)}\n\n${lines.join('\n\n')}\n\nPilih dengan ${prefix}play <nomor>. Hasil berlaku 5 menit.`);
}

function musicTrackLabel(track) {
  return `${cleanMusicText(track.title, 120)}${track.artist ? ` — ${cleanMusicText(track.artist, 80)}` : ''}`;
}

async function processMusicQueue(s, j, queue) {
  if (queue.processing) return;
  queue.processing = true;
  try {
    while (!queue.stopping && s === sock && queue.items.length) {
      const item = queue.items.shift();
      queue.current = item;
      queue.controller = new AbortController();
      queue.skipRequested = false;
      try {
        trace('music', `Mengambil audio Jellyfin: ${musicTrackLabel(item.track)}`);
        const audio = await downloadMusic(item.track.id, { signal: queue.controller.signal });
        if (queue.stopping || queue.skipRequested || s !== sock) continue;
        await s.sendMessage(j, { text: `🎵 Memutar: ${musicTrackLabel(item.track)}` });
        if (queue.stopping || queue.skipRequested || s !== sock) continue;
        queue.sending = true;
        await s.sendMessage(j, { audio, mimetype: 'audio/mpeg', ptt: false });
        log(`Audio dikirim di ${gname(j)}: ${musicTrackLabel(item.track)}`, 'music');
      } catch (error) {
        if (!queue.stopping && !queue.skipRequested && error.name !== 'AbortError') {
          log(`Gagal memutar audio Jellyfin: ${error.message}`, 'music', 'error');
          await s.sendMessage(j, { text: `Gagal mengirim ${musicTrackLabel(item.track)}: ${error.message}` });
        }
      } finally {
        queue.current = null;
        queue.controller = null;
        queue.sending = false;
        queue.skipRequested = false;
      }
    }
  } finally {
    queue.processing = false;
    if (musicQueues.get(j) === queue) {
      if (s !== sock) {
        queue.items.length = 0;
        musicQueues.delete(j);
      } else if (queue.stopping || (!queue.items.length && !queue.current)) musicQueues.delete(j);
      else if (queue.items.length) processMusicQueue(s, j, queue).catch((error) => log(`Antrean musik gagal: ${error.message}`, 'music', 'error'));
    }
  }
}

async function musicControlCommand(s, m, j, cmd, args) {
  const say = (text) => s.sendMessage(j, { text }, { quoted: m });
  const queue = musicQueues.get(j);
  if (cmd === 'play') {
    const index = Number(args[0]);
    if (!Number.isInteger(index) || index < 1 || index > 5) return say(`Gunakan ${cfg(j).prefix}play <nomor hasil pencarian>.`);
    const key = musicSearchKey(j, m.key.participant || j);
    const found = musicSearches.get(key);
    if (!found || found.expires < Date.now()) {
      musicSearches.delete(key);
      return say(`Hasil pencarian sudah kedaluwarsa. Cari lagi dengan ${cfg(j).prefix}music <judul>.`);
    }
    const track = found.tracks[index - 1];
    if (!track) return say('Nomor tersebut tidak ada pada hasil pencarian terakhir.');
    if (queue?.stopping) return say('Antrean sedang dihentikan. Coba tambahkan lagu lagi sebentar.');
    const currentQueue = queue || { items: [], current: null, processing: false, stopping: false, controller: null, sending: false, skipRequested: false };
    if (currentQueue.items.length >= 10) return say('Antrean penuh (maksimum 10 lagu menunggu).');
    currentQueue.items.push({
      track,
      requester: jidUser(m.key.participant || j),
      requestedBy: cleanMusicText(m.pushName || jidUser(m.key.participant || j), 60),
    });
    musicQueues.set(j, currentQueue);
    const position = currentQueue.items.length + (currentQueue.current ? 1 : 0);
    await say(`Ditambahkan ke antrean (#${position}): ${musicTrackLabel(track)}.`);
    processMusicQueue(s, j, currentQueue).catch((error) => log(`Antrean musik gagal: ${error.message}`, 'music', 'error'));
    return;
  }
  if (cmd === 'queue') {
    if (!queue || (!queue.current && !queue.items.length)) return say('Antrean musik kosong.');
    const now = queue.current ? `▶️ Sedang dikirim: ${musicTrackLabel(queue.current.track)}` : '⏸ Tidak ada audio yang sedang dikirim.';
    const upcoming = queue.items.map((item, index) => `${index + 1}. ${musicTrackLabel(item.track)} — ${item.requestedBy}`);
    return say(`🎶 Antrean musik\n\n${now}${upcoming.length ? `\n${upcoming.join('\n')}` : '\nTidak ada lagu berikutnya.'}`);
  }
  if (cmd === 'skip') {
    if (!queue || (!queue.current && !queue.items.length)) return say('Tidak ada lagu yang bisa dilewati.');
    if (queue.current && queue.sending) {
      return say('Audio sudah mulai dikirim dan tidak bisa ditarik. Gunakan .skip lagi setelahnya untuk melewati lagu berikutnya.');
    }
    if (queue.current) {
      queue.skipRequested = true;
      queue.controller?.abort();
    } else queue.items.shift();
    return say('Melewati lagu dan melanjutkan antrean.');
  }
  if (cmd === 'stop') {
    if (!queue) return say('Antrean musik sudah kosong.');
    queue.stopping = true;
    queue.items.length = 0;
    queue.controller?.abort();
    if (!queue.sending) musicQueues.delete(j);
    return say(queue.sending ? 'Antrean dihentikan setelah audio yang sedang dikirim selesai.' : 'Antrean musik dihentikan.');
  }
}

// ------------------------------------------------------------------ perintah
const MENU_USAGE = {
  ping: '.ping', runtime: '.runtime', groupinfo: '.groupinfo', listadmin: '.listadmin',
  tr: '.tr id teks', ytsearch: '.ytsearch kata kunci', music: '.music <judul>', play: '.play <nomor>', queue: '.queue', skip: '.skip', stop: '.stop',
  s: '.s (foto/video)', ss: '.ss (sound sticker)', toimg: '.toimg (balas stiker)', brat: '.brat <teks>',
  link: '.link', warn: '.warn @user', warnings: '.warnings @user', unwarn: '.unwarn @user', kick: '.kick @user',
  promote: '.promote @user', demote: '.demote @user', open: '.open', close: '.close',
  tagall: '.tagall', hidetag: '.hidetag', lockdown: '.lockdown', unlockdown: '.unlockdown', setrule: '.setrule antiLink on/off',
};
function menuText(commands, role, prefix) {
  const lines = commands.filter((cmd) => MENU_USAGE[cmd]).map((cmd) => `┃  ${prefix}${MENU_USAGE[cmd].slice(1)}`);
  return `╭━━━〔 🛡️ WA SECURITY · ${role.toUpperCase()} 〕━━━╮\n┃  ${prefix}menu\n${lines.length ? lines.join('\n') : '┃  Belum ada command dipilih di dashboard.'}\n╰━━━━━━━━━━━━━━━━━━━━━━╯`;
}
const ADMIN_CMDS = ['link', 'warn', 'unwarn', 'warnings', 'kick', 'promote', 'demote', 'open', 'close', 'tagall', 'hidetag', 'lockdown', 'unlockdown', 'setrule'];
const PRIVATE_OK = ['ping', 'menu', 'tr', 'translate', 'ytsearch', 'music', 'play', 'queue', 'skip', 'stop', 's', 'sticker', 'stiker', 'ss', 'stickersound', 'soundsticker', 'toimg', 'brat'];
const COMMANDS = new Set([...ADMIN_CMDS, ...PRIVATE_OK, 'runtime', 'groupinfo', 'listadmin']);
const COMMAND_ALIASES = { translate: 'tr', sticker: 's', stiker: 's', stickersound: 'ss', soundsticker: 'ss' };

async function handle(s, m) {
  const j = m.key.remoteJid;
  if (!j || j === 'status@broadcast' || m.key.fromMe) return;
  if (!s?.user || s !== sock) return; // koneksi sedang putus/berganti
  const t = String(textOf(m)).trim();
  const group = j.endsWith('@g.us');
  const prefix = group ? cfg(j).prefix : DEFAULTS.prefix;
  const who = jidUser(m.key.participant || j);
  const kind = Object.keys(unwrap(m.message)).find((k) => k !== 'messageContextInfo') || '?';
  trace('msg', `${gname(j)} ‹${who}› ${kind.replace('Message', '')}${t ? (db.features.consoleShowText ? ': ' + t.slice(0, 160) : ` (${t.length} huruf)`) : ''}`);
  if (group && (await guard(s, m, j, t))) return;
  if (!t.startsWith(prefix)) return;
  const [cmd, ...args] = t.slice(prefix.length).split(/\s+/);
  const canonicalCmd = COMMAND_ALIASES[cmd] || cmd;
  const u = m.key.participant || j;
  if (!group && !PRIVATE_OK.includes(cmd)) return;
  trace('cmd', `${prefix}${cmd} oleh ${who} di ${gname(j)}`);
  const reply = (x, extra = {}) => s.sendMessage(j, { text: x, ...extra }, { quoted: m });
  const senderIds = [u, m.key.participantAlt];
  const groupAdmin = group ? await isAdmin(j, senderIds).catch(() => false) : false;
  if (group && canonicalCmd !== 'menu' && !groupAdmin && !cfg(j).memberMenuCommands.includes(canonicalCmd)) return reply(`Perintah ini tidak tersedia untuk member di grup ini. Ketik ${prefix}menu untuk melihat pilihan.`);
  if (group && ADMIN_CMDS.includes(canonicalCmd) && !groupAdmin) return reply('Perintah ini hanya untuk admin grup.');
  if (group && ['kick', 'promote', 'demote'].includes(cmd) && !(await isAdmin(j, botIds(s)).catch(() => false))) return reply('Bot harus menjadi admin grup.');
  const ci = m.message?.extendedTextMessage?.contextInfo;
  const target = ci?.participant || ci?.mentionedJid?.[0] || args[0]?.replace(/\D/g, '');
  const targetJid = target ? (String(target).includes('@') ? target : target + '@s.whatsapp.net') : null;

  switch (cmd) {
    case 'menu': {
      const selected = groupAdmin ? cfg(j).adminMenuCommands : cfg(j).memberMenuCommands;
      const visible = group ? selected : selected.filter((name) => PRIVATE_OK.includes(name));
      return reply(menuText(visible, groupAdmin ? 'admin' : 'member', prefix));
    }
    case 'ping': return reply('Pong! ' + Date.now());
    case 'tr': case 'translate':
      try { return await translateCommand(s, m, j, t); } catch (e) {
        log('Translate gagal: ' + e.message, 'tr', 'error');
        return reply('Translate gagal: ' + e.message);
      }
    case 'music':
      try { return await jellyfinMusicCommand(s, m, j, t); } catch (e) {
        log('Pencarian Jellyfin gagal: ' + e.message, 'music', 'error');
        return reply('Pencarian musik gagal: ' + e.message);
      }
    case 'play': case 'queue': case 'skip': case 'stop':
      return musicControlCommand(s, m, j, cmd, args);
    case 'ytsearch':
      try { return await youtubeSearchCommand(s, m, j, t); } catch (e) {
        log('Music search gagal: ' + e.message, 'music', 'error');
        return reply('Pencarian musik gagal: ' + e.message);
      }
    case 's': case 'sticker': case 'stiker': return runSticker('sticker', s, m, j, t, u, group);
    case 'ss': case 'stickersound': case 'soundsticker': return runSticker('soundsticker', s, m, j, t, u, group);
    case 'toimg': return runSticker('toimg', s, m, j, t, u, group);
    case 'brat': return runSticker('brat', s, m, j, t, u, group);
    case 'runtime': return reply('Uptime: ' + Math.floor((Date.now() - state.uptime) / 1000) + ' detik');
    case 'groupinfo': { const md = await metadata(j); return reply(`Nama: ${md.subject}\nAnggota: ${md.participants.length}`); }
    case 'listadmin': { const md = await metadata(j); return reply('Admin:\n' + md.participants.filter((p) => p.admin).map((p) => '• ' + jidUser(p.id)).join('\n')); }
    case 'link': {
      try {
        const code = await s.groupInviteCode(j);
        if (!code) throw new Error('WhatsApp tidak mengembalikan kode undangan.');
        return reply(`🔗 Link grup:\nhttps://chat.whatsapp.com/${encodeURIComponent(code)}`);
      } catch (e) {
        log('Gagal mengambil link grup: ' + e.message, 'group', 'error');
        return reply('Gagal mengambil link grup. Pastikan bot menjadi admin grup dan coba lagi.');
      }
    }
    case 'warn': {
      if (!targetJid) return reply('Balas pesan atau mention anggota.');
      const n = await warn(j, targetJid);
      const warning = formatWarning(cfg(j), j, targetJid, 'Peringatan admin', n, 'Peringatan @{{mention}}: {{count}}');
      return s.sendMessage(j, { text: warning, mentions: [targetJid] }, { quoted: m });
    }
    case 'warnings': return reply('Jumlah peringatan: ' + (db.warnings[j + '|' + jidUser(targetJid || u)] || 0));
    case 'unwarn': {
      if (!targetJid) return reply('Mention anggota.');
      const k = j + '|' + jidUser(targetJid);
      db.warnings[k] = Math.max(0, (db.warnings[k] || 0) - 1);
      save();
      return reply('Peringatan dikurangi.');
    }
    case 'kick': case 'promote': case 'demote':
      if (!targetJid) return reply('Mention anggota atau balas pesannya.');
      if (cmd === 'kick' && (await isAdmin(j, [targetJid]).catch(() => false))) return reply('Tidak bisa mengeluarkan admin grup.');
      await s.groupParticipantsUpdate(j, [targetJid], cmd === 'kick' ? 'remove' : cmd);
      return reply('Berhasil: ' + cmd);
    case 'open': case 'close':
      await s.groupSettingUpdate(j, cmd === 'open' ? 'not_announcement' : 'announcement');
      return reply('Grup ' + (cmd === 'open' ? 'dibuka' : 'ditutup') + '.');
    case 'tagall': case 'hidetag': {
      const md = await metadata(j);
      return s.sendMessage(j, { text: args.join(' ') || 'Perhatian semua anggota', mentions: md.participants.map((p) => p.id) });
    }
    case 'lockdown': case 'unlockdown':
      db.groups[j] = { ...(db.groups[j] || {}), lockdown: cmd === 'lockdown' };
      save();
      return reply('Lockdown ' + (cmd === 'lockdown' ? 'aktif' : 'nonaktif') + '.');
    case 'setrule': {
      const [key, val] = args;
      if (!GROUP_KEYS.includes(key) || typeof DEFAULTS[key] !== 'boolean') return reply('Nama rule tidak dikenal.');
      if (val !== 'on' && val !== 'off') return reply(`Gunakan: ${prefix}setrule ${key} on|off`);
      db.groups[j] = { ...(db.groups[j] || {}), [key]: val === 'on' };
      save();
      return reply(`${key}: ${val === 'on' ? 'ON' : 'OFF'}`);
    }
  }
}

// ------------------------------------------------------------------ koneksi
const clearRetry = () => {
  if (retry) { clearTimeout(retry); retry = null; }
};
async function start() {
  await storeReady;
  clearRetry();
  if (starting || sock || !wantRun) return;
  starting = true;
  try {
    const B = await import('@whiskeysockets/baileys');
    const { state: auth, saveCreds } = await B.useMultiFileAuthState(SESSION);
    const { version } = await B.fetchLatestBaileysVersion();
    const s = (sock = B.default({ auth, version, logger: pino({ level: 'silent' }), browser: B.Browsers.ubuntu('Chrome') }));
    let asked = false;
    s.ev.on('creds.update', saveCreds);
    s.ev.on('group-participants.update', (update) => {
      onGroupParticipantsUpdate(s, update).catch((e) => log('Intro card gagal: ' + e.message, 'welcome', 'error'));
    });
    s.ev.on('groups.update', (l) => l.forEach((g) => g.id && mdCache.delete(g.id)));
    s.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (s !== sock) return;
      if (qr && !auth.creds.registered && number && !asked) {
        asked = true;
        try {
          state.code = (await s.requestPairingCode(number)).match(/.{1,4}/g).join('-');
          setStatus('menunggu kode');
        } catch (e) { log('Pairing gagal: ' + e.message, 'conn', 'error'); }
      }
      if (connection === 'open') {
        attempts = 0;
        state.code = null;
        setStatus('terhubung');
        log('WhatsApp terhubung', 'conn');
      }
      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        sock = null;
        state.code = null;
        if (code === B.DisconnectReason.loggedOut) {
          wantRun = false;
          setStatus('terputus');
          log('Logout WhatsApp', 'conn', 'warn');
        } else if (wantRun) {
          setStatus('menghubungkan');
          const delay = Math.min(60000, 5000 * 2 ** Math.min(attempts++, 4));
          trace('conn', `terputus (kode ${code ?? '?'}), mencoba lagi dalam ${Math.round(delay / 1000)} dtk`, 'warn');
          clearRetry();
          retry = setTimeout(() => { retry = null; start(); }, delay);
        } else setStatus('terputus');
      }
    });
    s.ev.on('messages.upsert', ({ messages, type }) => {
      if (type === 'notify') for (const m of messages) handle(s, m).catch((e) => log('Message error: ' + e.message, 'err', 'error'));
    });
  } catch (e) {
    setStatus('error');
    log('Start error: ' + e.message, 'conn', 'error');
  } finally {
    starting = false;
  }
}

// ------------------------------------------------------------------ API untuk dashboard
const publicConfig = () => ({ ...DEFAULTS, ...db.features, translateApiKey: '', translateApiKeySet: !!db.features.translateApiKey });
const snapshot = () => ({
  status: state.status, code: state.code, checked: state.checked, blocked: state.blocked, uptime: state.uptime,
  phoneNumber: number,
  groupsConfigured: Object.keys(db.groups).length, groupsKnown: new Set([...Object.keys(db.groups), ...Object.keys(db.names)]).size,
  config: publicConfig(), logs: db.logs.slice(0, 30), series: con.series(60), consoleLines: con.size(),
});
const groupList = () => [...new Set([...Object.keys(db.names), ...Object.keys(db.groups)])].filter((j) => j.endsWith('@g.us'))
  .map((jid) => ({ jid, name: db.names[jid] || '', overrides: db.groups[jid] || {} })).sort((a, b) => (a.name || a.jid).localeCompare(b.name || b.jid));
function assertWelcomeConfig(c) {
  if (c.welcomeEnabled && !String(c.welcomeMessage || '').trim()) throw Error('Isi intro card sebelum mengaktifkan sambutan otomatis.');
}
function updateFeatures(patch) {
  const validated = validatePatch(patch, FEATURE_KEYS);
  assertWelcomeConfig({ ...DEFAULTS, ...db.features, ...validated });
  Object.assign(db.features, validated);
  save();
  return { ok: true, config: publicConfig() };
}
function updateGroup(jid, patch) {
  if (!jid || !/^\d+(-\d+)?@g\.us$/.test(jid)) throw Error('JID grup tidak valid');
  const next = { ...(db.groups[jid] || {}), ...validatePatch(patch, GROUP_KEYS) };
  assertWelcomeConfig({ ...DEFAULTS, ...db.features, ...next });
  db.groups[jid] = next; // simpan HANYA override
  save();
  return { ok: true, overrides: db.groups[jid] };
}
function resetGroup(jid) {
  delete db.groups[jid];
  save();
  return { ok: true };
}
async function rememberPairingNumber(value) {
  const next = String(value || '').replace(/\D/g, '');
  if (!/^\d{9,15}$/.test(next)) throw Error('Nomor tidak valid, gunakan kode negara.');
  await storeReady;
  number = next;
  db.phoneNumber = next;
  save();
  store.flush();
  return number;
}
async function pair(n) {
  if (sock) throw Error('Bot sedang berjalan; logout dahulu bila ingin pairing ulang');
  await rememberPairingNumber(n);
  fs.rmSync(SESSION, { recursive: true, force: true });
  wantRun = true;
  clearRetry();
  setStatus('menghubungkan');
  await start();
  return { ok: true };
}
async function logout() {
  wantRun = false;
  clearRetry(); // jangan sambung ulang otomatis setelah logout
  if (sock) {
    const s = sock;
    sock = null;
    await s.logout().catch(() => {});
  }
  fs.rmSync(SESSION, { recursive: true, force: true });
  state.code = null;
  setStatus('terputus');
  return { ok: true };
}
const resume = () => storeReady.then(() => {
  if (fs.existsSync(path.join(SESSION, 'creds.json'))) {
    wantRun = true;
    start();
  }
});
function backup() {
  const { translateApiKey, ...features } = db.features; // jangan menaruh rahasia di berkas cadangan
  return JSON.stringify({ ...db, features }, null, 2);
}

module.exports = {
  flush: async () => { await storeReady; store.flush(); },
  snapshot, groupList, pair, logout, resume, updateGroup, resetGroup, updateFeatures, backup, console: con,
  state, GROUP_KEYS, SCHEMA,
  __test: {
    handle, guard, cfg, windows, translateCommand, trCache, musicCool, onGroupParticipantsUpdate,
    setWelcomeBatchDelay: (ms) => { welcomeBatchDelay = ms; },
    rememberPairingNumber,
    setTranslator: (fn) => { translateWithH56 = fn; },
    setMusicSearch: (fn) => { musicSearch = fn; },
    setYoutubeSearch: (fn) => { youtubeSearchFn = fn; },
    setMusicDownload: (fn) => { downloadMusic = fn; },
    musicQueues,
    get db() { return db; },
    setSock: (x) => { sock = x; },
    clearMd: () => mdCache.clear(),
    retryActive: () => !!retry,
    scheduleRetry: () => { retry = setTimeout(() => { retry = null; }, 60000); },
  },
};
