import crypto from 'node:crypto';

/** Buat blok EXIF yang dibaca WhatsApp untuk nama paket & pembuat stiker. */
export function buildExif({ pack = 'Security Bot', author = '', emojis = [] } = {}) {
  const json = Buffer.from(
    JSON.stringify({
      'sticker-pack-id': crypto.randomBytes(16).toString('hex'),
      'sticker-pack-name': String(pack).slice(0, 60),
      'sticker-pack-publisher': String(author).slice(0, 60),
      emojis,
    }),
    'utf8',
  );
  const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  const exif = Buffer.concat([head, json]);
  exif.writeUInt32LE(json.length, 14);
  return exif;
}

const u24 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);

function canvasSize(type, data) {
  if (data.length < (type === 'VP8L' ? 5 : 10)) throw new Error('WebP rusak atau terpotong');
  if (type === 'VP8 ') return { w: data.readUInt16LE(6) & 0x3fff, h: data.readUInt16LE(8) & 0x3fff };
  if (type === 'VP8L') {
    const b = data.readUInt32LE(1);
    return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
  }
  throw new Error('Format WebP tidak dikenali');
}

const chunk = (type, data) => {
  const pad = data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0);
  const h = Buffer.alloc(8);
  h.write(type, 0, 'ascii');
  h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data, pad]);
};

/** Sisipkan chunk EXIF ke WebP (membuat VP8X bila belum ada). */
export function injectExif(webp, exif) {
  if (webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') throw new Error('Bukan WebP');
  const chunks = [];
  for (let o = 12; o + 8 <= webp.length; ) {
    const type = webp.toString('ascii', o, o + 4);
    const size = webp.readUInt32LE(o + 4);
    if (o + 8 + size > webp.length) throw new Error('WebP rusak atau terpotong');
    chunks.push({ type, data: webp.subarray(o + 8, o + 8 + size) });
    o += 8 + size + (size % 2);
  }
  let vp8x = chunks.find((c) => c.type === 'VP8X');
  let rest = chunks.filter((c) => c.type !== 'VP8X' && c.type !== 'EXIF');
  if (vp8x) {
    vp8x = Buffer.from(vp8x.data);
  } else {
    const img = rest.find((c) => c.type === 'VP8 ' || c.type === 'VP8L');
    const { w, h } = canvasSize(img.type, img.data);
    vp8x = Buffer.alloc(10);
    if (rest.some((c) => c.type === 'ALPH') || (img.type === 'VP8L' && img.data[4] & 0x10)) vp8x[0] |= 0x10;
    vp8x.writeUIntLE(w - 1, 4, 3);
    vp8x.writeUIntLE(h - 1, 7, 3);
  }
  vp8x[0] |= 0x08; // flag EXIF
  const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', vp8x), ...rest.map((c) => chunk(c.type, c.data)), chunk('EXIF', exif)]);
  const out = Buffer.alloc(8 + body.length);
  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(body.length, 4);
  body.copy(out, 8);
  return out;
}

export { u24 };
