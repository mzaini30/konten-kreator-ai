# Studio Konten AI

Aplikasi web berbasis PHP dan RedBeanPHP untuk mengelola detail produk lewat wawancara AI, menyusun rencana konten carousel bersama Claude atau ChatGPT, mengolah desain canvas HTML per slide, lalu mengunduh seluruh gambar PNG carousel beserta teks caption.

## Alur Kerja Utama

1. **Autentikasi Username & Password**: Daftar akun, masuk, keluar, dan ubah password menggunakan session PHP dan `password_hash`.
2. **Buat Produk via Wawancara AI**: Pilih tombol **Claude** atau **ChatGPT** agar AI mewawancarai Anda terkait detail produk, lalu simpan hasil kotak kode (JSON maupun deskriptif) ke akun Anda.
3. **Diskusi Konten Carousel (JSON)**: Diskusikan ide konten carousel dengan Claude atau ChatGPT berdasarkan detail produk, lalu simpan hasil JSON yang berisi `judul`, `caption`, dan daftar slide `carousel` (`1..N`).
4. **Desain Canvas JavaScript per Carousel & Multiple Download**:
   - Setiap slide carousel memiliki tombol ke **Claude** dan **ChatGPT** untuk menghasilkan kode desain JavaScript Canvas murni (`1080x1350`, tanpa tag HTML).
   - Tempel dan simpan kode JavaScript per slide untuk melihat pratinjau PNG langsung di browser (`<iframe sandbox="allow-scripts">`).
   - Klik **Download Semua Gambar Carousel + Caption** untuk mengunduh seluruh slide PNG dan berkas `caption.txt` secara beruntun (*multiple download*).

## Menjalankan Secara Lokal

1. Pastikan PHP (`>= 8.1` dengan ekstensi `pdo_sqlite`, `json`, `session`) dan Composer sudah terpasang.
2. Pasang dependensi:
   ```bash
   composer install
   ```
3. Jalankan server pengembangan PHP dari direktori proyek:
   ```bash
   php -S localhost:8000
   ```
4. Buka `http://localhost:8000` di browser.
