<?php

declare(strict_types=1);

require_once __DIR__ . '/../vendor/autoload.php';

use RedBeanPHP\R;

if (PHP_SAPI !== 'cli' && session_status() === PHP_SESSION_NONE) {
    session_name('kontenkreat_sid');
    session_set_cookie_params([
        'lifetime' => 60 * 60 * 24 * 7,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    ]);
    session_start();
}

$storageDir = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'storage';
if (!is_dir($storageDir)) {
    mkdir($storageDir, 0775, true);
}

$dbDsn = getenv('APP_DB_DSN') ?: ('sqlite:' . $storageDir . DIRECTORY_SEPARATOR . 'app.sqlite');
$dbUser = getenv('APP_DB_USER') ?: null;
$dbPass = getenv('APP_DB_PASS') ?: null;

if (!R::hasDatabase('default')) {
    if ($dbUser !== null) {
        R::setup($dbDsn, $dbUser, $dbPass ?? '');
    } else {
        R::setup($dbDsn);
    }
}

function e(?string $value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function now_iso(): string
{
    return gmdate('Y-m-d\TH:i:s\Z');
}

function csrf_token(): string
{
    if (empty($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }

    return $_SESSION['csrf_token'];
}

function verify_csrf(?string $token): bool
{
    $sessionToken = $_SESSION['csrf_token'] ?? '';
    if (!is_string($sessionToken) || $sessionToken === '' || !is_string($token) || $token === '') {
        return false;
    }

    return hash_equals($sessionToken, $token);
}

function json_response(array $payload, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/**
 * Normalizes raw text (including markdown ```json code blocks) into pretty JSON.
 *
 * @return array{ok: bool, json?: string, decoded?: mixed, error?: string}
 */
function normalize_json_input(string $raw): array
{
    $trimmed = trim($raw);
    if ($trimmed === '') {
        return ['ok' => false, 'error' => 'Konten JSON tidak boleh kosong.'];
    }

    // Strip wrapping markdown code fence if the user pasted directly from Claude/ChatGPT.
    if (preg_match('/^```(?:json)?\s*\R([\s\S]*?)\R```$/i', $trimmed, $matches)) {
        $trimmed = trim($matches[1]);
    } elseif (preg_match('/```(?:json)?\s*\R([\s\S]*?)\R```/i', $trimmed, $matches)) {
        $candidate = trim($matches[1]);
        json_decode($candidate, true);
        if (json_last_error() === JSON_ERROR_NONE) {
            $trimmed = $candidate;
        }
    }

    $decoded = json_decode($trimmed, true);
    if (json_last_error() !== JSON_ERROR_NONE) {
        return [
            'ok' => false,
            'error' => 'Format JSON tidak valid: ' . json_last_error_msg(),
        ];
    }

    if (!is_array($decoded)) {
        return [
            'ok' => false,
            'error' => 'JSON harus berupa objek ({...}) atau array ([...]).',
        ];
    }

    $pretty = json_encode($decoded, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($pretty === false) {
        return ['ok' => false, 'error' => 'Gagal memformat ulang JSON.'];
    }

    return [
        'ok' => true,
        'json' => $pretty,
        'decoded' => $decoded,
    ];
}

/**
 * Unwraps optional markdown code fences and detects whether product detail is valid JSON or descriptive text.
 *
 * @return array{ok: bool, format?: string, content?: string, decoded?: array<mixed>|null, detected_name?: string, error?: string}
 */
function normalize_product_detail_input(string $raw): array
{
    $trimmed = trim($raw);
    if ($trimmed === '') {
        return ['ok' => false, 'error' => 'Hasil detail produk dari AI tidak boleh kosong.'];
    }

    $unwrapped = $trimmed;
    if (preg_match('/^```[a-zA-Z0-9_-]*\s*\R([\s\S]*?)\R```$/', $trimmed, $matches)) {
        $unwrapped = trim($matches[1]);
    } elseif (preg_match('/```(?:json)?\s*\R([\s\S]*?)\R```/i', $trimmed, $matches)) {
        $candidate = trim($matches[1]);
        if ($candidate !== '') {
            $unwrapped = $candidate;
        }
    }

    if ($unwrapped === '') {
        return ['ok' => false, 'error' => 'Isi kotak kode detail produk masih kosong.'];
    }

    $decoded = json_decode($unwrapped, true);
    if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
        $pretty = json_encode($decoded, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $detectedName = '';
        foreach (['nama_produk', 'product_name', 'nama', 'name', 'produk', 'title', 'judul'] as $key) {
            if (!empty($decoded[$key]) && is_string($decoded[$key])) {
                $detectedName = trim($decoded[$key]);
                break;
            }
        }
        return [
            'ok' => true,
            'format' => 'json',
            'content' => $pretty !== false ? $pretty : $unwrapped,
            'decoded' => $decoded,
            'detected_name' => $detectedName,
        ];
    }

    $detectedName = '';
    foreach (preg_split('/\R/', $unwrapped) ?: [] as $line) {
        $clean = trim(preg_replace('/^[#*\-\s]+/', '', $line) ?? '');
        if ($clean !== '') {
            if (preg_match('/^(?:nama\s*produk|produk|name)\s*:\s*(.+)$/i', $clean, $m)) {
                $detectedName = trim($m[1]);
            }
            break;
        }
    }

    return [
        'ok' => true,
        'format' => 'text',
        'content' => $unwrapped,
        'decoded' => null,
        'detected_name' => $detectedName,
    ];
}

/**
 * Unwraps optional markdown code fences around JavaScript (or HTML) canvas code.
 *
 * @return array{ok: bool, code?: string, kind?: string, error?: string}
 */
function normalize_canvas_code_input(string $raw): array
{
    $trimmed = trim($raw);
    if ($trimmed === '') {
        return ['ok' => false, 'error' => 'Kode JavaScript canvas tidak boleh kosong.'];
    }

    $unwrapped = $trimmed;
    if (preg_match('/^```[a-zA-Z0-9_-]*\s*\R([\s\S]*?)\R```$/', $trimmed, $matches)) {
        $unwrapped = trim($matches[1]);
    } elseif (preg_match('/```(?:javascript|js|html|htm)?\s*\R([\s\S]*?)\R```/i', $trimmed, $matches)) {
        $candidate = trim($matches[1]);
        if ($candidate !== '') {
            $unwrapped = $candidate;
        }
    }

    if ($unwrapped === '') {
        return ['ok' => false, 'error' => 'Isi kode di dalam blok kode tidak boleh kosong.'];
    }

    $isHtml = preg_match('/^\s*<(?:!doctype|html|head|body|canvas|div|svg|script)\b/i', $unwrapped) === 1;

    return [
        'ok' => true,
        'code' => $unwrapped,
        'kind' => $isHtml ? 'html' : 'js',
    ];
}
