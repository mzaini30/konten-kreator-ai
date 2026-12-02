# Studio Konten AI

Aplikasi web berbasis PHP dan RedBeanPHP untuk mengelola detail produk, menyusun prompt ke Claude atau ChatGPT, dan menyimpan hasilnya dalam format JSON.

## Fitur Utama

- **Autentikasi Username & Password**: Daftar akun, masuk, keluar, dan ubah password menggunakan session PHP dan `password_hash`.
- **Kelola Detail Produk**: Simpan nama produk, kategori, harga/penawaran, target audiens, keunggulan utama (USP), gaya bahasa, deskripsi, dan CTA.
- **Prompt Studio ke Claude & ChatGPT**: Susun prompt otomatis dari detail produk dengan mode tanya detail terlebih dahulu atau langsung JSON, lalu buka langsung ke Claude (`claude.ai/new`) atau ChatGPT (`chatgpt.com`).
- **Arsip Konten JSON**: Validasi, ekstrak dari blok kode markdown, rapikan, pratinjau secara terstruktur maupun raw JSON, salin, atau unduh sebagai berkas `.json`.
- **Database RedBeanPHP**: Menggunakan `gabordemooij/redbean` (`dev-master`) dengan SQLite (`storage/app.sqlite`) secara bawaan.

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
