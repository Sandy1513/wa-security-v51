import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

/** Error yang pesannya aman ditampilkan ke pengguna. */
export class UserError extends Error {}

const TIMEOUT_MS = 45000;
const HINT = {
  win32: 'Pasang dengan: winget install Gyan.FFmpeg (lalu buka terminal baru), atau set FFMPEG_PATH.',
  darwin: 'Pasang dengan: brew install ffmpeg.',
  linux: 'Pasang dengan: sudo pacman -S ffmpeg (Arch) atau sudo apt install ffmpeg.',
};

const ffmpegBin = () => process.env.FFMPEG_PATH || 'ffmpeg';
const ffprobeBin = () => {
  if (process.env.FFPROBE_PATH) return process.env.FFPROBE_PATH;
  const f = process.env.FFMPEG_PATH;
  return f ? f.replace(/ffmpeg(\.exe)?$/i, (m) => m.replace(/ffmpeg/i, 'ffprobe')) : 'ffprobe';
};
const binary = (cmd) => (cmd === 'ffmpeg' ? ffmpegBin() : cmd === 'ffprobe' ? ffprobeBin() : cmd);

// Satu ffmpeg pada satu waktu (hemat RAM/CPU). Slot DISERAHKAN langsung ke antrean berikutnya
// oleh release(), sehingga tidak ada celah bagi pemanggil lain untuk menyela (race condition).
let active = 0;
const waiting = [];
async function slot() {
  if (active < 1) {
    active++;
    return;
  }
  await new Promise((resolve) => waiting.push(resolve));
}
function release() {
  const next = waiting.shift();
  if (next) next(); // slot berpindah tangan, active tetap 1
  else active--;
}

export function run(cmd, args, { timeout = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(binary(cmd), args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); // tanpa shell
    let out = '';
    let err = '';
    const t = setTimeout(() => p.kill('SIGKILL'), timeout);
    p.stdout.on('data', (d) => (out += d.length < 65536 ? d : ''));
    p.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
    p.on('error', (e) => {
      clearTimeout(t);
      reject(e.code === 'ENOENT' ? new UserError(`${cmd} belum terpasang atau tidak ada di PATH. ${HINT[process.platform] || ''}`.trim()) : e);
    });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) return resolve(out);
      const m = /Unknown encoder '([\w-]+)'|Encoder (\w+) not found/i.exec(err);
      if (m) return reject(new UserError(`Build ffmpeg Anda tidak punya encoder ${m[1] || m[2]}. Pasang build lengkap (Windows: winget install Gyan.FFmpeg).`));
      reject(new Error(`${cmd} gagal (${code}): ${err.split('\n').slice(-3).join(' ')}`));
    });
  });
}

/** Direktori sementara privat yang selalu dibersihkan. */
export async function withTmp(fn) {
  await slot();
  const dir = path.join(os.tmpdir(), `wasec-${crypto.randomBytes(6).toString('hex')}`);
  await fs.mkdir(dir, { mode: 0o700 });
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    release();
  }
}

export async function hasAudio(file) {
  const out = await run('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file]);
  return out.trim().length > 0;
}

export async function duration(file) {
  const out = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const d = parseFloat(out);
  return Number.isFinite(d) ? d : 0;
}

export async function checkFfmpeg() {
  for (const c of ['ffmpeg', 'ffprobe']) {
    try {
      await run(c, ['-version'], { timeout: 8000 });
    } catch (e) {
      return { ok: false, message: e.message };
    }
  }
  return { ok: true };
}
