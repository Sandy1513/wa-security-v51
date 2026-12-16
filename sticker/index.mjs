import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import { UserError } from './media.mjs';
import { makeSticker, makeTextSticker, extractAudio, makeSoundVideo, stickerToImage, bufferDuration } from './convert.mjs';
import { sendSoundSticker } from './soundsticker.mjs';

const MAX_INPUT = (c) => Math.max(1, Number(c.stickerMaxInputMB) || 16) * 1024 * 1024;
const VISUAL = new Set(['image', 'video', 'sticker']);
const cooldown = new Map(); // "chat|user" -> waktu terakhir
const COOLDOWN_MS = 8000;
setInterval(() => {
  const now = Date.now();
  for (const [k, t] of cooldown) if (now - t > COOLDOWN_MS) cooldown.delete(k);
}, 60000).unref();

// ------------------------------------------------------------------ media
function unwrap(m) {
  let x = m || {};
  while (x.ephemeralMessage || x.viewOnceMessage || x.viewOnceMessageV2 || x.viewOnceMessageV2Extension) {
    x = x.ephemeralMessage?.message || x.viewOnceMessage?.message || x.viewOnceMessageV2?.message || x.viewOnceMessageV2Extension?.message || x;
  }
  return x;
}
const contextOf = (c) => Object.values(c).find((v) => v && typeof v === 'object' && v.contextInfo)?.contextInfo;
const find = (c) => {
  if (!c) return null;
  for (const kind of ['image', 'video', 'sticker', 'audio']) if (c[`${kind}Message`]) return { kind, node: c[`${kind}Message`] };
  return null;
};

/** Media pada pesan sendiri dan pada pesan yang di-reply. */
export function pickMedia(message) {
  const own = unwrap(message);
  const q = contextOf(own)?.quotedMessage;
  return { own: find(own), quoted: find(q ? unwrap(q) : null) };
}

// Bisa diganti saat pengujian.
export const deps = {
  makeTextSticker,
  async download(node, kind, c) {
    if ((Number(node.fileLength) || 0) > MAX_INPUT(c)) throw new UserError(`Media melebihi batas ${c.stickerMaxInputMB} MB.`);
    const chunks = [];
    let total = 0;
    for await (const chunk of await downloadContentFromMessage(node, kind)) {
      total += chunk.length;
      if (total > MAX_INPUT(c)) throw new UserError(`Media melebihi batas ${c.stickerMaxInputMB} MB.`);
      chunks.push(chunk);
    }
    if (!total) throw new UserError('Media kosong atau gagal diunduh.');
    return Buffer.concat(chunks);
  },
  sendSoundSticker,
};

const isAnimated = (m) => m.kind === 'video' || (m.kind === 'sticker' && m.node.isAnimated) || /gif/i.test(m.node.mimetype || '');
const assertConvertible = (m) => {
  if (m.kind === 'sticker' && m.node.isAnimated) throw new UserError('Stiker animasi tidak bisa dikonversi ulang. Kirim video/GIF aslinya.');
};

async function deleteOriginal(x, source, own) {
  if (!['image', 'video'].includes(source.kind)) return;
  const { s, m, j, log } = x;
  try {
    let key;
    if (own?.node === source.node) {
      if (!m.key?.id) throw new Error('ID pesan media asli tidak tersedia.');
      key = m.key;
    } else {
      const context = contextOf(unwrap(m.message));
      if (!context?.stanzaId) throw new Error('ID pesan media yang dibalas tidak tersedia.');
      const author = context.participant || context.remoteJid || j;
      const userOf = (jid) => String(jid || '').split('@')[0].split(':')[0];
      const fromMe = [s.user?.id, s.user?.lid].some((id) => userOf(id) === userOf(author));
      key = {
        remoteJid: j, id: context.stanzaId, fromMe,
        ...(j.endsWith('@g.us') && context.participant ? { participant: context.participant } : {}),
      };
    }
    await s.sendMessage(j, { delete: key });
    log(`Media ${source.kind} asli dihapus di ${j}`);
  } catch (e) {
    log(`Gagal menghapus media ${source.kind} asli di ${j}: ${e.message}`);
    try {
      await s.sendMessage(j, { text: 'Stiker berhasil dibuat, tetapi foto/video asli gagal dihapus. Di grup, pastikan bot adalah admin.' }, { quoted: m });
    } catch (noticeError) {
      log('Gagal memberi tahu bahwa media asli tidak terhapus: ' + noticeError.message);
    }
  }
}

