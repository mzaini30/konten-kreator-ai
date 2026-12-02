<?php

declare(strict_types=1);

require_once __DIR__ . '/src/bootstrap.php';
require_once __DIR__ . '/src/auth.php';
require_once __DIR__ . '/src/repository.php';

$action = (string) ($_GET['action'] ?? $_POST['action'] ?? '');
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

$rawBody = file_get_contents('php://input');
$jsonBody = [];
if (is_string($rawBody) && trim($rawBody) !== '') {
    $decoded = json_decode($rawBody, true);
    if (is_array($decoded)) {
        $jsonBody = $decoded;
    }
}
$input = !empty($jsonBody) ? $jsonBody : $_POST;

if ($method === 'GET' && $action === 'download_json') {
    $user = current_user();
    if (!$user) {
        http_response_code(401);
        echo 'Silakan login terlebih dahulu.';
        exit;
    }

    $id = (int) ($_GET['id'] ?? 0);
    $content = \RedBeanPHP\R::findOne('aicontent', 'id = ? AND user_id = ?', [$id, (int) $user->id]);
    if (!$content) {
        http_response_code(404);
        echo 'Data konten tidak ditemukan.';
        exit;
    }

    $slug = preg_replace('/[^a-z0-9]+/i', '-', strtolower((string) $content->title));
    $slug = trim((string) $slug, '-') ?: ('konten-' . $content->id);

    header('Content-Type: application/json; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $slug . '.json"');
    echo (string) $content->json_data;
    exit;
}

if ($method === 'GET' && $action === 'bootstrap') {
    $user = current_user();
    if (!$user) {
        json_response([
            'ok' => true,
            'authenticated' => false,
            'csrf_token' => csrf_token(),
        ]);
    }

    $userId = (int) $user->id;
    $search = (string) ($_GET['q'] ?? '');
    $productId = isset($_GET['product_id']) ? (int) $_GET['product_id'] : null;
    $provider = (string) ($_GET['provider'] ?? '');

    json_response([
        'ok' => true,
        'authenticated' => true,
        'csrf_token' => csrf_token(),
        'user' => [
            'id' => $userId,
            'username' => (string) $user->username,
            'created_at' => (string) $user->created_at,
        ],
        'products' => get_user_products($userId, $search),
        'contents' => get_user_contents($userId, $productId, $provider),
    ]);
}

if ($method !== 'POST') {
    json_response(['ok' => false, 'error' => 'Metode tidak diizinkan.'], 405);
}

$headerCsrf = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? null;
$bodyCsrf = isset($input['csrf_token']) ? (string) $input['csrf_token'] : null;
if (!verify_csrf(is_string($headerCsrf) ? $headerCsrf : $bodyCsrf)) {
    json_response(['ok' => false, 'error' => 'Sesi kedaluwarsa (CSRF tidak valid). Muat ulang halaman.'], 403);
}

switch ($action) {
    case 'register':
        $username = (string) ($input['username'] ?? '');
        $password = (string) ($input['password'] ?? '');
        $confirm = (string) ($input['password_confirm'] ?? '');
        if ($password !== $confirm) {
            json_response(['ok' => false, 'error' => 'Konfirmasi password tidak cocok.'], 422);
        }
        $res = register_user($username, $password);
        if (!$res['ok']) {
            json_response(['ok' => false, 'error' => $res['error']], 422);
        }
        $u = $res['user'];
        json_response([
            'ok' => true,
            'csrf_token' => csrf_token(),
            'user' => [
                'id' => (int) $u->id,
                'username' => (string) $u->username,
                'created_at' => (string) $u->created_at,
            ],
        ]);

    case 'login':
        $res = login_user(
            (string) ($input['username'] ?? ''),
            (string) ($input['password'] ?? '')
        );
        if (!$res['ok']) {
            json_response(['ok' => false, 'error' => $res['error']], 401);
        }
        $u = $res['user'];
        json_response([
            'ok' => true,
            'csrf_token' => csrf_token(),
            'user' => [
                'id' => (int) $u->id,
                'username' => (string) $u->username,
                'created_at' => (string) $u->created_at,
            ],
        ]);

    case 'logout':
        logout_user();
        json_response([
            'ok' => true,
            'csrf_token' => csrf_token(),
        ]);

    case 'change_password':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $currentPassword = (string) ($input['current_password'] ?? '');
        $newPassword = (string) ($input['new_password'] ?? '');
        $confirmNew = (string) ($input['new_password_confirm'] ?? '');
        if ($newPassword !== $confirmNew) {
            json_response(['ok' => false, 'error' => 'Konfirmasi password baru tidak cocok.'], 422);
        }
        $res = change_user_password((int) $user->id, $currentPassword, $newPassword);
        if (!$res['ok']) {
            json_response(['ok' => false, 'error' => $res['error']], 422);
        }
        json_response(['ok' => true]);

    case 'save_product':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $productId = isset($input['id']) && is_numeric($input['id']) ? (int) $input['id'] : null;
        $res = save_product((int) $user->id, $input, $productId);
        if (!$res['ok']) {
            json_response(['ok' => false, 'error' => $res['error']], 422);
        }
        json_response(['ok' => true, 'product' => $res['product']]);

    case 'delete_product':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $productId = (int) ($input['id'] ?? 0);
        if (!delete_product((int) $user->id, $productId)) {
            json_response(['ok' => false, 'error' => 'Produk tidak ditemukan.'], 404);
        }
        json_response(['ok' => true]);

    case 'format_product_detail':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $check = normalize_product_detail_input((string) ($input['detail_content'] ?? ''));
        if (!$check['ok']) {
            json_response(['ok' => false, 'error' => $check['error']], 422);
        }
        json_response([
            'ok' => true,
            'format' => $check['format'],
            'detail_content' => $check['content'],
            'detected_name' => $check['detected_name'] ?? '',
        ]);

    case 'format_json':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $check = normalize_json_input((string) ($input['json_data'] ?? ''));
        if (!$check['ok']) {
            json_response(['ok' => false, 'error' => $check['error']], 422);
        }
        json_response([
            'ok' => true,
            'json_data' => $check['json'],
            'parsed_json' => $check['decoded'],
        ]);

    case 'save_content':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $contentId = isset($input['id']) && is_numeric($input['id']) ? (int) $input['id'] : null;
        $res = save_ai_content((int) $user->id, $input, $contentId);
        if (!$res['ok']) {
            json_response(['ok' => false, 'error' => $res['error']], 422);
        }
        json_response(['ok' => true, 'content' => $res['content']]);

    case 'delete_content':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $contentId = (int) ($input['id'] ?? 0);
        if (!delete_ai_content((int) $user->id, $contentId)) {
            json_response(['ok' => false, 'error' => 'Konten JSON tidak ditemukan.'], 404);
        }
        json_response(['ok' => true]);

    case 'update_content_caption':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $contentId = (int) ($input['id'] ?? 0);
        $caption = (string) ($input['caption'] ?? '');
        $res = update_content_caption((int) $user->id, $contentId, $caption);
        if (!$res['ok']) {
            json_response(['ok' => false, 'error' => $res['error']], 422);
        }
        json_response(['ok' => true, 'content' => $res['content']]);

    case 'update_content_design':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $contentId = (int) ($input['id'] ?? 0);
        $design = isset($input['design']) && is_array($input['design']) ? $input['design'] : [];
        $res = update_content_design((int) $user->id, $contentId, $design);
        if (!$res['ok']) {
            json_response(['ok' => false, 'error' => $res['error']], 422);
        }
        json_response(['ok' => true, 'content' => $res['content']]);

    case 'format_canvas_code':
    case 'format_html_code':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $check = normalize_canvas_code_input((string) ($input['html_code'] ?? $input['canvas_code'] ?? ''));
        if (!$check['ok']) {
            json_response(['ok' => false, 'error' => $check['error']], 422);
        }
        json_response(['ok' => true, 'html_code' => $check['code'], 'kind' => $check['kind']]);

    case 'save_slide_html':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $res = save_slide_html((int) $user->id, $input);
        if (!$res['ok']) {
            json_response(['ok' => false, 'error' => $res['error']], 422);
        }
        json_response(['ok' => true, 'content' => $res['content']]);

    case 'delete_slide_html':
        $user = current_user();
        if (!$user) {
            json_response(['ok' => false, 'error' => 'Silakan login terlebih dahulu.'], 401);
        }
        $contentId = (int) ($input['aicontent_id'] ?? 0);
        $slideIndex = (int) ($input['slide_index'] ?? 0);
        if (!delete_slide_html((int) $user->id, $contentId, $slideIndex)) {
            json_response(['ok' => false, 'error' => 'Desain HTML carousel tidak ditemukan.'], 404);
        }
        json_response(['ok' => true]);

    default:
        json_response(['ok' => false, 'error' => 'Aksi tidak dikenal.'], 400);
}
