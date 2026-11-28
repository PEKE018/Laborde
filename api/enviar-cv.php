<?php

declare(strict_types=1);

/**
 * Recibe el formulario "Enviar CV" de la Oficina de Empleo (tramite.html?id=empleo).
 *
 * DÓNDE LLEGA EL CV:
 *   Todo el destino está en la función entregarCv() de más abajo. Por defecto envía un
 *   e-mail (con el archivo adjunto) a CV_DESTINATION_EMAIL, que se define en
 *   laborde-private.php (fuera de public_html) o como variable de entorno:
 *       'CV_DESTINATION_EMAIL' => 'empleo@ejemplo.gob.ar',
 *   Si querés guardarlo en la base de datos, en Drive, etc., cambiá solo entregarCv().
 */

require_once __DIR__ . '/db.php';

const CV_MAX_BYTES = 5 * 1024 * 1024;
const CV_MAX_POR_HORA = 5;
// Tipos permitidos: extensión => [tipo MIME para el adjunto, firma inicial del archivo].
const CV_TIPOS = [
    'pdf' => ['application/pdf', "%PDF"],
    'doc' => ['application/msword', "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1"],
    'docx' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', "PK\x03\x04"],
];

requireSameOrigin();
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    http_response_json(405, ['ok' => false, 'error' => 'Método no permitido.']);
}

try {
    // Campo trampa: las personas no lo ven, los bots sí lo completan.
    if (trim((string) ($_POST['sitio_web'] ?? '')) !== '') {
        http_response_json(200, ['ok' => true]);
    }

    verificarLimite();

    $nombre = limpiar($_POST['nombre'] ?? '', 120);
    $telefono = limpiar($_POST['telefono'] ?? '', 40);
    $email = limpiar($_POST['email'] ?? '', 160);
    $experiencia = limpiarTexto($_POST['experiencia'] ?? '', 5000);

    if (largo($nombre) < 3) {
        http_response_json(422, ['ok' => false, 'error' => 'Ingresá tu nombre y apellido.']);
    }
    if (!preg_match('/^[0-9+()\-\s.]{6,40}$/', $telefono)) {
        http_response_json(422, ['ok' => false, 'error' => 'Ingresá un teléfono de contacto válido.']);
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        http_response_json(422, ['ok' => false, 'error' => 'Ingresá un correo electrónico válido.']);
    }

    $archivo = validarArchivo($_FILES['archivo'] ?? null);
    if ($experiencia === '' && $archivo === null) {
        http_response_json(422, ['ok' => false, 'error' => 'Contanos tu experiencia o adjuntá tu CV.']);
    }

    registrarEnvio();
    entregarCv([
        'nombre' => $nombre,
        'telefono' => $telefono,
        'email' => $email,
        'experiencia' => $experiencia,
    ], $archivo);

    http_response_json(200, ['ok' => true]);
} catch (Throwable $error) {
    error_log('Enviar CV: ' . $error->getMessage());
    http_response_json(500, ['ok' => false, 'error' => 'No pudimos enviar tu CV. Probá de nuevo en unos minutos.']);
}

/** Largo y recorte por caracteres (UTF-8) sin depender de la extensión mbstring. */
function largo(string $text): int
{
    return count(preg_split('//u', $text, -1, PREG_SPLIT_NO_EMPTY) ?: []);
}

function cortar(string $text, int $max): string
{
    return implode('', array_slice(preg_split('//u', $text, -1, PREG_SPLIT_NO_EMPTY) ?: [], 0, $max));
}

/** Texto de una línea, sin caracteres de control (evita inyección de encabezados de e-mail). */
function limpiar(mixed $value, int $max): string
{
    $text = is_string($value) ? $value : '';
    $text = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $text) ?? '';
    return cortar(trim($text), $max);
}

/** Texto multilínea: conserva los saltos de línea. */
function limpiarTexto(mixed $value, int $max): string
{
    $text = is_string($value) ? str_replace("\r\n", "\n", $value) : '';
    $text = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/u', '', $text) ?? '';
    return cortar(trim($text), $max);
}

