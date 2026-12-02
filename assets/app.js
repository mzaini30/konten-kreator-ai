(() => {
    const appEl = document.getElementById('app');
    if (!appEl) return;

    const state = {
        authenticated: appEl.dataset.authenticated === '1',
        csrf: appEl.dataset.csrf || '',
        authMode: 'login',
        activeTab: 'products',
        contentStage: 'plan',
        user: null,
        products: [],
        contents: [],
        selectedProductId: null,
        selectedContentId: null,
        activeSlideIndex: 1,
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
        $$('.seg-tab[data-auth-mode]').forEach((btn) => {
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

    $$('.seg-tab[data-auth-mode]').forEach((btn) => {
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
        state.selectedContentId = null;
        $('#workspace-view').classList.add('hidden');
        $('#auth-view').classList.remove('hidden');
        setAuthMode('login');
    });

    /* ---------------- Navigation Tabs ---------------- */

    function switchTab(tabName) {
        state.activeTab = tabName;
        $$('.nav-tab').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.viewTab === tabName);
        });
        $$('.tab-panel').forEach((panel) => {
            const active = panel.id === `tab-${tabName}`;
            panel.classList.toggle('active', active);
            panel.classList.toggle('hidden', !active);
        });

        $('#nav-content-focus-tab').classList.toggle('hidden', tabName !== 'content');

        if (tabName === 'archive') {
            renderArchive();
        } else if (tabName === 'account') {
            renderAccount();
        } else if (tabName === 'content') {
            renderContentFocusView();
        }
    }

    $$('.nav-tab').forEach((btn) => {
        btn.addEventListener('click', () => switchTab(btn.dataset.viewTab));
    });

    function setContentStage(stage) {
        state.contentStage = stage;
        $$('.seg-tab[data-content-stage]').forEach((btn) => {
            const active = btn.dataset.contentStage === stage;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        $('#content-stage-plan').classList.toggle('hidden', stage !== 'plan');
        $('#content-stage-design').classList.toggle('hidden', stage !== 'design');
        if (stage === 'design') {
            renderCarouselStudio();
        }
    }

    $$('.seg-tab[data-content-stage]').forEach((btn) => {
        btn.addEventListener('click', () => setContentStage(btn.dataset.contentStage));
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
        if (!state.selectedProductId && state.products.length > 0 && state.activeTab === 'products') {
            state.selectedProductId = state.products[0].id;
        }
        if (state.selectedContentId && !state.contents.some((c) => c.id === state.selectedContentId)) {
            state.selectedContentId = null;
        }

        renderProductList();
        syncSelectedProductUI();
        renderArchiveFilterOptions();
        renderArchive();
        renderAccount();
        if (state.activeTab === 'content') {
            renderContentFocusView();
        }
    }

    function getSelectedProduct() {
        return state.products.find((p) => p.id === state.selectedProductId) || null;
    }

    function getSelectedContent() {
        return state.contents.find((c) => c.id === state.selectedContentId) || null;
    }

    /* ---------------- Halaman 1: Identitas Produk ---------------- */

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

    function buildProductRefinePrompt(product) {
        return [
            `Berikut adalah data identitas produk "${product.name}" saya saat ini:`,
            '',
            product.detail_content || '',
            '',
            'Saya ingin mengolah ulang, menyempurnakan, atau memperbarui detail produk ini.',
            'Tolong ajukan 1 sampai 3 pertanyaan singkat tentang bagian mana yang ingin saya ubah atau tambahkan, lalu setelah cukup tuliskan versi terbarunya dalam SATU kotak kode (```json ... ```) berbentuk JSON terstruktur (atau bentuk deskriptif di dalam kotak kode jika lebih sesuai).',
        ].join('\n');
    }

    function resetInterviewPrompt() {
        const el = $('#interview-prompt-preview');
        if (!el) return;
        const product = getSelectedProduct();
        el.value = (product && state.editingProduct)
            ? buildProductRefinePrompt(product)
            : DEFAULT_INTERVIEW_PROMPT;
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
        clearProductForm();
        resetInterviewPrompt();
        renderProductList();
        syncSelectedProductUI();
    });

    function renderProductMeta(product) {
        const providerEl = $('#product-view-provider');
        providerEl.className = `provider-tag ${product.ai_provider === 'chatgpt' ? 'chatgpt' : 'claude'}`;
        providerEl.textContent = product.ai_provider === 'chatgpt' ? 'ChatGPT' : 'Claude';

        $('#product-view-format').textContent = product.detail_format === 'json' ? 'JSON' : 'Deskriptif';
        $('#product-view-updated').textContent = formatDateId(product.updated_at || product.created_at);
    }

    function syncSelectedProductUI() {
        const product = getSelectedProduct();
        const hasProduct = Boolean(product);
        const showCreateOrEditForm = !hasProduct || state.editingProduct;

        $('#product-view-wrap').classList.toggle('hidden', !hasProduct || state.editingProduct);
        $('#product-interview-wrap').classList.toggle('hidden', !showCreateOrEditForm);
        $('#product-form').classList.toggle('hidden', !showCreateOrEditForm);
        $('#edit-product-btn').classList.toggle('hidden', !hasProduct || state.editingProduct);
        $('#cancel-edit-product-btn').classList.toggle('hidden', !hasProduct || !state.editingProduct);
        $('#delete-product-btn').classList.toggle('hidden', !hasProduct);
        $('#product-contents-panel').classList.toggle('hidden', !hasProduct);

        if (product) {
            if (state.editingProduct) {
                $('#product-form-heading').textContent = `Edit Produk: ${product.name}`;
                $('#product-interview-lead').textContent = 'Ingin mengolah ulang detail produk ini dengan AI? Klik Claude atau ChatGPT untuk diskusi pembaruan, lalu tempel hasilnya di bawah.';
                $('#interview-claude-btn').textContent = 'Olah Lagi di Claude';
                $('#interview-chatgpt-btn').textContent = 'Olah Lagi di ChatGPT';
                $('#interview-prompt-preview').value = buildProductRefinePrompt(product);

                $('#product-id').value = String(product.id);
                $('#product-name').value = product.name || '';
                const pRadio = document.querySelector(`input[name="product_ai_provider"][value="${product.ai_provider || 'claude'}"]`);
                if (pRadio) pRadio.checked = true;
                $('#product-detail-input').value = product.detail_content || '';
                $('#save-product-btn').textContent = 'Simpan Perubahan Produk';
                updateProductDetailLiveStatus();
            } else {
                $('#product-form-heading').textContent = product.name;
                renderProductMeta(product);
            }
            renderProductContentSummaries(product.id);
        } else {
            $('#product-form-heading').textContent = 'Buat Produk Baru via Wawancara AI';
            $('#product-interview-lead').textContent = 'Pilih salah satu AI di bawah ini. AI akan mewawancarai Anda untuk menggali detail produk, lalu menuliskan hasilnya di dalam kotak kode (JSON atau deskriptif) untuk disimpan di akun ini.';
            $('#interview-claude-btn').textContent = 'Wawancara di Claude';
            $('#interview-chatgpt-btn').textContent = 'Wawancara di ChatGPT';
            $('#interview-prompt-preview').value = DEFAULT_INTERVIEW_PROMPT;
            clearProductForm();
        }
    }

    function createContentSummaryCard(item, showProductName = false) {
        const card = document.createElement('article');
        card.className = 'content-summary-card';

        const info = document.createElement('div');
        info.className = 'content-summary-info';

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

        const slides = Array.isArray(item.slides) ? item.slides : [];
        const readySlides = slides.filter((s) => s.has_html).length;
        const slideSpan = document.createElement('span');
        slideSpan.textContent = slides.length > 0
            ? `${readySlides}/${slides.length} slide siap`
            : 'JSON tersimpan';
        meta.appendChild(slideSpan);

        const timeSpan = document.createElement('span');
        timeSpan.textContent = formatDateId(item.updated_at || item.created_at);
        meta.appendChild(timeSpan);

        info.appendChild(title);
        info.appendChild(meta);

        const actions = document.createElement('div');
        actions.className = 'content-card-actions';

        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'btn btn-primary btn-sm';
        openBtn.textContent = 'Olah Konten Ini';
        openBtn.addEventListener('click', () => {
            const initialStage = slides.length > 0 ? 'design' : 'plan';
            openContentFocus(item.product_id, item.id, initialStage);
        });

        const dlJsonBtn = document.createElement('a');
        dlJsonBtn.className = 'btn btn-ghost btn-sm';
        dlJsonBtn.href = `api.php?action=download_json&id=${encodeURIComponent(item.id)}`;
        dlJsonBtn.textContent = 'Unduh .json';

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-danger-outline btn-sm';
        delBtn.textContent = 'Hapus';
        delBtn.addEventListener('click', async () => {
            if (!window.confirm(`Hapus konten "${item.title}"?`)) return;
            try {
                await apiRequest('delete_content', { method: 'POST', body: { id: item.id } });
                if (state.selectedContentId === item.id) {
                    state.selectedContentId = null;
                }
                await loadWorkspace();
                showToast('Konten dihapus.');
            } catch (err) {
                showToast(err.message);
            }
        });

        actions.appendChild(openBtn);
        actions.appendChild(dlJsonBtn);
        actions.appendChild(delBtn);

        card.appendChild(info);
        card.appendChild(actions);
        return card;
    }

    function renderProductContentSummaries(productId) {
        const listEl = $('#product-contents-list');
        listEl.innerHTML = '';

        const items = state.contents.filter((c) => c.product_id === productId);
        if (items.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-inline';
            empty.textContent = 'Belum ada konten untuk produk ini. Klik "+ Buat Konten Baru" untuk mulai mengolah konten.';
            listEl.appendChild(empty);
            return;
        }

        items.forEach((item) => listEl.appendChild(createContentSummaryCard(item, false)));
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
                    ? 'JSON identitas produk berhasil diekstrak dan dirapikan.'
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
            await loadWorkspace();
            showToast('Identitas produk tersimpan.');
        } catch (err) {
            statusEl.textContent = err.message;
            statusEl.className = 'status-inline err';
        }
    });

    $('#delete-product-btn').addEventListener('click', async () => {
        const product = getSelectedProduct();
        if (!product) return;
        const ok = window.confirm(`Hapus produk "${product.name}" beserta seluruh kontennya?`);
        if (!ok) return;

        try {
            await apiRequest('delete_product', { method: 'POST', body: { id: product.id } });
            state.selectedProductId = null;
            state.selectedContentId = null;
            state.editingProduct = false;
            clearProductForm();
            await loadWorkspace();
            showToast('Produk dihapus.');
        } catch (err) {
            showToast(err.message);
        }
    });

    /* ---------------- Halaman 2: Fokus Mengolah Satu Konten ---------------- */

    function openContentFocus(productId, contentId = null, stage = 'plan') {
        state.selectedProductId = productId;
        state.selectedContentId = contentId;
        state.activeSlideIndex = 1;
        state.promptDirty = false;
        switchTab('content');
        setContentStage(stage);
    }

    $('#create-content-btn').addEventListener('click', () => {
        const product = getSelectedProduct();
        if (!product) return;
        openContentFocus(product.id, null, 'plan');
    });

    $('#back-to-product-btn').addEventListener('click', () => {
        switchTab('products');
        renderProductList();
        syncSelectedProductUI();
    });

    function renderContentFocusView() {
        const product = getSelectedProduct();
        const content = getSelectedContent();

        if (!product) {
            switchTab('products');
            return;
        }

        $('#focus-product-label').textContent = `Produk: ${product.name}`;

        if (content) {
            $('#focus-content-heading').textContent = content.title;
            $('#content-id').value = String(content.id);
            $('#content-title').value = content.title;
            const radio = document.querySelector(`input[name="ai_provider"][value="${content.ai_provider}"]`);
            if (radio) radio.checked = true;
            $('#content-json').value = content.json_data;
            $('#content-form-heading').textContent = 'Perbarui Rencana Konten (JSON)';
            $('#save-content-btn').textContent = 'Perbarui & Lihat Desain Slide';
            updateLiveJsonStatus();
        } else {
            $('#focus-content-heading').textContent = 'Buat Konten Baru';
            resetContentForm();
        }

        if (!state.promptDirty) {
            $('#prompt-preview').value = buildPrompt(product);
        }

        if (state.contentStage === 'design') {
            renderCarouselStudio();
        }
    }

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
            'IDENTITAS PRODUK:',
            product.detail_content || `(Nama Produk: ${product.name})`,
        ];

        if (extra) {
            lines.push('');
            lines.push(`FOKUS TAMBAHAN: ${extra}`);
        }

        lines.push('');

        if (goal === 'carousel_plan') {
            lines.push('ATURAN COPYWRITING CAROUSEL (WAJIB DIPATUHI):');
            lines.push('- Slide 1 (Cover Hook): DILARANG pakai judul normatif seperti "3 Tanda..." atau "Tips Memilih...". Gunakan hook yang langsung menampar pain point, rasa rugi, atau kontras tajam (maksimal 6–8 kata, contoh pola: "Capek Balas Chat Tanya Harga Berulang Kali?" atau "Masih Kirim Foto Produk Satu-Satu di Chat?"), ditambah "subjudul" singkat (1 kalimat yang menjembatani rasa penasaran ke Slide 2).');
            lines.push('- Slide Isi (Slide 2 s/d sebelum terakhir): Judul slide maks 6 kata, poin bahasan padat & scannable (maks 25 kata total agar huruf besar dan mudah dibaca di HP).');
            lines.push('- Slide Terakhir (Penutup): Fokus 1 ajakan CTA yang jelas sesuai CTA produk.');
            lines.push('- "catatan_visual": Deskripsikan tata letak kartu/tipografi bersih (JANGAN minta ikon/ilustrasi mengambang yang menumpuk teks).');
            lines.push('- DILARANG memakai emoji di dalam "judul_slide", "subjudul", atau "poin_bahasan" (emoji hanya boleh di field "caption" bila diperlukan).');
            lines.push('');
            if (mode === 'ask_first') {
                lines.push('INSTRUKSI DISKUSI:');
                lines.push('1. Mari berdiskusi dulu sebelum membuat hasil akhir. Ajukan 3 sampai 5 pertanyaan singkat untuk menyepakati: (a) pain point utama & sudut pandang hook Slide 1, (b) jumlah slide carousel, (c) target CTA, serta (d) PALET WARNA & GAYA VISUAL yang akan dipakai seragam di semua slide.');
                lines.push('2. Setelah diskusi selesai dan warna disepakati, tuliskan hasil akhirnya dalam SATU blok kode JSON murni (```json ... ```) dengan struktur:');
                lines.push('   {');
                lines.push('     "judul": "Judul Konten Carousel",');
                lines.push('     "caption": "Teks caption lengkap siap posting + CTA + hashtag",');
                lines.push('     "desain": {');
                lines.push('       "tema": "Nama Tema Visual yang Disepakati",');
                lines.push('       "latar": "#HEX_LATAR",');
                lines.push('       "kartu": "#HEX_KARTU",');
                lines.push('       "teks_utama": "#HEX_TEKS_UTAMA",');
                lines.push('       "teks_sekunder": "#HEX_TEKS_SEKUNDER",');
                lines.push('       "aksen": "#HEX_AKSEN",');
                lines.push('       "catatan_gaya": "Aturan gaya visual konsisten untuk semua slide"');
                lines.push('     },');
                lines.push('     "carousel": [');
                lines.push('       { "slide": 1, "judul_slide": "...", "subjudul": "...", "poin_bahasan": "...", "catatan_visual": "..." },');
                lines.push('       { "slide": 2, "judul_slide": "...", "subjudul": "...", "poin_bahasan": "...", "catatan_visual": "..." }');
                lines.push('     ]');
                lines.push('   }');
            } else {
                lines.push('INSTRUKSI OUTPUT:');
                lines.push('Hasilkan rencana konten carousel lengkap dalam SATU blok kode JSON murni (```json ... ```) dengan key "judul", "caption", "desain" (berisi "tema", "latar", "kartu", "teks_utama", "teks_sekunder", "aksen", "catatan_gaya" dengan kode hex konsisten), dan array "carousel" (berisi objek per slide: "slide", "judul_slide", "subjudul", "poin_bahasan", "catatan_visual").');
            }
        } else if (mode === 'ask_first') {
            lines.push('INSTRUKSI DISKUSI:');
            lines.push('1. Mari berdiskusi dulu sebelum membuat hasil akhir. Ajukan 3 sampai 5 pertanyaan singkat untuk menggali detail tambahan yang Anda butuhkan.');
            lines.push('2. Setelah saya menjawab pertanyaan tersebut, berikan hasil akhirnya dalam format JSON murni yang valid di dalam blok kode ```json ... ``` agar bisa langsung saya simpan ke sistem.');
        } else {
            lines.push('INSTRUKSI OUTPUT:');
            lines.push('Hasilkan konten terstruktur berdasarkan identitas produk di atas dalam format JSON murni yang valid di dalam blok kode ```json ... ```.');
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
        showToast('Prompt disusun ulang dari identitas produk.');
    });

    $('#copy-prompt-btn').addEventListener('click', async () => {
        const text = $('#prompt-preview').value.trim();
        if (!text) return;
        const ok = await copyToClipboard(text);
        showToast(ok ? 'Prompt disalin ke clipboard.' : 'Gagal menyalin otomatis.');
    });

    async function launchAI(provider) {
        const prompt = $('#prompt-preview').value.trim();
        if (!prompt) {
            showToast('Prompt masih kosong.');
            return;
        }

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
                ? 'Membuka Claude (prompt juga disalin ke clipboard).'
                : 'Membuka ChatGPT (prompt juga disalin ke clipboard).'
        );
    }

    $('#open-claude-btn').addEventListener('click', () => launchAI('claude'));
    $('#open-chatgpt-btn').addEventListener('click', () => launchAI('chatgpt'));

    /* ---------------- Save & Validate JSON Plan ---------------- */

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
            judul: `Masih Jualan ${prodName} Lewat Chat Satu-Satu?`,
            caption: `Masih ragu memilih ${prodName}? Geser slide di atas untuk lihat detail keunggulannya. Hubungi kami sekarang untuk penawaran hari ini! #${prodName.replace(/[^a-zA-Z0-9]/g, '')}`,
            desain: {
                tema: 'Editorial Gelap Kontras Tinggi',
                latar: '#0F172A',
                kartu: '#1E293B',
                teks_utama: '#F8FAFC',
                teks_sekunder: '#CBD5E1',
                aksen: '#FACC15',
                catatan_gaya: 'Sudut kartu 20px, padding 88px, garis aksen tipis, tanpa emoji.',
            },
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
        $('#content-form-heading').textContent = 'Simpan Rencana Konten (JSON)';
        $('#save-content-btn').textContent = 'Simpan & Lanjut ke Desain Slide';
    }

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
            state.activeSlideIndex = 1;
            await loadWorkspace();
            showToast('Rencana konten JSON tersimpan.');
            if (res.content.slides && res.content.slides.length > 0) {
                setContentStage('design');
            }
        } catch (err) {
            statusEl.textContent = err.message;
            statusEl.className = 'status-inline err';
        }
    });

    /* ---------------- Timeout-Proof Sandboxed Canvas JS -> PNG ---------------- */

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
            entry.reject(new Error(msg.error || 'Canvas gagal dirender menjadi PNG.'));
        }
    });

    function unwrapCanvasCodeClient(raw) {
        let text = String(raw || '').trim();
        const fullFence = text.match(/^```[a-zA-Z0-9_-]*\s*\r?\n([\s\S]*?)\r?\n```$/);
        if (fullFence) {
            text = fullFence[1].trim();
        } else {
            const inner = text.match(/```(?:javascript|js|html|htm)?\s*\r?\n([\s\S]*?)\r?\n```/i);
            if (inner && inner[1].trim()) {
                text = inner[1].trim();
            }
        }
        const isHtml = /^\s*<(?:!doctype|html|head|body|canvas|div|svg|script)\b/i.test(text);
        return { code: text, isHtml };
    }

    function buildCanvasRunnerHtml(rawCode, token) {
        const parsed = unwrapCanvasCodeClient(rawCode);
        const safeToken = JSON.stringify(token);

        const preamble = `<script>
(function(){
  var TOKEN = ${safeToken};
  var sent = false;
  window.__kkSend = function(payload){
    if (sent) return;
    sent = true;
    payload.type = 'kk-canvas-capture';
    payload.token = TOKEN;
    window.parent.postMessage(payload, '*');
  };
  window.addEventListener('error', function(ev){
    window.__kkSend({ ok: false, error: 'Error JavaScript: ' + (ev.message || 'Syntax/Runtime error') });
  });
  window.addEventListener('unhandledrejection', function(ev){
    var reason = ev && ev.reason ? (ev.reason.message || String(ev.reason)) : 'Promise rejected';
    window.__kkSend({ ok: false, error: 'Error async JavaScript: ' + reason });
  });
  window.__kkCaptureNow = function(){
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
      window.__kkSend({ ok: false, error: 'Elemen <canvas> dengan ukuran > 0 tidak ditemukan.' });
      return;
    }
    try {
      var dataUrl = best.toDataURL('image/png');
      window.__kkSend({ ok: true, dataUrl: dataUrl, width: best.width, height: best.height });
    } catch (err) {
      window.__kkSend({ ok: false, error: 'Gagal mengekspor canvas: ' + err.message });
    }
  };
})();
${'</' + 'script>'}`;

        if (parsed.isHtml) {
            const captureTail = `<script>
(function(){
  function run(){ setTimeout(window.__kkCaptureNow, 60); }
  if (document.readyState === 'complete') { run(); } else { window.addEventListener('load', run); }
})();
${'</' + 'script>'}`;

            let doc = parsed.code;
            if (/<head[^>]*>/i.test(doc)) {
                doc = doc.replace(/<head[^>]*>/i, (m) => `${m}\n${preamble}`);
            } else {
                doc = `${preamble}\n${doc}`;
            }
            if (/<\/body>/i.test(doc)) {
                doc = doc.replace(/<\/body>/i, `${captureTail}\n</body>`);
            } else {
                doc = `${doc}\n${captureTail}`;
            }
            return doc;
        }

        // Pure JavaScript Canvas runner (no requestAnimationFrame, no font deadlock!)
        const safeCodeJson = JSON.stringify(parsed.code);
        return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8">${preamble}</head>
<body style="margin:0;padding:0;background:#fff;">
<canvas id="canvas" width="1080" height="1350"></canvas>
<script>
(function(){
  var mainCanvas = document.getElementById('canvas');
  var origGetById = document.getElementById.bind(document);
  document.getElementById = function(id){
    var found = origGetById(id);
    if (found) return found;
    return mainCanvas;
  };
  window.canvas = mainCanvas;
  window.c = mainCanvas;
  window.ctx = mainCanvas.getContext('2d');

  var scriptEl = document.createElement('script');
  scriptEl.textContent = ${safeCodeJson};
  document.body.appendChild(scriptEl);

  setTimeout(function(){
    window.__kkCaptureNow();
  }, 50);
})();
${'</' + 'script>'}
</body>
</html>`;
    }

    function renderCanvasCodeToPng(rawCode) {
        const normalized = unwrapCanvasCodeClient(rawCode).code;
        if (state.canvasPngCache.has(normalized)) {
            return Promise.resolve(state.canvasPngCache.get(normalized));
        }

        return new Promise((resolve, reject) => {
            const token = `kk_${Date.now()}_${Math.random().toString(36).slice(2)}`;
            const iframe = document.createElement('iframe');
            iframe.setAttribute('sandbox', 'allow-scripts');
            // Keep inside viewport with tiny opacity so Chromium/Edge never throttles script timers.
            iframe.style.position = 'fixed';
            iframe.style.left = '0';
            iframe.style.top = '0';
            iframe.style.width = '2px';
            iframe.style.height = '2px';
            iframe.style.opacity = '0.001';
            iframe.style.pointerEvents = 'none';
            iframe.style.border = '0';

            const timer = setTimeout(() => {
                if (pendingCanvasCaptures.has(token)) {
                    pendingCanvasCaptures.delete(token);
                    iframe.remove();
                    reject(new Error('Render canvas melewati batas waktu. Pastikan kode JavaScript tidak memiliki loop tak terbatas.'));
                }
            }, 4000);

            pendingCanvasCaptures.set(token, {
                iframe,
                timer,
                resolve: (dataUrl) => {
                    state.canvasPngCache.set(normalized, dataUrl);
                    resolve(dataUrl);
                },
                reject,
            });

            iframe.srcdoc = buildCanvasRunnerHtml(rawCode, token);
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

    const DESIGN_PRESETS = {
        editorial_dark: {
            tema: 'Editorial Gelap Kontras Tinggi',
            latar: '#0F172A',
            kartu: '#1E293B',
            teks_utama: '#F8FAFC',
            teks_sekunder: '#CBD5E1',
            aksen: '#FACC15',
            catatan_gaya: 'Sudut kartu 20px, padding 88px, aksen garis tipis, tanpa emoji.',
        },
        editorial_light: {
            tema: 'Minimalis Terang',
            latar: '#F7F5F0',
            kartu: '#FFFFFF',
            teks_utama: '#18181B',
            teks_sekunder: '#52525B',
            aksen: '#C2410C',
            catatan_gaya: 'Gaya kertas bersih, border kartu 1.5px #E2DDD3, padding 88px, tanpa emoji.',
        },
        bold_brand: {
            tema: 'Modern Bold',
            latar: '#172554',
            kartu: '#FFFFFF',
            teks_utama: '#F8FAFC',
            teks_sekunder: '#CBD5E1',
            aksen: '#FBBF24',
            catatan_gaya: 'Background biru malam dalam dengan kartu putih bersih (teks di dalam kartu #0F172A), padding 88px.',
        },
    };

    function getActiveDesignBrief(content) {
        const fromJson = (content && content.design && typeof content.design === 'object') ? content.design : {};
        const fallback = DESIGN_PRESETS.editorial_dark;
        return {
            tema: fromJson.tema || fromJson.gaya || fallback.tema,
            latar: fromJson.latar || fromJson.background || fromJson.bg || fallback.latar,
            kartu: fromJson.kartu || fromJson.card || fallback.kartu,
            teks_utama: fromJson.teks_utama || fromJson.text_primary || fromJson.teks || fallback.teks_utama,
            teks_sekunder: fromJson.teks_sekunder || fromJson.text_secondary || fallback.teks_sekunder,
            aksen: fromJson.aksen || fromJson.accent || fallback.aksen,
            catatan_gaya: fromJson.catatan_gaya || fromJson.gaya_visual || fallback.catatan_gaya,
        };
    }

    function readDesignBriefFromInputs() {
        return {
            tema: ($('#design-tema')?.value || '').trim(),
            latar: ($('#design-latar')?.value || '').trim(),
            kartu: ($('#design-kartu')?.value || '').trim(),
            teks_utama: ($('#design-teks-utama')?.value || '').trim(),
            teks_sekunder: ($('#design-teks-sekunder')?.value || '').trim(),
            aksen: ($('#design-aksen')?.value || '').trim(),
            catatan_gaya: ($('#design-catatan')?.value || '').trim(),
        };
    }

    function renderDesignSummarySwatches(brief) {
        const host = $('#design-brief-summary-swatches');
        if (!host) return;
        host.innerHTML = '';

        [brief.latar, brief.kartu, brief.teks_utama, brief.aksen].forEach((hex) => {
            if (!hex) return;
            const dot = document.createElement('span');
            dot.className = 'design-swatch-dot';
            dot.style.backgroundColor = hex;
            dot.title = hex;
            host.appendChild(dot);
        });

        const label = document.createElement('span');
        label.textContent = `${brief.tema || 'Palet Kustom'} (${brief.latar} / ${brief.aksen})`;
        host.appendChild(label);
    }

    function populateDesignBriefUI(content) {
        const brief = getActiveDesignBrief(content);
        $('#design-tema').value = brief.tema;
        $('#design-latar').value = brief.latar;
        $('#design-kartu').value = brief.kartu;
        $('#design-teks-utama').value = brief.teks_utama;
        $('#design-teks-sekunder').value = brief.teks_sekunder;
        $('#design-aksen').value = brief.aksen;
        $('#design-catatan').value = brief.catatan_gaya;
        $('#carousel-style-select').value = '';
        renderDesignSummarySwatches(brief);
    }

    function buildSlideDesignPrompt(product, content, slide, totalSlides) {
        const slides = Array.isArray(content.slides) ? content.slides : [];
        const slideRole = slide.slide_index === 1
            ? 'COVER / HOOK UTAMA (harus langsung menghentikan scroll dengan tipografi besar & sub-hook jelas)'
            : (slide.slide_index === totalSlides
                ? 'SLIDE PENUTUP & CTA (fokus ajakan bertindak yang jelas dan meyakinkan)'
                : 'SLIDE ISI / EDUKASI (fokus 1 ide utama dengan keterbacaan tinggi)');

        const outline = slides.map((s) => `- Slide ${s.slide_index}: ${s.slide_title}`).join('\n');
        const refSlide = slides.find((s) => s.slide_index === 1 && s.slide_index !== slide.slide_index && s.has_html && s.html_code)
            || slides.find((s) => s.slide_index !== slide.slide_index && s.has_html && s.html_code);

        const inputBrief = readDesignBriefFromInputs();
        const savedBrief = getActiveDesignBrief(content);
        const brief = {
            tema: inputBrief.tema || savedBrief.tema,
            latar: inputBrief.latar || savedBrief.latar,
            kartu: inputBrief.kartu || savedBrief.kartu,
            teks_utama: inputBrief.teks_utama || savedBrief.teks_utama,
            teks_sekunder: inputBrief.teks_sekunder || savedBrief.teks_sekunder,
            aksen: inputBrief.aksen || savedBrief.aksen,
            catatan_gaya: inputBrief.catatan_gaya || savedBrief.catatan_gaya,
        };

        const lines = [
            `Buatkan kode desain visual untuk Carousel Slide ${slide.slide_index} dari ${totalSlides} (${slideRole}) pada konten "${content.title}" untuk produk "${product ? product.name : ''}".`,
            '',
            'IDENTITAS PRODUK:',
            product ? product.detail_content : '',
            '',
            'ALUR KESELURUHAN SLIDE (untuk konsistensi seri):',
            outline,
            '',
            `DETAIL BAHASAN SLIDE ${slide.slide_index} (${slide.slide_title}):`,
            slide.slide_summary || JSON.stringify(slide.slide_data || {}, null, 2),
            '',
            'DESAIN & WARNA YANG DISEPAKATI (WAJIB SAMA PERSIS DI SEMUA SLIDE — DILARANG GANTI WARNA):',
            `- Tema: ${brief.tema}`,
            `- Warna Latar Utama (Background): ${brief.latar}`,
            `- Warna Kartu / Panel: ${brief.kartu}`,
            `- Warna Teks Utama: ${brief.teks_utama}`,
            `- Warna Teks Sekunder: ${brief.teks_sekunder}`,
            `- Warna Aksen / Badge / Tombol: ${brief.aksen}`,
            `- Catatan Gaya Konsisten: ${brief.catatan_gaya}`,
        ];

        if (refSlide) {
            const snippet = refSlide.html_code.slice(0, 2200);
            lines.push('');
            lines.push(`REFERENSI KONSISTENSI SERI (dari Slide ${refSlide.slide_index} yang sudah jadi — ikuti header, footer, padding, dan paletnya):`);
            lines.push('```javascript');
            lines.push(snippet);
            lines.push('```');
        }

        lines.push('');
        lines.push('ATURAN TEKNIS & ANTI-TABRAKAN CANVAS JAVASCRIPT (WAJIB DIPATUHI):');
        lines.push('1. Berikan HANYA kode JavaScript murni di dalam SATU blok kode ```javascript ... ```. DILARANG menulis tag HTML (<!DOCTYPE>, <html>, <head>, <body>, <style>, atau <script>).');
        lines.push('2. Elemen <canvas id="canvas" width="1080" height="1350"></canvas> serta variabel `canvas` dan `ctx = canvas.getContext(\'2d\')` sudah tersedia otomatis.');
        lines.push('3. WAJIB ALUR VERTIKAL DINAMIS (`cursorY`):');
        lines.push('   - Gunakan `PAD = 88`, `MAX_W = 1080 - PAD * 2` (`904px`).');
        lines.push(`   - Zona Header (y: 88..165): Badge nomor slide (${slide.slide_index}/${totalSlides}) di kiri + label singkat/brand di kanan.`);
        lines.push('   - Zona Konten Utama (mulai `let cursorY = 235;`, batas bawah wajib <= `1085`): Setiap elemen teks/kartu HARUS menggambar di `cursorY` lalu memajukan `cursorY += tinggiBlok + jarak` berdasarkan jumlah baris `wrapLines(...)`. DILARANG keras menaruh elemen dengan angka `y` statis terpisah yang berisiko menabrak judul/kartu!');
        lines.push('   - Auto-fit ukuran font: Jika judul/isi melampaui batas `1085`, perkecil font secara bertahap dalam loop sampai seluruh konten muat lega sebelum zona footer.');
        lines.push('   - Zona Footer (y: 1140..1262): Garis pemisah tipis di `y=1140`, teks ajakan geser / indikator halaman di kiri, dan panah vektor bersih di pojok kanan bawah (untuk slide terakhir ganti jadi badge CTA).');
        lines.push('4. DILARANG KERAS: Mengubah kode warna hex yang disepakati, emoji Unicode (🤔, 👉, 🔥, ✅) di `ctx.fillText`, grid titik-titik acak, lingkaran pojok tanpa fungsi, garis underline panjang penuh yang menabrak huruf turun (g/j/p/y), atau ilustrasi yang tumpang tindih dengan teks.');
        lines.push('5. Gunakan font sistem `"Segoe UI", system-ui, -apple-system, sans-serif` dan JANGAN memuat gambar eksternal URL agar ekspor PNG 100% berhasil.');

        return lines.join('\n');
    }

    function renderCarouselStudio() {
        const content = getSelectedContent();
        const product = getSelectedProduct();
        const hasSlides = Boolean(content && Array.isArray(content.slides) && content.slides.length > 0);

        $('#no-slides-notice').classList.toggle('hidden', hasSlides);
        $('#carousel-studio-body').classList.toggle('hidden', !hasSlides);

        if (!hasSlides) {
            $('#carousel-studio-title').textContent = 'Studio Desain Carousel';
            $('#carousel-progress-badge').textContent = '0 / 0 slide siap';
            return;
        }

        const slides = content.slides;
        const readyCount = slides.filter((s) => s.has_html).length;
        const total = slides.length;

        if (!slides.some((s) => s.slide_index === state.activeSlideIndex)) {
            state.activeSlideIndex = slides[0].slide_index;
        }

        $('#carousel-studio-title').textContent = content.title;
        $('#carousel-progress-badge').textContent = `${readyCount} / ${total} slide siap`;
        $('#studio-caption-input').value = content.caption || '';
        $('#download-progress-status').textContent = '';
        populateDesignBriefUI(content);

        // Render Slide Selector Bar (Focus ONE slide at a time)
        const selectorBar = $('#slide-selector-bar');
        selectorBar.innerHTML = '';

        slides.forEach((s) => {
            const pill = document.createElement('button');
            pill.type = 'button';
            pill.className = `slide-pill${s.slide_index === state.activeSlideIndex ? ' active' : ''}`;
            pill.setAttribute('role', 'tab');
            pill.setAttribute('aria-selected', s.slide_index === state.activeSlideIndex ? 'true' : 'false');

            const dot = document.createElement('span');
            dot.className = `slide-pill-dot${s.has_html ? ' ready' : ''}`;

            const lbl = document.createElement('span');
            lbl.textContent = `Carousel ${s.slide_index}`;

            pill.appendChild(dot);
            pill.appendChild(lbl);
            pill.addEventListener('click', () => {
                state.activeSlideIndex = s.slide_index;
                renderCarouselStudio();
            });
            selectorBar.appendChild(pill);
        });

        const slide = slides.find((s) => s.slide_index === state.activeSlideIndex) || slides[0];
        const workspaceHost = $('#active-slide-workspace');
        workspaceHost.innerHTML = '';

        const card = document.createElement('article');
        card.className = 'slide-card';

        const head = document.createElement('div');
        head.className = 'slide-card-head';

        const titleEl = document.createElement('h3');
        titleEl.className = 'slide-card-title';
        titleEl.textContent = `Carousel ${slide.slide_index} dari ${total}: ${slide.slide_title}`;

        const statusPill = document.createElement('span');
        statusPill.className = `slide-status-pill${slide.has_html ? ' ready' : ''}`;
        statusPill.textContent = slide.has_html ? 'Desain JS Tersimpan' : 'Belum Ada Desain';

        head.appendChild(titleEl);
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

        const getSlidePrompt = () => buildSlideDesignPrompt(product, content, slide, total);

        const aiBar = document.createElement('div');
        aiBar.className = 'slide-ai-bar';

        const claudeBtn = document.createElement('button');
        claudeBtn.type = 'button';
        claudeBtn.className = 'btn btn-claude btn-sm';
        claudeBtn.textContent = `Buat Kode JS di Claude (Slide ${slide.slide_index})`;

        const chatgptBtn = document.createElement('button');
        chatgptBtn.type = 'button';
        chatgptBtn.className = 'btn btn-chatgpt btn-sm';
        chatgptBtn.textContent = `Buat Kode JS di ChatGPT (Slide ${slide.slide_index})`;

        const copySlidePromptBtn = document.createElement('button');
        copySlidePromptBtn.type = 'button';
        copySlidePromptBtn.className = 'btn btn-ghost btn-sm';
        copySlidePromptBtn.textContent = 'Salin Prompt Desain';
        copySlidePromptBtn.addEventListener('click', async () => {
            const ok = await copyToClipboard(getSlidePrompt());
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

        const labelRow = document.createElement('div');
        labelRow.className = 'label-row';

        const label = document.createElement('label');
        const textareaId = `slide-code-${content.id}-${slide.slide_index}`;
        label.setAttribute('for', textareaId);
        label.textContent = `Kode JavaScript Canvas (Slide ${slide.slide_index})`;
        label.style.fontSize = '0.84rem';
        label.style.fontWeight = '600';

        const extractBtn = document.createElement('button');
        extractBtn.type = 'button';
        extractBtn.className = 'btn-link';
        extractBtn.textContent = 'Bersihkan Blok Kode';

        labelRow.appendChild(label);
        labelRow.appendChild(extractBtn);

        const textarea = document.createElement('textarea');
        textarea.id = textareaId;
        textarea.rows = 12;
        textarea.className = 'mono-input';
        textarea.placeholder = 'Tempel kode JavaScript canvas dari Claude atau ChatGPT di sini (boleh termasuk ```javascript ... ```).';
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

        const saveCodeBtn = document.createElement('button');
        saveCodeBtn.type = 'button';
        saveCodeBtn.className = 'btn btn-primary btn-sm';
        saveCodeBtn.textContent = 'Simpan & Render';

        btnGroup.appendChild(previewBtn);
        btnGroup.appendChild(saveCodeBtn);
        codeActions.appendChild(providerRow);
        codeActions.appendChild(btnGroup);

        codeCol.appendChild(labelRow);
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

        async function refreshSlidePreview(rawCode) {
            const trimmed = (rawCode || '').trim();
            if (!trimmed) {
                previewBox.innerHTML = '';
                const empty = document.createElement('div');
                empty.className = 'canvas-preview-empty';
                empty.textContent = 'Belum ada kode JavaScript canvas untuk dirender.';
                previewBox.appendChild(empty);
                dlSingleBtn.disabled = true;
                return;
            }
            previewBox.innerHTML = '';
            const loading = document.createElement('div');
            loading.className = 'canvas-preview-empty';
            loading.textContent = 'Merender canvas...';
            previewBox.appendChild(loading);
            try {
                const dataUrl = await renderCanvasCodeToPng(trimmed);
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
            const slidePrompt = getSlidePrompt();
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

        extractBtn.addEventListener('click', () => {
            if (!textarea.value.trim()) return;
            textarea.value = unwrapCanvasCodeClient(textarea.value).code;
            showToast('Blok kode dibersihkan.');
        });

        previewBtn.addEventListener('click', async () => {
            const raw = textarea.value;
            if (!raw.trim()) {
                showToast('Tempel kode JavaScript canvas terlebih dahulu.');
                return;
            }
            textarea.value = unwrapCanvasCodeClient(raw).code;
            await refreshSlidePreview(textarea.value);
        });

        saveCodeBtn.addEventListener('click', async () => {
            const checked = card.querySelector(`input[name="${radioName}"]:checked`);
            const provider = checked ? checked.value : 'claude';
            const cleaned = unwrapCanvasCodeClient(textarea.value).code;
            textarea.value = cleaned;

            try {
                saveCodeBtn.disabled = true;
                await apiRequest('save_slide_html', {
                    method: 'POST',
                    body: {
                        aicontent_id: content.id,
                        slide_index: slide.slide_index,
                        slide_title: slide.slide_title,
                        ai_provider: provider,
                        html_code: cleaned,
                    },
                });
                await loadWorkspace();
                showToast(`Desain Slide ${slide.slide_index} tersimpan.`);
            } catch (err) {
                showToast(err.message);
            } finally {
                saveCodeBtn.disabled = false;
            }
        });

        dlSingleBtn.addEventListener('click', async () => {
            const code = textarea.value.trim() || slide.html_code;
            if (!code) return;
            try {
                const dataUrl = await renderCanvasCodeToPng(code);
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

        // Slide Prev / Next Navigation
        const currentPos = slides.findIndex((s) => s.slide_index === slide.slide_index);
        const navFooter = document.createElement('div');
        navFooter.className = 'slide-nav-footer';

        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'btn btn-ghost btn-sm';
        prevBtn.textContent = '← Slide Sebelumnya';
        prevBtn.disabled = currentPos <= 0;
        prevBtn.addEventListener('click', () => {
            if (currentPos > 0) {
                state.activeSlideIndex = slides[currentPos - 1].slide_index;
                renderCarouselStudio();
            }
        });

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'btn btn-ghost btn-sm';
        nextBtn.textContent = 'Slide Berikutnya →';
        nextBtn.disabled = currentPos >= slides.length - 1;
        nextBtn.addEventListener('click', () => {
            if (currentPos < slides.length - 1) {
                state.activeSlideIndex = slides[currentPos + 1].slide_index;
                renderCarouselStudio();
            }
        });

        navFooter.appendChild(prevBtn);
        navFooter.appendChild(nextBtn);
        card.appendChild(navFooter);

        workspaceHost.appendChild(card);

        refreshSlidePreview(slide.html_code || '');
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

    $('#carousel-style-select').addEventListener('change', (e) => {
        const preset = DESIGN_PRESETS[e.target.value];
        if (!preset) return;
        $('#design-tema').value = preset.tema;
        $('#design-latar').value = preset.latar;
        $('#design-kartu').value = preset.kartu;
        $('#design-teks-utama').value = preset.teks_utama;
        $('#design-teks-sekunder').value = preset.teks_sekunder;
        $('#design-aksen').value = preset.aksen;
        $('#design-catatan').value = preset.catatan_gaya;
        renderDesignSummarySwatches(preset);
    });

    ['#design-tema', '#design-latar', '#design-kartu', '#design-teks-utama', '#design-teks-sekunder', '#design-aksen', '#design-catatan'].forEach((sel) => {
        $(sel).addEventListener('input', () => {
            renderDesignSummarySwatches(readDesignBriefFromInputs());
        });
    });

    $('#save-design-brief-btn').addEventListener('click', async () => {
        const content = getSelectedContent();
        if (!content) return;
        try {
            await apiRequest('update_content_design', {
                method: 'POST',
                body: {
                    id: content.id,
                    design: readDesignBriefFromInputs(),
                },
            });
            await loadWorkspace();
            showToast('Kesepakatan warna & gaya disimpan untuk seluruh slide.');
        } catch (err) {
            showToast(err.message);
        }
    });

    $('#download-all-carousel-btn').addEventListener('click', async () => {
        const content = getSelectedContent();
        if (!content || !Array.isArray(content.slides) || content.slides.length === 0) return;

        const readySlides = content.slides.filter((s) => s.has_html && s.html_code);
        if (readySlides.length === 0) {
            showToast('Belum ada slide yang memiliki desain canvas tersimpan.');
            return;
        }

        if (readySlides.length < content.slides.length) {
            const proceed = window.confirm(
                `Baru ${readySlides.length} dari ${content.slides.length} slide yang punya desain canvas. Tetap unduh slide yang sudah siap beserta caption.txt?`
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
                const dataUrl = await renderCanvasCodeToPng(s.html_code);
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

    /* ---------------- Halaman 3 & 4: Archive & Account ---------------- */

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
            empty.textContent = 'Belum ada konten yang sesuai filter.';
            listEl.appendChild(empty);
            return;
        }

        items.forEach((item) => listEl.appendChild(createContentSummaryCard(item, true)));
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
