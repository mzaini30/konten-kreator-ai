<?php

declare(strict_types=1);

require_once __DIR__ . '/src/bootstrap.php';
require_once __DIR__ . '/src/auth.php';

$user = current_user();
$csrf = csrf_token();
?>
<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Studio Konten AI — Produk &amp; Arsip JSON</title>
    <link rel="stylesheet" href="assets/style.css">
</head>
<body>
    <div id="app"
         data-authenticated="<?= $user ? '1' : '0' ?>"
         data-csrf="<?= e($csrf) ?>">

        <!-- Auth View -->
        <div id="auth-view" class="auth-shell <?= $user ? 'hidden' : '' ?>">
            <div class="auth-intro">
                <span class="brand-mark">Studio Konten AI</span>
                <h1>Kelola detail produk, susun prompt ke AI, dan simpan hasilnya dalam JSON.</h1>
                <p class="lead">
                    Alur kerja sederhana untuk kreator dan pemilik produk: simpan profil produk sekali, pilih Claude atau ChatGPT untuk menggali detail konten, lalu arsipkan respons JSON secara terstruktur.
                </p>
                <ol class="workflow-steps">
                    <li>
                        <strong>1. Olah Detail Produk</strong>
                        <span>Catat deskripsi, target audiens, keunggulan utama, gaya bahasa, dan CTA produk.</span>
                    </li>
                    <li>
                        <strong>2. Tanya Claude atau ChatGPT</strong>
                        <span>Pilih salah satu AI untuk membuka prompt yang meminta pertanyaan detail sebelum menyusun JSON.</span>
                    </li>
                    <li>
                        <strong>3. Simpan &amp; Kelola JSON</strong>
                        <span>Validasi, rapikan, pratinjau secara terstruktur, salin, atau unduh arsip JSON kapan saja.</span>
                    </li>
                </ol>
            </div>

            <main class="auth-card" aria-label="Autentikasi Pengguna">
                <div class="segmented-tabs" role="tablist" aria-label="Mode Akun">
                    <button type="button" class="seg-tab active" data-auth-mode="login" role="tab" aria-selected="true">Masuk</button>
                    <button type="button" class="seg-tab" data-auth-mode="register" role="tab" aria-selected="false">Daftar Akun</button>
                </div>

                <form id="auth-form" novalidate>
                    <div class="field">
                        <label for="auth-username">Username</label>
                        <input id="auth-username" name="username" type="text" autocomplete="username" placeholder="contoh: kreator_muda" required>
                        <small class="field-hint hidden" id="username-hint">3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).</small>
                    </div>

                    <div class="field">
                        <label for="auth-password">Password</label>
                        <input id="auth-password" name="password" type="password" autocomplete="current-password" placeholder="Minimal 6 karakter" required>
                    </div>

                    <div class="field hidden" id="auth-confirm-wrap">
                        <label for="auth-password-confirm">Konfirmasi Password</label>
                        <input id="auth-password-confirm" name="password_confirm" type="password" autocomplete="new-password" placeholder="Ulangi password">
                    </div>

                    <div id="auth-error" class="alert alert-error hidden" role="alert"></div>

                    <button type="submit" id="auth-submit-btn" class="btn btn-primary btn-block">Masuk ke Studio</button>
                </form>
            </main>
        </div>

        <!-- Workspace View -->
        <div id="workspace-view" class="workspace-shell <?= $user ? '' : 'hidden' ?>">
            <header class="topbar">
                <div class="topbar-inner">
                    <div class="topbar-brand">
                        <span class="brand-mark">Studio Konten AI</span>
                        <span class="user-chip" id="current-username">@<?= $user ? e((string) $user->username) : '' ?></span>
                    </div>

                    <nav class="topbar-nav" aria-label="Navigasi Utama">
                        <button type="button" class="nav-tab active" data-view-tab="studio">Studio Produk</button>
                        <button type="button" class="nav-tab" data-view-tab="archive">Arsip JSON <span class="count-pill" id="nav-archive-count">0</span></button>
                        <button type="button" class="nav-tab" data-view-tab="account">Akun</button>
                    </nav>

                    <div class="topbar-actions">
                        <button type="button" id="logout-btn" class="btn btn-ghost">Keluar</button>
                    </div>
                </div>
            </header>

            <main class="main-container">
                <!-- TAB 1: STUDIO PRODUK -->
                <section id="tab-studio" class="tab-panel active">
                    <div class="studio-grid">
                        <!-- Sidebar Daftar Produk -->
                        <aside class="sidebar-panel" aria-label="Daftar Produk">
                            <div class="sidebar-header">
                                <h2>Daftar Produk</h2>
                                <button type="button" id="new-product-btn" class="btn btn-primary btn-sm">+ Produk Baru</button>
                            </div>

                            <div class="search-box">
                                <label for="product-search" class="sr-only">Cari produk</label>
                                <input id="product-search" type="search" placeholder="Cari nama atau kategori...">
                            </div>

                            <div id="product-list" class="product-list" role="list"></div>
                        </aside>

                        <!-- Area Detail & AI Prompt -->
                        <div class="studio-main">
                            <!-- Card 1: Detail Produk -->
                            <section class="panel" aria-labelledby="product-form-heading">
                                <div class="panel-header">
                                    <div>
                                        <span class="step-label">Langkah 1</span>
                                        <h2 id="product-form-heading">Detail Produk</h2>
                                    </div>
                                    <div class="panel-actions">
                                        <button type="button" id="delete-product-btn" class="btn btn-danger-outline btn-sm hidden">Hapus Produk</button>
                                    </div>
                                </div>

                                <form id="product-form" class="form-grid">
                                    <input type="hidden" id="product-id" name="id" value="">

                                    <div class="field span-2">
                                        <label for="product-name">Nama Produk / Brand <span class="req">*</span></label>
                                        <input id="product-name" name="name" type="text" placeholder="contoh: Kopi Susu Gula Aren Botolan 1L" required>
                                    </div>

                                    <div class="field">
                                        <label for="product-category">Kategori / Niche</label>
                                        <input id="product-category" name="category" type="text" placeholder="contoh: F&amp;B / Minuman">
                                    </div>

                                    <div class="field">
                                        <label for="product-price">Harga / Penawaran</label>
                                        <input id="product-price" name="price" type="text" placeholder="contoh: Rp65.000 (beli 2 gratis ongkir)">
                                    </div>

                                    <div class="field">
                                        <label for="product-audience">Target Audiens</label>
                                        <input id="product-audience" name="target_audience" type="text" placeholder="contoh: Pekerja kantoran usia 22–35 tahun">
                                    </div>

                                    <div class="field">
                                        <label for="product-tone">Gaya Bahasa Konten</label>
                                        <input id="product-tone" name="tone" type="text" placeholder="contoh: Santai, akrab, tidak menggurui">
                                    </div>

                                    <div class="field span-2">
                                        <label for="product-usp">Keunggulan Utama (USP)</label>
                                        <input id="product-usp" name="usp" type="text" placeholder="contoh: 100% arabika lokal, tahan 5 hari di kulkas, tanpa pemanis buatan">
                                    </div>

                                    <div class="field span-2">
                                        <label for="product-description">Deskripsi Lengkap Produk</label>
                                        <textarea id="product-description" name="description" rows="3" placeholder="Jelaskan manfaat, varian, cara pakai, atau konteks produk agar prompt AI lebih akurat..."></textarea>
                                    </div>

                                    <div class="field span-2">
                                        <label for="product-cta">Call to Action (CTA)</label>
                                        <input id="product-cta" name="cta" type="text" placeholder="contoh: Pesan lewat link WhatsApp di bio sebelum jam 15.00">
                                    </div>

                                    <div class="form-footer span-2">
                                        <div id="product-status" class="status-inline" role="status"></div>
                                        <button type="submit" id="save-product-btn" class="btn btn-primary">Simpan Detail Produk</button>
                                    </div>
                                </form>
                            </section>

                            <!-- Card 2: Prompt Builder & Pilihan AI (Claude / ChatGPT) -->
                            <section id="ai-prompt-panel" class="panel">
                                <div class="panel-header">
                                    <div>
                                        <span class="step-label">Langkah 2</span>
                                        <h2>Tanya Detail Prompt ke Claude atau ChatGPT</h2>
                                    </div>
                                </div>

                                <div id="no-product-notice" class="empty-inline">
                                    Simpan atau pilih salah satu produk terlebih dahulu untuk menyusun prompt otomatis dan mengirimkannya ke Claude atau ChatGPT.
                                </div>

                                <div id="prompt-builder-body" class="hidden">
                                    <div class="form-grid">
                                        <div class="field">
                                            <label for="prompt-goal">Tujuan Konten</label>
                                            <select id="prompt-goal">
                                                <option value="interview_strategy">Strategi &amp; Ide Konten (Tanya Detail)</option>
                                                <option value="short_video">Script Video Pendek (Reels / TikTok)</option>
                                                <option value="social_caption">Caption &amp; Carousel Media Sosial</option>
                                                <option value="landing_copy">Copywriting Penawaran / Landing Page</option>
                                                <option value="custom">Prompt Kustom</option>
                                            </select>
                                        </div>

                                        <div class="field">
                                            <label for="prompt-mode">Alur Interaksi AI</label>
                                            <select id="prompt-mode">
                                                <option value="ask_first">Tanya detail lanjutan dulu, lalu buat JSON</option>
                                                <option value="direct_json">Langsung hasilkan output JSON</option>
                                            </select>
                                        </div>

                                        <div class="field span-2">
                                            <label for="prompt-extra">Instruksi Tambahan / Fokus Kampanye (Opsional)</label>
                                            <input id="prompt-extra" type="text" placeholder="contoh: Fokus promo gajian untuk 5 konten Instagram minggu ini">
                                        </div>

                                        <div class="field span-2">
                                            <div class="label-row">
                                                <label for="prompt-preview">Pratinjau Prompt (dapat diedit langsung)</label>
                                                <div class="label-actions">
                                                    <button type="button" id="reset-prompt-btn" class="btn-link">Susun Ulang</button>
                                                    <button type="button" id="copy-prompt-btn" class="btn-link">Salin Prompt</button>
                                                </div>
                                            </div>
                                            <textarea id="prompt-preview" rows="9" class="mono-input"></textarea>
                                            <small class="field-hint">
                                                Saat Anda memilih Claude atau ChatGPT, prompt otomatis disalin ke clipboard dan dibuka di tab baru. Jika prompt sangat panjang, cukup tempel (`Ctrl+V`) di kolom chat AI.
                                            </small>
                                        </div>
                                    </div>

                                    <div class="ai-launch-bar">
                                        <button type="button" id="open-claude-btn" class="btn btn-claude">
                                            Buka di Claude
                                        </button>
                                        <button type="button" id="open-chatgpt-btn" class="btn btn-chatgpt">
                                            Buka di ChatGPT
                                        </button>
                                    </div>
                                </div>
                            </section>

                            <!-- Card 3: Simpan Hasil JSON -->
                            <section id="save-json-panel" class="panel">
                                <div class="panel-header">
                                    <div>
                                        <span class="step-label">Langkah 3</span>
                                        <h2 id="content-form-heading">Simpan Hasil Konten (JSON)</h2>
                                    </div>
                                    <button type="button" id="cancel-edit-content-btn" class="btn btn-ghost btn-sm hidden">Batal Edit</button>
                                </div>

                                <div id="no-product-json-notice" class="empty-inline">
                                    Pilih produk yang sudah disimpan untuk mulai menempel dan menyimpan hasil JSON dari Claude atau ChatGPT.
                                </div>

                                <form id="content-form" class="form-grid hidden">
                                    <input type="hidden" id="content-id" value="">

                                    <div class="field">
                                        <label for="content-title">Judul Hasil Konten <span class="req">*</span></label>
                                        <input id="content-title" type="text" placeholder="contoh: 5 Ide Reels Promo Gajian" required>
                                    </div>

                                    <div class="field">
                                        <label>Sumber AI</label>
                                        <div class="provider-switch" role="radiogroup" aria-label="Sumber AI">
                                            <label class="provider-option">
                                                <input type="radio" name="ai_provider" value="claude" checked>
                                                <span>Claude</span>
                                            </label>
                                            <label class="provider-option">
                                                <input type="radio" name="ai_provider" value="chatgpt">
                                                <span>ChatGPT</span>
                                            </label>
                                        </div>
                                    </div>

                                    <div class="field span-2">
                                        <div class="label-row">
                                            <label for="content-json">Hasil JSON dari AI <span class="req">*</span></label>
                                            <div class="label-actions">
                                                <button type="button" id="sample-json-btn" class="btn-link">Isi Contoh JSON</button>
                                                <button type="button" id="format-json-btn" class="btn-link">Ekstrak &amp; Rapikan JSON</button>
                                            </div>
                                        </div>
                                        <textarea id="content-json" rows="10" class="mono-input" placeholder='Tempel output JSON dari Claude atau ChatGPT di sini (boleh termasuk blok ```json ... ```).' required></textarea>
                                        <div id="json-live-status" class="json-status"></div>
                                    </div>

                                    <div class="form-footer span-2">
                                        <div id="content-save-status" class="status-inline" role="status"></div>
                                        <button type="submit" id="save-content-btn" class="btn btn-primary">Simpan Hasil JSON</button>
                                    </div>
                                </form>
                            </section>

                            <!-- Card 4: Konten JSON Produk Ini -->
                            <section id="product-contents-panel" class="panel hidden">
                                <div class="panel-header">
                                    <div>
                                        <span class="step-label">Tersimpan</span>
                                        <h2>Hasil JSON untuk Produk Ini</h2>
                                    </div>
                                </div>
                                <div id="product-contents-list" class="content-cards"></div>
                            </section>
                        </div>
                    </div>
                </section>

                <!-- TAB 2: ARSIP JSON -->
                <section id="tab-archive" class="tab-panel hidden">
                    <div class="panel">
                        <div class="archive-toolbar">
                            <div>
                                <h2>Arsip Seluruh Konten JSON</h2>
                                <p class="muted">Semua hasil dari Claude dan ChatGPT yang telah disimpan per produk.</p>
                            </div>
                            <div class="archive-filters">
                                <select id="archive-filter-product" aria-label="Filter berdasarkan produk">
                                    <option value="">Semua Produk</option>
                                </select>
                                <select id="archive-filter-provider" aria-label="Filter berdasarkan sumber AI">
                                    <option value="">Semua AI</option>
                                    <option value="claude">Claude</option>
                                    <option value="chatgpt">ChatGPT</option>
                                </select>
                            </div>
                        </div>

                        <div id="archive-list" class="content-cards"></div>
                    </div>
                </section>

                <!-- TAB 3: AKUN -->
                <section id="tab-account" class="tab-panel hidden">
                    <div class="account-grid">
                        <div class="panel">
                            <h2>Informasi Akun</h2>
                            <dl class="meta-list">
                                <div>
                                    <dt>Username</dt>
                                    <dd id="account-username">-</dd>
                                </div>
                                <div>
                                    <dt>Terdaftar Sejak</dt>
                                    <dd id="account-created">-</dd>
                                </div>
                                <div>
                                    <dt>Total Produk</dt>
                                    <dd id="account-product-count">0</dd>
                                </div>
                                <div>
                                    <dt>Total Arsip JSON</dt>
                                    <dd id="account-content-count">0</dd>
                                </div>
                            </dl>
                        </div>

                        <div class="panel">
                            <h2>Ubah Password</h2>
                            <form id="password-form" class="form-stack">
                                <div class="field">
                                    <label for="pw-current">Password Saat Ini</label>
                                    <input id="pw-current" type="password" autocomplete="current-password" required>
                                </div>
                                <div class="field">
                                    <label for="pw-new">Password Baru</label>
                                    <input id="pw-new" type="password" autocomplete="new-password" placeholder="Minimal 6 karakter" required>
                                </div>
                                <div class="field">
                                    <label for="pw-confirm">Konfirmasi Password Baru</label>
                                    <input id="pw-confirm" type="password" autocomplete="new-password" required>
                                </div>
                                <div id="pw-status" class="status-inline" role="status"></div>
                                <button type="submit" class="btn btn-primary">Perbarui Password</button>
                            </form>
                        </div>
                    </div>
                </section>
            </main>
        </div>
    </div>

    <div id="toast" class="toast hidden" role="status" aria-live="polite"></div>

    <script src="assets/app.js"></script>
</body>
</html>
