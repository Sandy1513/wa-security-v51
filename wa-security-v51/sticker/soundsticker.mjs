import { proto, prepareWAMessageMedia, generateWAMessageFromContent } from '@whiskeysockets/baileys';

/**
 * Sound sticker NATIVE WhatsApp (stiker bersuara, ikon speaker, dalam SATU pesan).
 *
 * Format ini belum dipublikasikan WhatsApp dan belum ada di Baileys 7.0.1; strukturnya
 * hasil reverse-engineering komunitas (Nov 2026) dan bisa berubah:
 *   Message.audioStickerMessage (field 134, FutureProof) -> field 1 (Message)
 *     -> stickerMessage (field 26) -> + field 24 = 0, + audioMessage (field 26)
 * Karena itu proto.Message.encode dipatch HANYA untuk stiker yang sidik jarinya
 * terdaftar; semua pesan lain di-encode persis seperti biasa.
 */
const registry = new Map(); // fileSha256 (hex) -> AudioMessage
let patched = false;

const hex = (u8) => Buffer.from(u8).toString('hex');

export function patchProto() {
  if (patched) return;
  patched = true;
  const M = proto.Message;
  const original = M.encode;
  M.encode = function encode(message, writer) {
    const sm = message?.stickerMessage;
    const audio = sm?.fileSha256 && registry.get(hex(sm.fileSha256));
    if (!audio) return original.call(this, message, writer);
    const w = writer || original.call(this, {}, undefined); // writer kosong baru
    original.call(this, { ...message, stickerMessage: null }, w); // field lain (jika ada)
    w.uint32(1074).fork(); //            field 134 (audioStickerMessage)
    w.uint32(10).fork(); //                field 1 (message)
    w.uint32(210).fork(); //                field 26 (stickerMessage)
    M.StickerMessage.encode(sm, w);
    w.uint32(192).uint32(0); //               field 24 = 0
    w.uint32(210).fork(); //                  field 26 (audioMessage)
    M.AudioMessage.encode(audio, w).ldelim();
    w.ldelim().ldelim().ldelim();
    return w;
  };
}

/**
 * Kirim stiker WebP + audio Ogg/Opus sebagai satu sound sticker.
 * Penerima harus memakai versi WhatsApp yang sudah mendukung (bertahap); klien lama
 * hanya melihat stiker biasa tanpa suara.
 */
export async function sendSoundSticker(sock, jid, webp, ogg, { quoted, seconds } = {}) {
  patchProto();
  const upload = sock.waUploadToServer;
  const sticker = (await prepareWAMessageMedia({ sticker: webp }, { upload })).stickerMessage;
  const audio = (await prepareWAMessageMedia({ audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: false }, { upload })).audioMessage;
  if (!sticker?.fileSha256 || !audio) throw new Error('Upload stiker/audio gagal');
  if (seconds) audio.seconds = Math.max(1, Math.ceil(seconds));

  const full = generateWAMessageFromContent(jid, { stickerMessage: sticker }, { userJid: sock.user?.id, quoted });
  const key = hex(sticker.fileSha256);
  registry.set(key, audio);
  try {
    await sock.relayMessage(jid, full.message, { messageId: full.key.id });
  } finally {
    registry.delete(key);
  }
  return full.key.id;
}
