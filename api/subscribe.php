<?php

declare(strict_types=1);

require_once __DIR__ . '/db.php';
requireSameOrigin();

try {
    $payload = requirePostJson();
    $endpoint = validateEndpoint($payload['endpoint'] ?? null);
    $keys = $payload['keys'] ?? null;
    $auth = is_array($keys) ? ($keys['auth'] ?? null) : null;
    $p256dh = is_array($keys) ? ($keys['p256dh'] ?? null) : null;
    if (!is_string($auth) || !preg_match('/^[A-Za-z0-9_-]{16,256}$/', $auth) ||
        !is_string($p256dh) || !preg_match('/^[A-Za-z0-9_-]{32,256}$/', $p256dh)) {
        http_response_json(400, ['ok' => false, 'error' => 'Claves de suscripción inválidas.']);
    }
    requirePushTables();
    $stmt = getConnection()->prepare(
        'INSERT INTO push_subscriptions (endpoint_hash, endpoint, auth_token, p256dh_key) VALUES (?, ?, ?, ?) ' .
        'ON DUPLICATE KEY UPDATE endpoint = VALUES(endpoint), auth_token = VALUES(auth_token), p256dh_key = VALUES(p256dh_key), updated_at = CURRENT_TIMESTAMP'
    );
    $id = endpointId($endpoint);
    $stmt->bind_param('ssss', $id, $endpoint, $auth, $p256dh);
    $stmt->execute();
    http_response_json(200, ['ok' => true]);
} catch (Throwable $error) {
    error_log('Push subscribe: ' . $error->getMessage());
    http_response_json(500, ['ok' => false, 'error' => 'No se pudo guardar la suscripción.']);
}
