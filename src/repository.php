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

function content_to_array(object $content, ?string $productName = null): array
{
    $decoded = json_decode((string) $content->json_data, true);

    return [
        'id' => (int) $content->id,
        'user_id' => (int) $content->user_id,
        'product_id' => (int) $content->product_id,
        'product_name' => $productName ?? '',
        'title' => (string) $content->title,
        'ai_provider' => (string) $content->ai_provider,
        'prompt_used' => (string) $content->prompt_used,
        'json_data' => (string) $content->json_data,
        'parsed_json' => is_array($decoded) ? $decoded : null,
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

    $contents = R::find('aicontent', 'user_id = ? AND product_id = ?', [$userId, $productId]);
    if (!empty($contents)) {
        R::trashAll($contents);
    }

    R::trash($product);
    return true;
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

    $items = [];
    foreach ($beans as $bean) {
        $pid = (int) $bean->product_id;
        $items[] = content_to_array($bean, $productNames[$pid] ?? '(Produk dihapus)');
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

    $title = trim((string) ($input['title'] ?? ''));
    if ($title === '') {
        return ['ok' => false, 'error' => 'Judul hasil konten wajib diisi.'];
    }

    $provider = strtolower(trim((string) ($input['ai_provider'] ?? 'claude')));
    if (!in_array($provider, ['claude', 'chatgpt'], true)) {
        return ['ok' => false, 'error' => 'Sumber AI harus Claude atau ChatGPT.'];
    }

    $jsonCheck = normalize_json_input((string) ($input['json_data'] ?? ''));
    if (!$jsonCheck['ok']) {
        return ['ok' => false, 'error' => $jsonCheck['error']];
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
    $content->updated_at = now_iso();

    R::store($content);

    return [
        'ok' => true,
        'content' => content_to_array($content, (string) $product->name),
    ];
}

function delete_ai_content(int $userId, int $contentId): bool
{
    $content = R::findOne('aicontent', 'id = ? AND user_id = ?', [$contentId, $userId]);
    if (!$content) {
        return false;
    }

    R::trash($content);
    return true;
}
