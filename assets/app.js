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
        editingProduct: false,
        searchQuery: '',
        promptDirty: false,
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
            if (!state.promptDirty) {
                $('#prompt-preview').value = buildPrompt(product);
            }
            renderProductContents(product.id);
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
            interview_strategy: 'strategi dan ide konten pemasaran yang paling efektif',
            short_video: 'naskah (script) video pendek untuk Reels, TikTok, dan YouTube Shorts',
            social_caption: 'rangkaian caption dan konsep carousel media sosial',
            landing_copy: 'copywriting penawaran dan struktur halaman penjualan',
            custom: 'konten pemasaran sesuai instruksi tambahan di bawah',
        };

        const lines = [
            `Saya ingin membuat ${goalMap[goal] || goalMap.interview_strategy} untuk produk "${product.name}".`,
            '',
            'DETAIL PRODUK:',
            product.detail_content || `(Nama Produk: ${product.name})`,
        ];

        if (extra) {
            lines.push('');
            lines.push(`FOKUS TAMBAHAN: ${extra}`);
        }

        lines.push('');

        if (mode === 'ask_first') {
            lines.push('INSTRUKSI INTERAKSI:');
            lines.push('1. Jangan langsung membuat hasil akhir dulu. Ajukan 3 sampai 5 pertanyaan singkat untuk menggali detail tambahan yang Anda butuhkan (misalnya platform utama, angle promosi, keberatan pembeli, atau target jumlah konten).');
            lines.push('2. Setelah saya menjawab pertanyaan tersebut, berikan hasil akhirnya dalam format JSON murni yang valid di dalam blok kode ```json ... ``` agar bisa langsung saya simpan ke sistem.');
        } else {
            lines.push('INSTRUKSI OUTPUT:');
            lines.push('Hasilkan konten terstruktur berdasarkan detail produk di atas dalam format JSON murni yang valid di dalam blok kode ```json ... ```.');
            lines.push('Gunakan struktur JSON yang rapi dengan key seperti "ringkasan_strategi", "target_angle", dan array "daftar_konten" (berisi "judul", "format", "hook", "isi_konten", "cta", "catatan_visual").');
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
        const sample = {
            produk: product ? product.name : 'Produk Contoh',
            ringkasan_strategi: 'Fokus pada masalah utama audiens lalu tawarkan solusi praktis.',
            daftar_konten: [
                {
                    judul: 'Hook Masalah Sehari-hari',
                    format: 'Reels / TikTok (30 detik)',
                    hook: 'Masih sering mengalami kendala yang sama setiap hari?',
                    isi_konten: 'Tunjukkan sebelum dan sesudah pemakaian produk secara singkat.',
                    cta: product && product.cta ? product.cta : 'Klik link di bio untuk info lengkap.',
                },
            ],
        };
        $('#content-json').value = JSON.stringify(sample, null, 2);
        if (!$('#content-title').value.trim()) {
            $('#content-title').value = `Contoh Konten - ${sample.produk}`;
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
            await apiRequest('save_content', { method: 'POST', body: payload });
            resetContentForm();
            await loadWorkspace();
            showToast('Hasil konten JSON tersimpan.');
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
