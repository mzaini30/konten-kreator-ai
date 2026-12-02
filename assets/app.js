(() => {
    const appEl = document.getElementById('app');
    if (!appEl) return;

    const state = {
        authenticated: appEl.dataset.authenticated === '1',
        csrf: appEl.dataset.csrf || '',
        authMode: 'login',
        user: null,
        products: [],
        contents: [],
        selectedProductId: null,
        selectedContentId: null,
        editingProduct: false,
        searchQuery: '',
        promptDirty: false,
        canvasPngCache: new Map(),
    };

    const DEFAULT_INTERVIEW_PROMPT = [
        'Saya ingin mendokumentasikan detail produk saya melalui wawancara singkat sebelum membuat konten pemasaran.',
        '',
        'Tolong wawancarai saya secara bertahap (ajukan 1 sampai 3 pertanyaan per giliran, jangan langsung menyimpulkan) untuk menggali:',
        '1. Nama dan kategori produk',
        '2. Masalah utama yang diselesaikan serta keunggulan utama (USP)',
        '3. Target audiens yang paling relevan',
        '4. Harga, paket, atau penawaran saat ini',
        '5. Gaya bahasa (tone) brand dan Call to Action (CTA)',
        '',
        'Setelah informasi cukup, rangkum seluruh detail produk tersebut di dalam SATU kotak kode (```json ... ```) berbentuk JSON terstruktur (atau bentuk deskriptif di dalam kotak kode jika lebih sesuai), dengan field seperti "nama_produk", "kategori", "harga", "target_audiens", "keunggulan_utama", "deskripsi", "gaya_bahasa", dan "cta", agar mudah saya salin dan simpan.',
    ].join('\n');

    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => Array.from(document.querySelectorAll(sel));

    function showToast(message) {
        const toast = $('#toast');
        toast.textContent = message;
        toast.classList.remove('hidden');
        clearTimeout(showToast._timer);
        showToast._timer = setTimeout(() => {
            toast.classList.add('hidden');
        }, 3200);
    }

    async function apiRequest(action, options = {}) {
        const method = options.method || 'GET';
        const headers = {};
        let url = `api.php?action=${encodeURIComponent(action)}`;

        if (options.query) {
            const qs = new URLSearchParams(options.query).toString();
            if (qs) url += `&${qs}`;
        }

        const fetchOpts = { method, headers, credentials: 'same-origin' };
        if (method === 'POST') {
            headers['Content-Type'] = 'application/json';
            headers['X-CSRF-Token'] = state.csrf;
            fetchOpts.body = JSON.stringify(options.body || {});
        }

        const res = await fetch(url, fetchOpts);
        const data = await res.json().catch(() => ({ ok: false, error: 'Respons server tidak valid.' }));
        if (data.csrf_token) {
            state.csrf = data.csrf_token;
        }
        if (!res.ok || !data.ok) {
            throw new Error(data.error || 'Terjadi kesalahan saat memproses permintaan.');
        }
        return data;
    }

    async function copyToClipboard(text) {
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(text);
                return true;
            } catch (_) {
                // fallback below
            }
        }
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch (_) {
            ok = false;
        }
        ta.remove();
        return ok;
    }

    function formatDateId(iso) {
        if (!iso) return '-';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return iso;
        return d.toLocaleString('id-ID', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    }

    /* ---------------- Auth ---------------- */

    function setAuthMode(mode) {
        state.authMode = mode;
        $$('.seg-tab').forEach((btn) => {
            const active = btn.dataset.authMode === mode;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });

        const isReg = mode === 'register';
        $('#auth-confirm-wrap').classList.toggle('hidden', !isReg);
        $('#username-hint').classList.toggle('hidden', !isReg);
        $('#auth-password').setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
        $('#auth-submit-btn').textContent = isReg ? 'Buat Akun & Masuk' : 'Masuk ke Studio';
        $('#auth-error').classList.add('hidden');
    }

    $$('.seg-tab').forEach((btn) => {
        btn.addEventListener('click', () => setAuthMode(btn.dataset.authMode));
    });

    $('#auth-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = $('#auth-error');
        errEl.classList.add('hidden');

        const username = $('#auth-username').value.trim();
        const password = $('#auth-password').value;
        const passwordConfirm = $('#auth-password-confirm').value;

        const submitBtn = $('#auth-submit-btn');
        submitBtn.disabled = true;

        try {
            if (state.authMode === 'register') {
                await apiRequest('register', {
                    method: 'POST',
                    body: { username, password, password_confirm: passwordConfirm },
                });
            } else {
                await apiRequest('login', {
                    method: 'POST',
                    body: { username, password },
                });
            }
            state.authenticated = true;
            $('#auth-form').reset();
            await loadWorkspace();
        } catch (err) {
            errEl.textContent = err.message;
            errEl.classList.remove('hidden');
        } finally {
            submitBtn.disabled = false;
        }
    });

    $('#logout-btn').addEventListener('click', async () => {
        try {
            await apiRequest('logout', { method: 'POST' });
        } catch (_) {
            // ignore
        }
        state.authenticated = false;
        state.user = null;
        state.products = [];
        state.contents = [];
        state.selectedProductId = null;
        $('#workspace-view').classList.add('hidden');
        $('#auth-view').classList.remove('hidden');
        setAuthMode('login');
    });

    /* ---------------- Navigation Tabs ---------------- */

    function switchTab(tabName) {
        $$('.nav-tab').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.viewTab === tabName);
        });
        $$('.tab-panel').forEach((panel) => {
            const active = panel.id === `tab-${tabName}`;
            panel.classList.toggle('active', active);
            panel.classList.toggle('hidden', !active);
        });

        if (tabName === 'archive') {
            renderArchive();
        } else if (tabName === 'account') {
            renderAccount();
        }
    }

    $$('.nav-tab').forEach((btn) => {
        btn.addEventListener('click', () => switchTab(btn.dataset.viewTab));
    });

    /* ---------------- Workspace Data ---------------- */

    async function loadWorkspace() {
        const data = await apiRequest('bootstrap');
        if (!data.authenticated) {
            $('#workspace-view').classList.add('hidden');
            $('#auth-view').classList.remove('hidden');
            return;
        }

        state.user = data.user;
        state.products = data.products || [];
        state.contents = data.contents || [];

        $('#auth-view').classList.add('hidden');
        $('#workspace-view').classList.remove('hidden');
        $('#current-username').textContent = `@${state.user.username}`;
        $('#nav-archive-count').textContent = String(state.contents.length);

        if (state.selectedProductId && !state.products.some((p) => p.id === state.selectedProductId)) {
            state.selectedProductId = null;
        }
        if (!state.selectedProductId && state.products.length > 0) {
            state.selectedProductId = state.products[0].id;
        }

        renderProductList();
        syncSelectedProductUI();
        renderArchiveFilterOptions();
        renderArchive();
        renderAccount();
    }

    function getSelectedProduct() {
        return state.products.find((p) => p.id === state.selectedProductId) || null;
    }

    function renderProductList() {
        const listEl = $('#product-list');
        listEl.innerHTML = '';

        const q = state.searchQuery.toLowerCase();
        const filtered = state.products.filter((p) => {
            if (!q) return true;
            return (
                p.name.toLowerCase().includes(q) ||
                (p.detail_content || '').toLowerCase().includes(q)
            );
        });

        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-inline';
            empty.textContent = state.products.length === 0
                ? 'Belum ada produk. Klik Claude atau ChatGPT di kanan untuk wawancara produk, lalu simpan hasilnya.'
                : 'Tidak ada produk yang cocok dengan pencarian.';
            listEl.appendChild(empty);
            return;
        }

        filtered.forEach((p) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `product-item${p.id === state.selectedProductId ? ' active' : ''}`;
            btn.setAttribute('role', 'listitem');

            const title = document.createElement('span');
            title.className = 'product-item-title';
            title.textContent = p.name;

            const meta = document.createElement('span');
            meta.className = 'product-item-meta';

            const cat = document.createElement('span');
            const providerLabel = p.ai_provider === 'chatgpt' ? 'ChatGPT' : 'Claude';
            const formatLabel = p.detail_format === 'json' ? 'JSON' : 'Deskriptif';
            cat.textContent = `${providerLabel} • ${formatLabel}`;

            const count = document.createElement('span');
            count.textContent = `${p.content_count || 0} Konten`;

            meta.appendChild(cat);
            meta.appendChild(count);
            btn.appendChild(title);
            btn.appendChild(meta);

            btn.addEventListener('click', () => {
                state.selectedProductId = p.id;
                state.editingProduct = false;
                state.promptDirty = false;
                resetContentForm();
                renderProductList();
                syncSelectedProductUI();
            });

            listEl.appendChild(btn);
        });
    }

    $('#product-search').addEventListener('input', (e) => {
        state.searchQuery = e.target.value.trim();
        renderProductList();
    });

    function resetInterviewPrompt() {
        const el = $('#interview-prompt-preview');
        if (el) el.value = DEFAULT_INTERVIEW_PROMPT;
    }

    function clearProductForm() {
        $('#product-id').value = '';
        $('#product-form').reset();
        $('#product-detail-live-status').textContent = '';
        $('#product-detail-live-status').className = 'json-status';
        $('#product-status').textContent = '';
        $('#save-product-btn').textContent = 'Simpan Produk ke Akun';
    }

    $('#new-product-btn').addEventListener('click', () => {
        state.selectedProductId = null;
        state.editingProduct = false;
        state.promptDirty = false;
        clearProductForm();
        resetContentForm();
        renderProductList();
        syncSelectedProductUI();
    });

    function renderProductDetailViewer(product) {
        const viewer = $('#product-detail-viewer');
        viewer.innerHTML = '';

        const providerEl = $('#product-view-provider');
        providerEl.className = `provider-tag ${product.ai_provider === 'chatgpt' ? 'chatgpt' : 'claude'}`;
        providerEl.textContent = product.ai_provider === 'chatgpt' ? 'ChatGPT' : 'Claude';

        $('#product-view-format').textContent = product.detail_format === 'json' ? 'JSON' : 'Deskriptif';
        $('#product-view-updated').textContent = formatDateId(product.updated_at || product.created_at);

        if (product.detail_format === 'json' && product.parsed_detail && typeof product.parsed_detail === 'object') {
            const tabs = document.createElement('div');
            tabs.className = 'json-viewer-tabs';

            const tabStruct = document.createElement('button');
            tabStruct.type = 'button';
            tabStruct.className = 'viewer-tab active';
            tabStruct.textContent = 'Terstruktur';

            const tabRaw = document.createElement('button');
            tabRaw.type = 'button';
            tabRaw.className = 'viewer-tab';
            tabRaw.textContent = 'Raw JSON';

            tabs.appendChild(tabStruct);
            tabs.appendChild(tabRaw);
            viewer.appendChild(tabs);

            const structView = document.createElement('div');
            structView.className = 'json-tree';
            const entries = Array.isArray(product.parsed_detail)
                ? product.parsed_detail.map((v, i) => [`Item #${i + 1}`, v])
                : Object.entries(product.parsed_detail);

            entries.forEach(([k, v]) => {
                const row = document.createElement('div');
                row.className = 'tree-row';
                const keyEl = document.createElement('span');
                keyEl.className = 'tree-key';
                keyEl.textContent = `${k}:`;
                row.appendChild(keyEl);
                row.appendChild(buildTreeElement(v));
                structView.appendChild(row);
            });

            const rawView = document.createElement('pre');
            rawView.className = 'json-pre hidden';
            rawView.textContent = product.detail_content || '';

            tabStruct.addEventListener('click', () => {
                tabStruct.classList.add('active');
                tabRaw.classList.remove('active');
                structView.classList.remove('hidden');
                rawView.classList.add('hidden');
            });

            tabRaw.addEventListener('click', () => {
                tabRaw.classList.add('active');
                tabStruct.classList.remove('active');
                rawView.classList.remove('hidden');
                structView.classList.add('hidden');
            });

            viewer.appendChild(structView);
            viewer.appendChild(rawView);
        } else {
            const textBox = document.createElement('div');
            textBox.className = 'text-detail-box';
            textBox.textContent = product.detail_content || '';
            viewer.appendChild(textBox);
        }
    }

    function syncSelectedProductUI() {
        const product = getSelectedProduct();
        const hasProduct = Boolean(product);
        const showCreateOrEditForm = !hasProduct || state.editingProduct;

        if (!$('#interview-prompt-preview').value.trim()) {
            resetInterviewPrompt();
        }

        $('#product-view-wrap').classList.toggle('hidden', !hasProduct || state.editingProduct);
        $('#product-interview-wrap').classList.toggle('hidden', hasProduct);
        $('#product-form').classList.toggle('hidden', !showCreateOrEditForm);
        $('#edit-product-btn').classList.toggle('hidden', !hasProduct || state.editingProduct);
        $('#cancel-edit-product-btn').classList.toggle('hidden', !hasProduct || !state.editingProduct);
        $('#delete-product-btn').classList.toggle('hidden', !hasProduct);

        if (product) {
            if (state.editingProduct) {
                $('#product-form-heading').textContent = `Edit Produk: ${product.name}`;
                $('#product-id').value = String(product.id);
                $('#product-name').value = product.name || '';
                const pRadio = document.querySelector(`input[name="product_ai_provider"][value="${product.ai_provider || 'claude'}"]`);
                if (pRadio) pRadio.checked = true;
                $('#product-detail-input').value = product.detail_content || '';
                $('#save-product-btn').textContent = 'Simpan Perubahan Produk';
                updateProductDetailLiveStatus();
            } else {
                $('#product-form-heading').textContent = `Detail Produk: ${product.name}`;
                renderProductDetailViewer(product);
            }
        } else {
            $('#product-form-heading').textContent = 'Buat Produk Baru via Wawancara AI';
            clearProductForm();
        }

        $('#no-product-notice').classList.toggle('hidden', hasProduct);
        $('#prompt-builder-body').classList.toggle('hidden', !hasProduct);
        $('#no-product-json-notice').classList.toggle('hidden', hasProduct);
        $('#content-form').classList.toggle('hidden', !hasProduct);
        $('#product-contents-panel').classList.toggle('hidden', !hasProduct);

        if (hasProduct) {
            const productContents = state.contents.filter((c) => c.product_id === product.id);
            if (!state.selectedContentId || !productContents.some((c) => c.id === state.selectedContentId)) {
                const withSlides = productContents.find((c) => Array.isArray(c.slides) && c.slides.length > 0);
                state.selectedContentId = withSlides ? withSlides.id : (productContents[0]?.id ?? null);
            }
            if (!state.promptDirty) {
                $('#prompt-preview').value = buildPrompt(product);
            }
            renderProductContents(product.id);
            renderCarouselStudio();
        } else {
            state.selectedContentId = null;
            $('#carousel-studio-panel').classList.add('hidden');
        }
    }

    $('#edit-product-btn').addEventListener('click', () => {
        state.editingProduct = true;
        syncSelectedProductUI();
        $('#product-detail-input').focus();
    });

    $('#cancel-edit-product-btn').addEventListener('click', () => {
        state.editingProduct = false;
        syncSelectedProductUI();
    });

    function updateProductDetailLiveStatus() {
        const raw = $('#product-detail-input').value;
        const statusEl = $('#product-detail-live-status');
        const trimmed = raw.trim();
        if (!trimmed) {
            statusEl.textContent = '';
            statusEl.className = 'json-status';
            return;
        }
        const check = tryExtractJsonLocal(trimmed);
        if (check.ok) {
            statusEl.textContent = 'Terdeteksi format JSON valid (siap dirapikan & disimpan).';
            statusEl.className = 'json-status valid';
        } else {
            statusEl.textContent = 'Terdeteksi format teks deskriptif (akan disimpan apa adanya).';
            statusEl.className = 'json-status';
        }
    }

    $('#product-detail-input').addEventListener('input', updateProductDetailLiveStatus);

    $('#format-product-detail-btn').addEventListener('click', async () => {
        const raw = $('#product-detail-input').value;
        if (!raw.trim()) {
            showToast('Tempel hasil dari kotak kode AI terlebih dahulu.');
            return;
        }
        try {
            const res = await apiRequest('format_product_detail', {
                method: 'POST',
                body: { detail_content: raw },
            });
            $('#product-detail-input').value = res.detail_content;
            if (!$('#product-name').value.trim() && res.detected_name) {
                $('#product-name').value = res.detected_name;
            }
            updateProductDetailLiveStatus();
            showToast(
                res.format === 'json'
                    ? 'JSON detail produk berhasil diekstrak dan dirapikan.'
                    : 'Teks deskriptif dari kotak kode berhasil diekstrak.'
            );
        } catch (err) {
            showToast(err.message);
        }
    });

    $('#reset-interview-prompt-btn').addEventListener('click', () => {
        resetInterviewPrompt();
        showToast('Prompt wawancara dikembalikan ke bawaan.');
    });

    $('#copy-interview-prompt-btn').addEventListener('click', async () => {
        const text = $('#interview-prompt-preview').value.trim();
        if (!text) return;
        const ok = await copyToClipboard(text);
        showToast(ok ? 'Prompt wawancara disalin.' : 'Gagal menyalin otomatis.');
    });

    async function launchProductInterview(provider) {
        const prompt = ($('#interview-prompt-preview').value || DEFAULT_INTERVIEW_PROMPT).trim();
        const radio = document.querySelector(`input[name="product_ai_provider"][value="${provider}"]`);
        if (radio) radio.checked = true;

        await copyToClipboard(prompt);

        const encoded = encodeURIComponent(prompt);
        const url = provider === 'claude'
            ? `https://claude.ai/new?q=${encoded}`
            : `https://chatgpt.com/?q=${encoded}`;

        window.open(url, '_blank', 'noopener,noreferrer');
        showToast(
            provider === 'claude'
                ? 'Membuka Claude untuk wawancara produk (prompt juga disalin ke clipboard).'
                : 'Membuka ChatGPT untuk wawancara produk (prompt juga disalin ke clipboard).'
        );
    }

    $('#interview-claude-btn').addEventListener('click', () => launchProductInterview('claude'));
    $('#interview-chatgpt-btn').addEventListener('click', () => launchProductInterview('chatgpt'));

    $('#product-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const statusEl = $('#product-status');
        statusEl.textContent = '';
        statusEl.className = 'status-inline';

        const providerRadio = document.querySelector('input[name="product_ai_provider"]:checked');
        const payload = {
            id: $('#product-id').value ? Number($('#product-id').value) : null,
            name: $('#product-name').value.trim(),
            ai_provider: providerRadio ? providerRadio.value : 'claude',
            detail_content: $('#product-detail-input').value,
        };

        try {
            const res = await apiRequest('save_product', { method: 'POST', body: payload });
            state.selectedProductId = res.product.id;
            state.editingProduct = false;
            state.promptDirty = false;
            await loadWorkspace();
            showToast('Detail produk berhasil disimpan ke akun.');
        } catch (err) {
            statusEl.textContent = err.message;
            statusEl.className = 'status-inline err';
        }
    });

    $('#delete-product-btn').addEventListener('click', async () => {
        const product = getSelectedProduct();
        if (!product) return;
        const ok = window.confirm(`Hapus produk "${product.name}" beserta seluruh arsip JSON miliknya?`);
        if (!ok) return;

        try {
            await apiRequest('delete_product', { method: 'POST', body: { id: product.id } });
            state.selectedProductId = null;
            state.editingProduct = false;
            clearProductForm();
            await loadWorkspace();
            showToast('Produk dihapus.');
        } catch (err) {
            showToast(err.message);
        }
    });

    /* ---------------- Prompt Builder (Claude / ChatGPT) ---------------- */

    function buildPrompt(product) {
        const goal = $('#prompt-goal').value;
        const mode = $('#prompt-mode').value;
        const extra = $('#prompt-extra').value.trim();

        const goalMap = {
            carousel_plan: 'rencana konten carousel media sosial (isi slide 1 sampai selesai beserta teks caption)',
            interview_strategy: 'strategi dan ide konten pemasaran yang paling efektif',
            short_video: 'naskah (script) video pendek untuk Reels, TikTok, dan YouTube Shorts',
            landing_copy: 'copywriting penawaran dan struktur halaman penjualan',
            custom: 'konten pemasaran sesuai instruksi tambahan di bawah',
        };

        const lines = [
            `Saya ingin berdiskusi untuk membuat ${goalMap[goal] || goalMap.carousel_plan} untuk produk "${product.name}".`,
            '',
            'DETAIL PRODUK:',
            product.detail_content || `(Nama Produk: ${product.name})`,
        ];

        if (extra) {
            lines.push('');
            lines.push(`FOKUS TAMBAHAN: ${extra}`);
        }

        lines.push('');

        if (goal === 'carousel_plan') {
            if (mode === 'ask_first') {
                lines.push('INSTRUKSI DISKUSI:');
                lines.push('1. Mari berdiskusi dulu sebelum membuat hasil akhir. Ajukan 2 sampai 4 pertanyaan singkat untuk menentukan sudut pandang, jumlah slide carousel, dan target CTA.');
                lines.push('2. Setelah diskusi selesai, tuliskan hasil akhirnya dalam SATU blok kode JSON murni (```json ... ```) dengan struktur:');
                lines.push('   {');
                lines.push('     "judul": "Judul Konten Carousel",');
                lines.push('     "caption": "Teks caption lengkap siap posting + CTA + hashtag",');
                lines.push('     "carousel": [');
                lines.push('       { "slide": 1, "judul_slide": "...", "poin_bahasan": "...", "catatan_visual": "..." },');
                lines.push('       { "slide": 2, "judul_slide": "...", "poin_bahasan": "...", "catatan_visual": "..." }');
                lines.push('     ]');
                lines.push('   }');
            } else {
                lines.push('INSTRUKSI OUTPUT:');
                lines.push('Hasilkan rencana konten carousel lengkap dalam SATU blok kode JSON murni (```json ... ```) dengan key "judul", "caption", dan array "carousel" (berisi objek per slide: "slide", "judul_slide", "poin_bahasan", "catatan_visual").');
            }
        } else if (mode === 'ask_first') {
            lines.push('INSTRUKSI DISKUSI:');
            lines.push('1. Mari berdiskusi dulu sebelum membuat hasil akhir. Ajukan 3 sampai 5 pertanyaan singkat untuk menggali detail tambahan yang Anda butuhkan.');
            lines.push('2. Setelah saya menjawab pertanyaan tersebut, berikan hasil akhirnya dalam format JSON murni yang valid di dalam blok kode ```json ... ``` agar bisa langsung saya simpan ke sistem.');
        } else {
            lines.push('INSTRUKSI OUTPUT:');
            lines.push('Hasilkan konten terstruktur berdasarkan detail produk di atas dalam format JSON murni yang valid di dalam blok kode ```json ... ```.');
        }

        return lines.join('\n');
    }

    ['#prompt-goal', '#prompt-mode', '#prompt-extra'].forEach((sel) => {
        $(sel).addEventListener('change', () => {
            const p = getSelectedProduct();
            if (p && !state.promptDirty) {
                $('#prompt-preview').value = buildPrompt(p);
            }
        });
        if (sel === '#prompt-extra') {
            $(sel).addEventListener('input', () => {
                const p = getSelectedProduct();
                if (p && !state.promptDirty) {
                    $('#prompt-preview').value = buildPrompt(p);
                }
            });
        }
    });

    $('#prompt-preview').addEventListener('input', () => {
        state.promptDirty = true;
    });

    $('#reset-prompt-btn').addEventListener('click', () => {
        const p = getSelectedProduct();
        if (!p) return;
        state.promptDirty = false;
        $('#prompt-preview').value = buildPrompt(p);
        showToast('Prompt disusun ulang dari detail produk.');
    });

    $('#copy-prompt-btn').addEventListener('click', async () => {
        const text = $('#prompt-preview').value.trim();
        if (!text) return;
        const ok = await copyToClipboard(text);
        showToast(ok ? 'Prompt disalin ke clipboard.' : 'Gagal menyalin otomatis. Silakan salin manual.');
    });

    async function launchAI(provider) {
        const prompt = $('#prompt-preview').value.trim();
        if (!prompt) {
            showToast('Prompt masih kosong.');
            return;
        }

        // Set provider radio automatically on Step 3 so saving the reply takes 1 click fewer.
        const radio = document.querySelector(`input[name="ai_provider"][value="${provider}"]`);
        if (radio) radio.checked = true;

        await copyToClipboard(prompt);

        const encoded = encodeURIComponent(prompt);
        const targetUrl = provider === 'claude'
            ? `https://claude.ai/new?q=${encoded}`
            : `https://chatgpt.com/?q=${encoded}`;

        window.open(targetUrl, '_blank', 'noopener,noreferrer');
        showToast(
            provider === 'claude'
                ? 'Membuka Claude (prompt juga sudah disalin ke clipboard).'
                : 'Membuka ChatGPT (prompt juga sudah disalin ke clipboard).'
        );
    }

    $('#open-claude-btn').addEventListener('click', () => launchAI('claude'));
    $('#open-chatgpt-btn').addEventListener('click', () => launchAI('chatgpt'));

    /* ---------------- Save & Render JSON Content ---------------- */

    function tryExtractJsonLocal(raw) {
        let text = raw.trim();
        if (!text) return { empty: true };

        const fullFence = text.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
        if (fullFence) {
            text = fullFence[1].trim();
        } else {
            const innerFence = text.match(/```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```/i);
            if (innerFence) {
                try {
                    JSON.parse(innerFence[1].trim());
                    text = innerFence[1].trim();
                } catch (_) {
                    // keep original
                }
            }
        }

        try {
            const parsed = JSON.parse(text);
            if (typeof parsed !== 'object' || parsed === null) {
                return { ok: false, error: 'JSON harus berupa objek ({...}) atau array ([...]).' };
            }
            return { ok: true, formatted: JSON.stringify(parsed, null, 2), parsed };
        } catch (err) {
            return { ok: false, error: `Format JSON belum valid: ${err.message}` };
        }
    }

    function updateLiveJsonStatus() {
        const raw = $('#content-json').value;
        const statusEl = $('#json-live-status');
        const check = tryExtractJsonLocal(raw);

        if (check.empty) {
            statusEl.textContent = '';
            statusEl.className = 'json-status';
            return;
        }
        if (check.ok) {
            const countInfo = Array.isArray(check.parsed)
                ? `${check.parsed.length} item array`
                : `${Object.keys(check.parsed).length} key utama`;
            statusEl.textContent = `JSON valid (${countInfo}).`;
            statusEl.className = 'json-status valid';
        } else {
            statusEl.textContent = check.error;
            statusEl.className = 'json-status invalid';
        }
    }

    $('#content-json').addEventListener('input', updateLiveJsonStatus);

    $('#format-json-btn').addEventListener('click', async () => {
        const raw = $('#content-json').value;
        if (!raw.trim()) {
            showToast('Tempel JSON terlebih dahulu.');
            return;
        }
        try {
            const res = await apiRequest('format_json', {
                method: 'POST',
                body: { json_data: raw },
            });
            $('#content-json').value = res.json_data;
            updateLiveJsonStatus();
            showToast('JSON berhasil diekstrak dan dirapikan.');
        } catch (err) {
            updateLiveJsonStatus();
            showToast(err.message);
        }
    });

    $('#sample-json-btn').addEventListener('click', () => {
        const product = getSelectedProduct();
        const prodName = product ? product.name : 'Produk Contoh';
        const sample = {
            judul: `3 Alasan Memilih ${prodName}`,
            caption: `Masih ragu memilih ${prodName}? Geser slide di atas untuk lihat detail keunggulannya. Hubungi kami sekarang untuk penawaran hari ini! #${prodName.replace(/[^a-zA-Z0-9]/g, '')}`,
            carousel: [
                {
                    slide: 1,
                    judul_slide: `Kenapa Harus ${prodName}?`,
                    poin_bahasan: 'Hook pembuka yang langsung menyentuh masalah utama audiens.',
                    catatan_visual: 'Headline besar di tengah, kontras tinggi, badge nomor slide 1/3.',
                },
                {
                    slide: 2,
                    judul_slide: 'Keunggulan Utama yang Terasa Langsung',
                    poin_bahasan: 'Jabarkan 2-3 poin pembeda utama secara ringkas dan mudah dibaca.',
                    catatan_visual: 'Daftar poin rapi dengan aksen garis kiri dan latar terang.',
                },
                {
                    slide: 3,
                    judul_slide: 'Saatnya Coba Sekarang',
                    poin_bahasan: 'Tutup dengan ajakan bertindak (CTA) yang jelas dan penawaran aktif.',
                    catatan_visual: 'Tombol CTA menonjol di bagian bawah dan kontak ringkas.',
                },
            ],
        };
        $('#content-json').value = JSON.stringify(sample, null, 2);
        if (!$('#content-title').value.trim()) {
            $('#content-title').value = sample.judul;
        }
        updateLiveJsonStatus();
    });

    function resetContentForm() {
        $('#content-id').value = '';
        $('#content-title').value = '';
        $('#content-json').value = '';
        $('#content-save-status').textContent = '';
        $('#json-live-status').textContent = '';
        $('#json-live-status').className = 'json-status';
        $('#content-form-heading').textContent = 'Simpan Hasil Konten (JSON)';
        $('#save-content-btn').textContent = 'Simpan Hasil JSON';
        $('#cancel-edit-content-btn').classList.add('hidden');
    }

    $('#cancel-edit-content-btn').addEventListener('click', resetContentForm);

    $('#content-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const product = getSelectedProduct();
        if (!product) return;

        const statusEl = $('#content-save-status');
        statusEl.textContent = '';
        statusEl.className = 'status-inline';

        const providerRadio = document.querySelector('input[name="ai_provider"]:checked');
        const payload = {
            id: $('#content-id').value ? Number($('#content-id').value) : null,
            product_id: product.id,
            title: $('#content-title').value.trim(),
            ai_provider: providerRadio ? providerRadio.value : 'claude',
            prompt_used: $('#prompt-preview').value.trim(),
            json_data: $('#content-json').value,
        };

        try {
            const res = await apiRequest('save_content', { method: 'POST', body: payload });
            state.selectedContentId = res.content.id;
            resetContentForm();
            await loadWorkspace();
            showToast('Rencana konten JSON tersimpan.');
            if (res.content.slides && res.content.slides.length > 0) {
                $('#carousel-studio-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        } catch (err) {
            statusEl.textContent = err.message;
            statusEl.className = 'status-inline err';
        }
    });

    function buildTreeElement(value) {
        if (value === null || typeof value !== 'object') {
            const span = document.createElement('span');
            span.className = 'tree-val';
            span.textContent = value === null ? 'null' : String(value);
            return span;
        }

        const container = document.createElement('div');
        container.className = 'tree-nested';

        const entries = Array.isArray(value)
            ? value.map((v, idx) => [`#${idx + 1}`, v])
            : Object.entries(value);

        if (entries.length === 0) {
            const empty = document.createElement('span');
            empty.className = 'tree-val';
            empty.textContent = Array.isArray(value) ? '[]' : '{}';
            container.appendChild(empty);
            return container;
        }

        entries.forEach(([k, v]) => {
            const row = document.createElement('div');
            row.className = 'tree-row';

            const keyEl = document.createElement('span');
            keyEl.className = 'tree-key';
            keyEl.textContent = `${k}:`;
            row.appendChild(keyEl);

            if (v !== null && typeof v === 'object') {
                row.appendChild(buildTreeElement(v));
            } else {
                const valEl = document.createElement('span');
                valEl.className = 'tree-val';
                valEl.textContent = v === null ? 'null' : String(v);
                row.appendChild(valEl);
            }
            container.appendChild(row);
        });

        return container;
    }

    function createContentCard(item, showProductName = false) {
        const card = document.createElement('article');
        card.className = 'content-card';

        const head = document.createElement('div');
        head.className = 'content-card-head';

        const info = document.createElement('div');
        const title = document.createElement('h3');
        title.className = 'content-card-title';
        title.textContent = item.title;

        const meta = document.createElement('div');
        meta.className = 'content-card-meta';

        const tag = document.createElement('span');
        tag.className = `provider-tag ${item.ai_provider}`;
        tag.textContent = item.ai_provider === 'chatgpt' ? 'ChatGPT' : 'Claude';
        meta.appendChild(tag);

        if (showProductName && item.product_name) {
            const prodSpan = document.createElement('span');
            prodSpan.textContent = `Produk: ${item.product_name}`;
            meta.appendChild(prodSpan);
        }

        const timeSpan = document.createElement('span');
        timeSpan.textContent = formatDateId(item.updated_at || item.created_at);
        meta.appendChild(timeSpan);

        info.appendChild(title);
        info.appendChild(meta);

        const actions = document.createElement('div');
        actions.className = 'content-card-actions';

        const slideCount = Array.isArray(item.slides) ? item.slides.length : 0;
        if (slideCount > 0) {
            const studioBtn = document.createElement('button');
            studioBtn.type = 'button';
            studioBtn.className = 'btn btn-primary btn-sm';
            studioBtn.textContent = `Olah Desain Carousel (${slideCount} Slide)`;
            studioBtn.addEventListener('click', () => {
                state.selectedProductId = item.product_id;
                state.selectedContentId = item.id;
                switchTab('studio');
                renderProductList();
                syncSelectedProductUI();
                $('#carousel-studio-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
            actions.appendChild(studioBtn);
        }

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'btn btn-ghost btn-sm';
        copyBtn.textContent = 'Salin JSON';
        copyBtn.addEventListener('click', async () => {
            const ok = await copyToClipboard(item.json_data);
            showToast(ok ? 'JSON disalin.' : 'Gagal menyalin.');
        });

        const dlLink = document.createElement('a');
        dlLink.className = 'btn btn-ghost btn-sm';
        dlLink.href = `api.php?action=download_json&id=${encodeURIComponent(item.id)}`;
        dlLink.textContent = 'Unduh .json';

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-ghost btn-sm';
        editBtn.textContent = 'Edit';
        editBtn.addEventListener('click', () => {
            state.selectedProductId = item.product_id;
            switchTab('studio');
            renderProductList();
            syncSelectedProductUI();

            $('#content-id').value = String(item.id);
            $('#content-title').value = item.title;
            const radio = document.querySelector(`input[name="ai_provider"][value="${item.ai_provider}"]`);
            if (radio) radio.checked = true;
            $('#content-json').value = item.json_data;
            $('#content-form-heading').textContent = `Edit Konten: ${item.title}`;
            $('#save-content-btn').textContent = 'Perbarui Hasil JSON';
            $('#cancel-edit-content-btn').classList.remove('hidden');
            updateLiveJsonStatus();
            $('#save-json-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-danger-outline btn-sm';
        delBtn.textContent = 'Hapus';
        delBtn.addEventListener('click', async () => {
            if (!window.confirm(`Hapus konten JSON "${item.title}"?`)) return;
            try {
                await apiRequest('delete_content', { method: 'POST', body: { id: item.id } });
                await loadWorkspace();
                showToast('Konten JSON dihapus.');
            } catch (err) {
                showToast(err.message);
            }
        });

        actions.appendChild(copyBtn);
        actions.appendChild(dlLink);
        actions.appendChild(editBtn);
        actions.appendChild(delBtn);

        head.appendChild(info);
        head.appendChild(actions);
        card.appendChild(head);

        // Toggle Structured vs Raw JSON
        const viewerTabs = document.createElement('div');
        viewerTabs.className = 'json-viewer-tabs';

        const tabStruct = document.createElement('button');
        tabStruct.type = 'button';
        tabStruct.className = 'viewer-tab active';
        tabStruct.textContent = 'Terstruktur';

        const tabRaw = document.createElement('button');
        tabRaw.type = 'button';
        tabRaw.className = 'viewer-tab';
        tabRaw.textContent = 'Raw JSON';

        viewerTabs.appendChild(tabStruct);
        viewerTabs.appendChild(tabRaw);
        card.appendChild(viewerTabs);

        const structView = document.createElement('div');
        structView.className = 'json-tree';
        if (item.parsed_json && typeof item.parsed_json === 'object') {
            const rootEntries = Array.isArray(item.parsed_json)
                ? item.parsed_json.map((v, i) => [`Item #${i + 1}`, v])
                : Object.entries(item.parsed_json);

            rootEntries.forEach(([k, v]) => {
                const row = document.createElement('div');
                row.className = 'tree-row';
                const keyEl = document.createElement('span');
                keyEl.className = 'tree-key';
                keyEl.textContent = `${k}:`;
                row.appendChild(keyEl);
                row.appendChild(buildTreeElement(v));
                structView.appendChild(row);
            });
        } else {
            structView.textContent = item.json_data;
        }

        const rawView = document.createElement('pre');
        rawView.className = 'json-pre hidden';
        rawView.textContent = item.json_data;

        tabStruct.addEventListener('click', () => {
            tabStruct.classList.add('active');
            tabRaw.classList.remove('active');
            structView.classList.remove('hidden');
            rawView.classList.add('hidden');
        });

        tabRaw.addEventListener('click', () => {
            tabRaw.classList.add('active');
            tabStruct.classList.remove('active');
            rawView.classList.remove('hidden');
            structView.classList.add('hidden');
        });

        card.appendChild(structView);
        card.appendChild(rawView);

        return card;
    }

    function renderProductContents(productId) {
        const listEl = $('#product-contents-list');
        listEl.innerHTML = '';

        const items = state.contents.filter((c) => c.product_id === productId);
        if (items.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-inline';
            empty.textContent = 'Belum ada hasil JSON yang disimpan untuk produk ini.';
            listEl.appendChild(empty);
            return;
        }

        items.forEach((item) => listEl.appendChild(createContentCard(item, false)));
    }

    /* ---------------- Carousel Studio & HTML Canvas -> PNG ---------------- */

    const pendingCanvasCaptures = new Map();

    window.addEventListener('message', (event) => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object' || msg.type !== 'kk-canvas-capture') return;
        const entry = pendingCanvasCaptures.get(msg.token);
        if (!entry) return;
        pendingCanvasCaptures.delete(msg.token);
        clearTimeout(entry.timer);
        if (entry.iframe && entry.iframe.parentNode) {
            entry.iframe.remove();
        }
        if (msg.ok && msg.dataUrl) {
            entry.resolve(msg.dataUrl);
        } else {
            entry.reject(new Error(msg.error || 'Canvas HTML gagal dirender menjadi PNG.'));
        }
    });

    function buildCaptureHtml(userHtml, token) {
        const safeToken = JSON.stringify(token);
        const captureScript = `<script>
(function(){
  var TOKEN = ${safeToken};
  var sent = false;
  function send(payload){
    if (sent) return;
    sent = true;
    payload.type = 'kk-canvas-capture';
    payload.token = TOKEN;
    window.parent.postMessage(payload, '*');
  }
  window.addEventListener('error', function(ev){
    send({ ok: false, error: 'Error JS di HTML canvas: ' + (ev.message || 'Unknown error') });
  });
  function capture(){
    var canvases = Array.prototype.slice.call(document.querySelectorAll('canvas'));
    var best = null;
    var bestArea = 0;
    for (var i = 0; i < canvases.length; i++) {
      var c = canvases[i];
      var area = (c.width || 0) * (c.height || 0);
      if (area > bestArea) {
        bestArea = area;
        best = c;
      }
    }
    if (!best || bestArea === 0) {
      send({ ok: false, error: 'Elemen <canvas> dengan ukuran > 0 tidak ditemukan di HTML.' });
      return;
    }
    try {
      var dataUrl = best.toDataURL('image/png');
      send({ ok: true, dataUrl: dataUrl, width: best.width, height: best.height });
    } catch (err) {
      send({ ok: false, error: 'Gagal mengekspor canvas (pastikan tidak memakai gambar eksternal tanpa CORS): ' + err.message });
    }
  }
  function schedule(){
    var fontsReady = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
    fontsReady.then(function(){
      requestAnimationFrame(function(){
        requestAnimationFrame(function(){
          setTimeout(capture, 120);
        });
      });
    });
  }
  if (document.readyState === 'complete') {
    schedule();
  } else {
    window.addEventListener('load', schedule);
  }
})();
${'</' + 'script>'}`;

        if (/<\/body>/i.test(userHtml)) {
            return userHtml.replace(/<\/body>/i, `${captureScript}\n</body>`);
        }
        return `${userHtml}\n${captureScript}`;
    }

    function renderHtmlCanvasToPng(htmlCode) {
        const cacheKey = htmlCode;
        if (state.canvasPngCache.has(cacheKey)) {
            return Promise.resolve(state.canvasPngCache.get(cacheKey));
        }

        return new Promise((resolve, reject) => {
            const token = `kk_${Date.now()}_${Math.random().toString(36).slice(2)}`;
            const iframe = document.createElement('iframe');
            iframe.setAttribute('sandbox', 'allow-scripts');
            iframe.style.position = 'fixed';
            iframe.style.left = '-99999px';
            iframe.style.top = '-99999px';
            iframe.style.width = '1200px';
            iframe.style.height = '1500px';
            iframe.style.visibility = 'hidden';

            const timer = setTimeout(() => {
                if (pendingCanvasCaptures.has(token)) {
                    pendingCanvasCaptures.delete(token);
                    iframe.remove();
                    reject(new Error('Waktu render HTML canvas habis (timeout).'));
                }
            }, 6000);

            pendingCanvasCaptures.set(token, {
                iframe,
                timer,
                resolve: (dataUrl) => {
                    state.canvasPngCache.set(cacheKey, dataUrl);
                    resolve(dataUrl);
                },
                reject,
            });

            iframe.srcdoc = buildCaptureHtml(htmlCode, token);
            document.body.appendChild(iframe);
        });
    }

    function dataUrlToBlob(dataUrl) {
        const parts = dataUrl.split(',');
        const mimeMatch = parts[0].match(/:(.*?);/);
        const mime = mimeMatch ? mimeMatch[1] : 'image/png';
        const bin = atob(parts[1]);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) {
            arr[i] = bin.charCodeAt(i);
        }
        return new Blob([arr], { type: mime });
    }

    function triggerBlobDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    function slugifyFilename(text, fallback = 'konten') {
        const slug = String(text || '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        return slug || fallback;
    }

    function getSelectedContent() {
        return state.contents.find((c) => c.id === state.selectedContentId) || null;
    }

    function buildSlideDesignPrompt(product, content, slide, totalSlides) {
        const lines = [
            `Buatkan desain visual untuk Slide ${slide.slide_index} dari ${totalSlides} pada konten carousel berjudul "${content.title}" untuk produk "${product ? product.name : ''}".`,
            '',
            'DETAIL PRODUK:',
            product ? product.detail_content : '',
            '',
            `DETAIL BAHASAN SLIDE ${slide.slide_index} (${slide.slide_title}):`,
            slide.slide_summary || JSON.stringify(slide.slide_data || {}, null, 2),
            '',
            'SPESIFIKASI TEKNIS DESAIN CANVAS HTML:',
            '1. Buat SATU file HTML lengkap mandiri (<!DOCTYPE html>...</html>) di dalam blok kode ```html ... ```.',
            '2. Gunakan elemen HTML5 <canvas width="1080" height="1350"></canvas> dan gambar seluruh teks, tipografi, latar belakang, shape, badge nomor slide (' + slide.slide_index + '/' + totalSlides + '), dan aksen visual menggunakan Canvas 2D JavaScript (ctx) agar langsung bisa diekspor ke PNG.',
            '3. Gunakan font sistem yang aman dan tajam (misalnya "Segoe UI", system-ui, sans-serif), fungsi word-wrap otomatis agar teks tidak pernah terpotong keluar kanvas, padding minimal 80px, dan kontras warna yang kuat.',
            '4. JANGAN memakai gambar eksternal dari URL luar (agar canvas tidak terkena CORS taint saat diexport ke PNG). Gunakan bentuk geometris/ilustrasi Canvas 2D bila perlu.',
            '5. Pastikan saat halaman dibuka langsung tergambar sempurna di <canvas> tanpa perlu klik tombol apa pun.',
        ];
        return lines.join('\n');
    }

    function renderCarouselStudio() {
        const panel = $('#carousel-studio-panel');
        const content = getSelectedContent();
        const product = getSelectedProduct();

        if (!content || !Array.isArray(content.slides) || content.slides.length === 0) {
            panel.classList.add('hidden');
            return;
        }

        panel.classList.remove('hidden');
        const readyCount = content.slides.filter((s) => s.has_html).length;
        const total = content.slides.length;

        $('#carousel-studio-title').textContent = `Studio Carousel: ${content.title}`;
        $('#carousel-progress-badge').textContent = `${readyCount} / ${total} slide siap`;
        $('#studio-caption-input').value = content.caption || '';
        $('#download-progress-status').textContent = '';

        const listEl = $('#carousel-slides-list');
        listEl.innerHTML = '';

        content.slides.forEach((slide) => {
            const card = document.createElement('article');
            card.className = 'slide-card';

            const head = document.createElement('div');
            head.className = 'slide-card-head';

            const titleWrap = document.createElement('div');
            const titleEl = document.createElement('h3');
            titleEl.className = 'slide-card-title';
            titleEl.textContent = `Carousel ${slide.slide_index}: ${slide.slide_title}`;
            titleWrap.appendChild(titleEl);

            const statusPill = document.createElement('span');
            statusPill.className = `slide-status-pill${slide.has_html ? ' ready' : ''}`;
            statusPill.textContent = slide.has_html ? 'Desain HTML Tersimpan' : 'Belum Ada Desain';

            head.appendChild(titleWrap);
            head.appendChild(statusPill);
            card.appendChild(head);

            if (slide.slide_summary) {
                const brief = document.createElement('pre');
                brief.className = 'slide-brief';
                brief.style.whiteSpace = 'pre-wrap';
                brief.style.fontFamily = 'inherit';
                brief.style.margin = '0 0 12px';
                brief.textContent = slide.slide_summary;
                card.appendChild(brief);
            }

            const slidePrompt = buildSlideDesignPrompt(product, content, slide, total);

            const aiBar = document.createElement('div');
            aiBar.className = 'slide-ai-bar';

            const claudeBtn = document.createElement('button');
            claudeBtn.type = 'button';
            claudeBtn.className = 'btn btn-claude btn-sm';
            claudeBtn.textContent = `Olah Desain Slide ${slide.slide_index} di Claude`;

            const chatgptBtn = document.createElement('button');
            chatgptBtn.type = 'button';
            chatgptBtn.className = 'btn btn-chatgpt btn-sm';
            chatgptBtn.textContent = `Olah Desain Slide ${slide.slide_index} di ChatGPT`;

            const copySlidePromptBtn = document.createElement('button');
            copySlidePromptBtn.type = 'button';
            copySlidePromptBtn.className = 'btn btn-ghost btn-sm';
            copySlidePromptBtn.textContent = 'Salin Prompt Desain';
            copySlidePromptBtn.addEventListener('click', async () => {
                const ok = await copyToClipboard(slidePrompt);
                showToast(ok ? `Prompt desain Slide ${slide.slide_index} disalin.` : 'Gagal menyalin.');
            });

            aiBar.appendChild(claudeBtn);
            aiBar.appendChild(chatgptBtn);
            aiBar.appendChild(copySlidePromptBtn);
            card.appendChild(aiBar);

            const workspace = document.createElement('div');
            workspace.className = 'slide-workspace';

            const codeCol = document.createElement('div');
            codeCol.className = 'slide-code-col';

            const label = document.createElement('label');
            const textareaId = `slide-html-${content.id}-${slide.slide_index}`;
            label.setAttribute('for', textareaId);
            label.textContent = `Tempel Kode Canvas HTML (Slide ${slide.slide_index})`;
            label.style.fontSize = '0.84rem';
            label.style.fontWeight = '600';

            const textarea = document.createElement('textarea');
            textarea.id = textareaId;
            textarea.rows = 8;
            textarea.className = 'mono-input';
            textarea.placeholder = 'Tempel kode HTML <canvas> dari Claude atau ChatGPT di sini (boleh termasuk ```html ... ```)...';
            textarea.value = slide.html_code || '';

            const codeActions = document.createElement('div');
            codeActions.className = 'slide-code-actions';

            const providerRow = document.createElement('div');
            providerRow.className = 'provider-switch';
            providerRow.style.width = '180px';
            const radioName = `slide_provider_${content.id}_${slide.slide_index}`;

            ['claude', 'chatgpt'].forEach((prov) => {
                const opt = document.createElement('label');
                opt.className = 'provider-option';
                opt.style.padding = '5px 8px';
                opt.style.fontSize = '0.8rem';
                const radio = document.createElement('input');
                radio.type = 'radio';
                radio.name = radioName;
                radio.value = prov;
                radio.checked = (slide.ai_provider || 'claude') === prov;
                const span = document.createElement('span');
                span.textContent = prov === 'claude' ? 'Claude' : 'ChatGPT';
                opt.appendChild(radio);
                opt.appendChild(span);
                providerRow.appendChild(opt);
            });

            const btnGroup = document.createElement('div');
            btnGroup.style.display = 'flex';
            btnGroup.style.gap = '8px';
            btnGroup.style.flexWrap = 'wrap';

            const previewBtn = document.createElement('button');
            previewBtn.type = 'button';
            previewBtn.className = 'btn btn-ghost btn-sm';
            previewBtn.textContent = 'Pratinjau';

            const saveHtmlBtn = document.createElement('button');
            saveHtmlBtn.type = 'button';
            saveHtmlBtn.className = 'btn btn-primary btn-sm';
            saveHtmlBtn.textContent = 'Simpan HTML';

            btnGroup.appendChild(previewBtn);
            btnGroup.appendChild(saveHtmlBtn);
            codeActions.appendChild(providerRow);
            codeActions.appendChild(btnGroup);

            codeCol.appendChild(label);
            codeCol.appendChild(textarea);
            codeCol.appendChild(codeActions);

            const previewCol = document.createElement('div');
            previewCol.className = 'slide-preview-col';

            const previewBox = document.createElement('div');
            previewBox.className = 'canvas-preview-box';

            const dlSingleBtn = document.createElement('button');
            dlSingleBtn.type = 'button';
            dlSingleBtn.className = 'btn btn-ghost btn-sm';
            dlSingleBtn.textContent = `Unduh PNG Slide ${slide.slide_index}`;
            dlSingleBtn.disabled = !slide.has_html;

            async function refreshSlidePreview(rawHtml) {
                const trimmed = (rawHtml || '').trim();
                if (!trimmed) {
                    previewBox.innerHTML = '';
                    const empty = document.createElement('div');
                    empty.className = 'canvas-preview-empty';
                    empty.textContent = 'Belum ada kode HTML canvas untuk dirender.';
                    previewBox.appendChild(empty);
                    dlSingleBtn.disabled = true;
                    return;
                }
                previewBox.innerHTML = '';
                const loading = document.createElement('div');
                loading.className = 'canvas-preview-empty';
                loading.textContent = 'Merender canvas HTML...';
                previewBox.appendChild(loading);
                try {
                    const dataUrl = await renderHtmlCanvasToPng(trimmed);
                    previewBox.innerHTML = '';
                    const img = document.createElement('img');
                    img.className = 'canvas-preview-img';
                    img.src = dataUrl;
                    img.alt = `Pratinjau Carousel ${slide.slide_index}`;
                    previewBox.appendChild(img);
                    dlSingleBtn.disabled = false;
                } catch (err) {
                    previewBox.innerHTML = '';
                    const errEl = document.createElement('div');
                    errEl.className = 'canvas-preview-empty';
                    errEl.style.color = 'var(--danger)';
                    errEl.textContent = err.message;
                    previewBox.appendChild(errEl);
                    dlSingleBtn.disabled = true;
                }
            }

            const launchSlideAI = async (provider) => {
                const targetRadio = card.querySelector(`input[name="${radioName}"][value="${provider}"]`);
                if (targetRadio) targetRadio.checked = true;
                await copyToClipboard(slidePrompt);
                const encoded = encodeURIComponent(slidePrompt);
                const url = provider === 'claude'
                    ? `https://claude.ai/new?q=${encoded}`
                    : `https://chatgpt.com/?q=${encoded}`;
                window.open(url, '_blank', 'noopener,noreferrer');
                showToast(`Membuka ${provider === 'claude' ? 'Claude' : 'ChatGPT'} untuk desain Slide ${slide.slide_index} (prompt disalin).`);
            };

            claudeBtn.addEventListener('click', () => launchSlideAI('claude'));
            chatgptBtn.addEventListener('click', () => launchSlideAI('chatgpt'));

            previewBtn.addEventListener('click', async () => {
                let code = textarea.value;
                if (!code.trim()) {
                    showToast('Tempel kode HTML terlebih dahulu.');
                    return;
                }
                try {
                    const fmt = await apiRequest('format_html_code', { method: 'POST', body: { html_code: code } });
                    code = fmt.html_code;
                    textarea.value = code;
                } catch (_) {
                    // let render attempt handle or report
                }
                await refreshSlidePreview(code);
            });

            saveHtmlBtn.addEventListener('click', async () => {
                const checked = card.querySelector(`input[name="${radioName}"]:checked`);
                const provider = checked ? checked.value : 'claude';
                try {
                    saveHtmlBtn.disabled = true;
                    await apiRequest('save_slide_html', {
                        method: 'POST',
                        body: {
                            aicontent_id: content.id,
                            slide_index: slide.slide_index,
                            slide_title: slide.slide_title,
                            ai_provider: provider,
                            html_code: textarea.value,
                        },
                    });
                    await loadWorkspace();
                    showToast(`Desain HTML Slide ${slide.slide_index} tersimpan.`);
                } catch (err) {
                    showToast(err.message);
                } finally {
                    saveHtmlBtn.disabled = false;
                }
            });

            dlSingleBtn.addEventListener('click', async () => {
                const code = textarea.value.trim() || slide.html_code;
                if (!code) return;
                try {
                    const dataUrl = await renderHtmlCanvasToPng(code);
                    const blob = dataUrlToBlob(dataUrl);
                    const prefix = slugifyFilename(content.title, 'carousel');
                    triggerBlobDownload(blob, `${prefix}-slide-${String(slide.slide_index).padStart(2, '0')}.png`);
                } catch (err) {
                    showToast(err.message);
                }
            });

            previewCol.appendChild(previewBox);
            previewCol.appendChild(dlSingleBtn);

            workspace.appendChild(codeCol);
            workspace.appendChild(previewCol);
            card.appendChild(workspace);
            listEl.appendChild(card);

            refreshSlidePreview(slide.html_code || '');
        });
    }

    $('#copy-caption-btn').addEventListener('click', async () => {
        const text = $('#studio-caption-input').value.trim();
        if (!text) return;
        const ok = await copyToClipboard(text);
        showToast(ok ? 'Caption disalin.' : 'Gagal menyalin.');
    });

    $('#save-caption-btn').addEventListener('click', async () => {
        const content = getSelectedContent();
        if (!content) return;
        try {
            await apiRequest('update_content_caption', {
                method: 'POST',
                body: {
                    id: content.id,
                    caption: $('#studio-caption-input').value,
                },
            });
            await loadWorkspace();
            showToast('Caption berhasil disimpan.');
        } catch (err) {
            showToast(err.message);
        }
    });

    $('#download-all-carousel-btn').addEventListener('click', async () => {
        const content = getSelectedContent();
        if (!content || !Array.isArray(content.slides) || content.slides.length === 0) return;

        const readySlides = content.slides.filter((s) => s.has_html && s.html_code);
        if (readySlides.length === 0) {
            showToast('Belum ada slide yang memiliki desain HTML tersimpan.');
            return;
        }

        if (readySlides.length < content.slides.length) {
            const proceed = window.confirm(
                `Baru ${readySlides.length} dari ${content.slides.length} slide yang punya desain HTML. Tetap unduh slide yang sudah siap beserta caption.txt?`
            );
            if (!proceed) return;
        }

        const btn = $('#download-all-carousel-btn');
        const statusEl = $('#download-progress-status');
        btn.disabled = true;
        statusEl.className = 'status-inline';

        try {
            const prefix = slugifyFilename(content.title, 'carousel');
            const renderedFiles = [];

            for (let i = 0; i < readySlides.length; i += 1) {
                const s = readySlides[i];
                statusEl.textContent = `Merender gambar slide ${s.slide_index} (${i + 1}/${readySlides.length})...`;
                const dataUrl = await renderHtmlCanvasToPng(s.html_code);
                renderedFiles.push({
                    filename: `${prefix}-slide-${String(s.slide_index).padStart(2, '0')}.png`,
                    blob: dataUrlToBlob(dataUrl),
                });
            }

            const captionText = ($('#studio-caption-input').value || content.caption || '').trim();
            const captionContent = `${content.title}\n${'='.repeat(content.title.length)}\n\n${captionText}\n`;
            renderedFiles.push({
                filename: `${prefix}-caption.txt`,
                blob: new Blob([captionContent], { type: 'text/plain;charset=utf-8' }),
            });

            for (let i = 0; i < renderedFiles.length; i += 1) {
                statusEl.textContent = `Mengunduh berkas ${i + 1}/${renderedFiles.length}: ${renderedFiles[i].filename}`;
                triggerBlobDownload(renderedFiles[i].blob, renderedFiles[i].filename);
                // Small stagger so browsers handle multiple sequential downloads cleanly.
                await new Promise((r) => setTimeout(r, 320));
            }

            statusEl.textContent = `Selesai mengunduh ${renderedFiles.length} berkas (${readySlides.length} PNG + caption.txt).`;
            statusEl.className = 'status-inline ok';
            showToast('Semua gambar carousel & caption mulai diunduh.');
        } catch (err) {
            statusEl.textContent = err.message;
            statusEl.className = 'status-inline err';
            showToast(err.message);
        } finally {
            btn.disabled = false;
        }
    });

    /* ---------------- Archive & Account ---------------- */

    function renderArchiveFilterOptions() {
        const select = $('#archive-filter-product');
        const prev = select.value;
        select.innerHTML = '<option value="">Semua Produk</option>';
        state.products.forEach((p) => {
            const opt = document.createElement('option');
            opt.value = String(p.id);
            opt.textContent = p.name;
            select.appendChild(opt);
        });
        if (prev && state.products.some((p) => String(p.id) === prev)) {
            select.value = prev;
        }
    }

    function renderArchive() {
        const listEl = $('#archive-list');
        listEl.innerHTML = '';

        const filterProduct = $('#archive-filter-product').value;
        const filterProvider = $('#archive-filter-provider').value;

        const items = state.contents.filter((c) => {
            if (filterProduct && String(c.product_id) !== filterProduct) return false;
            if (filterProvider && c.ai_provider !== filterProvider) return false;
            return true;
        });

        if (items.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-inline';
            empty.textContent = 'Belum ada arsip JSON yang sesuai filter.';
            listEl.appendChild(empty);
            return;
        }

        items.forEach((item) => listEl.appendChild(createContentCard(item, true)));
    }

    $('#archive-filter-product').addEventListener('change', renderArchive);
    $('#archive-filter-provider').addEventListener('change', renderArchive);

    function renderAccount() {
        if (!state.user) return;
        $('#account-username').textContent = state.user.username;
        $('#account-created').textContent = formatDateId(state.user.created_at);
        $('#account-product-count').textContent = String(state.products.length);
        $('#account-content-count').textContent = String(state.contents.length);
    }

    $('#password-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const statusEl = $('#pw-status');
        statusEl.textContent = '';
        statusEl.className = 'status-inline';

        try {
            await apiRequest('change_password', {
                method: 'POST',
                body: {
                    current_password: $('#pw-current').value,
                    new_password: $('#pw-new').value,
                    new_password_confirm: $('#pw-confirm').value,
                },
            });
            $('#password-form').reset();
            statusEl.textContent = 'Password berhasil diperbarui.';
            statusEl.className = 'status-inline ok';
            showToast('Password diperbarui.');
        } catch (err) {
            statusEl.textContent = err.message;
            statusEl.className = 'status-inline err';
        }
    });

    if (state.authenticated) {
        loadWorkspace().catch((err) => {
            showToast(err.message);
        });
    }
})();
