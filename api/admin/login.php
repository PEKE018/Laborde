<?php

declare(strict_types=1);

require_once __DIR__ . '/common.php';
admin_session_start();
admin_require_method('POST');
admin_require_origin();
$payload = admin_read_json(4096);
$email = strtolower(trim((string) ($payload['email'] ?? '')));
$password = $payload['password'] ?? null;
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 190 || !is_string($password) || strlen($password) > 1024) {
    admin_json(400, ['ok' => false, 'error' => 'Ingresá un correo y una contraseña válidos.']);
}

$db = null;
$ip = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
$ipHash = hash('sha256', $ip);
$accountKey = hash('sha256', strtolower($email));
$now = new DateTimeImmutable('now', new DateTimeZone('UTC'));
try {
    $db = getConnection();
    $db->begin_transaction();
    $stmt = $db->prepare('INSERT IGNORE INTO admin_login_attempts (ip_hash, failures, window_started_at) VALUES (?, 0, UTC_TIMESTAMP())');
    $stmt->bind_param('s', $ipHash);
    $stmt->execute();
    $stmt = $db->prepare('SELECT failures, window_started_at, locked_until FROM admin_login_attempts WHERE ip_hash = ? FOR UPDATE');
    $stmt->bind_param('s', $ipHash);
    $stmt->execute();
    $attempt = $stmt->get_result()->fetch_assoc();
    if ($attempt['locked_until'] && new DateTimeImmutable($attempt['locked_until'], new DateTimeZone('UTC')) > $now) {
        $db->commit();
        admin_json(429, ['ok' => false, 'error' => 'Demasiados intentos. Esperá 15 minutos antes de volver a probar.']);
    }
    $windowStart = new DateTimeImmutable($attempt['window_started_at'], new DateTimeZone('UTC'));
    $failures = $windowStart < $now->modify('-15 minutes') ? 0 : (int) $attempt['failures'];
    $stmt = $db->prepare('INSERT IGNORE INTO admin_account_login_attempts (account_key, failures, window_started_at) VALUES (?, 0, UTC_TIMESTAMP())');
    $stmt->bind_param('s', $accountKey);
    $stmt->execute();
    $stmt = $db->prepare('SELECT failures, window_started_at, locked_until FROM admin_account_login_attempts WHERE account_key = ? FOR UPDATE');
    $stmt->bind_param('s', $accountKey);
    $stmt->execute();
    $accountAttempt = $stmt->get_result()->fetch_assoc();
    if ($accountAttempt['locked_until'] && new DateTimeImmutable($accountAttempt['locked_until'], new DateTimeZone('UTC')) > $now) {
        $db->commit();
        admin_json(429, ['ok' => false, 'error' => 'Demasiados intentos. Esperá 15 minutos antes de volver a probar.']);
    }
    $accountWindowStart = new DateTimeImmutable($accountAttempt['window_started_at'], new DateTimeZone('UTC'));
    $accountFailures = $accountWindowStart < $now->modify('-15 minutes') ? 0 : (int) $accountAttempt['failures'];
    $stmt = $db->prepare('SELECT id, email, display_name, password_hash, is_superadmin, is_active, credential_version FROM admin_users WHERE email = ? LIMIT 1');
    $stmt->bind_param('s', $email);
    $stmt->execute();
    $user = $stmt->get_result()->fetch_assoc();
    $valid = $user && (int) $user['is_active'] === 1 && password_verify($password, $user['password_hash']);

    if (!$valid) {
        $failures++;
        $accountFailures++;
        $window = $failures === 1 || $windowStart < $now->modify('-15 minutes') ? $now->format('Y-m-d H:i:s') : $attempt['window_started_at'];
        $locked = $failures >= 8 ? $now->modify('+15 minutes')->format('Y-m-d H:i:s') : null;
        $accountWindow = $accountFailures === 1 || $accountWindowStart < $now->modify('-15 minutes') ? $now->format('Y-m-d H:i:s') : $accountAttempt['window_started_at'];
        $accountLocked = $accountFailures >= 8 ? $now->modify('+15 minutes')->format('Y-m-d H:i:s') : null;
        $stmt = $db->prepare('UPDATE admin_login_attempts SET failures = ?, window_started_at = ?, locked_until = ? WHERE ip_hash = ?');
        $stmt->bind_param('isss', $failures, $window, $locked, $ipHash);
        $stmt->execute();
        $stmt = $db->prepare('UPDATE admin_account_login_attempts SET failures = ?, window_started_at = ?, locked_until = ? WHERE account_key = ?');
        $stmt->bind_param('isss', $accountFailures, $accountWindow, $accountLocked, $accountKey);
        $stmt->execute();
        $db->commit();
        admin_json(401, ['ok' => false, 'error' => 'Correo o contraseña incorrectos.']);
    }

    $userId = (int) $user['id'];
    $stmt = $db->prepare('DELETE FROM admin_login_attempts WHERE ip_hash = ?');
    $stmt->bind_param('s', $ipHash);
    $stmt->execute();
    $stmt = $db->prepare('DELETE FROM admin_account_login_attempts WHERE account_key = ?');
    $stmt->bind_param('s', $accountKey);
    $stmt->execute();
    $stmt = $db->prepare('UPDATE admin_users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?');
    $stmt->bind_param('i', $userId);
    $stmt->execute();
    $db->commit();

    session_regenerate_id(true);
    $_SESSION = [
        'admin_user_id' => $userId,
        'admin_credential_version' => (int) $user['credential_version'],
        'csrf_token' => bin2hex(random_bytes(32)),
    ];
    admin_audit($userId, 'login');
    $userInfo = admin_current_user();
    admin_json(200, ['ok' => true, 'authenticated' => true, 'user' => $userInfo, 'csrfToken' => $_SESSION['csrf_token']]);
} catch (Throwable $error) {
    if ($db instanceof mysqli) $db->rollback();
    error_log('Admin login error: ' . $error->getMessage());
    admin_json(500, ['ok' => false, 'error' => 'No se pudo iniciar sesión.']);
}
