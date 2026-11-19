<?php

declare(strict_types=1);

require_once __DIR__ . '/common.php';
admin_session_start();
$user = admin_require_user();
admin_require_method('POST');
admin_require_csrf();
admin_require_area($user, 'site', true);

$contentLength = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
if ($contentLength > 27 * 1024 * 1024) {
    admin_json(413, ['ok' => false, 'error' => 'El PDF supera el límite de 25 MB.']);
}

$year = filter_var($_POST['year'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 2017, 'max_range' => 2100]]);
if ($year === false || $year === null) {
    admin_json(400, ['ok' => false, 'error' => 'El año del documento no es válido.']);
}

$file = $_FILES['file'] ?? null;
if (!is_array($file)) admin_json(400, ['ok' => false, 'error' => 'Seleccioná un archivo PDF.']);
$uploadError = (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE);
if ($uploadError !== UPLOAD_ERR_OK) {
    $message = in_array($uploadError, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)
        ? 'El hosting rechazó el PDF por superar su límite de carga.'
        : ($uploadError === UPLOAD_ERR_PARTIAL ? 'La carga quedó incompleta. Intentá nuevamente.' : 'No se pudo recibir el PDF.');
    admin_json($uploadError === UPLOAD_ERR_INI_SIZE || $uploadError === UPLOAD_ERR_FORM_SIZE ? 413 : 400, ['ok' => false, 'error' => $message]);
}

$tmp = (string) ($file['tmp_name'] ?? '');
$size = (int) ($file['size'] ?? 0);
if ($tmp === '' || !is_uploaded_file($tmp) || $size < 1 || $size > 25 * 1024 * 1024) {
    admin_json(400, ['ok' => false, 'error' => 'El PDF está vacío, supera 25 MB o no es válido.']);
}
if (!class_exists('finfo')) {
    admin_json(503, ['ok' => false, 'error' => 'El hosting necesita habilitar PHP Fileinfo para validar los PDF.']);
}

$finfo = new finfo(FILEINFO_MIME_TYPE);
$mime = (string) $finfo->file($tmp);
$header = (string) file_get_contents($tmp, false, null, 0, 8);
if ($mime !== 'application/pdf' || !str_starts_with($header, '%PDF-')) {
    admin_json(415, ['ok' => false, 'error' => 'El archivo seleccionado no es un PDF válido.']);
}

$now = time();
$history = array_values(array_filter(
    $_SESSION['municipal_document_upload_history'] ?? [],
    static fn($at): bool => is_int($at) && $at > $now - 3600
));
if (count($history) >= 100) {
    admin_json(429, ['ok' => false, 'error' => 'Se alcanzó el máximo temporal de 100 PDF por hora.']);
}

$directory = dirname(__DIR__, 2) . '/assets/img/PDFs/' . $year;
if (!is_dir($directory) && !mkdir($directory, 0755, true) && !is_dir($directory)) {
    admin_json(500, ['ok' => false, 'error' => 'No se pudo crear la carpeta de documentos.']);
}
if (!is_writable($directory)) {
    admin_json(500, ['ok' => false, 'error' => 'La carpeta de documentos no tiene permiso de escritura para PHP.']);
}

$name = 'documento-' . $year . '-' . bin2hex(random_bytes(16)) . '.pdf';
$destination = $directory . '/' . $name;
if (!move_uploaded_file($tmp, $destination)) {
    admin_json(500, ['ok' => false, 'error' => 'No se pudo guardar el PDF en el servidor.']);
}
@chmod($destination, 0644);
$_SESSION['municipal_document_upload_history'] = [...$history, $now];

try {
    admin_audit((int) $user['id'], 'municipal_document_upload', 'site', ['year' => $year, 'size' => $size]);
} catch (Throwable $error) {
    error_log('Municipal document upload audit failed: ' . $error->getMessage());
}

admin_json(201, [
    'ok' => true,
    'file' => 'assets/img/PDFs/' . $year . '/' . $name,
    'size' => $size,
]);
