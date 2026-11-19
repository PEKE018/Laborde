<?php

declare(strict_types=1);

require_once __DIR__ . '/common.php';
admin_session_start();
admin_require_method('POST');
$user = admin_require_user();
admin_require_csrf();
admin_audit($user['id'], 'logout');
$_SESSION = [];
if (ini_get('session.use_cookies')) {
    $params = session_get_cookie_params();
    setcookie(session_name(), '', [
        'expires' => time() - 42000,
        'path' => $params['path'],
        'secure' => $params['secure'],
        'httponly' => $params['httponly'],
        'samesite' => $params['samesite'],
    ]);
}
session_destroy();
admin_json(200, ['ok' => true]);
