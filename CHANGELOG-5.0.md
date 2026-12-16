# WA Security 5.0 — perubahan
- Menambahkan SQLite/WASM store melalui sql.js.
- Migrasi fresh: `db.json` lama diarsipkan ke `data/backups`, tidak dimigrasikan; session WhatsApp dipertahankan.
- Dashboard owner-only dengan password wajib, rate limit dasar, dan validasi Origin untuk request mutasi.
- Pengaturan global security sekarang dapat diubah melalui checkbox dashboard dan tersimpan ke store.
- Validasi patch konfigurasi grup diperketat.
- Menu WhatsApp dirapikan.
- Test tidak lagi menghapus direktori `data` produksi.
- Menambahkan endpoint `/api/health` untuk cek Node dan FFmpeg.
