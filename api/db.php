<?php

declare(strict_types=1);

require_once __DIR__ . '/config.php';

function getConnection(): mysqli
{
    static $connection = null;
    if ($connection instanceof mysqli) return $connection;

    mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
    $connection = new mysqli(DB_HOST, DB_USER, DB_PASS, DB_NAME, DB_PORT);
    $connection->set_charset('utf8mb4');
    return $connection;
}

function endpointId(string $endpoint): string
{
    return hash('sha256', $endpoint);
}

function requirePushTables(): void
{
    try {
        getConnection()->query('SELECT endpoint_hash FROM push_subscriptions LIMIT 0');
        getConnection()->query('SELECT run_date FROM push_notification_runs LIMIT 0');
    } catch (mysqli_sql_exception $error) {
        if ((int) $error->getCode() === 1146 || (int) $error->getCode() === 1054) {
            throw new RuntimeException('Falta instalar el esquema SQL de notificaciones indicado en docs/notificaciones-push.md.', 0, $error);
        }
        throw $error;
    }
}

function getSubscriptions(): array
{
    requirePushTables();
    $result = getConnection()->query('SELECT endpoint, auth_token, p256dh_key FROM push_subscriptions ORDER BY updated_at DESC');
    return $result->fetch_all(MYSQLI_ASSOC);
}

function requireSameOrigin(): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    $expected = rtrim(SITE_URL, '/');
    if ($origin !== $expected) http_response_json(403, ['ok' => false, 'error' => 'Origen no permitido.']);
    header('Access-Control-Allow-Origin: ' . $expected);
    header('Vary: Origin');
}

function requirePostJson(): array
{
    header('Access-Control-Allow-Methods: POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
    if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') http_response_json(405, ['ok' => false, 'error' => 'Método no permitido.']);
    if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
        http_response_json(415, ['ok' => false, 'error' => 'Se requiere JSON.']);
    }
    $body = file_get_contents('php://input', false, null, 0, 8193);
    if ($body === false || strlen($body) > 8192) http_response_json(413, ['ok' => false, 'error' => 'Solicitud demasiado grande.']);
    $payload = json_decode($body, true);
    if (!is_array($payload)) http_response_json(400, ['ok' => false, 'error' => 'JSON inválido.']);
    return $payload;
}

function validateEndpoint(mixed $value): string
{
    if (!is_string($value) || strlen($value) > 2048 || !filter_var($value, FILTER_VALIDATE_URL)) {
        http_response_json(400, ['ok' => false, 'error' => 'Endpoint inválido.']);
    }
    $parts = parse_url($value);
    $host = strtolower($parts['host'] ?? '');
    $allowed = ['fcm.googleapis.com', 'push.services.mozilla.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'];
    $allowedHost = in_array($host, $allowed, true) || str_ends_with($host, '.notify.windows.com');
    if (($parts['scheme'] ?? '') !== 'https' || !$allowedHost || isset($parts['user']) || isset($parts['pass'])) {
        http_response_json(400, ['ok' => false, 'error' => 'Proveedor push no permitido.']);
    }
    return $value;
}
