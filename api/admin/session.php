<?php

declare(strict_types=1);

require_once __DIR__ . '/common.php';
admin_require_method('GET');
admin_session_start();
$user = admin_current_user();
admin_json(200, [
    'authenticated' => (bool) $user,
    'user' => $user,
    'csrfToken' => admin_csrf_token(),
]);
