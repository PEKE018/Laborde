<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/../api/admin/common.php';

function readHiddenPassword(string $prompt): string
{
    $interactive = function_exists('stream_isatty')
        ? @stream_isatty(STDIN)
        : (function_exists('posix_isatty') && @posix_isatty(STDIN));
    if (PHP_OS_FAMILY === 'Windows' || !$interactive || !function_exists('exec')) {
        throw new RuntimeException('Ejecutá esta herramienta en una terminal interactiva segura para ocultar la contraseña.');
    }
    $output = [];
    $disableStatus = 1;
    exec('stty -echo 2>/dev/null', $output, $disableStatus);
    if ($disableStatus !== 0) {
        throw new RuntimeException('No se pudo ocultar el ingreso de la contraseña en esta terminal.');
    }
    fwrite(STDOUT, $prompt);
    try { $value = trim((string) fgets(STDIN)); }
    finally {
        $output = [];
        $restoreStatus = 1;
        exec('stty echo 2>/dev/null', $output, $restoreStatus);
        fwrite(STDOUT, PHP_EOL);
        if ($restoreStatus !== 0) {
            throw new RuntimeException('No se pudo restaurar el eco de la terminal. Cerrá la sesión y avisá al administrador.');
        }
    }
    return $value;
}

function readPasswordFromPipe(): string
{
    $value = fgets(STDIN);
    if ($value === false) throw new RuntimeException('No se recibieron las dos contraseñas por stdin.');
    return rtrim($value, "\r\n");
}

$passwordFromPipe = $argc === 5 && ($argv[4] ?? '') === '--password-stdin';
if ($argc !== 4 && !$passwordFromPipe) {
    fwrite(STDERR, "Uso: php cron/create-admin.php correo@laborde.gob.ar \"Nombre\" superadmin|municipio|salud|hospital|noticias|agenda|AREA,AREA [--password-stdin]\n");
    exit(2);
}

$email = strtolower(trim($argv[1]));
$name = trim($argv[2]);
$scope = strtolower(trim($argv[3]));
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 190 || $name === '' || strlen($name) > 120) {
    fwrite(STDERR, "Correo o nombre inválido.\n");
    exit(2);
}

$aliases = [
    'municipio' => ['site'],
    'salud' => ['hoy', 'medicamentos'],
    'hospital' => ['medicamentos'],
    'noticias' => ['noticias'],
    'agenda' => ['eventos'],
];
$superadmin = $scope === 'superadmin';
$areas = [];
if (!$superadmin) {
    foreach (explode(',', $scope) as $part) {
        $part = trim($part);
        $areas = array_merge($areas, $aliases[$part] ?? (in_array($part, ADMIN_AREAS, true) ? [$part] : []));
        if (!isset($aliases[$part]) && !in_array($part, ADMIN_AREAS, true)) {
            fwrite(STDERR, "Área desconocida: {$part}\n");
            exit(2);
        }
    }
    $areas = array_values(array_unique($areas));
    if (!$areas) {
        fwrite(STDERR, "Asigná al menos un área válida.\n");
        exit(2);
    }
}

try {
    $db = getConnection();
    $total = (int) $db->query('SELECT COUNT(*) AS total FROM admin_users')->fetch_assoc()['total'];
    if ($total === 0 && !$superadmin) {
        throw new RuntimeException('La primera cuenta debe ser superadmin.');
    }
    if ($passwordFromPipe) {
        $password = readPasswordFromPipe();
        $confirmation = readPasswordFromPipe();
    } else {
        $password = readHiddenPassword('Contraseña inicial (mínimo 12 caracteres): ');
        $confirmation = readHiddenPassword('Repetí la contraseña: ');
    }
    if (strlen($password) < 12 || strlen($password) > 1024 || !hash_equals($password, $confirmation)) {
        throw new RuntimeException('La contraseña debe tener al menos 12 caracteres y coincidir.');
    }
    $hash = password_hash($password, PASSWORD_DEFAULT);
    if (!is_string($hash)) throw new RuntimeException('No se pudo proteger la contraseña.');

    $db->begin_transaction();
    $stmt = $db->prepare('INSERT INTO admin_users (email, display_name, password_hash, is_superadmin) VALUES (?, ?, ?, ?)');
    $superadminFlag = $superadmin ? 1 : 0;
    $stmt->bind_param('sssi', $email, $name, $hash, $superadminFlag);
    $stmt->execute();
    $userId = (int) $db->insert_id;
    if ($areas) {
        $stmt = $db->prepare('INSERT INTO admin_user_areas (user_id, area_key, can_write) VALUES (?, ?, 1)');
        foreach ($areas as $area) {
            $stmt->bind_param('is', $userId, $area);
            $stmt->execute();
        }
    }
    $db->commit();
    fwrite(STDOUT, "Cuenta creada para {$email}. La contraseña no se imprimió.\n");
} catch (Throwable $error) {
    if (isset($db) && $db instanceof mysqli) $db->rollback();
    fwrite(STDERR, 'No se pudo crear la cuenta: ' . $error->getMessage() . "\n");
    exit(1);
}
