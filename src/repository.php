<?php

declare(strict_types=1);

use RedBeanPHP\R;

function product_to_array(object $product): array
{
    $detailContent = (string) ($product->detail_content ?? '');
    $detailFormat = (string) ($product->detail_format ?? 'text');
    $parsedDetail = null;
    if ($detailFormat === 'json' && $detailContent !== '') {
        $decoded = json_decode($detailContent, true);
        if (is_array($decoded)) {
            $parsedDetail = $decoded;
        }
    }

    return [
        'id' => (int) $product->id,
        'user_id' => (int) $product->user_id,
        'name' => (string) $product->name,
        'ai_provider' => (string) ($product->ai_provider ?: 'claude'),
        'detail_format' => $detailFormat,
        'detail_content' => $detailContent,
        'parsed_detail' => $parsedDetail,
        'created_at' => (string) $product->created_at,
        'updated_at' => (string) $product->updated_at,
    ];
}

/**
 * Extracts caption text and normalized carousel slide entries from parsed AI JSON.
 *
 * @param array<mixed>|null $parsed
 * @return array{caption: string, detected_title: string, slides: array<int, array<string, mixed>>}
 */
function extract_carousel_structure(?array $parsed): array
{
    if (!is_array($parsed)) {
        return ['caption' => '', 'detected_title' => '', 'slides' => []];
    }

    $detectedTitle = '';
    foreach (['judul', 'judul_konten', 'title', 'topik', 'tema'] as $k) {
        if (!empty($parsed[$k]) && is_string($parsed[$k])) {
            $detectedTitle = trim($parsed[$k]);
            break;
        }
    }

    $caption = '';
    foreach (['caption', 'teks_caption', 'caption_teks', 'caption_ig', 'social_caption', 'copy_caption'] as $k) {
        if (isset($parsed[$k])) {
            if (is_string($parsed[$k])) {
                $caption = trim($parsed[$k]);
                break;
            }
            if (is_array($parsed[$k])) {
                $parts = [];
                array_walk_recursive($parsed[$k], static function ($v) use (&$parts): void {
                    if (is_scalar($v)) {
                        $parts[] = trim((string) $v);
                    }
                });
                $caption = trim(implode("\n", array_filter($parts, static fn ($s) => $s !== '')));
                break;
            }
        }
    }

    $rawSlides = [];
    if (array_is_list($parsed)) {
        $rawSlides = $parsed;
    } else {
        foreach (['carousel', 'carousels', 'slides', 'daftar_carousel', 'daftar_slide', 'daftar_konten', 'items'] as $k) {
            if (!empty($parsed[$k]) && is_array($parsed[$k]) && array_is_list($parsed[$k])) {
                $rawSlides = $parsed[$k];
                break;
            }
        }
    }

    $slides = [];
    foreach ($rawSlides as $idx => $item) {
        $slideNum = $idx + 1;
        if (is_array($item)) {
            $slideTitle = '';
            foreach (['judul_slide', 'judul', 'headline', 'title', 'topik', 'hook'] as $tk) {
                if (!empty($item[$tk]) && is_string($item[$tk])) {
                    $slideTitle = trim($item[$tk]);
                    break;
                }
            }
            if ($slideTitle === '') {
                $slideTitle = 'Carousel ' . $slideNum;
            }
            $summaryJson = json_encode($item, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $slides[] = [
                'slide_index' => $slideNum,
                'slide_title' => $slideTitle,
                'slide_data' => $item,
                'slide_summary' => $summaryJson !== false ? $summaryJson : '',
            ];
        } elseif (is_scalar($item) && trim((string) $item) !== '') {
            $text = trim((string) $item);
            $slides[] = [
                'slide_index' => $slideNum,
                'slide_title' => 'Carousel ' . $slideNum,
                'slide_data' => ['isi' => $text],
                'slide_summary' => $text,
            ];
        }
    }

    $design = [];
    foreach (['desain', 'design', 'palet_warna', 'tema_desain', 'warna'] as $dk) {
        if (!empty($parsed[$dk]) && is_array($parsed[$dk])) {
            foreach ($parsed[$dk] as $k => $v) {
                if (is_scalar($v)) {
                    $design[(string) $k] = trim((string) $v);
                }
            }
            break;
        }
    }

    return [
        'caption' => $caption,
        'detected_title' => $detectedTitle,
        'design' => $design,
        'slides' => $slides,
    ];
}

/**
 * @param array<int, object> $slideBeansByIndex
 */
function content_to_array(object $content, ?string $productName = null, array $slideBeansByIndex = []): array
{
    $decoded = json_decode((string) $content->json_data, true);
    $parsed = is_array($decoded) ? $decoded : null;
    $structure = extract_carousel_structure($parsed);

    $caption = trim((string) ($content->caption_override ?? ''));
    if ($caption === '') {
        $caption = $structure['caption'];
    }

    $slides = [];
    $seenIndexes = [];
    foreach ($structure['slides'] as $slide) {
        $idx = (int) $slide['slide_index'];
        $seenIndexes[$idx] = true;
        $bean = $slideBeansByIndex[$idx] ?? null;
        $slides[] = [
            'slide_index' => $idx,
            'slide_title' => $bean && $bean->slide_title ? (string) $bean->slide_title : $slide['slide_title'],
            'slide_data' => $slide['slide_data'],
            'slide_summary' => $slide['slide_summary'],
            'ai_provider' => $bean ? (string) ($bean->ai_provider ?: 'claude') : (string) $content->ai_provider,
            'html_code' => $bean ? (string) $bean->html_code : '',
            'has_html' => $bean !== null && trim((string) $bean->html_code) !== '',
            'updated_at' => $bean ? (string) $bean->updated_at : '',
        ];
    }

    // Include any manually stored slide indexes beyond parsed array if present
    foreach ($slideBeansByIndex as $idx => $bean) {
        if (!isset($seenIndexes[$idx])) {
            $slides[] = [
                'slide_index' => (int) $idx,
                'slide_title' => (string) ($bean->slide_title ?: ('Carousel ' . $idx)),
                'slide_data' => [],
                'slide_summary' => '',
                'ai_provider' => (string) ($bean->ai_provider ?: 'claude'),
                'html_code' => (string) $bean->html_code,
                'has_html' => trim((string) $bean->html_code) !== '',
                'updated_at' => (string) $bean->updated_at,
            ];
        }
    }

    usort($slides, static fn (array $a, array $b): int => $a['slide_index'] <=> $b['slide_index']);

    return [
        'id' => (int) $content->id,
        'user_id' => (int) $content->user_id,
        'product_id' => (int) $content->product_id,
        'product_name' => $productName ?? '',
        'title' => (string) $content->title,
        'ai_provider' => (string) $content->ai_provider,
        'prompt_used' => (string) $content->prompt_used,
        'json_data' => (string) $content->json_data,
        'parsed_json' => $parsed,
        'caption' => $caption,
        'design' => $structure['design'],
        'slides' => $slides,
        'created_at' => (string) $content->created_at,
        'updated_at' => (string) $content->updated_at,
    ];
}

/**
 * @return array<int, array<string, mixed>>
 */
function get_user_products(int $userId, string $search = ''): array
{
    $search = trim($search);
    if ($search !== '') {
        $like = '%' . mb_strtolower($search) . '%';
        $beans = R::find(
            'product',
            'user_id = ? AND (LOWER(name) LIKE ? OR LOWER(detail_content) LIKE ?) ORDER BY updated_at DESC, id DESC',
            [$userId, $like, $like]
        );
    } else {
        $beans = R::find('product', 'user_id = ? ORDER BY updated_at DESC, id DESC', [$userId]);
    }

    $counts = [];
    $allContents = R::find('aicontent', 'user_id = ?', [$userId]);
    foreach ($allContents as $content) {
        $pid = (int) $content->product_id;
        $counts[$pid] = ($counts[$pid] ?? 0) + 1;
    }

    $result = [];
    foreach ($beans as $bean) {
        $item = product_to_array($bean);
        $item['content_count'] = $counts[$item['id']] ?? 0;
        $result[] = $item;
    }

    return $result;
}

function get_user_product(int $userId, int $productId): ?object
{
    $product = R::findOne('product', 'id = ? AND user_id = ?', [$productId, $userId]);
    return $product ?: null;
}

/**
 * @return array{ok: bool, product?: array<string, mixed>, error?: string}
 */
function save_product(int $userId, array $input, ?int $productId = null): array
{
    $provider = strtolower(trim((string) ($input['ai_provider'] ?? 'claude')));
    if (!in_array($provider, ['claude', 'chatgpt'], true)) {
        return ['ok' => false, 'error' => 'Sumber AI harus Claude atau ChatGPT.'];
    }

    $normalized = normalize_product_detail_input((string) ($input['detail_content'] ?? ''));
    if (!$normalized['ok']) {
        return ['ok' => false, 'error' => $normalized['error']];
    }

    $name = trim((string) ($input['name'] ?? ''));
    if ($name === '' && !empty($normalized['detected_name'])) {
        $name = (string) $normalized['detected_name'];
    }
    if ($name === '') {
        return ['ok' => false, 'error' => 'Nama produk wajib diisi (atau sertakan field nama produk di JSON).'];
    }

    if ($productId !== null && $productId > 0) {
        $product = get_user_product($userId, $productId);
        if (!$product) {
            return ['ok' => false, 'error' => 'Produk tidak ditemukan atau bukan milik Anda.'];
        }
    } else {
        $product = R::dispense('product');
        $product->user_id = $userId;
        $product->created_at = now_iso();
    }

    $product->name = $name;
    $product->ai_provider = $provider;
    $product->detail_format = $normalized['format'];
    $product->detail_content = $normalized['content'];
    $product->updated_at = now_iso();

    R::store($product);

    $arr = product_to_array($product);
    $arr['content_count'] = R::count('aicontent', 'user_id = ? AND product_id = ?', [$userId, (int) $product->id]);

    return ['ok' => true, 'product' => $arr];
}

function delete_product(int $userId, int $productId): bool
{
    $product = get_user_product($userId, $productId);
    if (!$product) {
        return false;
    }

    $slides = R::find('carouselslide', 'user_id = ? AND product_id = ?', [$userId, $productId]);
    if (!empty($slides)) {
        R::trashAll($slides);
    }

    $contents = R::find('aicontent', 'user_id = ? AND product_id = ?', [$userId, $productId]);
    if (!empty($contents)) {
        R::trashAll($contents);
    }

    R::trash($product);
    return true;
}

/**
 * @return array<int, array<int, object>>
 */
function load_user_slides_grouped(int $userId): array
{
    $grouped = [];
    foreach (R::find('carouselslide', 'user_id = ? ORDER BY slide_index ASC, id ASC', [$userId]) as $slide) {
        $cid = (int) $slide->aicontent_id;
        $idx = (int) $slide->slide_index;
        $grouped[$cid][$idx] = $slide;
    }

    return $grouped;
}

/**
 * @return array<int, array<string, mixed>>
 */
function get_user_contents(int $userId, ?int $productId = null, string $provider = ''): array
{
    $conditions = ['user_id = ?'];
    $params = [$userId];

    if ($productId !== null && $productId > 0) {
        $conditions[] = 'product_id = ?';
        $params[] = $productId;
    }

    $provider = strtolower(trim($provider));
    if (in_array($provider, ['claude', 'chatgpt'], true)) {
        $conditions[] = 'ai_provider = ?';
        $params[] = $provider;
    }

    $sql = implode(' AND ', $conditions) . ' ORDER BY updated_at DESC, id DESC';
    $beans = R::find('aicontent', $sql, $params);

    $productNames = [];
    foreach (R::find('product', 'user_id = ?', [$userId]) as $p) {
        $productNames[(int) $p->id] = (string) $p->name;
    }

    $slidesGrouped = load_user_slides_grouped($userId);

    $items = [];
    foreach ($beans as $bean) {
        $pid = (int) $bean->product_id;
        $cid = (int) $bean->id;
        $items[] = content_to_array(
            $bean,
            $productNames[$pid] ?? '(Produk dihapus)',
            $slidesGrouped[$cid] ?? []
        );
    }

    return $items;
}

/**
 * @return array{ok: bool, content?: array<string, mixed>, error?: string}
 */
function save_ai_content(int $userId, array $input, ?int $contentId = null): array
{
    $productId = (int) ($input['product_id'] ?? 0);
    $product = get_user_product($userId, $productId);
    if (!$product) {
        return ['ok' => false, 'error' => 'Produk yang dipilih tidak ditemukan.'];
    }

    $provider = strtolower(trim((string) ($input['ai_provider'] ?? 'claude')));
    if (!in_array($provider, ['claude', 'chatgpt'], true)) {
        return ['ok' => false, 'error' => 'Sumber AI harus Claude atau ChatGPT.'];
    }

    $jsonCheck = normalize_json_input((string) ($input['json_data'] ?? ''));
    if (!$jsonCheck['ok']) {
        return ['ok' => false, 'error' => $jsonCheck['error']];
    }

    $structure = extract_carousel_structure(is_array($jsonCheck['decoded']) ? $jsonCheck['decoded'] : null);
    $title = trim((string) ($input['title'] ?? ''));
    if ($title === '' && $structure['detected_title'] !== '') {
        $title = $structure['detected_title'];
    }
    if ($title === '') {
        return ['ok' => false, 'error' => 'Judul hasil konten wajib diisi (atau sertakan field "judul" di JSON).'];
    }

    if ($contentId !== null && $contentId > 0) {
        $content = R::findOne('aicontent', 'id = ? AND user_id = ?', [$contentId, $userId]);
        if (!$content) {
            return ['ok' => false, 'error' => 'Data konten tidak ditemukan.'];
        }
    } else {
        $content = R::dispense('aicontent');
        $content->user_id = $userId;
        $content->created_at = now_iso();
    }

    $content->product_id = $productId;
    $content->title = $title;
    $content->ai_provider = $provider;
    $content->prompt_used = trim((string) ($input['prompt_used'] ?? ''));
    $content->json_data = $jsonCheck['json'];
    $content->caption_override = '';
    $content->updated_at = now_iso();

    R::store($content);

    $slidesGrouped = load_user_slides_grouped($userId);

    return [
        'ok' => true,
        'content' => content_to_array(
            $content,
            (string) $product->name,
            $slidesGrouped[(int) $content->id] ?? []
        ),
    ];
}

function delete_ai_content(int $userId, int $contentId): bool
{
    $content = R::findOne('aicontent', 'id = ? AND user_id = ?', [$contentId, $userId]);
    if (!$content) {
        return false;
    }

    $slides = R::find('carouselslide', 'user_id = ? AND aicontent_id = ?', [$userId, $contentId]);
    if (!empty($slides)) {
        R::trashAll($slides);
    }

    R::trash($content);
    return true;
}

/**
 * @return array{ok: bool, content?: array<string, mixed>, error?: string}
 */
function update_content_caption(int $userId, int $contentId, string $caption): array
{
    $content = R::findOne('aicontent', 'id = ? AND user_id = ?', [$contentId, $userId]);
    if (!$content) {
        return ['ok' => false, 'error' => 'Data konten tidak ditemukan.'];
    }

    $trimmed = trim($caption);
    $decoded = json_decode((string) $content->json_data, true);
    if (is_array($decoded)) {
        $decoded['caption'] = $trimmed;
        $pretty = json_encode($decoded, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($pretty !== false) {
            $content->json_data = $pretty;
        }
    }
    $content->caption_override = $trimmed;
    $content->updated_at = now_iso();
    R::store($content);

    $product = get_user_product($userId, (int) $content->product_id);
    $slidesGrouped = load_user_slides_grouped($userId);

    return [
        'ok' => true,
        'content' => content_to_array(
            $content,
            $product ? (string) $product->name : '',
            $slidesGrouped[$contentId] ?? []
        ),
    ];
}

/**
 * Updates the agreed design brief / color palette stored inside the content JSON.
 *
 * @param array<string, mixed> $designInput
 * @return array{ok: bool, content?: array<string, mixed>, error?: string}
 */
function update_content_design(int $userId, int $contentId, array $designInput): array
{
    $content = R::findOne('aicontent', 'id = ? AND user_id = ?', [$contentId, $userId]);
    if (!$content) {
        return ['ok' => false, 'error' => 'Data konten tidak ditemukan.'];
    }

    $cleanDesign = [];
    foreach (['tema', 'latar', 'kartu', 'teks_utama', 'teks_sekunder', 'aksen', 'catatan_gaya'] as $key) {
        $val = trim((string) ($designInput[$key] ?? ''));
        if ($val !== '') {
            $cleanDesign[$key] = $val;
        }
    }

    $decoded = json_decode((string) $content->json_data, true);
    if (!is_array($decoded)) {
        $decoded = [];
    }
    $decoded['desain'] = $cleanDesign;
    $pretty = json_encode($decoded, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($pretty !== false) {
        $content->json_data = $pretty;
    }
    $content->updated_at = now_iso();
    R::store($content);

    $product = get_user_product($userId, (int) $content->product_id);
    $slidesGrouped = load_user_slides_grouped($userId);

    return [
        'ok' => true,
        'content' => content_to_array(
            $content,
            $product ? (string) $product->name : '',
            $slidesGrouped[$contentId] ?? []
        ),
    ];
}

/**
 * @return array{ok: bool, content?: array<string, mixed>, error?: string}
 */
function save_slide_html(int $userId, array $input): array
{
    $contentId = (int) ($input['aicontent_id'] ?? 0);
    $slideIndex = (int) ($input['slide_index'] ?? 0);
    if ($contentId <= 0 || $slideIndex <= 0) {
        return ['ok' => false, 'error' => 'Identitas konten atau nomor carousel tidak valid.'];
    }

    $content = R::findOne('aicontent', 'id = ? AND user_id = ?', [$contentId, $userId]);
    if (!$content) {
        return ['ok' => false, 'error' => 'Konten carousel tidak ditemukan.'];
    }

    $provider = strtolower(trim((string) ($input['ai_provider'] ?? 'claude')));
    if (!in_array($provider, ['claude', 'chatgpt'], true)) {
        return ['ok' => false, 'error' => 'Sumber AI harus Claude atau ChatGPT.'];
    }

    $codeCheck = normalize_canvas_code_input((string) ($input['html_code'] ?? $input['canvas_code'] ?? ''));
    if (!$codeCheck['ok']) {
        return ['ok' => false, 'error' => $codeCheck['error']];
    }

    $slide = R::findOne(
        'carouselslide',
        'user_id = ? AND aicontent_id = ? AND slide_index = ?',
        [$userId, $contentId, $slideIndex]
    );
    if (!$slide) {
        $slide = R::dispense('carouselslide');
        $slide->user_id = $userId;
        $slide->product_id = (int) $content->product_id;
        $slide->aicontent_id = $contentId;
        $slide->slide_index = $slideIndex;
        $slide->created_at = now_iso();
    }

    $slide->slide_title = trim((string) ($input['slide_title'] ?? ('Carousel ' . $slideIndex)));
    $slide->ai_provider = $provider;
    $slide->html_code = $codeCheck['code'];
    $slide->updated_at = now_iso();
    R::store($slide);

    $product = get_user_product($userId, (int) $content->product_id);
    $slidesGrouped = load_user_slides_grouped($userId);

    return [
        'ok' => true,
        'content' => content_to_array(
            $content,
            $product ? (string) $product->name : '',
            $slidesGrouped[$contentId] ?? []
        ),
    ];
}

function delete_slide_html(int $userId, int $contentId, int $slideIndex): bool
{
    $slide = R::findOne(
        'carouselslide',
        'user_id = ? AND aicontent_id = ? AND slide_index = ?',
        [$userId, $contentId, $slideIndex]
    );
    if (!$slide) {
        return false;
    }

    R::trash($slide);
    return true;
}
