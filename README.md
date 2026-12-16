# WA Security 5.1

Bot keamanan grup WhatsApp (Node.js 20.19+, Baileys, SQLite via sql.js) dengan dashboard owner-only monokrom dan console langsung.

## Menjalankan
1. Pasang Node.js ≥ 20.19 dan **FFmpeg** (harus terlihat oleh proses Node; encoder `libwebp` dan `libopus`).
   - Linux: `sudo pacman -S ffmpeg` / `sudo apt install ffmpeg` · Windows: `winget install Gyan.FFmpeg` (buka terminal baru) atau set `FFMPEG_PATH`.
2. `cp .env.example .env`, isi `DASH_PASSWORD` (panjang & unik). Atau set sebagai environment variable platform (Homedroid: Build `npm install`, Start `npm start`).
3. `npm install` → `npm run check` → `npm test` → `npm start`.
4. Buka dashboard (port dari log/platform). Login: username bebas, password = `DASH_PASSWORD`.
5. Halaman **WhatsApp** → masukkan nomor dengan kode negara → **Pairing** → masukkan kode di WhatsApp > Perangkat tertaut. Jadikan bot **admin grup**.

Jangan hapus `data/session` saat update. Cadangkan seluruh folder `data` sebelum upgrade. Database baru dibuat di `data/wa-security.sqlite`; `db.json` lama hanya diarsipkan ke `data/backups`, tidak dimigrasikan.

## Dashboard
| Halaman | Fungsi |
|---|---|
| Overview | tile ringkas, grafik 60 menit (diperiksa vs ditindak), status mesin, console mini, tindakan moderasi terbaru |
| Console | aktivitas bot langsung: tag `msg` `cmd` `mod` `stk` `conn` `tr` `sys` `err`; filter, cari, jeda, auto-scroll, bersihkan, unduh `.log` |
| WhatsApp | status, pairing dengan kode, logout |
| Security | saklar aturan global, ambang peringatan, domain diizinkan, kata terlarang |
| Groups | override per grup (reset ke global) |
| Translate / Stickers | pengaturan fitur |
| Settings | tema, backup (tanpa API key), pemeriksaan Node/FFmpeg/memori |

**Console**: baris `msg` hanya memuat grup, pengirim, jenis, dan jumlah huruf. Isi pesan baru ditampilkan jika Anda mengaktifkan "tampilkan isi pesan" (peringatan privasi). Console hidup di memori (1000 baris terakhir); hanya log penting (moderasi/koneksi/error) yang disimpan ke database.

**Keamanan dashboard**: HTTP Basic + perbandingan waktu-konstan, batas percobaan gagal per IP, batas permintaan, cek Origin untuk request mutasi, CSP `default-src 'none'` tanpa skrip/gaya inline, semua teks dipasang sebagai teks. Dashboard HTTP biasa tidak terenkripsi: akses lewat HTTPS dari platform/reverse proxy (`TRUST_PROXY=1`).

## Perintah
`.menu .ping .runtime .groupinfo .listadmin .link .warn .warnings .unwarn .kick .promote .demote .open .close .tagall .hidetag .lockdown .unlockdown .setrule .tr .translate .ytsearch .music .s .s full .s silent .ss .toimg .brat`

`.link` hanya dapat dipakai admin grup dan membalas tautan undangan grup tempat command dikirim. Bot harus menjadi admin grup.

### Pengumuman peringatan

Di dashboard **Security → Pengumuman peringatan**, atur teks yang dikirim untuk pelanggaran otomatis dan command `.warn`. Placeholder yang tersedia: `{{mention}}`, `{{reason}}`, `{{count}}`, `{{threshold}}`, dan `{{group}}`. Kosongkan teks untuk kembali ke format bawaan.

Command yang dikenali tidak dihitung sebagai spam chat biasa, tetapi anti-flood tetap membatasi enam command dari pengguna yang sama dalam delapan detik.

### Translate

