# WA Security 5.1 — perubahan

## Baru
- **Dashboard monokrom** (abu-abu netral murni; tema gelap/terang) dengan 8 halaman: Overview, Console, WhatsApp, Security, Groups, Translate, Stickers, Settings. HTML/CSS/JS dipisah sehingga CSP bisa ketat (tanpa skrip/gaya inline).
- **Console langsung**: pesan masuk (metadata saja), perintah, moderasi, stiker, translate, dan koneksi, disiarkan lewat SSE. Filter tag, pencarian, jeda, auto-scroll, bersihkan, unduh `.log`. Isi pesan tersembunyi secara bawaan (opsi `consoleShowText`).
- Grafik aktivitas 60 menit (diperiksa vs ditindak), halaman Groups (override per grup + reset), daftar domain/kata terlarang bisa diedit dari dashboard.

## Perbaikan dari code review (diverifikasi satu per satu terhadap kode)
| # | Status | Catatan |
|---|---|---|
| 1 Struktur folder | Tidak berlaku | ZIP v5.0 sudah berisi `sticker/`, `public/`, `test/`; reviewer kemungkinan melihat upload datar |
| 2 Test hilang | Sebagian | `test/sticker.test.mjs` ada. Yang valid: `npm run check` hanya cek 3 berkas → kini `scripts/check.mjs` mengecek semua `.js/.cjs/.mjs`; ditambah `core.test.mjs` dan `server.test.mjs` |
| 3 Semaphore ffmpeg | Diperbaiki | `release()` menyerahkan slot langsung ke antrean; ada tes konkurensi |
| 4 Nesting `soundsticker` | Tidak diubah | Field 24 dan audio memang bagian dari `stickerMessage` (bukan sibling) sesuai struktur hasil reverse-engineering; tes memverifikasinya. Tidak bisa dipastikan terhadap server WhatsApp; `.ss pair` tetap sebagai cadangan |
| 5 Retry tidak dibatalkan | Diperbaiki | `wantRun` + `clearRetry()` di logout/pair/start; backoff 5→60 dtk |
| 6 `log()` → `save()` tiap baris | Diperbaiki | Penulisan SQLite ditunda 1 dtk; console di memori; 200 save → 1 penulisan (tes) |
| 7 `injectExif` tanpa batas | Diperbaiki | Pemeriksaan batas + pesan jelas |
| 8 `bot.js` monolitik | Sebagian | Skema dan console dipisah ke `lib/`; `bot.js` ditulis ulang terbaca. Pemecahan penuh belum |
| 9–10 Validasi ganda | Diperbaiki | Satu `lib/schema.js` (DEFAULTS + SCHEMA + `validatePatch`) dipakai `updateFeatures` dan `updateGroup` |
| 11 Satu blob JSON | Sebagian | Debounce + file rusak tidak ditimpa; skema tabel terpisah belum |
| 12 `moderate()` | Diperbaiki | Hapus/peringatan/kick berdiri sendiri; kegagalan masuk console |
| 13 Translate | Diperbaiki | Cache 10 mnt, retry 1×, cooldown 3 dtk/pengguna |
| 14 Socket null | Diperbaiki | `handle()` keluar bila socket null/berganti; `metadata()` melempar error jelas |
| 15–17 Dokumen | Diperbaiki | README tunggal; README.txt/INSTALL/HOMEDROID digabung; stub `/api/command` dihapus |
| 18–19 Lockfile, .gitignore | Diperbaiki | `package-lock.json` disertakan; `.gitignore` mencakup `data/`, `*.sqlite`, `.env` |
| 20 Log | Sebagian | Satu sumber (`lib/console.js`) dengan level; error ke stderr |
| 21 Tes | Diperbaiki | 3 berkas tes (sticker, core, server+UI) |
| 22 Snapshot gemuk | Diperbaiki | `/api/state` ramping; daftar grup di `/api/groups` |
| 23 Cooldown | Diperbaiki | Sweep berkala |
| 24 `checkFfmpeg` | Diperbaiki | `/api/health` memakainya |

## Temuan tambahan (tidak ada di review)
- Whitelist domain memakai pencocokan substring (`https://evil.com/?x=good.com` lolos) → kini cocok host/subdomain.
- Bot tidak dikenali sebagai admin pada grup beralamat LID → admin dicek terhadap `id`/`lid`/`phoneNumber`.
- `updateGroup` menerima array berisi objek apa saja dan menyalin seluruh konfigurasi global ke grup (global berubah tidak berpengaruh) → kini hanya override yang disimpan.
- API key translate tampil di `/api/state` dan backup → kini disamarkan/dikeluarkan.
- Jendela anti-spam tidak pernah dibersihkan untuk anggota yang diam → sweep berkala.
- Metadata grup diambil dari jaringan pada setiap pesan → cache 60 dtk.
- Login: batas percobaan gagal per IP (10 / 10 menit) dan perbandingan sandi waktu-konstan tanpa bocor panjang.
- `.kick` kini menolak admin grup.
