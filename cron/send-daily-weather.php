<?php

declare(strict_types=1);

require_once __DIR__ . '/../api/config.php';
require_once __DIR__ . '/../api/db.php';

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
if (!is_file(__DIR__ . '/../vendor/autoload.php')) {
    fwrite(STDERR, "Falta vendor/autoload.php. Instalá las dependencias con Composer en un entorno PHP compatible.\n");
    exit(1);
}
require_once __DIR__ . '/../vendor/autoload.php';

require_once __DIR__ . '/push-delivery.php';

const WEATHER_TIMEZONE = 'America/Argentina/Cordoba';
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=-33.156&longitude=-62.850&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=America%2FArgentina%2FCordoba&forecast_days=1';

function weatherFromApi(): array
{
    if (!function_exists('curl_init')) throw new RuntimeException('El servidor no tiene habilitada la extensión PHP cURL.');
    $curl = curl_init(WEATHER_URL);
    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_HTTPHEADER => ['Accept: application/json'],
        CURLOPT_USERAGENT => 'LabordeDailyWeatherPush/1.0',
    ]);
    $response = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_HTTP_CODE);
    $error = curl_error($curl);
    curl_close($curl);
    if (!is_string($response) || $status !== 200) throw new RuntimeException("Open-Meteo falló (HTTP {$status}): " . ($error ?: 'respuesta no disponible'));

    try { $data = json_decode($response, true, 32, JSON_THROW_ON_ERROR); }
    catch (JsonException $e) { throw new RuntimeException('Open-Meteo devolvió JSON inválido.', 0, $e); }
    $temperature = $data['current']['temperature_2m'] ?? null;
    $code = $data['current']['weather_code'] ?? null;
    $conditions = [
        0 => 'despejado', 1 => 'mayormente despejado', 2 => 'parcialmente nublado', 3 => 'nublado',
        45 => 'niebla', 48 => 'niebla', 51 => 'llovizna', 53 => 'llovizna', 55 => 'llovizna',
        56 => 'llovizna helada', 57 => 'llovizna helada', 61 => 'lluvia débil', 63 => 'lluvia',
        65 => 'lluvia intensa', 66 => 'lluvia helada', 67 => 'lluvia helada', 71 => 'nieve débil',
        73 => 'nieve', 75 => 'nieve intensa', 77 => 'granizo menudo', 80 => 'chaparrones débiles',
        81 => 'chaparrones', 82 => 'chaparrones intensos', 85 => 'chaparrones de nieve',
        86 => 'chaparrones de nieve intensos', 95 => 'tormenta', 96 => 'tormenta con granizo',
        99 => 'tormenta intensa con granizo',
    ];
    if (!is_numeric($temperature) || !is_finite((float) $temperature) || !is_int($code) || !isset($conditions[$code])) {
        throw new RuntimeException('Open-Meteo no devolvió temperatura y condición válidas; no se enviará un dato inventado.');
    }
    $daily = $data['daily'] ?? [];
    $optional = static function (mixed $value, bool $percent = false): string {
        if (!is_numeric($value) || !is_finite((float) $value)) return 'sin dato';
        $number = (float) $value;
        if ($percent && ($number < 0 || $number > 100)) return 'sin dato';
        return (string) round($number) . ($percent ? '%' : '');
    };
    return [
        'temperature' => (string) round((float) $temperature),
        'condition' => $conditions[$code],
        'maximum' => $optional($daily['temperature_2m_max'] ?? null),
        'minimum' => $optional($daily['temperature_2m_min'] ?? null),
        'precipitation_probability' => $optional($daily['precipitation_probability_max'] ?? null, true),
    ];
}

function renderNotification(array $weather): array
{
    $config = require __DIR__ . '/../api/notification-config.php';
    if (!is_string($config['title'] ?? null) || trim($config['title']) === '' || strlen($config['title']) > 120 ||
        !is_string($config['message'] ?? null) || trim($config['message']) === '' || strlen($config['message']) > 800) {
        throw new RuntimeException('El título o mensaje de api/notification-config.php no es válido.');
    }
    $link = filter_var($config['link'] ?? null, FILTER_VALIDATE_URL);
    if (!$link || parse_url($link, PHP_URL_SCHEME) !== 'https' || parse_url($link, PHP_URL_HOST) !== parse_url(SITE_URL, PHP_URL_HOST)) {
        throw new RuntimeException('El enlace debe ser HTTPS y pertenecer al sitio configurado.');
    }
    $body = preg_replace_callback('/\{([a-z_]+)\}/', static function (array $match) use ($weather): string {
        if (!array_key_exists($match[1], $weather)) throw new RuntimeException('Campo meteorológico desconocido: ' . $match[0]);
        return $weather[$match[1]];
    }, $config['message']);
    if (preg_match('/\{[^}]+\}/', $body)) throw new RuntimeException('Quedó un campo sin reemplazar en el mensaje.');
    return ['title' => $config['title'], 'body' => $body, 'link' => $link];
}

