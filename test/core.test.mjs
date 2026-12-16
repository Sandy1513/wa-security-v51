// Uji logika inti (tanpa koneksi WhatsApp): skema, moderasi, retry, translate, semaphore, penyimpanan.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-core-'));
process.env.WA_DATA_DIR = tmp;
const require = createRequire(import.meta.url);
const { validatePatch, FEATURE_KEYS, GROUP_KEYS } = require('../lib/schema');
const { createConsole } = require('../lib/console');
const bot = require('../bot.js');
const T = bot.__test;
let n = 0;
const ok = (t) => console.log(`  ✓ ${t}`, ++n && '');
const silence = (fn) => async (...a) => { const l = console.log, w = console.warn, e = console.error; console.log = console.warn = console.error = () => {}; try { return await fn(...a); } finally { console.log = l; console.warn = w; console.error = e; } };

// ---- skema & validasi terpadu
assert.deepEqual(validatePatch({ threshold: 5, antiLink: false }), { threshold: 5, antiLink: false });
for (const bad of [{ nope: 1 }, { threshold: '5' }, { threshold: 0 }, { threshold: 21 }, { threshold: 2.5 }, { antiLink: 'ya' }, { translateUrl: 'http://x.test' }, { translateUrl: 'bukan url' },
  { translateDefault: 'xx' }, { badwords: [{ a: 1 }] }, { badwords: Array(201).fill('a') }, { stickerQuality: 5 }, { stickerMaxKB: 99999 }, { stickerPack: '' }]) {
  assert.throws(() => validatePatch(bad), Error, JSON.stringify(bad));
}
assert.throws(() => validatePatch({ ['__proto__']: 1 }), /tidak dikenal/);
assert.throws(() => validatePatch(JSON.parse('{"__proto__":{"x":1}}')), /tidak dikenal/);
assert.deepEqual(validatePatch({ allowDomains: [' GitHub.com ', 'github.com', ''] }).allowDomains, ['github.com'], 'trim + lowercase + dedupe');
assert.deepEqual(validatePatch({ prefix: '!!' }, GROUP_KEYS), { prefix: '!!' });
assert.throws(() => validatePatch({ prefix: 'abc' }, GROUP_KEYS), /simbol tanpa spasi/);
assert.deepEqual(validatePatch({ warningMessage: 'Awas {{mention}}' }), { warningMessage: 'Awas {{mention}}' });
assert.throws(() => validatePatch({ warningMessage: 12 }), /harus teks/);
assert.deepEqual(validatePatch({ stickerTextFont: 'Monaspace Neon' }), { stickerTextFont: 'Monaspace Neon' });
assert.deepEqual(validatePatch({ stickerTextAlign: 'right' }), { stickerTextAlign: 'right' });
assert.throws(() => validatePatch({ stickerTextAlign: 'middle' }), /pilihan tidak dikenal/);
assert.deepEqual(validatePatch({ stickerTextFont: 'Georgia', stickerTextBackgroundColor: '#12aBcF', stickerTextFontSize: 64 }).stickerTextFontSize, 64);
assert.throws(() => validatePatch({ stickerTextFont: 'Unknown Font' }), /pilihan tidak dikenal/);
assert.throws(() => validatePatch({ stickerTextColor: 'red' }), /#RRGGBB/);
assert.throws(() => validatePatch({ translateApiKey: 'x', threshold: 99 }), /angka/);
assert.throws(() => bot.updateFeatures({ prefix: '!' }), /tidak dikenal/);
assert.ok(FEATURE_KEYS.includes('badwords') && !GROUP_KEYS.includes('translateApiKey') && !GROUP_KEYS.includes('translateUrl'));
ok('skema: tipe, batas, enum, https, daftar (dinormalkan), kunci berbahaya ditolak');

// ---- konsistensi updateFeatures vs updateGroup (review #9)
assert.throws(() => bot.updateGroup('120363@g.us', { threshold: 999999 }), /angka/);
assert.throws(() => bot.updateGroup('120363@g.us', { translateUrl: 'https://x.test' }), /tidak dikenal/);
assert.throws(() => bot.updateGroup('bukan-jid', { antiLink: false }), /tidak valid/);
assert.throws(() => bot.updateGroup('120363@g.us', { badwords: [{ a: 1 }] }), Error);
assert.throws(() => bot.updateGroup('120363@g.us', { memberMenuCommands: ['warn'] }), /pilihan tidak dikenal/);
assert.deepEqual(bot.updateGroup('120363555@g.us', { prefix: '!!' }).overrides, { prefix: '!!' });
bot.resetGroup('120363555@g.us');
assert.deepEqual(bot.updateGroup('120363@g.us', { antiLink: false }).overrides, { antiLink: false });
bot.updateGroup('120363@g.us', { threshold: 5 });
assert.deepEqual(T.db.groups['120363@g.us'], { antiLink: false, threshold: 5 }, 'hanya override yang disimpan');
assert.throws(() => bot.updateGroup('120363999@g.us', { welcomeEnabled: true }), /Isi intro card/);
assert.deepEqual(bot.updateGroup('120363999@g.us', { welcomeEnabled: true, welcomeMessage: 'Halo {{mention}}' }).overrides, { welcomeEnabled: true, welcomeMessage: 'Halo {{mention}}' });
bot.resetGroup('120363999@g.us');
bot.updateFeatures({ antiSpam: false });
assert.equal(T.cfg('120363@g.us').antiSpam, false, 'override grup mengikuti perubahan global');
bot.updateFeatures({ antiSpam: true });
bot.resetGroup('120363@g.us');
assert.equal(T.db.groups['120363@g.us'], undefined);
bot.updateFeatures({ translateApiKey: 'RAHASIA123' });
assert.equal(bot.snapshot().config.translateApiKey, '');
assert.equal(bot.snapshot().config.translateApiKeySet, true);
assert.ok(!bot.backup().includes('RAHASIA123'), 'backup tanpa API key');
bot.updateFeatures({ translateApiKey: '' });
const snap = bot.snapshot();
assert.ok(!('groups' in snap) && snap.series.length === 60 && snap.logs.length <= 30, 'snapshot ramping');
ok('validasi grup = global, override tersimpan minimal, API key disamarkan, snapshot ramping');

// ---- moderasi (socket palsu)
const BOT = '6280000000000:1@s.whatsapp.net';
const ADMIN = '6281111111111@s.whatsapp.net', MEMBER = '6282222222222@s.whatsapp.net';
const J = '120363111@g.us';
const mkSock = (opts = {}) => {
  const calls = [];
  return {
    calls, user: { id: BOT },
    groupMetadata: async () => ({ subject: 'Grup Uji', participants: [{ id: '6280000000000@s.whatsapp.net', admin: opts.botAdmin === false ? null : 'admin' }, { id: ADMIN, admin: 'admin' }, { id: MEMBER }] }),
    sendMessage: async (j, c) => { if (c.delete && opts.deleteFails) throw Error('bot bukan admin'); calls.push(c); return { key: {} }; },
    groupParticipantsUpdate: async (j, ids, a) => { if (opts.kickFails) throw Error('ditolak'); calls.push({ kick: ids[0], a }); },
    groupInviteCode: async () => { if (opts.inviteFails) throw Error('ditolak'); calls.push({ inviteCode: J }); return opts.inviteCode || 'test-invite-code'; },
  };
};
let mid = 0;
const msg = (who, text, extra = {}) => ({ key: { remoteJid: J, participant: who, id: 'm' + ++mid }, message: { conversation: text, ...extra }, messageTimestamp: Math.floor(Date.now() / 1000) });
const run = silence(async (sock, who, text, extra) => { T.setSock(sock); T.clearMd(); return T.guard(sock, msg(who, text, extra), J, text); });

bot.updateGroup(J, { welcomeEnabled: true, welcomeMessage: 'Selamat datang {{mention}} di {{group}}!' });
const welcomeSock = mkSock();
T.setSock(welcomeSock);
T.setWelcomeBatchDelay(20);
await Promise.all([
  T.onGroupParticipantsUpdate(welcomeSock, { id: J, action: 'add', participants: [MEMBER, BOT] }),
  T.onGroupParticipantsUpdate(welcomeSock, { id: J, action: 'add', participants: [ADMIN, MEMBER] }),
]);
await new Promise((resolve) => setTimeout(resolve, 30));
const welcomeMessages = welcomeSock.calls.filter((c) => c.text?.includes('Selamat datang'));
assert.equal(welcomeMessages.length, 1, 'beberapa event join berdekatan digabung menjadi satu intro card');
const welcome = welcomeMessages[0];
assert.match(welcome.text, /@6282222222222 @6281111111111 di Grup Uji/);
assert.deepEqual(welcome.mentions, [MEMBER, ADMIN], 'tag semua anggota baru satu kali dan tidak tag bot');
await T.onGroupParticipantsUpdate(welcomeSock, { id: J, action: 'remove', participants: [ADMIN] });
assert.equal(welcomeSock.calls.length, 1, 'card tidak dikirim saat member keluar');
bot.updateGroup(J, { welcomeEnabled: false });
await T.onGroupParticipantsUpdate(welcomeSock, { id: J, action: 'add', participants: [ADMIN] });
assert.equal(welcomeSock.calls.length, 1, 'intro card nonaktif tidak terkirim');
bot.resetGroup(J);
T.setWelcomeBatchDelay(1000);
ok('intro card: join group, placeholder, mention anggota, toggle, dan validasi isi');

const menuSock = mkSock();
T.setSock(menuSock);
T.windows.clear();
T.clearMd();
await T.handle(menuSock, msg(MEMBER, '.menu'));
assert.match(menuSock.calls.at(-1).text, /WA SECURITY · MEMBER/);
assert.match(menuSock.calls.at(-1).text, /\.brat <teks>/);
assert.doesNotMatch(menuSock.calls.at(-1).text, /\.warn|\.kick|\.open|\.warnings/);
await T.handle(menuSock, msg(ADMIN, '.menu'));
assert.match(menuSock.calls.at(-1).text, /WA SECURITY · ADMIN/);
assert.match(menuSock.calls.at(-1).text, /\.warn/);
assert.match(menuSock.calls.at(-1).text, /\.link/);
const linkSock = mkSock();
T.setSock(linkSock);
T.clearMd();
await T.handle(linkSock, msg(MEMBER, '.link'));
assert.match(linkSock.calls.at(-1).text, /tidak tersedia untuk member/);
assert.ok(!linkSock.calls.some((c) => c.inviteCode), 'member tidak dapat mengambil link undangan');
await T.handle(linkSock, msg(ADMIN, '.link'));
assert.match(linkSock.calls.at(-1).text, /https:\/\/chat\.whatsapp\.com\/test-invite-code/);
const failedLinkSock = mkSock({ inviteFails: true });
T.setSock(failedLinkSock);
T.clearMd();
await T.handle(failedLinkSock, msg(ADMIN, '.link'));
assert.match(failedLinkSock.calls.at(-1).text, /Gagal mengambil link grup/);
T.setSock(menuSock);
T.clearMd();
bot.updateGroup(J, { memberMenuCommands: ['ping'], adminMenuCommands: ['ping'] });
await T.handle(menuSock, msg(MEMBER, '.runtime'));
assert.match(menuSock.calls.at(-1).text, /tidak tersedia untuk member/);
await T.handle(menuSock, msg(ADMIN, '.runtime'));
assert.match(menuSock.calls.at(-1).text, /Uptime/);
await T.handle(menuSock, msg(ADMIN, '.menu'));
assert.doesNotMatch(menuSock.calls.at(-1).text, /\.warn/);
bot.resetGroup(J);
ok('menu member/admin: pilihan per grup, akses member ditegakkan, admin tetap penuh');

bot.updateGroup(J, { prefix: '!' });
const prefixSock = mkSock();
T.setSock(prefixSock);
T.clearMd();
T.windows.clear();
for (let i = 0; i < 5; i++) await T.handle(prefixSock, msg(MEMBER, `chat prefix ${i}`));
await T.handle(prefixSock, msg(MEMBER, '!menu'));
assert.match(prefixSock.calls.at(-1).text, /!menu/);
assert.doesNotMatch(prefixSock.calls.at(-1).text, /\.menu/);
await T.handle(prefixSock, msg(MEMBER, '!brat'));
assert.match(prefixSock.calls.at(-1).text, /Gunakan !brat <teks>/, 'bantuan stiker mengikuti prefix grup');
const customCalls = prefixSock.calls.length;
T.windows.clear();
await T.handle(prefixSock, msg(MEMBER, '.menu'));
assert.equal(prefixSock.calls.length, customCalls, 'prefix lama tidak diproses dalam grup dengan override');
bot.resetGroup(J);
T.windows.clear();
ok('prefix per grup: parser, menu, anti-flood, dan isolasi dari prefix lama');

const bratSock = mkSock();
T.setSock(bratSock);
T.clearMd();
await T.handle(bratSock, msg(ADMIN, '.brat semangat terus'));
assert.ok(bratSock.calls.some((call) => call.sticker), 'command .brat menghasilkan stiker dari teks');
ok('command .brat terhubung ke pemroses WhatsApp');

let s1 = mkSock();
assert.equal(await run(s1, MEMBER, 'lihat https://evil.example/x'), true);
assert.ok(s1.calls.some((c) => c.delete) && s1.calls.some((c) => c.text?.includes('Link')), 'link dihapus + peringatan');
bot.updateFeatures({ warningMessage: '⚠️ @{{mention}}: {{reason}} di {{group}} — {{count}}/{{threshold}}' });
const templateWarningSock = mkSock();
assert.equal(await run(templateWarningSock, MEMBER, 'lihat https://evil.example/template'), true);
assert.ok(templateWarningSock.calls.some((c) => c.text?.includes('⚠️ @6282222222222: Link di Grup Uji —')), 'template warning otomatis merender placeholder');
const manualWarningSock = mkSock();
T.setSock(manualWarningSock);
T.clearMd();
await T.handle(manualWarningSock, msg(ADMIN, '.warn 6282222222222'));
assert.match(manualWarningSock.calls.at(-1).text, /⚠️ @6282222222222: Peringatan admin di Grup Uji/);
assert.deepEqual(manualWarningSock.calls.at(-1).mentions, [MEMBER]);
bot.updateFeatures({ warningMessage: '' });
s1 = mkSock();
assert.equal(await run(s1, ADMIN, 'https://evil.example/x'), false, 'admin dikecualikan');
// moderasi tidak berhenti ketika hapus pesan gagal (review #12)
T.db.features.autoKick = true;
T.db.features.threshold = 1;
const s2 = mkSock({ deleteFails: true });
await run(s2, MEMBER, 'https://evil.example/y');
assert.ok(s2.calls.some((c) => c.text?.includes('Peringatan')), 'peringatan tetap terkirim');
assert.ok(s2.calls.some((c) => c.kick === MEMBER), 'kick tetap berjalan meski hapus gagal');
assert.ok(bot.console.lines(0, 50).some((l) => l.tag === 'mod' && l.level === 'warn' && /hapus pesan/.test(l.text)), 'kegagalan dicatat di console');
const s3 = mkSock({ botAdmin: false });
await run(s3, MEMBER, 'https://evil.example/z');
assert.ok(!s3.calls.some((c) => c.kick) && s3.calls.some((c) => c.text?.includes('Peringatan')), 'bot bukan admin: tidak kick, tetap memperingatkan');
T.db.features.autoKick = false;
T.db.features.threshold = 3;
ok('moderasi: link, admin kebal, tiap langkah berdiri sendiri, kick hanya bila bot admin');

// ---- whitelist domain: cocok host, bukan substring
T.windows.clear();
bot.updateFeatures({ allowDomains: ['good.com'] });
for (const [text, flagged] of [['https://good.com/a', false], ['https://sub.good.com/a', false], ['https://evil.example/?x=good.com', true], ['https://notgood.com', true], ['https://good.com.evil.example', true]]) {
  const sx = mkSock();
  assert.equal(await run(sx, MEMBER, text), flagged, text);
}
bot.updateFeatures({ allowDomains: [] });
ok('allowDomains: cocok host/subdomain, tidak bisa dibypass dengan substring');

// ---- spam & flood
T.windows.clear();
const sp = mkSock();
let hit = false;
for (let i = 0; i < 3; i++) hit = await run(sp, MEMBER, 'halo semuanya beli murah');
assert.equal(hit, true, 'spam teks sama 3x');
T.windows.clear();
let fl = false;
for (let i = 0; i < 6; i++) fl = await run(mkSock(), MEMBER, 'pesan ' + i);
assert.equal(fl, true, 'flood 6 pesan/8 detik');
T.windows.clear();
const busyGroup = mkSock();
for (let i = 0; i < 5; i++) assert.equal(await run(busyGroup, MEMBER, 'chat ramai ' + i), false);
await T.handle(busyGroup, msg(MEMBER, '.menu'));
assert.ok(busyGroup.calls.some((c) => c.text?.includes('WA SECURITY')), 'command tetap berjalan setelah lima pesan biasa');
T.windows.clear();
let commandFlood = false;
for (let i = 0; i < 6; i++) commandFlood = await run(busyGroup, MEMBER, '.ping');
assert.equal(commandFlood, true, 'spam command tetap dibatasi terpisah dari chat biasa');
ok('anti-spam & anti-flood: chat aktif tidak memblokir command, flood tetap dibatasi');

// ---- handle() aman saat koneksi putus (review #14)
T.setSock(null);
assert.equal(await T.handle(null, msg(MEMBER, '.menu')), undefined);
assert.equal(await T.handle(mkSock(), msg(MEMBER, '.menu')), undefined, 'socket lama diabaikan');
ok('handle: tidak melempar error saat socket null/berganti');

// ---- logout membersihkan timer reconnect (review #5)
T.scheduleRetry();
assert.equal(T.retryActive(), true);
await silence(() => bot.logout())();
assert.equal(T.retryActive(), false, 'timer retry dibatalkan oleh logout');
ok('logout membatalkan reconnect terjadwal');

// ---- translate: cache + retry + cooldown (review #13)
const realFetch = globalThis.fetch;
let fetches = 0;
let h56Calls = 0;
T.setTranslator(async () => { h56Calls++; throw Error('H56 sedang tidak tersedia'); });
globalThis.fetch = async (url) => {
  fetches++;
  assert.equal(new URL(url).searchParams.get('langpair'), 'autodetect|id', 'fallback meminta deteksi bahasa sumber');
  if (fetches === 1) return new Response('x', { status: 503 });
  return Response.json({ responseData: { translatedText: 'halo dunia' }, responseStatus: 200 });
};
const out = [];
const ts = { sendMessage: async (j, c) => out.push(c.text) };
const tm = (who) => ({ key: { remoteJid: J, participant: who, id: 't' }, message: {} });
await T.translateCommand(ts, tm('a@s.whatsapp.net'), J, '.tr id hello world');
assert.equal(fetches, 2, 'retry sekali setelah 503');
assert.equal(h56Calls, 1, 'H56 dipakai sebagai layanan utama');
assert.match(out.at(-1), /halo dunia/);
await T.translateCommand(ts, tm('b@s.whatsapp.net'), J, '.tr id hello world');
assert.equal(fetches, 2, 'hasil sama diambil dari cache');
const before = out.length;
await T.translateCommand(ts, tm('b@s.whatsapp.net'), J, '.tr id lain lagi');
assert.equal(out.length, before, 'cooldown 3 detik per pengguna');
T.setTranslator(async (text, lang) => ({ translatedText: 'hello there', sourceLang: 'id', targetLang: lang, serviceStatus: 'ok' }));
const aliasSock = { ...ts, user: { id: 'bot@s.whatsapp.net' } };
T.setSock(aliasSock);
await T.handle(aliasSock, { key: { remoteJid: '6283330000001@s.whatsapp.net', id: 'translate-alias' }, message: { conversation: '.translate en halo' } });
assert.match(out.at(-1), /hello there/, 'alias .translate memakai layanan H56');
assert.equal(fetches, 2, 'fallback tidak dipakai bila H56 berhasil');
let targetLangUsed;
T.setTranslator(async (text, lang) => { targetLangUsed = lang; return { translatedText: 'default target', serviceStatus: 'ok' }; });
await T.translateCommand(ts, tm('c@s.whatsapp.net'), J, '.tr halo');
assert.equal(targetLangUsed, 'id', 'tanpa kode bahasa menggunakan target default');
globalThis.fetch = realFetch;
ok('translate: H56, fallback autodetect, retry, cache, cooldown, alias');

// ---- Jellyfin music: cari, antrekan grup, kirim audio asli WhatsApp
const musicSock = mkSock();
const musicMember = (text) => msg(MEMBER, text);
const musicQueries = [];
let resolveMusicDownload;
T.setSock(musicSock);
T.clearMd();
T.windows.clear();
T.musicQueues.clear();
T.setMusicSearch(async (query) => {
  musicQueries.push(query);
  return [{ id: 'track-1', title: 'Song', artist: 'Artist', album: 'Album', duration: '3:33' }];
});
T.setMusicDownload(() => new Promise((resolve) => { resolveMusicDownload = resolve; }));
await T.handle(musicSock, musicMember('.music Artist Song'));
assert.deepEqual(musicQueries, ['Artist Song']);
assert.match(musicSock.calls.at(-1).text, /Song — Artist \(3:33\)/);
assert.match(musicSock.calls.at(-1).text, /\.play <nomor>/);
await T.handle(musicSock, musicMember('.play 1'));
await T.handle(musicSock, musicMember('.queue'));
assert.match(musicSock.calls.at(-1).text, /Sedang dikirim: Song — Artist/);
resolveMusicDownload(Buffer.from('audio bytes'));
const musicDeadline = Date.now() + 2000;
while (!musicSock.calls.some((call) => call.audio) && Date.now() < musicDeadline) await new Promise((resolve) => setTimeout(resolve, 10));
assert.ok(musicSock.calls.some((call) => call.audio && call.mimetype === 'audio/mpeg' && call.ptt === false), 'audio dikirim sebagai pesan audio WhatsApp');
assert.equal(T.musicQueues.has(J), false, 'antrean kosong dibersihkan sesudah audio terkirim');
await T.handle(musicSock, musicMember('.music lagu lain'));
assert.equal(musicQueries.length, 1, 'cooldown membatasi kueri berulang dari pengguna yang sama');
await T.handle(musicSock, musicMember('.music ' + 'x'.repeat(101)));
assert.match(musicSock.calls.at(-1).text, /maksimum 100 karakter/);
assert.equal(musicQueries.length, 1, 'query terlalu panjang tidak dikirim ke Jellyfin');
T.setYoutubeSearch(async (query) => {
  assert.equal(query, 'Miles Davis');
  return { items: [{ type: 'video', id: 'dQw4w9WgXcQ', title: 'Song', length: '3:33', channelTitle: 'Artist' }] };
});
const musicDM = (number, text) => ({ key: { remoteJid: `${number}@s.whatsapp.net`, id: 'music-' + number }, message: { conversation: text } });
await T.handle(musicSock, musicDM('6283330000004', '.ytsearch Miles Davis'));
assert.match(musicSock.calls.at(-1).text, /https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ/);
T.setMusicSearch(async () => { throw Error('Jellyfin offline'); });
await T.handle(musicSock, musicDM('6283330000003', '.music song'));
assert.match(musicSock.calls.at(-1).text, /Pencarian musik gagal: Jellyfin offline/);
ok('music: Jellyfin search, queue per grup, kontrol antrean, dan pesan audio WhatsApp');

// ---- Jellyfin API: URL, API key header, hasil audio dan batas ukuran
const { createJellyfin, MAX_AUDIO_BYTES } = require('../lib/jellyfin.cjs');
const jellyfinCalls = [];
const jf = createJellyfin({
  env: { JELLYFIN_URL: 'https://media.example.test/jellyfin', JELLYFIN_API_KEY: 'test-secret' },
  fetchImpl: async (url, options) => {
    jellyfinCalls.push({ url: new URL(url), options });
    if (new URL(url).pathname.endsWith('/Items')) return Response.json({ Items: [
      { Id: 'audio-1', Name: 'Track', MediaType: 'Audio', Artists: ['Artist'], Album: 'Album', RunTimeTicks: 2130000000 },
      { Id: 'not-audio', Name: 'Video', MediaType: 'Video' },
      { Id: 'bad/id', Name: 'Invalid ID', MediaType: 'Audio' },
    ] });
    return new Response(Buffer.from('mp3 bytes'), { headers: { 'Content-Type': 'audio/mpeg' } });
  },
});
const jfResults = await jf.searchAudio('hello & world');
assert.deepEqual(jfResults, [{ id: 'audio-1', title: 'Track', artist: 'Artist', album: 'Album', duration: '3:33' }]);
assert.equal(jellyfinCalls[0].url.searchParams.get('SearchTerm'), 'hello & world');
assert.equal(jellyfinCalls[0].options.headers['X-Emby-Token'], 'test-secret');
assert.match(jellyfinCalls[0].url.pathname, /\/jellyfin\/Items$/);
assert.deepEqual(await jf.downloadAudio('audio-1'), Buffer.from('mp3 bytes'));
assert.match(jellyfinCalls[1].url.pathname, /\/jellyfin\/Audio\/audio-1\/stream\.mp3$/);
assert.equal(jellyfinCalls[1].url.searchParams.get('AudioCodec'), 'mp3');
await assert.rejects(createJellyfin({ env: { JELLYFIN_URL: 'file:///tmp', JELLYFIN_API_KEY: 'x' } }).searchAudio('x'), /URL HTTP\(S\)/);
const tooLarge = createJellyfin({
  env: { JELLYFIN_URL: 'https://media.example.test', JELLYFIN_API_KEY: 'x' },
  fetchImpl: async () => new Response(Buffer.from('x'), { headers: { 'Content-Length': String(MAX_AUDIO_BYTES + 1) } }),
});
await assert.rejects(tooLarge.downloadAudio('audio-1'), /melebihi batas 50 MB/);
ok('Jellyfin: endpoint path-prefix, token header, format audio, validasi dan batas ukuran');

// ---- semaphore ffmpeg: tidak pernah dua sekaligus (review #3)
const { withTmp } = await import('../sticker/media.mjs');
let cur = 0, max = 0;
await Promise.all(Array.from({ length: 30 }, (_, i) => withTmp(async () => { cur++; max = Math.max(max, cur); await new Promise((r) => setTimeout(r, i % 3)); cur--; })));
assert.equal(max, 1, 'maksimum 1 proses bersamaan');
ok('semaphore: 30 tugas, konkurensi maksimum 1');

// ---- WebP rusak (review #7)
const { injectExif, buildExif } = await import('../sticker/webp.mjs');
const hdr = (size) => { const b = Buffer.alloc(20); b.write('RIFF', 0); b.writeUInt32LE(12, 4); b.write('WEBP', 8); b.write('VP8 ', 12); b.writeUInt32LE(size, 16); return b; };
assert.throws(() => injectExif(hdr(9999), buildExif({})), /rusak|terpotong/);
assert.throws(() => injectExif(Buffer.from('bukan webp'), buildExif({})), /Bukan WebP/);
ok('injectExif menolak WebP terpotong/rusak dengan pesan jelas');

// ---- penyimpanan: penulisan ditunda & tidak kehilangan data (review #6/#11)
const { createStore } = require('../storage.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-store-'));
const st = await createStore(dir, { v: 0 }, { delayMs: 40 });
let renames = 0;
const rn = fs.renameSync;
fs.renameSync = (...a) => { renames++; return rn(...a); };
for (let i = 1; i <= 200; i++) st.save({ v: i });
await new Promise((r) => setTimeout(r, 150));
fs.renameSync = rn;
assert.ok(renames <= 2, `200 save -> ${renames} penulisan`);
st.close();
assert.equal((await createStore(dir, { v: 0 })).state.v, 200, 'nilai terakhir tersimpan');
fs.writeFileSync(path.join(dir, 'wa-security.sqlite'), Buffer.from('bukan sqlite'));
await assert.rejects(createStore(dir, { v: 0 }), Error, 'berkas basis data rusak tidak diam-diam ditimpa');
ok(`penyimpanan: 200 save -> ${renames} penulisan, nilai terakhir aman, berkas rusak tidak ditimpa`);

// ---- console
const c = createConsole({ max: 5 });
for (let i = 0; i < 8; i++) c.emit('sys', 'baris ' + i);
assert.equal(c.size(), 5);
assert.equal(c.lines(6).length, 2);
c.bump('c'); c.bump('b');
assert.deepEqual(c.series(3).at(-1), { c: 1, b: 1 });
ok('console: ring terbatas, since, seri per menit');

assert.equal(await T.rememberPairingNumber('+62 812-3456-7890'), '6281234567890');
assert.equal(bot.snapshot().phoneNumber, '6281234567890');
bot.updateFeatures({ threshold: 7 });
await assert.rejects(T.rememberPairingNumber('nomor tidak valid'), /Nomor tidak valid/);
await bot.flush();
const savedState = await createStore(tmp, {});
assert.equal(savedState.state.phoneNumber, '6281234567890', 'nomor pairing tetap ada di SQLite setelah proses dibuat ulang');
assert.equal(savedState.state.features.threshold, 7, 'pengaturan dashboard juga tetap ada di SQLite');
savedState.close();
ok('nomor pairing disimpan permanen bersama pengaturan di SQLite');

await bot.flush();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nSemua ${n} kelompok uji inti lulus.`);
process.exit(0);
