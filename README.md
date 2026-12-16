# WA Security 5.1

Bot moderasi dan utilitas grup WhatsApp dengan dashboard responsif owner-only. Menggunakan Node.js 20.19+, SQLite (`sql.js`), Baileys, dan FFmpeg.

## Isi

- [Instalasi dan pairing](#instalasi-dan-pairing)
- [Penyimpanan dan deployment](#penyimpanan-dan-deployment)
- [Dashboard](#dashboard)
- [Cara menggunakan fitur](#cara-menggunakan-fitur)
- [Kredit dan atribusi](#kredit-dan-atribusi)
- [Batasan](#batasan)

## Instalasi dan pairing

1. Pasang Node.js ≥ 20.19 dan FFmpeg yang menyertakan encoder `libwebp` serta `libopus`.
   - Linux: `sudo apt install ffmpeg` atau gunakan package manager distribusi.
   - Windows: `winget install Gyan.FFmpeg`; bila diperlukan, atur `FFMPEG_PATH`.
2. Salin `.env.example` menjadi `.env`, lalu isi `DASH_PASSWORD` dengan password panjang dan unik.
3. Jalankan `npm install`, `npm run check`, `npm test`, lalu `npm start`.
4. Buka alamat dashboard dari log aplikasi dan login dengan username bebas serta password `DASH_PASSWORD`.
5. Buka **WhatsApp**, masukkan nomor dengan kode negara, lalu tekan **Pairing**. Masukkan kode yang tampil ke WhatsApp melalui **Perangkat tertaut → Tautkan dengan nomor telepon**. Jadikan bot admin grup agar dapat melakukan tindakan moderasi.

## Penyimpanan dan deployment

Pengaturan dashboard dan nomor pairing disimpan di `wa-security.sqlite`. Kredensial login WhatsApp disimpan di `session/`, sedangkan font yang diunggah disimpan di `fonts/`. Semuanya berada di `data/` secara default atau di lokasi `WA_DATA_DIR`.

Untuk deployment, pasang **persistent volume/disk** dan arahkan `WA_DATA_DIR` ke lokasi mount, misalnya `/data`. Pertahankan volume yang sama saat aplikasi di-deploy ulang. Tanpa volume persisten, filesystem container sementara dapat menghapus database dan sesi; SQLite saja tidak dapat mencegah kehilangan data. Contoh pengaturan ada di `.env.example`.

Dashboard mengisi kembali nomor yang tersimpan. Unduhan backup dashboard mencakup pengaturan dan nomor, tetapi **tidak** mencakup kredensial sesi WhatsApp. Untuk mempertahankan login, simpan seluruh folder data, termasuk `session/`. `db.json` lama hanya diarsipkan ke `backups/` dan tidak dimigrasikan otomatis.

## Dashboard

| Halaman | Fungsi |
|---|---|
| **Overview** | Status WhatsApp, ringkasan moderasi, grafik aktivitas, dan tindakan terbaru. |
| **Console** | Aktivitas langsung; tersedia filter, pencarian, jeda, auto-scroll, bersihkan, dan unduh log. |
| **WhatsApp** | Pairing, nomor tersimpan, status koneksi, dan logout. |
| **Security** | Aturan moderasi, ambang warning, pengumuman warning, domain dan kata terlarang. |
| **Groups** | Prefix, intro card, menu member/admin, serta override aturan per grup. |
| **Translate** | Bahasa target dan URL/API key layanan cadangan. |
| **Stickers** | Batas media, kualitas, font, tata letak teks, warna, dan identitas pack. |
| **Settings** | Tema, unduhan backup konfigurasi, dan pemeriksaan Node.js/FFmpeg/memori. |

Perubahan konfigurasi diperbarui otomatis di dashboard (polling sekitar 4 detik). Jika halaman sedang diedit, dashboard menahan refresh agar input tidak hilang; gunakan tombol **Muat perubahan** setelah selesai. Navigasi, formulir, dan pengaturan stiker menyesuaikan ukuran layar.

Console hanya menampilkan metadata pesan secara default. Aktifkan **tampilkan isi pesan** hanya saat debugging karena isi chat kemudian terlihat di dashboard dan log. Console menyimpan 1.000 baris terakhir di memori; log penting disimpan di database.

**Keamanan:** dashboard memakai HTTP Basic, pembatasan percobaan login, cek Origin untuk perubahan, dan CSP ketat. Jangan publikasikan dashboard lewat HTTP biasa; gunakan HTTPS melalui platform atau reverse proxy (`TRUST_PROXY=1` jika sesuai).

## Cara menggunakan fitur

### Moderasi dan warning

Atur saklar perlindungan dan ambang di **Security**. Bot dapat menangani spam, flood, tautan, undangan grup, tag-all, media berulang, dan kata terlarang. Pengecualian dan tindakan dapat berbeda per grup melalui **Groups → Atur**.

Di **Security → Pengumuman peringatan**, simpan template untuk warning otomatis maupun command `.warn`. Placeholder:

| Placeholder | Isi |
|---|---|
| `{{mention}}` | Anggota yang diperingatkan |
| `{{reason}}` | Alasan moderasi |
| `{{count}}` | Jumlah warning anggota |
| `{{threshold}}` | Batas warning sebelum auto-kick |
| `{{group}}` | Nama grup |

Kosongkan template untuk kembali ke teks bawaan. Perintah yang dikenali tidak dihitung sebagai spam chat biasa, tetapi anti-flood tetap membatasi command berulang.

### Command grup dan menu peran

Kirim `.menu` untuk melihat command yang tersedia. Default prefix adalah titik (`.`); prefix dapat diatur per grup melalui **Groups → Atur → Prefix command grup** (1–4 simbol). Chat pribadi tetap memakai titik.

| Command | Penggunaan |
|---|---|
| `.ping`, `.runtime` | Cek respons dan waktu aktif bot |
| `.groupinfo`, `.listadmin` | Lihat info grup dan daftar admin |
| `.link` | Admin grup meminta tautan undangan; bot juga harus admin |
| `.warn @anggota`, `.warnings @anggota`, `.unwarn @anggota` | Tambah, lihat, atau kurangi warning; target juga dapat dipilih dengan membalas pesannya |
| `.kick @anggota`, `.promote @anggota`, `.demote @anggota` | Keluarkan anggota, jadikan admin, atau cabut status admin |
| `.open`, `.close` | Buka/tutup pengiriman pesan grup |
| `.tagall [pesan]`, `.hidetag [pesan]` | Mention semua anggota, terlihat atau tersembunyi |
| `.lockdown`, `.unlockdown` | Aktifkan atau matikan lockdown |
| `.setrule <rule> on\|off` | Ubah aturan grup, misalnya `.setrule antiLink off` |

Perintah admin memerlukan hak admin grup. Di **Groups → Atur → Pilihan command menu**, pilih daftar yang ditampilkan kepada member dan admin. Daftar member juga membatasi akses member; pengaturan menu admin hanya menyaring tampilan, bukan mengurangi hak admin.

### Intro card anggota baru

1. Buka **Groups → Atur** pada grup.
2. Isi teks intro card, aktifkan **Kirim otomatis saat member masuk**, lalu simpan.
3. Gunakan `{{mention}}` untuk mention anggota baru dan `{{group}}` untuk nama grup. Jika placeholder mention tidak ditulis, mention ditambahkan otomatis.

Fitur nonaktif secara default; isi maksimal 1.500 karakter. Beberapa event join yang datang berdekatan digabung selama jeda satu detik menjadi **satu card** yang mention semua anggota baru.

### Terjemahan

Kirim `.tr [kode_bahasa_target] teks` atau `.translate [kode_bahasa_target] teks`. Untuk menerjemahkan pesan yang dikutip, balas pesannya dengan `.tr [kode_bahasa_target]`. Tanpa kode target, bot memakai bahasa default dashboard; bahasa sumber dideteksi otomatis.

Layanan utama menggunakan client `h56-translator`. Jika gagal, bot mencoba URL cadangan yang diatur di **Translate** (default MyMemory). Jika kedua layanan gagal, bot mengirim pesan error.

### Pencarian YouTube

Gunakan `.ytsearch <kata kunci>` untuk maksimal lima hasil video dengan judul, kanal, durasi, dan tautan. Bot **tidak** mengunduh atau mengirim audio dari YouTube.

### Musik Jellyfin di WhatsApp

Bot dapat mencari musik di pustaka Jellyfin dan mengirim audio sebagai pesan WhatsApp biasa. Atur `JELLYFIN_URL` dan `JELLYFIN_API_KEY` di environment bot; gunakan API key Jellyfin dengan akses baca saja dan hanya pustaka audio yang boleh Anda distribusikan. API key tidak disimpan di database atau backup.

Pada hosting web, masukkan keduanya lewat menu **Environment Variables** pada layanan/aplikasi, bukan dengan mengunggah `.env`, lalu simpan dan restart/redeploy aplikasi. URL Jellyfin harus bisa dijangkau dari proses bot. Alamat privat seperti `192.168.x.x` hanya dapat diakses dari jaringan yang sama; untuk bot di hosting luar rumah, hubungkan melalui VPN privat atau endpoint HTTPS yang diamankan.

Di grup atau chat pribadi:

| Command | Penggunaan |
|---|---|
| `.music <judul>` | Cari lagu di Jellyfin; hasil ditampilkan sebagai teks native WhatsApp. |
| `.play <nomor>` | Masukkan hasil dari pencarian terakhir ke antrean dan kirim audio. |
| `.queue` | Lihat lagu yang sedang diproses dan antrean berikutnya. |
| `.skip` | Lewati unduhan saat ini atau, jika audio sudah dikirim, gunakan lagi setelahnya untuk melewati lagu berikutnya. Audio yang sudah mulai dikirim tidak dapat ditarik dari chat. |
| `.stop` | Hentikan antrean dan batalkan unduhan yang sedang berjalan. |

Antrean dipisahkan per grup/chat, maksimum 10 lagu menunggu, dan hasil pencarian berlaku 5 menit. Antrean bersifat sementara dan dikosongkan saat bot dimulai ulang. Audio dikirim sebagai MP3 hasil stream/transcode Jellyfin dengan batas 50 MB. Fitur ini tidak menyematkan WebView atau memutar audio streaming di dalam antarmuka WhatsApp; WhatsApp menampilkan dan memutar pesan audionya sendiri.

### Stiker

| Command | Penggunaan |
|---|---|
| `.s` | Buat stiker dari foto atau video; balas media dengan command ini atau kirim media bercaption `.s`. |
| `.s full` | Buat stiker tanpa memotong rasio gambar. |
| `.s silent` | Buat stiker tanpa voice note tambahan dari video. |
| `.ss` | Buat sound sticker; format ini eksperimental. |
| `.toimg` | Balas stiker dengan command ini untuk mengubahnya menjadi gambar. |
| `.brat <teks>` | Buat stiker teks, misalnya `.brat semangat terus!` (maksimal 240 karakter). |

Di **Stickers**, atur durasi/FPS/kualitas media, aktifkan fitur, serta sesuaikan font, ukuran, warna latar/tulisan, identitas pack, dan perataan **semua baris** ke kiri, tengah, atau kanan. Untuk font sendiri, unggah file **TTF/OTF hingga 5 MB**, pilih font tersebut, lalu tekan **Simpan tampilan teks**. Font disimpan di `WA_DATA_DIR/fonts`; cadangkan folder ini juga.

Setelah `.s` berhasil memproses foto/video, bot mencoba menghapus media sumber. Penghapusan di grup memerlukan bot sebagai admin. `.ss` dapat mengirim fallback stiker dan voice note jika format sound sticker tidak didukung.

## Kredit dan atribusi

| Fitur/aset | Kredit |
|---|---|
| Layanan terjemahan utama | [`HASYIM56/bot-translator`](https://github.com/HASYIM56/bot-translator) melalui client `h56-translator`; MyMemory menjadi layanan cadangan. |
| Referensi stiker teks | [`Nantarachma/wa-sticker-bot`](https://github.com/Nantarachma/wa-sticker-bot) sebagai referensi fitur stiker teks yang dapat dikustomisasi. |
| Font Monaspace Neon | [`githubnext/monaspace`](https://github.com/githubnext/monaspace), v1.400. Font dibundel di bawah SIL Open Font License 1.1; teks lisensi ada di `sticker/fonts/OFL.txt`. |
| Koneksi WhatsApp | [WhiskeySockets/Baileys](https://github.com/WhiskeySockets/Baileys). |
| Konversi media | [FFmpeg](https://github.com/FFmpeg/FFmpeg). |
| Penyimpanan SQLite | [sql.js](https://github.com/sql-js/sql.js). |

Baris “referensi” menyebut inspirasi, bukan klaim kepemilikan atas repo tersebut. Integrasi, dashboard, moderasi, batching intro card, upload font, dan penyimpanan nomor dikembangkan dalam repo WA Security ini. Pastikan Anda memiliki hak untuk memakai font yang diunggah.

## Batasan

- `.ss` memakai format WhatsApp yang belum resmi; uji di grup percobaan.
- Raid protection belum diimplementasikan dan saklarnya dinonaktifkan.
- Blacklist domain bukan antivirus; downloader dan AI tidak disertakan.
- Baileys dipin ke `7.0.0-rc14`; tinjau catatan versi dan keamanannya sebelum dipakai publik.
- Isi SQLite disimpan sebagai satu payload aplikasi, belum dipecah menjadi tabel per fitur.

Lihat [CHANGELOG-5.1.md](./CHANGELOG-5.1.md) untuk catatan perubahan.