// ------------------------------------------------------------------ perintah
async function sticker(x) {
  const { s, m, j, c, args, log, prefix = '.' } = x;
  const { own, quoted } = pickMedia(m.message);
  const src = [own, quoted].find((k) => k && VISUAL.has(k.kind));
  if (!src) throw new UserError(`Kirim gambar/video/GIF dengan caption ${prefix}s, atau balas media dengan ${prefix}s\nTambahkan "full" agar tidak dipotong, mis. ${prefix}s full\nNama pack: ${prefix}s Pack|Pembuat`);
  assertConvertible(src);
  const flags = new Set(args.map((a) => a.toLowerCase()));
  const [pack, author] = args.filter((a) => !['full', 'crop', 'silent'].includes(a.toLowerCase())).join(' ').split('|').map((v) => v.trim());
  const buf = await deps.download(src.node, src.kind, c);
  const animated = isAnimated(src);
  const { webp } = await makeSticker(buf, {
    animated, mode: flags.has('full') ? 'full' : 'crop', seconds: Number(c.stickerMaxSeconds) || 8, fps: Number(c.stickerFps) || 12,
    quality: Number(c.stickerQuality) || 58, maxKB: Number(c.stickerMaxKB) || 500, pack: pack || c.stickerPack || 'WA Security', author: author ?? (c.stickerAuthor || 'WA Security Bot'),
  });
  await s.sendMessage(j, { sticker: webp }, { quoted: m });
  let audioSent = false;
  if (src.kind === 'video' && c.stickerAudio && !flags.has('silent')) {
    try {
      const audio = await extractAudio(buf, { maxSeconds: Number(c.stickerMaxSeconds) || 8 });
      if (audio) {
        await s.sendMessage(j, { audio, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: m });
        audioSent = true;
      }
    } catch (e) {
      log('Audio video gagal diekstrak: ' + e.message);
    }
  }
  await deleteOriginal(x, src, own);
  log(`Stiker ${src.kind} dibuat di ${j}${audioSent ? ' + audio' : ''}`);
}

async function textSticker(x) {
  const { s, m, j, c, args, log, prefix = '.' } = x;
  if (!c.stickerTextEnabled) throw new UserError('Fitur stiker teks sedang dinonaktifkan di dashboard.');
  const text = args.join(' ').trim();
  if (!text) throw new UserError(`Gunakan ${prefix}brat <teks>, contoh: ${prefix}brat semangat terus!`);
  const { webp } = await deps.makeTextSticker(text, {
    font: c.stickerTextFont,
    backgroundColor: c.stickerTextBackgroundColor,
    textColor: c.stickerTextColor,
    fontSize: c.stickerTextFontSize,
    align: c.stickerTextAlign,
    quality: c.stickerQuality,
    maxKB: c.stickerMaxKB,
    pack: c.stickerPack,
    author: c.stickerAuthor,
  });
  await s.sendMessage(j, { sticker: webp }, { quoted: m });
  log(`Stiker teks dibuat di ${j}`);
}

