<?php

declare(strict_types=1);

date_default_timezone_set('America/Argentina/Cordoba');

// Optional account-private config, outside public_html, shared by web PHP and CLI.
$privateConfigPath = dirname(__DIR__, 2) . '/laborde-private.php';
$privateConfig = [];
if (is_file($privateConfigPath)) {
    $loadedPrivateConfig = require $privateConfigPath;
    if (!is_array($loadedPrivateConfig)) {
        throw new RuntimeException('La configuración privada de Laborde debe devolver un array.');
    }
    $privateConfig = $loadedPrivateConfig;
}
$GLOBALS['LABORDE_PRIVATE_CONFIG'] = $privateConfig;

function env(string $key, mixed $default = null): mixed
{
    $value = getenv($key);
    if ($value === false || $value === null || $value === '') {
        $value = $_ENV[$key] ?? $_SERVER[$key] ?? null;
    }
    if ($value === null || $value === '') {
        $value = $GLOBALS['LABORDE_PRIVATE_CONFIG'][$key] ?? $default;
    }
    return $value;
}

define('DB_HOST', env('DB_HOST', 'localhost'));
define('DB_PORT', (int) env('DB_PORT', 3306));
define('DB_NAME', env('DB_NAME', 'v3labordegob_v3'));
define('DB_USER', env('DB_USER', 'v3labordegob_v3'));
define('DB_PASS', env('DB_PASS', ''));
define('SITE_URL', env('SITE_URL', 'https://v3.laborde.gob.ar'));
define('PUSH_SUBJECT', env('PUSH_SUBJECT', 'mailto:municipio@laborde.gob.ar'));
define('PUSH_PUBLIC_KEY', env('PUSH_PUBLIC_KEY', ''));
define('PUSH_PRIVATE_KEY', env('PUSH_PRIVATE_KEY', ''));
// Formulario "Enviar CV" (Oficina de Empleo): ver api/enviar-cv.php.
define('CV_DESTINATION_EMAIL', (string) env('CV_DESTINATION_EMAIL', ''));
define('CV_FROM_EMAIL', (string) env('CV_FROM_EMAIL', 'no-responder@' . (parse_url(SITE_URL, PHP_URL_HOST) ?: 'localhost')));

if (!function_exists('http_response_json')) {
    function http_response_json(int $status, array $payload): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }
}
