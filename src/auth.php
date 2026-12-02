<?php

declare(strict_types=1);

use RedBeanPHP\R;

function current_user(): ?object
{
    $userId = $_SESSION['user_id'] ?? null;
    if (!is_numeric($userId)) {
        return null;
    }

    $user = R::load('user', (int) $userId);
    if (!$user->id) {
        unset($_SESSION['user_id']);
        return null;
    }

    return $user;
}

/**
 * @return array{ok: bool, user?: object, error?: string}
 */
function register_user(string $username, string $password): array
{
    $username = trim($username);
    if (!preg_match('/^[a-zA-Z0-9_.-]{3,32}$/', $username)) {
        return [
            'ok' => false,
            'error' => 'Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).',
        ];
    }

    if (mb_strlen($password) < 6) {
        return [
            'ok' => false,
            'error' => 'Password minimal 6 karakter.',
        ];
    }

    $existing = R::findOne('user', 'LOWER(username) = LOWER(?)', [$username]);
    if ($existing) {
        return [
            'ok' => false,
            'error' => 'Username sudah terdaftar. Silakan gunakan username lain.',
        ];
    }

    $user = R::dispense('user');
    $user->username = $username;
    $user->password_hash = password_hash($password, PASSWORD_DEFAULT);
    $user->created_at = now_iso();
    R::store($user);

    if (PHP_SAPI !== 'cli' && session_status() === PHP_SESSION_ACTIVE) {
        session_regenerate_id(true);
    }
    $_SESSION['user_id'] = (int) $user->id;

    return ['ok' => true, 'user' => $user];
}

/**
 * @return array{ok: bool, user?: object, error?: string}
 */
function login_user(string $username, string $password): array
{
    $username = trim($username);
    if ($username === '' || $password === '') {
        return ['ok' => false, 'error' => 'Username dan password wajib diisi.'];
    }

    $user = R::findOne('user', 'LOWER(username) = LOWER(?)', [$username]);
    if (!$user || !password_verify($password, (string) $user->password_hash)) {
        return ['ok' => false, 'error' => 'Username atau password salah.'];
    }

    if (password_needs_rehash((string) $user->password_hash, PASSWORD_DEFAULT)) {
        $user->password_hash = password_hash($password, PASSWORD_DEFAULT);
        R::store($user);
    }

    if (PHP_SAPI !== 'cli' && session_status() === PHP_SESSION_ACTIVE) {
        session_regenerate_id(true);
    }
    $_SESSION['user_id'] = (int) $user->id;

    return ['ok' => true, 'user' => $user];
}

function logout_user(): void
{
    unset($_SESSION['user_id']);
    if (PHP_SAPI !== 'cli' && session_status() === PHP_SESSION_ACTIVE) {
        session_regenerate_id(true);
    }
}

/**
 * @return array{ok: bool, error?: string}
 */
function change_user_password(int $userId, string $currentPassword, string $newPassword): array
{
    $user = R::load('user', $userId);
    if (!$user->id) {
        return ['ok' => false, 'error' => 'Akun tidak ditemukan.'];
    }

    if (!password_verify($currentPassword, (string) $user->password_hash)) {
        return ['ok' => false, 'error' => 'Password saat ini tidak cocok.'];
    }

    if (mb_strlen($newPassword) < 6) {
        return ['ok' => false, 'error' => 'Password baru minimal 6 karakter.'];
    }

    $user->password_hash = password_hash($newPassword, PASSWORD_DEFAULT);
    R::store($user);

    return ['ok' => true];
}
