import fs from 'node:fs/promises';
import path from 'node:path';
import { run, withTmp, hasAudio, duration, UserError } from './media.mjs';
import { buildExif, injectExif } from './webp.mjs';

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
