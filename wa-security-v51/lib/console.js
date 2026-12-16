'use strict';
const { EventEmitter } = require('events');

/** Console bot: ring buffer di memori + siaran langsung. Tidak menyentuh disk. */
function createConsole({ max = 1000 } = {}) {
  const bus = new EventEmitter();
  bus.setMaxListeners(50);
  const ring = [];
  let seq = 0;
  const buckets = new Map(); // menit -> { c: diperiksa, b: ditindak }

  function emit(tag, text, level = 'info') {
    const line = { id: ++seq, time: Date.now(), tag, level, text: String(text).slice(0, 600) };
    ring.push(line);
    if (ring.length > max) ring.shift();
    bus.emit('line', line);
    (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(`[${tag}] ${line.text}`);
    return line;
  }
  const lines = (since = 0, limit = 300) => ring.filter((l) => l.id > since).slice(-limit);
  function clear() { ring.length = 0; bus.emit('clear'); }

  function bump(kind) {
    const m = Math.floor(Date.now() / 60000);
    const b = buckets.get(m) || { c: 0, b: 0 };
    b[kind]++;
    buckets.set(m, b);
    if (buckets.size > 100) for (const k of buckets.keys()) if (k < m - 70) buckets.delete(k);
  }
  function series(minutes = 60) {
    const m = Math.floor(Date.now() / 60000);
    return Array.from({ length: minutes }, (_, i) => buckets.get(m - (minutes - 1 - i)) || { c: 0, b: 0 });
  }
  return { bus, emit, lines, clear, bump, series, size: () => ring.length };
}
module.exports = { createConsole };
