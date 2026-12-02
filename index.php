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
    <title>Studio Konten AI — Produk &amp; Carousel Canvas</title>
    <link rel="stylesheet" href="assets/style.css?v=7">
</head>
<body>
    <div id="app"
         data-authenticated="<?= $user ? '1' : '0' ?>"
         data-csrf="<?= e($csrf) ?>">

        <!-- Auth View -->
        <div id="auth-view" class="auth-shell <?= $user ? 'hidden' : '' ?>">
            <div class="auth-intro">
                <span class="brand-mark">Studio Konten AI</span>
                <h1>Kelola identitas produk, rancang konten carousel, dan render desain canvas JavaScript.</h1>
                <p class="lead">
                    Alur kerja terfokus untuk kreator: dokumentasikan identitas produk lewat wawancara AI, bahas rencana carousel dalam JSON, lalu olah tiap slide dengan JavaScript Canvas dan unduh sekaligus.
                </p>
                <ol class="workflow-steps">
                    <li>
                        <strong>1. Fokus Identitas Produk</strong>
                        <span>Wawancara produk lewat Claude atau ChatGPT, lalu simpan hasil JSON atau deskriptifnya.</span>
                    </li>
                    <li>
                        <strong>2. Fokus Satu Konten</strong>
                        <span>Diskusikan konsep carousel hingga menjadi JSON terstruktur (slide 1 s/d selesai + caption).</span>
                    </li>
                    <li>
                        <strong>3. Desain Canvas JS &amp; Unduh</strong>
                        <span>Olah kode JavaScript Canvas per slide, lihat pratinjau PNG langsung, lalu unduh semua slide + caption.</span>
                    </li>
                </ol>
            </div>

            <main class="auth-card" aria-label="Autentikasi Pengguna">
                <div class="segmented-tabs" role="tablist" aria-label="Mode Akun">
                    <button type="button" class="seg-tab active" data-auth-mode="login" role="tab" aria-selected="true">Masuk</button>
                    <button type="button" class="seg-tab" data-auth-mode="register" role="tab" aria-selected="false">Daftar Akun</button>
                </div>

                <form id="auth-form" class="form-stack" novalidate>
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
                        <button type="button" class="nav-tab active" data-view-tab="products">Identitas Produk</button>
                        <button type="button" class="nav-tab hidden" id="nav-content-focus-tab" data-view-tab="content">Olah Konten</button>
                        <button type="button" class="nav-tab" data-view-tab="archive">Arsip Konten <span class="count-pill" id="nav-archive-count">0</span></button>
                        <button type="button" class="nav-tab" data-view-tab="account">Akun</button>
                    </nav>

                    <div class="topbar-actions">
                        <button type="button" id="logout-btn" class="btn btn-ghost">Keluar</button>
                    </div>
                </div>
            </header>

            <main class="main-container">
                <!-- HALAMAN 1: FOKUS IDENTITAS PRODUK -->
                <section id="tab-products" class="tab-panel active">
                    <div class="studio-grid">
                        <aside class="sidebar-panel" aria-label="Daftar Produk">
                            <div class="sidebar-header">
                                <h2>Daftar Produk</h2>
                                <button type="button" id="new-product-btn" class="btn btn-primary btn-sm">+ Produk Baru</button>
                            </div>

                            <div class="search-box">
                                <label for="product-search" class="sr-only">Cari produk</label>
                                <input id="product-search" type="search" placeholder="Cari produk atau isi detail...">
                            </div>

                            <div id="product-list" class="product-list" role="list"></div>
                        </aside>

                        <div class="studio-main">
                            <!-- Identitas Produk: Wawancara AI / Lihat / Edit -->
                            <section class="panel" aria-labelledby="product-form-heading">
                                <div class="panel-header">
                                    <div>
                                        <span class="step-label">Identitas Produk</span>
                                        <h2 id="product-form-heading">Buat Produk Baru via Wawancara AI</h2>
                                    </div>
                                    <div class="panel-actions">
                                        <button type="button" id="edit-product-btn" class="btn btn-ghost btn-sm hidden">Edit Produk</button>
                                        <button type="button" id="cancel-edit-product-btn" class="btn btn-ghost btn-sm hidden">Batal Edit</button>
                                        <button type="button" id="delete-product-btn" class="btn btn-danger-outline btn-sm hidden">Hapus Produk</button>
                                    </div>
                                </div>

                                <div id="product-view-wrap" class="hidden">
                                    <div class="content-card-meta product-view-meta" style="margin-bottom: 0;">
                                        <span id="product-view-provider" class="provider-tag claude">Claude</span>
                                        <span id="product-view-format" class="format-badge">JSON</span>
                                        <span id="product-view-updated"></span>
                                    </div>
                                </div>

                                <div id="product-interview-wrap">
                                    <p class="muted interview-lead" id="product-interview-lead">
                                        Pilih salah satu AI di bawah ini. AI akan mewawancarai Anda untuk menggali detail produk, lalu menuliskan hasilnya di dalam kotak kode (JSON atau deskriptif) untuk disimpan di akun ini.
                                    </p>

                                    <div class="ai-launch-bar">
                                        <button type="button" id="interview-claude-btn" class="btn btn-claude">Wawancara di Claude</button>
                                        <button type="button" id="interview-chatgpt-btn" class="btn btn-chatgpt">Wawancara di ChatGPT</button>
                                    </div>

                                    <details class="prompt-disclosure">
                                        <summary>Lihat / ubah prompt wawancara produk</summary>
                                        <div class="field" style="margin-top: 10px;">
                                            <div class="label-row">
                                                <label for="interview-prompt-preview">Prompt Wawancara Produk</label>
                                                <div class="label-actions">
                                                    <button type="button" id="reset-interview-prompt-btn" class="btn-link">Reset Default</button>
                                                    <button type="button" id="copy-interview-prompt-btn" class="btn-link">Salin Prompt</button>
                                                </div>
                                            </div>
                                            <textarea id="interview-prompt-preview" rows="7" class="mono-input"></textarea>
                                        </div>
                                    </details>
                                </div>

                                <form id="product-form" class="form-grid product-save-form">
                                    <input type="hidden" id="product-id" name="id" value="">

                                    <div class="field">
                                        <label for="product-name">Nama Produk <span class="muted-inline">(otomatis dari JSON jika ada)</span></label>
                                        <input id="product-name" name="name" type="text" placeholder="contoh: Kopi Susu Gula Aren 1L">
                                    </div>

                                    <div class="field">
                                        <label>Hasil Dari AI</label>
                                        <div class="provider-switch" role="radiogroup" aria-label="Sumber AI Identitas Produk">
                                            <label class="provider-option">
                                                <input type="radio" name="product_ai_provider" value="claude" checked>
                                                <span>Claude</span>
                                            </label>
                                            <label class="provider-option">
                                                <input type="radio" name="product_ai_provider" value="chatgpt">
                                                <span>ChatGPT</span>
                                            </label>
                                        </div>
                                    </div>

                                    <div class="field span-2">
                                        <div class="label-row">
                                            <label for="product-detail-input">Tempel Hasil Identitas Produk dari Kotak Kode AI <span class="req">*</span></label>
                                            <div class="label-actions">
                                                <button type="button" id="format-product-detail-btn" class="btn-link">Ekstrak &amp; Rapikan</button>
                                            </div>
                                        </div>
                                        <textarea id="product-detail-input" name="detail_content" rows="8" class="mono-input" placeholder='Tempel isi kotak kode dari Claude atau ChatGPT di sini (format JSON atau deskriptif, boleh termasuk ``` ... ```).' required></textarea>
                                        <div id="product-detail-live-status" class="json-status"></div>
                                    </div>

                                    <div class="form-footer span-2">
                                        <div id="product-status" class="status-inline" role="status"></div>
                                        <button type="submit" id="save-product-btn" class="btn btn-primary">Simpan Produk ke Akun</button>
                                    </div>
                                </form>
                            </section>

                            <!-- Daftar Konten Milik Produk Ini (Ringkas, klik untuk masuk Fokus Satu Konten) -->
                            <section id="product-contents-panel" class="panel hidden">
                                <div class="panel-header">
                                    <div>
                                        <span class="step-label">Konten Produk</span>
                                        <h2>Daftar Konten untuk Produk Ini</h2>
                                    </div>
                                    <button type="button" id="create-content-btn" class="btn btn-primary">+ Buat Konten Baru</button>
                                </div>
                                <div id="product-contents-list" class="content-summary-list"></div>
                            </section>
                        </div>
                    </div>
                </section>

                <!-- HALAMAN 2: FOKUS MENGOLAH SATU KONTEN -->
                <section id="tab-content" class="tab-panel hidden">
                    <div class="focus-topbar panel">
                        <div class="focus-topbar-left">
                            <button type="button" id="back-to-product-btn" class="btn btn-ghost btn-sm">&larr; Kembali ke Produk</button>
                            <div>
                                <span class="step-label" id="focus-product-label">Produk</span>
                                <h2 id="focus-content-heading">Konten Baru</h2>
                            </div>
                        </div>

                        <div class="focus-subtabs" role="tablist" aria-label="Tahap Mengolah Konten">
                            <button type="button" class="seg-tab active" data-content-stage="plan" role="tab" aria-selected="true">1. Rencana Konten (JSON)</button>
                            <button type="button" class="seg-tab" id="stage-design-tab" data-content-stage="design" role="tab" aria-selected="false">2. Desain Canvas &amp; Unduh</button>
                        </div>
                    </div>

                    <!-- Stage 1: Diskusi AI & Simpan JSON Rencana Carousel -->
                    <div id="content-stage-plan" class="focus-stage">
                        <div class="focus-plan-grid">
                            <section class="panel">
                                <div class="panel-header">
                                    <div>
                                        <span class="step-label">Diskusi AI</span>
                                        <h2>Diskusi Konten Carousel ke Claude atau ChatGPT</h2>
                                    </div>
                                </div>

                                <div class="form-grid">
                                    <div class="field">
                                        <label for="prompt-goal">Jenis Konten</label>
                                        <select id="prompt-goal">
                                            <option value="carousel_plan">Konten Carousel (Slide 1 s/d Selesai + Caption)</option>
                                            <option value="interview_strategy">Strategi &amp; Ide Konten Umum</option>
                                            <option value="short_video">Script Video Pendek (Reels / TikTok)</option>
                                            <option value="landing_copy">Copywriting Penawaran / Landing Page</option>
                                            <option value="custom">Prompt Kustom</option>
                                        </select>
                                    </div>

                                    <div class="field">
                                        <label for="prompt-mode">Alur Diskusi AI</label>
                                        <select id="prompt-mode">
                                            <option value="ask_first">Diskusi &amp; tanya detail dulu, lalu buat JSON</option>
                                            <option value="direct_json">Langsung hasilkan output JSON</option>
                                        </select>
                                    </div>

                                    <div class="field span-2">
                                        <label for="prompt-extra">Instruksi Tambahan / Jumlah Slide / Topik (Opsional)</label>
                                        <input id="prompt-extra" type="text" placeholder="contoh: Buat 5 slide carousel edukasi untuk Instagram">
                                    </div>

                                    <div class="field span-2">
                                        <div class="label-row">
                                            <label for="prompt-preview">Pratinjau Prompt Diskusi</label>
                                            <div class="label-actions">
                                                <button type="button" id="reset-prompt-btn" class="btn-link">Susun Ulang</button>
                                                <button type="button" id="copy-prompt-btn" class="btn-link">Salin Prompt</button>
                                            </div>
                                        </div>
                                        <textarea id="prompt-preview" rows="9" class="mono-input"></textarea>
                                    </div>
                                </div>

                                <div class="ai-launch-bar">
                                    <button type="button" id="open-claude-btn" class="btn btn-claude">Diskusi di Claude</button>
                                    <button type="button" id="open-chatgpt-btn" class="btn btn-chatgpt">Diskusi di ChatGPT</button>
                                </div>
                            </section>

                            <section class="panel">
                                <div class="panel-header">
                                    <div>
                                        <span class="step-label">Simpan JSON</span>
                                        <h2 id="content-form-heading">Simpan Rencana Konten (JSON)</h2>
                                    </div>
                                </div>

                                <form id="content-form" class="form-grid">
                                    <input type="hidden" id="content-id" value="">

                                    <div class="field">
                                        <label for="content-title">Judul Konten <span class="muted-inline">(otomatis dari JSON)</span></label>
                                        <input id="content-title" type="text" placeholder="contoh: 5 Kesalahan Minum Kopi Pagi">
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
                                        <textarea id="content-json" rows="12" class="mono-input" placeholder='Tempel JSON berisi "judul", "caption", dan array "carousel" di sini.' required></textarea>
                                        <div id="json-live-status" class="json-status"></div>
                                    </div>

                                    <div class="form-footer span-2">
                                        <div id="content-save-status" class="status-inline" role="status"></div>
                                        <button type="submit" id="save-content-btn" class="btn btn-primary">Simpan &amp; Lanjut ke Desain Slide</button>
                                    </div>
                                </form>
                            </section>
                        </div>
                    </div>

                    <!-- Stage 2: Fokus Desain JavaScript Canvas per Slide & Download -->
                    <div id="content-stage-design" class="focus-stage hidden">
                        <div class="panel">
                            <div class="panel-header">
                                <div>
                                    <span class="step-label">Desain Carousel &amp; Unduh</span>
                                    <h2 id="carousel-studio-title">Studio Desain Carousel</h2>
                                </div>
                                <span id="carousel-progress-badge" class="format-badge">0 / 0 slide siap</span>
                            </div>

                            <div id="no-slides-notice" class="empty-inline hidden">
                                Konten JSON ini belum memiliki daftar slide carousel (atau belum disimpan). Buka tab <strong>1. Rencana Konten (JSON)</strong> untuk menyimpan JSON yang memiliki array <code>carousel</code> atau <code>slides</code>.
                            </div>

                            <div id="carousel-studio-body">
                                <div class="alert alert-warning" role="note">
                                    <strong>Peringatan Multiple Download:</strong> Tombol unduh di bawah akan mengunduh beberapa berkas sekaligus (semua gambar PNG carousel + berkas <code>caption.txt</code>). Pastikan izin <strong>multiple downloads / unduhan beruntun</strong> diaktifkan jika browser memunculkan notifikasi izin atau pemblokiran di address bar.
                                </div>

                                <div class="caption-studio-box">
                                    <div class="label-row">
                                        <label for="studio-caption-input">Teks Caption (akan ikut diunduh sebagai <code>caption.txt</code>)</label>
                                        <div class="label-actions">
                                            <button type="button" id="copy-caption-btn" class="btn-link">Salin Caption</button>
                                            <button type="button" id="save-caption-btn" class="btn-link">Simpan Caption</button>
                                        </div>
                                    </div>
                                    <textarea id="studio-caption-input" rows="3" placeholder="Teks caption media sosial beserta CTA dan hashtag..."></textarea>
                                </div>

                                <details id="design-brief-box" class="design-brief-box">
                                    <summary>
                                        <span>Kesepakatan Warna &amp; Gaya Antar Slide:</span>
                                        <span id="design-brief-summary-swatches" class="design-swatch-strip"></span>
                                    </summary>
                                    <div class="design-brief-body">
                                        <div class="design-preset-row">
                                            <label for="carousel-style-select">Terapkan Preset Cepat:</label>
                                            <select id="carousel-style-select">
                                                <option value="">-- Pilih Preset Warna --</option>
                                                <option value="editorial_dark">Editorial Gelap (Navy + Emas)</option>
                                                <option value="editorial_light">Minimalis Terang (Kertas + Terakota)</option>
                                                <option value="bold_brand">Modern Bold (Biru Dalam + Kartu Terang)</option>
                                            </select>
                                        </div>

                                        <div class="design-fields-grid">
                                            <div class="field">
                                                <label for="design-latar">Warna Latar</label>
                                                <input id="design-latar" type="text" placeholder="#0F172A">
                                            </div>
                                            <div class="field">
                                                <label for="design-kartu">Warna Kartu</label>
                                                <input id="design-kartu" type="text" placeholder="#1E293B">
                                            </div>
                                            <div class="field">
                                                <label for="design-teks-utama">Teks Utama</label>
                                                <input id="design-teks-utama" type="text" placeholder="#F8FAFC">
                                            </div>
                                            <div class="field">
                                                <label for="design-teks-sekunder">Teks Sekunder</label>
                                                <input id="design-teks-sekunder" type="text" placeholder="#CBD5E1">
                                            </div>
                                            <div class="field">
                                                <label for="design-aksen">Warna Aksen</label>
                                                <input id="design-aksen" type="text" placeholder="#FACC15">
                                            </div>
                                            <div class="field">
                                                <label for="design-tema">Nama Tema</label>
                                                <input id="design-tema" type="text" placeholder="Editorial Gelap">
                                            </div>
                                            <div class="field span-2">
                                                <label for="design-catatan">Catatan Gaya Konsisten</label>
                                                <input id="design-catatan" type="text" placeholder="contoh: Sudut kartu 20px, padding 88px, tanpa emoji">
                                            </div>
                                        </div>

                                        <div class="form-footer">
                                            <span class="muted-inline">Semua slide memakai warna di atas agar konsisten dari Slide 1 sampai selesai.</span>
                                            <button type="button" id="save-design-brief-btn" class="btn btn-primary btn-sm">Simpan Kesepakatan Desain</button>
                                        </div>
                                    </div>
                                </details>

                                <div class="carousel-download-bar">
                                    <button type="button" id="download-all-carousel-btn" class="btn btn-primary">
                                        Download Semua Gambar Carousel + Caption
                                    </button>
                                    <span id="download-progress-status" class="status-inline" role="status"></span>
                                </div>

                                <!-- Pemilih Fokus Satu Slide -->
                                <div id="slide-selector-bar" class="slide-selector-bar" role="tablist" aria-label="Pilih Slide Carousel"></div>

                                <!-- Area Fokus Satu Slide Aktif -->
                                <div id="active-slide-workspace"></div>
                            </div>
                        </div>
                    </div>
                </section>

                <!-- HALAMAN 3: ARSIP KONTEN -->
                <section id="tab-archive" class="tab-panel hidden">
                    <div class="panel">
                        <div class="archive-toolbar">
                            <div>
                                <h2>Arsip Seluruh Konten</h2>
                                <p class="muted">Pilih salah satu konten untuk mengolah rencana JSON, desain JavaScript canvas, dan mengunduhnya.</p>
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

                        <div id="archive-list" class="content-summary-list"></div>
                    </div>
                </section>

                <!-- HALAMAN 4: AKUN -->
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
                                    <dt>Total Konten</dt>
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

    <script src="assets/app.js?v=9"></script>
</body>
</html>
