'use strict';
// Satu sumber kebenaran untuk NILAI bawaan (DEFAULTS) dan ATURAN validasi (SCHEMA).
const customFonts = require('./custom-fonts.cjs');
const LANGS = ['id', 'en', 'ja', 'ko', 'zh', 'ar', 'fr', 'de', 'es', 'pt', 'ru', 'hi', 'th', 'ms', 'it', 'nl', 'tr', 'vi'];
const bool = { type: 'boolean' };
const int = (min, max) => ({ type: 'number', min, max, int: true });
const str = (max = 100, extra = {}) => ({ type: 'string', max, ...extra });
const list = (extra = {}) => ({ type: 'array', max: 200, itemMax: 100, ...extra });
const menuList = (commands) => list({ max: commands.length, itemMax: 30, itemEnum: commands });

const RULES = ['antiSpam', 'antiFlood', 'antiLink', 'antiInvite', 'antiTagAll', 'antiStickerSpam', 'antiImageSpam', 'antiVideoSpam', 'antiAudioSpam', 'antiDocumentSpam', 'antiBadword', 'raidProtection'];
const MEMBER_MENU_COMMANDS = ['ping', 'runtime', 'groupinfo', 'listadmin', 'tr', 'ytsearch', 'music', 'play', 'queue', 'skip', 'stop', 's', 'ss', 'toimg', 'brat'];
const ADMIN_MENU_COMMANDS = [...MEMBER_MENU_COMMANDS, 'link', 'warn', 'warnings', 'unwarn', 'kick', 'promote', 'demote', 'open', 'close', 'tagall', 'hidetag', 'lockdown', 'unlockdown', 'setrule'];
const TEXT_STICKER_FONTS = ['Monaspace Neon', 'Arial', 'Georgia', 'Courier New', 'Impact', 'Comic Sans MS'];
for (const font of customFonts.list()) TEXT_STICKER_FONTS.push(font.id);
const TEXT_STICKER_ALIGNMENTS = ['left', 'center', 'right'];

const DEFAULTS = {
  enabled: true, antiSpam: true, antiFlood: true, antiLink: true, antiInvite: true, antiTagAll: true, antiStickerSpam: true, antiImageSpam: true,
  antiVideoSpam: true, antiAudioSpam: true, antiDocumentSpam: true, antiBadword: false, raidProtection: true,
  prefix: '.',
  autoDelete: true, autoWarn: true, autoKick: false, lockdown: false, threshold: 3, warningMessage: '', badwords: [], allowDomains: [],
  translateEnabled: true, translateDefault: 'id', translateUrl: 'https://api.mymemory.translated.net/get', translateApiKey: '',
  welcomeEnabled: false, welcomeMessage: '',
  memberMenuCommands: [...MEMBER_MENU_COMMANDS], adminMenuCommands: [...ADMIN_MENU_COMMANDS],
  stickerEnabled: true, stickerAudio: true, stickerSound: true, stickerMaxSeconds: 8, stickerMaxInputMB: 16, stickerMaxKB: 500, stickerFps: 12, stickerQuality: 58,
  stickerTextEnabled: true, stickerTextFont: 'Monaspace Neon', stickerTextAlign: 'center', stickerTextBackgroundColor: '#A8E05F', stickerTextColor: '#000000', stickerTextFontSize: 48,
  stickerPack: 'WA Security', stickerAuthor: 'WA Security Bot', consoleShowText: false,
};