Gunakan `.tr [kode_bahasa_target] teks` atau alias `.translate`; jika tidak ada teks, balas pesan dengan `.tr [kode_bahasa_target]`. Bahasa sumber dideteksi otomatis dan target tanpa kode memakai pilihan default di dashboard. Terjemahan menggunakan client `h56-translator` dari [HASYIM56/bot-translator](https://github.com/HASYIM56/bot-translator) sebagai layanan utama. Jika layanan utamanya gagal, bot mencoba URL cadangan yang diatur pada dashboard (default MyMemory dengan parameter autodetect). Jika keduanya gagal, bot membalas dengan pesan error.

Setelah `.s` atau `.ss` berhasil membuat stiker dari foto/video, bot mencoba menghapus pesan media aslinya. Penghapusan di grup memerlukan bot sebagai admin; jika gagal, bot memberi tahu di chat. Mode `.ss video` tidak menghapus media karena hasilnya tetap video.

### YouTube search

Perintah: **`.ytsearch <kata kunci>`**
Alias: **`.music <kata kunci>`**
Contoh: `.ytsearch Daft Punk Get Lucky`

Cara kerja:
1. Bot mengirim kata kunci ke `youtube-search-api` untuk mencari video YouTube (tidak memerlukan API key).
2. Bot hanya mengambil hasil bertipe video, memvalidasi ID video, lalu membalas maksimal lima judul, kanal, durasi, dan tautan YouTube.
3. Perintah tersedia di grup dan chat pribadi. Batas kata kunci 100 karakter dan cooldown tiga detik per pengguna membantu mencegah kueri berulang.

Bot hanya membagikan metadata dan tautan; bot tidak mengunduh atau mengirim audio. Jika YouTube atau layanan pencarian gagal, bot memberi tahu pengguna dan mencatat error. Perubahan pada halaman pencarian YouTube dapat memengaruhi layanan pihak ketiga tersebut.

### Intro card anggota baru

Di dashboard buka **Groups → Atur** pada grup yang diinginkan. Tempel teks intro card, aktifkan **Kirim otomatis saat member masuk**, lalu pilih **Simpan intro card**. Fitur ini nonaktif secara default. Join yang datang berdekatan digabung selama jeda satu detik menjadi satu intro card yang men-tag semua anggota baru.

Gunakan `{{mention}}` untuk menandai anggota baru dan `{{group}}` untuk menyisipkan nama grup. Jika `{{mention}}` tidak dicantumkan, bot otomatis menambahkan mention di awal pesan. Batas isi 1.500 karakter.

### Menu member dan admin

Perintah `.menu` otomatis menampilkan menu sesuai peran di grup. Di **Groups → Atur → Pilihan command menu**, pilih command yang ingin ditampilkan untuk member dan admin. Pilihan member juga membatasi akses command; pilihan admin hanya mengatur tampilan, admin tetap memiliki akses penuh. Secara default menu member tidak menampilkan command warning atau pengaturan grup.

### Stiker teks

Kirim `.brat <teks>` untuk membuat stiker teks statis, misalnya `.brat semangat terus!`. Di dashboard **Stickers**, Anda dapat mengaktifkan fitur serta mengatur font, ukuran tulisan, warna tulisan, dan warna latar; pengaturan gaya berlaku untuk semua stiker teks. Font bawaan adalah Monaspace Neon v1.400 dari [GitHub Next](https://github.com/githubnext/monaspace/releases/tag/v1.400), dibundel bersama bot. Stiker teks menggunakan metadata pack yang sama dengan stiker biasa dan mendukung maksimal 240 karakter. Monaspace didistribusikan di bawah SIL Open Font License 1.1; salinan lisensi ada di `sticker/fonts/OFL.txt`.

### Prefix command per grup

Di **Groups → Atur → Prefix command grup**, isi prefix 1–4 simbol tanpa spasi lalu simpan. Default-nya `.`; misalnya prefix `!` membuat command grup menjadi `!menu`, `!ping`, dan seterusnya. Prefix ini hanya berlaku di grup tersebut; chat pribadi tetap menggunakan `.`. Gunakan **Reset** pada grup untuk kembali ke prefix default.

## Batasan
- `.ss` (sound sticker) memakai format WhatsApp yang belum resmi; bila gagal otomatis mengirim stiker + voice note. Uji dahulu di grup percobaan.
- Raid protection belum diimplementasikan (saklar dinonaktifkan di dashboard).
- Blacklist domain bukan antivirus. Downloader dan AI tidak disertakan.
- Baileys dipin ke `7.0.0-rc14` (rilis kandidat, dengan `package-lock.json`). Tinjau versi terbaru dan catatan keamanannya sebelum dipakai publik.
- Basis data masih satu dokumen JSON di SQLite (penulisan ditunda); belum dipecah per tabel.

Lihat `CHANGELOG-5.1.md` untuk daftar perbaikan dan status tiap temuan review.
