<?php

declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('log_errors', '1');
ob_start();
register_shutdown_function(static function (): void {
    $error = error_get_last();
    if (!$error || !in_array($error['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR], true)) return;
    error_log('News media upload fatal: ' . $error['message'] . ' in ' . $error['file'] . ':' . $error['line']);
    $detail = 'PHP encontró un error fatal al procesar la carga. Código de diagnóstico: UPLOAD_FATAL.';
    $message = (string) $error['message'];
    if (stripos($message, 'mysqli_sql_exception') !== false || stripos($message, 'mysqli->__construct') !== false) {
        $detail = 'PHP no pudo conectar con MariaDB al validar la sesión. Revisá DB_HOST, DB_NAME, DB_USER, DB_PASS y los permisos del usuario de base. Código: UPLOAD_DB.';
    } elseif (stripos($message, 'permission denied') !== false || stripos($message, 'move_uploaded_file') !== false || stripos($message, 'mkdir') !== false) {
        $detail = 'PHP no pudo escribir en la carpeta de medios. Revisá los permisos de assets/img/noticias y assets/media/noticias. Código: UPLOAD_PERMISSIONS.';
    } elseif (stripos($message, 'finfo') !== false || stripos($message, 'FILEINFO') !== false) {
        $detail = 'El hosting no pudo validar el archivo con Fileinfo. Revisá que la extensión PHP Fileinfo esté habilitada. Código: UPLOAD_FILEINFO.';
    } elseif (stripos($message, 'disk_free_space') !== false) {
        $detail = 'PHP no pudo comprobar el espacio disponible del hosting. Revisá el espacio de la cuenta. Código: UPLOAD_DISK.';
    }
    while (ob_get_level() > 0) @ob_end_clean();
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
    }
    echo json_encode(['ok' => false, 'error' => $detail], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
});

require_once __DIR__ . '/common.php';
admin_session_start();
$user = admin_require_user();
admin_require_method('POST');
admin_require_csrf();
admin_require_area($user, 'noticias', true);

$contentLength = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
if ($contentLength > 55 * 1024 * 1024) {
    admin_json(413, ['ok' => false, 'error' => 'El archivo supera el límite de 50 MB para videos.']);
}
$file = $_FILES['file'] ?? null;
if (!is_array($file)) {
    admin_json(400, ['ok' => false, 'error' => 'No llegó ningún archivo. Revisá el límite de carga del hosting.']);
}
$uploadError = (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE);
if ($uploadError !== UPLOAD_ERR_OK) {
    $message = in_array($uploadError, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)
        ? 'El hosting rechazó el archivo por superar su límite PHP. Aumentá upload_max_filesize y post_max_size.'
        : ($uploadError === UPLOAD_ERR_PARTIAL ? 'La carga quedó incompleta. Probá de nuevo con una conexión estable.' : 'No se pudo recibir el archivo.');
    admin_json($uploadError === UPLOAD_ERR_INI_SIZE || $uploadError === UPLOAD_ERR_FORM_SIZE ? 413 : 400, ['ok' => false, 'error' => $message]);
}
$tmp = (string) ($file['tmp_name'] ?? '');
$size = (int) ($file['size'] ?? 0);
if ($tmp === '' || !is_uploaded_file($tmp) || $size < 1) admin_json(400, ['ok' => false, 'error' => 'El archivo recibido no es válido.']);
if (!class_exists('finfo')) admin_json(503, ['ok' => false, 'error' => 'El hosting necesita habilitar la extensión PHP Fileinfo para validar las cargas.']);

$finfo = new finfo(FILEINFO_MIME_TYPE);
$mime = (string) $finfo->file($tmp);
$header = (string) file_get_contents($tmp, false, null, 0, 16);
$kind = '';
$extension = '';
$maxImage = 10 * 1024 * 1024;
$maxVideo = 50 * 1024 * 1024;

if ($size <= $maxImage && $mime === 'image/jpeg' && str_starts_with($header, "\xFF\xD8\xFF")) {
    $kind = 'image'; $extension = 'jpg';
} elseif ($size <= $maxImage && $mime === 'image/png' && str_starts_with($header, "\x89PNG\r\n\x1A\n")) {
    $kind = 'image'; $extension = 'png';
} elseif ($size <= $maxImage && $mime === 'image/webp' && substr($header, 0, 4) === 'RIFF' && substr($header, 8, 4) === 'WEBP') {
    $kind = 'image'; $extension = 'webp';
} elseif ($size <= $maxImage && $mime === 'image/avif' && substr($header, 4, 4) === 'ftyp' && str_contains(substr($header, 8), 'avif')) {
    $kind = 'image'; $extension = 'avif';
} elseif ($size <= $maxVideo && in_array($mime, ['video/mp4', 'application/mp4'], true) && substr($header, 4, 4) === 'ftyp') {
    $kind = 'video'; $extension = 'mp4';
} elseif ($size <= $maxVideo && $mime === 'video/webm' && str_starts_with($header, "\x1A\x45\xDF\xA3")) {
    $kind = 'video'; $extension = 'webm';
} elseif ($size <= $maxVideo && $mime === 'video/quicktime' && substr($header, 4, 4) === 'ftyp') {
    $kind = 'video'; $extension = 'mov';
}

if ($kind === '') admin_json(415, ['ok' => false, 'error' => 'Tipo no admitido o archivo inválido. Imágenes: JPG, PNG, WebP o AVIF (10 MB). Videos: MP4, WebM o MOV (50 MB).']);

$now = time();
$history = array_values(array_filter($_SESSION['news_upload_history'] ?? [], static fn($at) => is_int($at) && $at > $now - 3600));
if (count($history) >= 30) admin_json(429, ['ok' => false, 'error' => 'Se alcanzó el máximo temporal de 30 archivos por hora.']);

$assetRoot = dirname(__DIR__, 2) . '/assets';
$uploadDir = $kind === 'image' ? $assetRoot . '/img/noticias' : $assetRoot . '/media/noticias';
if (!is_dir($uploadDir) && !mkdir($uploadDir, 0755, true) && !is_dir($uploadDir)) {
    admin_json(500, ['ok' => false, 'error' => 'No se pudo crear la carpeta de medios. Revisá los permisos del hosting.']);
}
if (!is_writable($uploadDir)) admin_json(500, ['ok' => false, 'error' => 'La carpeta de medios no tiene permiso de escritura para PHP.']);
$name = gmdate('YmdHis') . '-' . bin2hex(random_bytes(16)) . '.' . $extension;
$destination = $uploadDir . '/' . $name;
if (!move_uploaded_file($tmp, $destination)) admin_json(500, ['ok' => false, 'error' => 'No se pudo guardar el archivo. Revisá los permisos del hosting.']);
@chmod($destination, 0644);
$_SESSION['news_upload_history'] = [...$history, $now];
try { admin_audit((int) $user['id'], 'news_media_upload', 'noticias', ['kind' => $kind, 'size' => $size]); }
catch (Throwable $error) { error_log('News media audit failed: ' . $error->getMessage()); }
admin_json(201, ['ok' => true, 'kind' => $kind, 'name' => $name, 'mime' => $mime, 'size' => $size]);