/** @return array{nombre:string,mime:string,contenido:string}|null */
function validarArchivo(mixed $file): ?array
{
    if (!is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        return null;
    }
    $error = (int) $file['error'];
    if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
        http_response_json(413, ['ok' => false, 'error' => 'El archivo es demasiado pesado. Probá con uno de hasta 5 MB.']);
    }
    if ($error !== UPLOAD_ERR_OK || !is_uploaded_file((string) $file['tmp_name'])) {
        http_response_json(400, ['ok' => false, 'error' => 'No pudimos recibir el archivo. Probá de nuevo.']);
    }
    $size = (int) $file['size'];
    if ($size <= 0 || $size > CV_MAX_BYTES) {
        http_response_json(413, ['ok' => false, 'error' => 'El archivo debe pesar hasta 5 MB.']);
    }

    $extension = strtolower(pathinfo((string) $file['name'], PATHINFO_EXTENSION));
    if (!isset(CV_TIPOS[$extension])) {
        http_response_json(415, ['ok' => false, 'error' => 'El archivo debe ser PDF, DOC o DOCX.']);
    }
    [$mime, $firma] = CV_TIPOS[$extension];

    $contenido = file_get_contents($file['tmp_name']);
    if ($contenido === false) {
        throw new RuntimeException('No se pudo leer el archivo subido.');
    }
    if (!str_starts_with($contenido, $firma)) {
        http_response_json(415, ['ok' => false, 'error' => 'El contenido del archivo no coincide con un PDF, DOC o DOCX.']);
    }

    return [
        'nombre' => 'cv-' . date('Ymd-His') . '.' . $extension,
        'mime' => $mime,
        'contenido' => $contenido,
    ];
}

/** @return list<int> envíos de esta IP en la última hora (archivo temporal, sin base de datos). */
function enviosRecientes(string $path): array
{
    if (!is_file($path)) return [];
    $leidos = json_decode((string) file_get_contents($path), true);
    if (!is_array($leidos)) return [];
    return array_values(array_filter($leidos, static fn($t) => is_int($t) && $t > time() - 3600));
}

function archivoLimite(): string
{
    return sys_get_temp_dir() . '/laborde-cv-' . hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? 'desconocida') . '|' . DB_NAME);
}

/** Máximo CV_MAX_POR_HORA envíos por IP y hora. */
function verificarLimite(): void
{
    if (count(enviosRecientes(archivoLimite())) >= CV_MAX_POR_HORA) {
        http_response_json(429, ['ok' => false, 'error' => 'Enviaste varios CV en poco tiempo. Probá de nuevo más tarde.']);
    }
}

/** Solo cuentan los envíos que pasaron la validación. */
function registrarEnvio(): void
{
    $path = archivoLimite();
    $registros = enviosRecientes($path);
    $registros[] = time();
    @file_put_contents($path, json_encode($registros), LOCK_EX);
}

/**
 * ÚNICO PUNTO A MODIFICAR para cambiar a dónde llega el CV.
 *
 * @param array{nombre:string,telefono:string,email:string,experiencia:string} $datos
 * @param array{nombre:string,mime:string,contenido:string}|null $archivo
 */
function entregarCv(array $datos, ?array $archivo): void
{
    $destino = CV_DESTINATION_EMAIL;
    if ($destino === '' || !filter_var($destino, FILTER_VALIDATE_EMAIL)) {
        error_log('Enviar CV: falta configurar CV_DESTINATION_EMAIL.');
        http_response_json(503, ['ok' => false, 'error' => 'El envío de CV todavía no está habilitado. Podés acercarte a la Oficina de Empleo.']);
    }

    $asunto = 'Nuevo CV desde la web: ' . $datos['nombre'];
    $texto = "Se recibió un CV desde la web de la Municipalidad de Laborde.\n\n"
        . 'Nombre y apellido: ' . $datos['nombre'] . "\n"
        . 'Teléfono: ' . $datos['telefono'] . "\n"
        . 'Correo electrónico: ' . $datos['email'] . "\n"
        . 'Fecha: ' . date('d/m/Y H:i') . "\n\n"
        . "Experiencia / currículum / profesión:\n"
        . ($datos['experiencia'] !== '' ? $datos['experiencia'] : '(sin texto, ver archivo adjunto)') . "\n"
        . ($archivo ? "\nArchivo adjunto: " . $archivo['nombre'] . "\n" : '');

    $limite = 'cv_' . bin2hex(random_bytes(12));
    $cabeceras = [
        'From: Web Municipalidad de Laborde <' . CV_FROM_EMAIL . '>',
        'Reply-To: ' . $datos['email'],
        'MIME-Version: 1.0',
        'Content-Type: multipart/mixed; boundary="' . $limite . '"',
    ];
    $cuerpo = '--' . $limite . "\r\n"
        . "Content-Type: text/plain; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($texto)) . "\r\n";
    if ($archivo) {
        $cuerpo .= '--' . $limite . "\r\n"
            . 'Content-Type: ' . $archivo['mime'] . '; name="' . $archivo['nombre'] . "\"\r\n"
            . "Content-Transfer-Encoding: base64\r\n"
            . 'Content-Disposition: attachment; filename="' . $archivo['nombre'] . "\"\r\n\r\n"
            . chunk_split(base64_encode($archivo['contenido'])) . "\r\n";
    }
    $cuerpo .= '--' . $limite . "--\r\n";

    $asuntoCodificado = '=?UTF-8?B?' . base64_encode($asunto) . '?=';
    if (!mail($destino, $asuntoCodificado, $cuerpo, implode("\r\n", $cabeceras))) {
        throw new RuntimeException('mail() devolvió false.');
    }
}
