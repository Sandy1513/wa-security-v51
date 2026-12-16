// Uji fitur stiker + sound sticker (tanpa koneksi WhatsApp). Jalankan: npm test
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { proto } from '@whiskeysockets/baileys';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wasec-test-'));
process.env.WA_DATA_DIR = path.join(tmp, 'data');
const ff = (...a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a]);
const png = path.join(tmp, 'a.png'), vid = path.join(tmp, 'a.mp4'), mute = path.join(tmp, 'm.mp4');
ff('-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=1', '-frames:v', '1', png);
ff('-f', 'lavfi', '-i', 'testsrc=size=480x270:rate=25:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', vid);
ff('-f', 'lavfi', '-i', 'testsrc=size=480x270:rate=25:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mute);
const PNG = fs.readFileSync(png), VID = fs.readFileSync(vid), MUTE = fs.readFileSync(mute);

const { makeSticker, makeTextSticker, extractAudio, makeSoundVideo, stickerToImage } = await import('../sticker/convert.mjs');
const customFonts = createRequire(import.meta.url)('../lib/custom-fonts.cjs');
const { patchProto, sendSoundSticker } = await import('../sticker/soundsticker.mjs');
const mod = await import('../sticker/index.mjs');
let n = 0;
const ok = (t) => console.log(`  ✓ ${t}`, ++n && '');

const chunks = (b) => { const o = []; for (let p = 12; p + 8 <= b.length; ) { const sz = b.readUInt32LE(p + 4); o.push(b.toString('ascii', p, p + 4)); p += 8 + sz + (sz % 2); } return o; };

// --- konversi
for (const mode of ['crop', 'full']) {
  const { webp } = await makeSticker(PNG, { mode, pack: 'Paket', author: 'Saya' });
  assert.ok(chunks(webp).includes('VP8X') && chunks(webp).includes('EXIF') && webp.length <= 100 * 1024);
  assert.ok(webp.includes(Buffer.from('"sticker-pack-name":"Paket"')), 'EXIF nama pack');
  assert.equal((await stickerToImage(webp)).toString('latin1', 1, 4), 'PNG');
}
const anim = await makeSticker(VID, { animated: true, seconds: 3, fps: 12, quality: 58, maxKB: 500 });
assert.ok(chunks(anim.webp).includes('ANIM') && anim.webp.length <= 500 * 1024);
await assert.rejects(makeSticker(VID, { animated: true, maxKB: 1 }), /melewati batas/);
ok('stiker statis (crop/full) + animasi, EXIF pack, batas ukuran dihormati');
const textWebp = await makeTextSticker('Hello from text sticker', {
  font: 'Arial', backgroundColor: '#123456', textColor: '#ABCDEF', fontSize: 54, pack: 'Text pack', author: 'Tester',
});
assert.ok(chunks(textWebp.webp).includes('EXIF') && chunks(textWebp.webp).some((c) => c.startsWith('VP8')) && textWebp.webp.length <= 100 * 1024);
const monaspaceWebp = await makeTextSticker('Monaspace Neon bundled font', { font: 'Monaspace Neon' });
assert.ok(chunks(monaspaceWebp.webp).some((c) => c.startsWith('VP8')), 'font Monaspace terpasang dan bisa dirender');
for (const align of ['left', 'center', 'right']) {
  const aligned = await makeTextSticker('Rata\nsetiap baris', { font: 'Arial', align });
  assert.ok(chunks(aligned.webp).some((c) => c.startsWith('VP8')), `perataan ${align} berhasil dirender`);
}
const uploadedFont = customFonts.add(fs.readFileSync(path.resolve('sticker/fonts/Monaspace Neon Var.ttf')), 'Font Uji.ttf');
const uploadedWebp = await makeTextSticker('Font yang diunggah', { font: uploadedFont.id, align: 'right' });
assert.ok(chunks(uploadedWebp.webp).some((c) => c.startsWith('VP8')), 'font TTF terunggah dapat dipakai renderer');
assert.ok(textWebp.webp.includes(Buffer.from('"sticker-pack-name":"Text pack"')));
assert.throws(() => customFonts.add(Buffer.concat([Buffer.from('palsu'), Buffer.alloc(300)]), 'palsu.ttf'), /Isi file tidak cocok/);
await assert.rejects(makeTextSticker(''), /tidak boleh kosong/);
await assert.rejects(makeTextSticker('x'.repeat(241)), /maksimal 240/);
ok('stiker teks: render WebP, font/warna, EXIF pack, dan validasi teks');
const ogg = await extractAudio(VID);
assert.equal(ogg.toString('ascii', 0, 4), 'OggS');
assert.equal(await extractAudio(MUTE), null);
assert.equal((await makeSoundVideo(PNG, 'image', ogg)).toString('ascii', 4, 8), 'ftyp');
ok('ekstrak audio Opus, deteksi tanpa suara, video bersuara');

// --- struktur sound sticker pada versi Baileys terpasang
const read = (b, o) => { let v = 0, s = 0, c; do { c = b[o++]; v |= (c & 0x7f) << s; s += 7; } while (c & 0x80); return [v, o]; };
const fields = (b) => { const out = []; for (let o = 0; o < b.length; ) { let tag; [tag, o] = read(b, o); const f = tag >> 3, t = tag & 7; if (t === 0) { let v; [v, o] = read(b, o); out.push({ f, v }); } else if (t === 2) { let l; [l, o] = read(b, o); out.push({ f, d: b.subarray(o, o + l) }); o += l; } else throw new Error(`wire ${t}`); } return out; };
const get = (a, f) => a.find((x) => x.f === f);
const before = Buffer.from(proto.Message.encode({ conversation: 'halo' }).finish());
patchProto();
assert.deepEqual(Buffer.from(proto.Message.encode({ conversation: 'halo' }).finish()), before, 'pesan biasa tak berubah');
let relayed;
const fakeSock = { user: { id: '6280000000000:1@s.whatsapp.net' }, waUploadToServer: async () => ({ mediaUrl: 'https://mmg.whatsapp.net/x', directPath: '/v/x' }), relayMessage: async (jid, message) => { relayed = Buffer.from(proto.Message.encode(message).finish()); } };
await sendSoundSticker(fakeSock, 'g@g.us', anim.webp, ogg, { seconds: 2.4 });
const top = fields(relayed);
assert.ok(get(top, 134) && !get(top, 26));
const st = fields(get(fields(get(fields(get(top, 134).d), 1).d), 26).d);
assert.equal(get(st, 24).v, 0);
const au = fields(get(st, 26).d);
assert.ok(au.some((x) => x.d?.toString() === 'audio/ogg; codecs=opus'));
assert.equal(get(au, 5).v, 3, 'durasi dibulatkan ke atas');
ok(`struktur sound sticker (134→1→26→24=0,26=audio) valid pada Baileys ${JSON.parse(fs.readFileSync(path.resolve('node_modules/@whiskeysockets/baileys/package.json'))).version}`);

// --- alur perintah (socket palsu, unduhan palsu)
const media = { 'img': PNG, 'vid': VID, 'mute': MUTE, 'aud': ogg, 'stk': anim.webp };
mod.deps.download = async (node, kind) => media[node.id];
const sent = [];
let deleteFails = false;
const sock = { sendMessage: async (j, c) => {
  if (c.delete && deleteFails) throw Error('bot bukan admin');
  sent.push(c);
  return { key: {} };
} };
const logs = [];
const base = { stickerEnabled: true, stickerAudio: true, stickerSound: true, stickerTextEnabled: true, stickerTextFont: 'Georgia', stickerTextAlign: 'center', stickerTextBackgroundColor: '#112233', stickerTextColor: '#FFFFFF', stickerTextFontSize: 52, stickerMaxSeconds: 8, stickerMaxInputMB: 16, stickerMaxKB: 500, stickerFps: 12, stickerQuality: 58, stickerPack: 'P', stickerAuthor: 'A' };
let u = 0;
const call = (name, t, message, c = base, priv = true, who) => mod.run(name, { s: sock, m: { key: { remoteJid: 'g@g.us', fromMe: false, id: 'original', participant: 'u@s.whatsapp.net' }, message }, j: 'g@g.us', t, c, log: (x) => logs.push(x), priv, sender: who || `u${++u}` });
const img = { imageMessage: { id: 'img', mimetype: 'image/jpeg', caption: '.s' } };

let textStickerArgs;
mod.deps.makeTextSticker = async (text, options) => {
  textStickerArgs = { text, options };
  return { webp: Buffer.from('text-webp') };
};
sent.length = 0; await call('brat', '.brat hello world');
assert.equal(sent[0].sticker.toString(), 'text-webp');
assert.deepEqual(textStickerArgs, {
  text: 'hello world',
  options: { font: 'Georgia', backgroundColor: '#112233', textColor: '#FFFFFF', fontSize: 52, align: 'center', quality: 58, maxKB: 500, pack: 'P', author: 'A' },
}, '.brat meneruskan teks dan preferensi dashboard');
sent.length = 0; await call('brat', '.brat');
assert.match(sent[0].text, /Gunakan \.brat/);
sent.length = 0; await call('brat', '.brat hello', { conversation: '.brat hello' }, { ...base, stickerTextEnabled: false });
assert.match(sent[0].text, /dinonaktifkan di dashboard/);
mod.deps.makeTextSticker = makeTextSticker;
ok('.brat: mengirim teks dengan style dashboard dan memvalidasi opsi');

sent.length = 0; await call('sticker', '.s', img);
assert.ok(sent[0].sticker && chunks(sent[0].sticker).includes('EXIF'), '.s foto -> stiker');
assert.equal(sent[1].delete.id, 'original', '.s menghapus pesan foto sumber setelah stiker terkirim');
sent.length = 0; await call('sticker', '.s full Kucing|Budi', img);
assert.ok(sent[0].sticker.includes(Buffer.from('Kucing')));
sent.length = 0; await call('sticker', '.s', { videoMessage: { id: 'vid' } });
assert.ok(sent[0].sticker && sent[1].audio && sent[1].ptt && sent[2].delete, '.s video -> stiker + voice note, lalu hapus video sumber');
sent.length = 0; await call('sticker', '.s silent', { videoMessage: { id: 'vid' } });
assert.ok(sent[0].sticker && sent[1].delete, '.s silent tanpa audio tetap menghapus video sumber');
sent.length = 0; await call('sticker', '.s', { extendedTextMessage: { text: '.s', contextInfo: { stanzaId: 'quoted-photo', participant: '628123@s.whatsapp.net', quotedMessage: { imageMessage: { id: 'img' } } } } });
assert.ok(sent[0].sticker, 'balas foto');
assert.deepEqual(sent[1].delete, { remoteJid: 'g@g.us', id: 'quoted-photo', fromMe: false, participant: '628123@s.whatsapp.net' }, 'foto yang dibalas dihapus dengan key pesan asal');
sent.length = 0; await call('sticker', '.s', { extendedTextMessage: { text: '.s' } });
assert.match(sent[0].text, /Kirim gambar/);
sent.length = 0; await call('sticker', '.s', { stickerMessage: { id: 'stk', isAnimated: true } });
assert.match(sent[0].text, /animasi/);
deleteFails = true;
sent.length = 0; await call('sticker', '.s', img);
deleteFails = false;
assert.ok(sent[0].sticker && sent.some((c) => c.text?.includes('gagal dihapus')), 'penghapusan gagal diberitahukan tanpa membatalkan stiker');
ok('.s: foto/video otomatis dihapus setelah stiker, kutipan, kegagalan hapus, opsi, pesan bantuan');

// native sound sticker
let nativeArgs;
mod.deps.sendSoundSticker = async (s, j, webp, audio, o) => { nativeArgs = { webp, audio, o }; };
sent.length = 0; await call('soundsticker', '.ss', { videoMessage: { id: 'vid' } });
assert.ok(nativeArgs.webp && nativeArgs.audio.toString('ascii', 0, 4) === 'OggS' && nativeArgs.o.seconds > 0 && sent[0].delete, '.ss video -> satu pesan native, lalu hapus video sumber');
nativeArgs = null; sent.length = 0;
await call('soundsticker', '.ss', { imageMessage: { id: 'img', caption: '.ss', contextInfo: { quotedMessage: { audioMessage: { id: 'aud', ptt: true } } } } });
assert.ok(nativeArgs && sent[0].delete, '.ss gambar + balas audio, lalu hapus gambar sumber');
nativeArgs = null; sent.length = 0;
await call('soundsticker', '.ss pair', { videoMessage: { id: 'vid' } });
assert.ok(!nativeArgs && sent[0].sticker && sent[1].audio && sent[2].delete, '.ss pair lalu hapus video sumber');
sent.length = 0; await call('soundsticker', '.ss video', { videoMessage: { id: 'vid' } });
assert.ok(sent[0].video && !sent.some((c) => c.delete), '.ss video -> mp4 bersuara, sumber tetap ada');
sent.length = 0; await call('soundsticker', '.ss', { videoMessage: { id: 'mute' } });
assert.match(sent[0].text, /Tidak ada suara/);
sent.length = 0; await call('soundsticker', '.ss', { stickerMessage: { id: 'stk', isAnimated: true } });
assert.match(sent[0].text, /animasi/);
mod.deps.sendSoundSticker = async () => { throw new Error('ditolak server'); };
sent.length = 0; await call('soundsticker', '.ss', { videoMessage: { id: 'vid' } });
assert.ok(sent[0].text.includes('gagal dikirim') && sent[1].sticker && sent[2].audio && sent[3].delete, 'cadangan otomatis saat native gagal, lalu hapus video sumber');
assert.ok(logs.some((l) => l.includes('ditolak server')));
sent.length = 0; await call('soundsticker', '.ss', { videoMessage: { id: 'vid' } }, { ...base, stickerSound: false });
assert.match(sent[0].text, /dinonaktifkan/);
ok('.ss: native, gambar+audio, pair, video, tanpa suara, cadangan otomatis, saklar');

// toimg, saklar, cooldown, error ffmpeg
sent.length = 0; await call('toimg', '.toimg', { extendedTextMessage: { text: '.toimg', contextInfo: { quotedMessage: { stickerMessage: { id: 'stk', isAnimated: false } } } } });
media.stk = (await makeSticker(PNG, {})).webp;
sent.length = 0; await call('toimg', '.toimg', { extendedTextMessage: { text: '.toimg', contextInfo: { quotedMessage: { stickerMessage: { id: 'stk', isAnimated: false } } } } });
assert.equal(sent[0].image.toString('latin1', 1, 4), 'PNG');
sent.length = 0; await call('sticker', '.s', img, { ...base, stickerEnabled: false });
assert.match(sent[0].text, /dinonaktifkan/);
sent.length = 0; await call('sticker', '.s', img, base, false, 'sama'); await call('sticker', '.s', img, base, false, 'sama');
assert.equal(sent.filter((c) => c.sticker).length, 1, 'cooldown untuk non-admin per pengguna');
process.env.FFMPEG_PATH = '/tidak/ada/ffmpeg';
sent.length = 0; await call('sticker', '.s', img);
assert.match(sent[0].text, /Gagal memproses|belum terpasang/);
delete process.env.FFMPEG_PATH;
ok('.toimg, saklar, cooldown, kegagalan ffmpeg ditangani');

// --- bot.js tetap termuat & pengaturan baru tersedia
const require = createRequire(import.meta.url);
const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-security-v5-test-'));
process.env.WA_DATA_DIR = tmpData;
const bot = require('../bot.js');
assert.equal(bot.snapshot().config.stickerSound, true);
assert.equal(bot.updateFeatures({ stickerSound: false }).config.stickerSound, false);
assert.throws(() => bot.updateFeatures({ stickerSound: 'ya' }), /harus true\/false/);
bot.updateFeatures({ stickerSound: true });
ok('bot.js termuat; pengaturan stickerSound bisa diubah (divalidasi)');
await bot.flush();
fs.rmSync(tmpData, { recursive: true, force: true });
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nSemua ${n} kelompok uji lulus.`);
process.exit(0);