$mode = array_slice($argv, 1);
$checkOnly = $mode === ['--check'];
$scheduled = $mode === ['--scheduled'];
$manual = $mode === ['--send-now', '--confirm-all-subscribers'];
if (!$checkOnly && !$scheduled && !$manual) {
    fwrite(STDERR, "Comprobación sin envío: php cron/send-daily-weather.php --check\nUso manual: php cron/send-daily-weather.php --send-now --confirm-all-subscribers\nEjecución programada: php cron/send-daily-weather.php --scheduled\n");
    exit(2);
}

if ($checkOnly) {
    try {
        if (PHP_VERSION_ID < 80100) throw new RuntimeException('Se requiere PHP 8.1 o posterior en CLI.');
        foreach (['mysqli', 'curl', 'mbstring', 'openssl'] as $extension) {
            if (!extension_loaded($extension)) throw new RuntimeException("Falta la extensión PHP {$extension} en CLI.");
        }
        if (PUSH_PUBLIC_KEY === '' || PUSH_PRIVATE_KEY === '') {
            throw new RuntimeException('Faltan las claves VAPID en el entorno PHP CLI.');
        }
        $webPush = new \Minishlink\WebPush\WebPush(['VAPID' => [
            'subject' => PUSH_SUBJECT,
            'publicKey' => PUSH_PUBLIC_KEY,
            'privateKey' => PUSH_PRIVATE_KEY,
        ]]);
        unset($webPush);

        requirePushTables();
        $weather = weatherFromApi();
        renderNotification($weather);
        $row = getConnection()->query('SELECT COUNT(*) AS total FROM push_subscriptions')->fetch_assoc();
        fwrite(STDOUT, "Preflight OK: PHP CLI " . PHP_VERSION . ", extensiones disponibles, dependencias cargadas, VAPID configurado, MariaDB y tablas accesibles, Open-Meteo responde.\n");
        fwrite(STDOUT, 'Suscripciones activas registradas: ' . (int) ($row['total'] ?? 0) . "\n");
        exit(0);
    } catch (Throwable $error) {
        fwrite(STDERR, 'Preflight fallido: ' . $error->getMessage() . "\n");
        exit(1);
    }
}

$db = null;
$lockHeld = false;
$runDate = (new DateTimeImmutable('now', new DateTimeZone(WEATHER_TIMEZONE)))->format('Y-m-d');
try {
    requirePushTables();
    $db = getConnection();
    if ($scheduled) {
        $lock = $db->query("SELECT GET_LOCK('laborde_daily_weather_push', 0) AS acquired")->fetch_assoc();
        if ((int) ($lock['acquired'] ?? 0) !== 1) throw new RuntimeException('Ya hay un envío diario en ejecución; este ciclo se omite.');
        $lockHeld = true;
        $stmt = $db->prepare("SELECT status FROM push_notification_runs WHERE run_date = ?");
        $stmt->bind_param('s', $runDate);
        $stmt->execute();
        $existing = $stmt->get_result()->fetch_assoc();
        if (($existing['status'] ?? '') === 'sent') {
            fwrite(STDOUT, "Ya se completó el envío del día {$runDate}; se omite para evitar duplicados.\n");
            exit(0);
        }
        $stmt = $db->prepare("INSERT INTO push_notification_runs (run_date, status, started_at) VALUES (?, 'sending', CURRENT_TIMESTAMP) ON DUPLICATE KEY UPDATE status = 'sending', started_at = CURRENT_TIMESTAMP, finished_at = NULL, success_count = 0, failure_count = 0, error_message = NULL");
        $stmt->bind_param('s', $runDate);
        $stmt->execute();
    }

    $notification = renderNotification(weatherFromApi());
    $counts = pushNotificationToAll($notification);
    if ($scheduled) {
        $stmt = $db->prepare("UPDATE push_notification_runs SET status = 'sent', success_count = ?, failure_count = ?, finished_at = CURRENT_TIMESTAMP WHERE run_date = ?");
        $stmt->bind_param('iis', $counts['success'], $counts['failure'], $runDate);
        $stmt->execute();
    }
    fwrite(STDOUT, sprintf("Envío finalizado: %d exitosos, %d fallidos%s.\n", $counts['success'], $counts['failure'], $manual ? ' (manual)' : ''));
    exit($counts['failure'] > 0 ? 1 : 0);
} catch (Throwable $error) {
    error_log('Daily weather push: ' . $error->getMessage());
    if ($scheduled && $db instanceof mysqli) {
        try {
            $stmt = $db->prepare("UPDATE push_notification_runs SET status = 'failed', error_message = ?, finished_at = CURRENT_TIMESTAMP WHERE run_date = ?");
            $message = substr($error->getMessage(), 0, 500);
            $stmt->bind_param('ss', $message, $runDate);
            $stmt->execute();
        } catch (Throwable) { /* conservar el error original en el log */ }
    }
    fwrite(STDERR, $error->getMessage() . "\n");
    exit(1);
} finally {
    if ($lockHeld && $db instanceof mysqli) $db->query("SELECT RELEASE_LOCK('laborde_daily_weather_push')");
}
