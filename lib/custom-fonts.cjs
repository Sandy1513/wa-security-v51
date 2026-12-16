'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_FONT_BYTES = 5 * 1024 * 1024;
const fontDir = () => path.join(process.env.WA_DATA_DIR || path.join(__dirname, '..', 'data'), 'fonts');
const invalidFont = (message) => Object.assign(new Error(message), { statusCode: 400 });

function safeName(value) {
  const raw = path.basename(String(value || 'Font').replace(/[\\/]/g, '/')).replace(/\.(ttf|otf)$/i, '');
  const clean = raw.normalize('NFKC').replace(/[^\p{L}\p{N} _.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 48);
  return clean || 'Custom Font';
}

function list() {
  let files;
  try { files = fs.readdirSync(fontDir()); }
  catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return files.flatMap((file) => {
    const match = /^font-([a-f0-9]{64})--(.+)\.(ttf|otf)$/i.exec(file);
    if (!match) return [];
    return [{ id: `custom:${match[1]}`, name: match[2], path: path.join(fontDir(), file) }];
  });
}

function add(buffer, originalName) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 256 || buffer.length > MAX_FONT_BYTES) {
    throw invalidFont(`Ukuran font harus antara 256 byte dan ${MAX_FONT_BYTES / 1048576} MB.`);
  }
  const ext = path.extname(String(originalName || '')).toLowerCase();
  if (!['.ttf', '.otf'].includes(ext)) throw invalidFont('Format font harus TTF atau OTF.');
  const signature = buffer.subarray(0, 4).toString('hex');
  const validSignature = ext === '.otf'
    ? signature === '4f54544f'
    : ['00010000', '74727565', '74797031'].includes(signature);
  if (!validSignature) throw invalidFont('Isi file tidak cocok dengan format font yang dipilih.');

  const hash = crypto.createHash('sha256').update(buffer).digest('hex');
  const id = `custom:${hash}`;
  const existing = list().find((font) => font.id === id);
  if (existing) return existing;

  const name = safeName(originalName);
  fs.mkdirSync(fontDir(), { recursive: true });
  const target = path.join(fontDir(), `font-${hash}--${name}${ext}`);
  try { fs.writeFileSync(target, buffer, { flag: 'wx' }); }
  catch (error) {
    if (error.code === 'EEXIST') {
      const raced = list().find((font) => font.id === id);
      if (raced) return raced;
    }
    throw error;
  }
  return { id, name, path: target };
}

function getPath(id) {
  return list().find((font) => font.id === id)?.path || null;
}

module.exports = { MAX_FONT_BYTES, add, getPath, list };
