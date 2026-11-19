<?php

declare(strict_types=1);

require_once __DIR__ . '/db.php';
requireSameOrigin();

try {
    $payload = requirePostJson();
    $endpoint = validateEndpoint($payload['endpoint'] ?? null);
    requirePushTables();
    $stmt = getConnection()->prepare('DELETE FROM push_subscriptions WHERE endpoint_hash = ?');
    $id = endpointId($endpoint);
    $stmt->bind_param('s', $id);
    $stmt->execute();
    http_response_json(200, ['ok' => true]);
} catch (Throwable $error) {
    error_log('Push unsubscribe: ' . $error->getMessage());
    http_response_json(500, ['ok' => false, 'error' => 'No se pudo cancelar la suscripción.']);
}