const SCHEMA = {
  enabled: bool, ...Object.fromEntries(RULES.map((r) => [r, bool])),
  prefix: str(4, { pattern: /^[^\p{L}\p{N}\s]+$/u, patternMessage: 'harus terdiri dari 1–4 simbol tanpa spasi' }),
  autoDelete: bool, autoWarn: bool, autoKick: bool, lockdown: bool, threshold: int(1, 20), warningMessage: str(1500, { allowEmpty: true }),
  badwords: list(), allowDomains: list({ lower: true }),
  translateEnabled: bool, translateDefault: str(5, { enum: LANGS }), translateUrl: str(300, { url: true, allowEmpty: true }), translateApiKey: str(200, { allowEmpty: true }),
  welcomeEnabled: bool, welcomeMessage: str(1500, { allowEmpty: true }),
  memberMenuCommands: menuList(MEMBER_MENU_COMMANDS), adminMenuCommands: menuList(ADMIN_MENU_COMMANDS),
  stickerEnabled: bool, stickerAudio: bool, stickerSound: bool,
  stickerMaxSeconds: int(1, 60), stickerMaxInputMB: int(1, 100), stickerMaxKB: int(50, 2048), stickerFps: int(1, 30), stickerQuality: int(10, 100),
  stickerTextEnabled: bool, stickerTextFont: str(80, { enum: TEXT_STICKER_FONTS }), stickerTextAlign: str(6, { enum: TEXT_STICKER_ALIGNMENTS }),
  stickerTextBackgroundColor: str(7, { pattern: /^#[0-9A-Fa-f]{6}$/, patternMessage: 'harus warna hex #RRGGBB' }),
  stickerTextColor: str(7, { pattern: /^#[0-9A-Fa-f]{6}$/, patternMessage: 'harus warna hex #RRGGBB' }),
  stickerTextFontSize: int(18, 72),
  stickerPack: str(60), stickerAuthor: str(60, { allowEmpty: true }), consoleShowText: bool,
};

const FEATURE_KEYS = Object.keys(SCHEMA).filter((k) => k !== 'prefix');
// Override per grup: hanya aturan keamanan & saklar fitur, tanpa rahasia/URL/angka stiker.
const GROUP_KEYS = ['enabled', ...RULES, 'prefix', 'autoDelete', 'autoWarn', 'autoKick', 'lockdown', 'threshold', 'badwords', 'allowDomains', 'translateEnabled', 'welcomeEnabled', 'welcomeMessage', 'memberMenuCommands', 'adminMenuCommands', 'stickerEnabled', 'stickerSound'];

function checkOne(k, v, rule) {
  if (rule.type === 'boolean') {
    if (typeof v !== 'boolean') throw Error(`${k}: harus true/false`);
    return v;
  }
  if (rule.type === 'number') {
    if (typeof v !== 'number' || !Number.isFinite(v) || (rule.int && !Number.isInteger(v)) || v < rule.min || v > rule.max) throw Error(`${k}: angka ${rule.min}–${rule.max}`);
    return v;
  }
  if (rule.type === 'string') {
    if (typeof v !== 'string') throw Error(`${k}: harus teks`);
    const t = v.trim();
    if (!t && !rule.allowEmpty) throw Error(`${k}: tidak boleh kosong`);
    if (t.length > rule.max) throw Error(`${k}: maksimal ${rule.max} karakter`);
    if (rule.pattern && !rule.pattern.test(t)) throw Error(`${k}: ${rule.patternMessage || 'format tidak valid'}`);
    if (rule.enum && !rule.enum.includes(t)) throw Error(`${k}: pilihan tidak dikenal`);
    if (rule.url && t) {
      let u;
      try { u = new URL(t); } catch { throw Error(`${k}: URL tidak valid`); }
      if (u.protocol !== 'https:') throw Error(`${k}: harus https`);
    }
    return t;
  }
  if (rule.type === 'array') {
    if (!Array.isArray(v) || v.length > rule.max) throw Error(`${k}: daftar maksimal ${rule.max} item`);
    const out = [];
    for (const x of v) {
      if (typeof x !== 'string') throw Error(`${k}: setiap item harus teks`);
      let t = x.trim();
      if (rule.lower) t = t.toLowerCase();
      if (rule.itemEnum && !rule.itemEnum.includes(t)) throw Error(`${k}: pilihan tidak dikenal`);
      if (t.length > rule.itemMax) throw Error(`${k}: item maksimal ${rule.itemMax} karakter`);
      if (t && !out.includes(t)) out.push(t);
    }
    return out;
  }
  throw Error('Skema tidak dikenal');
}

/** Validasi satu patch terhadap daftar kunci yang diizinkan. Melempar Error bila ada yang salah. */
function validatePatch(patch, allowedKeys = FEATURE_KEYS) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error('Patch tidak valid');
  const out = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!allowedKeys.includes(k) || !Object.prototype.hasOwnProperty.call(SCHEMA, k)) throw Error('Pengaturan tidak dikenal: ' + k);
    out[k] = checkOne(k, v, SCHEMA[k]);
  }
  return out;
}

module.exports = { LANGS, RULES, DEFAULTS, SCHEMA, FEATURE_KEYS, GROUP_KEYS, MEMBER_MENU_COMMANDS, ADMIN_MENU_COMMANDS, TEXT_STICKER_FONTS, TEXT_STICKER_ALIGNMENTS, validatePatch };
