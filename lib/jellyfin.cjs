'use strict';

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const SEARCH_LIMIT = 5;

function configuration(env = process.env) {
  const rawUrl = String(env.JELLYFIN_URL || '').trim();
  const apiKey = String(env.JELLYFIN_API_KEY || '').trim();
  if (!rawUrl || !apiKey) throw Error('Atur JELLYFIN_URL dan JELLYFIN_API_KEY untuk memakai musik Jellyfin.');

  let base;
  try {
    base = new URL(rawUrl);
  } catch {
    throw Error('JELLYFIN_URL tidak valid.');
  }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw Error('JELLYFIN_URL harus berupa URL HTTP(S) tanpa kredensial, query, atau fragment.');
  }
  base.pathname = base.pathname.replace(/\/+$/, '') + '/';
  return { base, apiKey };
}

function clean(value, maxLength) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function durationFromTicks(ticks) {
  const seconds = Number(ticks) / 10_000_000;
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function createJellyfin({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  async function searchAudio(query) {
    const { base, apiKey } = configuration(env);
    const url = new URL('Items', base);
    url.searchParams.set('SearchTerm', query);
    url.searchParams.set('IncludeItemTypes', 'Audio');
    url.searchParams.set('Recursive', 'true');
    url.searchParams.set('Fields', 'Artists,AlbumArtist,Album,RunTimeTicks');
    url.searchParams.set('Limit', String(SEARCH_LIMIT));

    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'X-Emby-Token': apiKey },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error(`Jellyfin gagal mencari audio (HTTP ${response.status}).`);
    const data = await response.json();
    if (!Array.isArray(data?.Items)) throw Error('Respons pencarian Jellyfin tidak valid.');

    return data.Items
      .filter((item) => item?.MediaType === 'Audio' && typeof item.Id === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(item.Id) && clean(item.Name, 120))
      .slice(0, SEARCH_LIMIT)
      .map((item) => ({
        id: item.Id,
        title: clean(item.Name, 120),
        artist: clean(item.Artists?.[0] || item.AlbumArtist || '', 80),
        album: clean(item.Album || '', 80),
        duration: durationFromTicks(item.RunTimeTicks),
      }));
  }

  async function downloadAudio(itemId, { signal } = {}) {
    const { base, apiKey } = configuration(env);
    if (typeof itemId !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/.test(itemId)) throw Error('ID audio Jellyfin tidak valid.');
    const url = new URL(`Audio/${encodeURIComponent(itemId)}/stream.mp3`, base);
    url.searchParams.set('AudioCodec', 'mp3');
    url.searchParams.set('AudioBitRate', '128000');
    const response = await fetchImpl(url, {
      headers: { Accept: 'audio/mpeg', 'X-Emby-Token': apiKey },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120000)]) : AbortSignal.timeout(120000),
    });
    if (!response.ok) throw Error(`Jellyfin gagal mengambil audio (HTTP ${response.status}).`);

    const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (contentType && !contentType.startsWith('audio/') && contentType !== 'application/octet-stream') {
      await response.body?.cancel();
      throw Error('Jellyfin mengembalikan data yang bukan audio.');
    }
    const length = Number(response.headers.get('content-length'));
    if (Number.isFinite(length) && length > MAX_AUDIO_BYTES) {
      await response.body?.cancel();
      throw Error('Audio melebihi batas 50 MB.');
    }
    if (!response.body) throw Error('Jellyfin mengembalikan audio kosong.');

    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_AUDIO_BYTES) {
          await reader.cancel();
          throw Error('Audio melebihi batas 50 MB.');
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    if (!total) throw Error('Jellyfin mengembalikan audio kosong.');
    return Buffer.concat(chunks, total);
  }

  return { searchAudio, downloadAudio };
}

const client = createJellyfin();
module.exports = {
  MAX_AUDIO_BYTES,
  SEARCH_LIMIT,
  createJellyfin,
  searchAudio: (...args) => client.searchAudio(...args),
  downloadAudio: (...args) => client.downloadAudio(...args),
};
