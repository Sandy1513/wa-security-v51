import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import customFonts from '../lib/custom-fonts.cjs';
import { run, withTmp, hasAudio, duration, UserError } from './media.mjs';
import { buildExif, injectExif } from './webp.mjs';

const MONASPACE_NEON_FONT = fileURLToPath(new URL('./fonts/Monaspace Neon Var.ttf', import.meta.url));
const TEXT_FONT_FILES = {
  Arial: {
    win32: ['C:/Windows/Fonts/arialbd.ttf'],
    darwin: ['/System/Library/Fonts/Supplemental/Arial Bold.ttf'],
    linux: ['/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'],
  },
  Georgia: {
    win32: ['C:/Windows/Fonts/georgiab.ttf'],
    darwin: ['/System/Library/Fonts/Supplemental/Georgia Bold.ttf'],
    linux: ['/usr/share/fonts/truetype/liberation2/LiberationSerif-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'],
  },
  'Courier New': {
    win32: ['C:/Windows/Fonts/courbd.ttf'],
    darwin: ['/System/Library/Fonts/Supplemental/Courier New Bold.ttf'],
    linux: ['/usr/share/fonts/truetype/liberation2/LiberationMono-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'],
  },
  Impact: {
    win32: ['C:/Windows/Fonts/impact.ttf'],
    darwin: ['/System/Library/Fonts/Supplemental/Impact.ttf'],
    linux: ['/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf', '/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf'],
  },
  'Comic Sans MS': {
    win32: ['C:/Windows/Fonts/comic.ttf'],
    darwin: ['/System/Library/Fonts/Supplemental/Comic Sans MS.ttf'],
    linux: ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf'],
  },
  'Monaspace Neon': { bundled: [MONASPACE_NEON_FONT] },
};

function wrapText(text, maxChars) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      let part = '';
      for (const char of Array.from(word)) {
        if (part.length >= maxChars) {
          if (line) lines.push(line);
          lines.push(part);
          line = '';
          part = '';
        }
        part += char;
      }
      if (line && line.length + part.length + 1 > maxChars) {
        lines.push(line);
        line = part;
      } else {
        line += (line ? ' ' : '') + part;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function escapeFilterValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/,/g, '\\,').replace(/\[/g, '\\[').replace(/\]/g, '\\]').replace(/;/g, '\\;');
}

async function findTextFont(font) {
  if (String(font).startsWith('custom:')) {
    const uploaded = customFonts.getPath(font);
    if (uploaded) return uploaded;
    throw new UserError('Font yang diunggah tidak tersedia. Unggah ulang atau pilih font lain di dashboard.');
  }
  const candidates = [
    ...(TEXT_FONT_FILES[font]?.bundled || []),
    ...(TEXT_FONT_FILES[font]?.[process.platform] || []),
  ];
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {}
  }
  throw new UserError(`Font ${font} tidak tersedia di server. Pasang font tersebut atau pilih font lain di dashboard.`);
}

/**
 * Ubah gambar/video/GIF menjadi stiker WebP 512x512 + EXIF nama pack.
 * opts: { animated, mode: 'crop'|'full', seconds, fps, quality, maxKB, pack, author }
 */
export async function makeSticker(input, opts = {}) {
  const { animated = false, mode = 'crop', seconds = 8, fps = 12, quality = 58, maxKB = 500, pack = 'WA Security', author = '' } = opts;
  const target = (animated ? maxKB : Math.min(maxKB, 100)) * 1024;
  const fit =
    mode === 'full'
      ? 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0'
      : 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=yuva420p';
  return withTmp(async (dir) => {
    const src = path.join(dir, 'in');
    const out = path.join(dir, 'out.webp');
    await fs.writeFile(src, input);
    let best;
    for (const q of [quality, quality - 15, quality - 30, quality - 42].map((x) => Math.max(8, Math.min(100, x)))) {
      const args = ['-y', '-v', 'error', '-i', src, '-an', '-vf', animated ? `fps=${fps},${fit}` : fit];
      if (animated) args.push('-t', String(seconds), '-loop', '0');
      else args.push('-frames:v', '1');
      const enc = ['-lossless', '0', '-quality', String(q), '-compression_level', '6', '-preset', 'default', out];
      try {
        await run('ffmpeg', [...args, '-c:v', 'libwebp', ...enc]);
      } catch (e) {
        if (!(e instanceof UserError) || !animated) throw e;
        await run('ffmpeg', [...args, '-c:v', 'libwebp_anim', ...enc]); // build ffmpeg lain
      }
      best = await fs.readFile(out);
      if (best.length <= target) break;
    }
    if (best.length > maxKB * 1024) throw new UserError(`Hasil stiker ${Math.ceil(best.length / 1024)} KB, melewati batas ${maxKB} KB. Coba media lebih pendek/sederhana.`);
    return { webp: injectExif(best, buildExif({ pack, author })), animated };
  });
}