/** Sound sticker: stiker + audio dalam satu pesan (format native WhatsApp). */
async function soundSticker(x) {
  const { s, m, j, c, args, log, prefix = '.' } = x;
  if (c.stickerSound === false) throw new UserError('Fitur sound sticker sedang dinonaktifkan.');
  const flags = new Set(args.map((a) => a.toLowerCase()));
  const { own, quoted } = pickMedia(m.message);
  const visual = [own, quoted].find((k) => k && VISUAL.has(k.kind));
  const audioSrc = quoted?.kind === 'audio' ? quoted : null;
  const help = `Cara pakai:\n• Kirim video bersuara dengan caption ${prefix}ss (maks 6 detik dipakai)\n• Atau kirim gambar/video dengan caption ${prefix}ss sambil membalas audio/voice note (audio maks 10 detik)\n• ${prefix}ss pair = stiker + voice note terpisah, ${prefix}ss video = satu video bersuara`;
  if (!visual) throw new UserError(help);
  assertConvertible(visual);
  const isVideo = visual.kind === 'video';
  const vbuf = await deps.download(visual.node, visual.kind, c);
  const maxAudio = isVideo ? 6 : 10;
  let audio = null;
  if (audioSrc) audio = await extractAudio(await deps.download(audioSrc.node, 'audio', c), { maxSeconds: maxAudio });
  else if (isVideo) audio = await extractAudio(vbuf, { maxSeconds: maxAudio });
  if (!audio) throw new UserError(`Tidak ada suara yang bisa dipakai.\n${help}`);

  if (flags.has('video') || flags.has('mp4')) {
    await s.sendMessage(j, { video: await makeSoundVideo(vbuf, visual.kind, audio), mimetype: 'video/mp4' }, { quoted: m });
    return;
  }
  const { webp } = await makeSticker(vbuf, {
    animated: isAnimated(visual), seconds: Math.min(6, Number(c.stickerMaxSeconds) || 6), fps: Number(c.stickerFps) || 12,
    quality: Number(c.stickerQuality) || 58, maxKB: Number(c.stickerMaxKB) || 500, pack: c.stickerPack || 'WA Security', author: c.stickerAuthor || 'WA Security Bot',
  });
  if (!flags.has('pair')) {
    try {
      await deps.sendSoundSticker(s, j, webp, audio, { quoted: m, seconds: await bufferDuration(audio) });
      await deleteOriginal(x, visual, own);
      log(`Sound sticker dikirim di ${j}`);
      return;
    } catch (e) {
      log('Sound sticker native gagal, memakai mode pair: ' + e.message);
      await s.sendMessage(j, { text: '⚠️ Stiker bersuara asli gagal dikirim, dikirim sebagai stiker + voice note.' }, { quoted: m });
    }
  }
  await s.sendMessage(j, { sticker: webp }, { quoted: m });
  await s.sendMessage(j, { audio, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: m });
  await deleteOriginal(x, visual, own);
}

async function toImage(x) {
  const { s, m, j, c, prefix = '.' } = x;
  const { own, quoted } = pickMedia(m.message);
  const st = [own, quoted].find((k) => k?.kind === 'sticker');
  if (!st) throw new UserError(`Balas sebuah stiker dengan ${prefix}toimg`);
  assertConvertible(st);
  const image = await stickerToImage(await deps.download(st.node, 'sticker', c));
  await s.sendMessage(j, { image, mimetype: 'image/png', caption: 'Hasil konversi stiker' }, { quoted: m });
}

const COMMANDS = { sticker, brat: textSticker, soundsticker: soundSticker, toimg: toImage };

/**
 * Titik masuk dari bot.js.
 * ctx: { s, m, j, t, c, log, priv, sender } — priv = admin/owner (bebas cooldown)
 */
export async function run(name, ctx) {
  const { s, m, j, c, log, priv, sender } = ctx;
  const reply = (text) => s.sendMessage(j, { text }, { quoted: m });
  if (!c.stickerEnabled) return reply('Fitur stiker sedang dinonaktifkan.');
  if (!priv) {
    const key = `${j}|${sender}`;
    const now = Date.now();
    if (now - (cooldown.get(key) || 0) < COOLDOWN_MS) return;
    cooldown.set(key, now);
  }
  try {
    const args = String(ctx.t).trim().split(/\s+/).slice(1);
    await COMMANDS[name]({ ...ctx, args: name === 'brat' ? args : args.slice(0, 10) });
  } catch (e) {
    if (e instanceof UserError) return reply('❌ ' + e.message);
    log(`Perintah ${name} gagal: ${e.message}`);
    return reply('❌ Gagal memproses media. Pastikan FFmpeg terpasang (libwebp, libopus), atau coba media yang lebih pendek.');
  }
}