/** Buat stiker teks statis dengan gaya yang dapat diatur di dashboard. */
export async function makeTextSticker(text, {
  font = 'Arial', backgroundColor = '#A8E05F', textColor = '#000000', fontSize = 48, align = 'center',
  quality = 58, maxKB = 500, pack = 'WA Security', author = '',
} = {}) {
  const content = String(text || '').replace(/\0/g, '').replace(/\r\n?/g, '\n').trim();
  if (!content) throw new UserError('Teks stiker tidak boleh kosong.');
  if (content.length > 240) throw new UserError('Teks stiker maksimal 240 karakter.');
  if (!TEXT_FONT_FILES[font] && !String(font).startsWith('custom:')) throw new UserError('Font stiker tidak didukung.');
  if (!['left', 'center', 'right'].includes(align)) throw new UserError('Perataan teks stiker tidak valid.');
  if (!/^#[0-9a-f]{6}$/i.test(backgroundColor) || !/^#[0-9a-f]{6}$/i.test(textColor)) throw new UserError('Warna stiker harus format hex #RRGGBB.');

  const fontFile = await findTextFont(font);
  let size = Math.max(18, Math.min(72, Number(fontSize) || 48));
  let lines;
  while (size >= 18) {
    lines = wrapText(content, Math.max(8, Math.floor(420 / (size * 0.58))));
    if (lines.length <= 8) break;
    size -= 4;
  }
  if (lines.length > 8) throw new UserError('Teks terlalu panjang untuk dimuat di stiker.');

  const target = Math.min(Number(maxKB) || 500, 100) * 1024;
  return withTmp(async (dir) => {
    const out = path.join(dir, 'text.webp');
    const x = align === 'left' ? '48' : align === 'right' ? 'w-text_w-48' : '(w-text_w)/2';
    const draws = [];
    for (let i = 0; i < lines.length; i++) {
      const textFile = path.join(dir, `line-${i}.txt`);
      await fs.writeFile(textFile, lines[i], 'utf8');
      const offset = (i - (lines.length - 1) / 2) * (size + 8);
      const y = `(h-text_h)/2${offset < 0 ? '' : '+'}${offset}`;
      draws.push(`drawtext=${[
        `fontfile='${escapeFilterValue(fontFile)}'`,
        `textfile='${escapeFilterValue(textFile)}'`,
        'expansion=none',
        `fontcolor=0x${textColor.slice(1)}`,
        `fontsize=${size}`,
        `x=${x}`,
        `y=${y}`,
      ].join(':')}`);
    }
    let best;
    for (const q of [quality, quality - 15, quality - 30, quality - 42].map((x) => Math.max(8, Math.min(100, x)))) {
      await run('ffmpeg', [
        '-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=0x${backgroundColor.slice(1)}:s=512x512:r=1:d=1`,
        '-vf', draws.join(','), '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(q), '-compression_level', '6', '-preset', 'default', out,
      ]);
      best = await fs.readFile(out);
      if (best.length <= target) break;
    }
    if (best.length > Number(maxKB) * 1024) throw new UserError(`Hasil stiker ${Math.ceil(best.length / 1024)} KB, melewati batas ${maxKB} KB.`);
    return { webp: injectExif(best, buildExif({ pack, author })), animated: false };
  });
}

/** Audio dari media -> voice note Opus (null bila tidak ada audio). */
export async function extractAudio(input, { maxSeconds = 30 } = {}) {
  return withTmp(async (dir) => {
    const src = path.join(dir, 'in');
    const out = path.join(dir, 'out.ogg');
    await fs.writeFile(src, input);
    if (!(await hasAudio(src))) return null;
    await run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-vn', '-t', String(maxSeconds), '-c:a', 'libopus', '-b:a', '48k', '-ar', '48000', '-ac', '1', '-f', 'ogg', out]);
    return fs.readFile(out);
  });
}

/** Satu video persegi 512px bersuara (gambar/video + audio). */
export async function makeSoundVideo(visual, kind, audio, { maxSeconds = 15 } = {}) {
  return withTmp(async (dir) => {
    const v = path.join(dir, 'v');
    const a = path.join(dir, 'a');
    const out = path.join(dir, 'out.mp4');
    await fs.writeFile(v, visual);
    const args = ['-y', '-v', 'error'];
    if (kind === 'image') args.push('-loop', '1');
    args.push('-i', v);
    if (audio) {
      await fs.writeFile(a, audio);
      args.push('-i', a);
    }
    args.push('-t', String(maxSeconds), '-vf', 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=yuv420p', '-map', '0:v:0', '-map', audio ? '1:a:0' : '0:a:0?');
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-c:a', 'aac', '-b:a', '64k', '-shortest', '-movflags', '+faststart', out);
    await run('ffmpeg', args);
    return fs.readFile(out);
  });
}

/** Stiker statis -> PNG. */
export async function stickerToImage(input) {
  return withTmp(async (dir) => {
    const src = path.join(dir, 'in.webp');
    const out = path.join(dir, 'out.png');
    await fs.writeFile(src, input);
    await run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-frames:v', '1', out]);
    return fs.readFile(out);
  });
}

export async function bufferDuration(buf) {
  return withTmp(async (dir) => {
    const f = path.join(dir, 'in');
    await fs.writeFile(f, buf);
    return duration(f);
  });
}
