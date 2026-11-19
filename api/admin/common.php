<?php

declare(strict_types=1);

require_once __DIR__ . '/../db.php';

const ADMIN_AREAS = ['site', 'hoy', 'eventos', 'noticias', 'medicamentos'];

function admin_json(int $status, array $payload, string $cacheControl = 'no-store'): never
{
    if (ob_get_level() > 0) ob_clean();
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: ' . $cacheControl);
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function admin_session_start(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) return;
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('laborde_admin');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/api/admin',
        'secure' => parse_url(SITE_URL, PHP_URL_SCHEME) === 'https',
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();
}

function admin_require_origin(): void
{
    $origin = rtrim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''), '/');
    if ($origin === '' || !hash_equals(rtrim(SITE_URL, '/'), $origin)) {
        admin_json(403, ['ok' => false, 'error' => 'Origen no permitido.']);
    }
}

function admin_require_method(string $method): void
{
    if (strtoupper($_SERVER['REQUEST_METHOD'] ?? '') !== strtoupper($method)) {
        header('Allow: ' . strtoupper($method));
        admin_json(405, ['ok' => false, 'error' => 'Método no permitido.']);
    }
}

function admin_read_json(int $maxBytes = 2097152): array
{
    if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
        admin_json(415, ['ok' => false, 'error' => 'Se requiere una solicitud JSON.']);
    }
    $body = file_get_contents('php://input', false, null, 0, $maxBytes + 1);
    if (!is_string($body) || strlen($body) > $maxBytes) {
        admin_json(413, ['ok' => false, 'error' => 'La solicitud supera el tamaño permitido.']);
    }
    try { $payload = json_decode($body, true, 64, JSON_THROW_ON_ERROR); }
    catch (JsonException) { admin_json(400, ['ok' => false, 'error' => 'JSON inválido.']); }
    if (!is_array($payload)) admin_json(400, ['ok' => false, 'error' => 'El cuerpo JSON debe ser un objeto.']);
    return $payload;
}

function admin_csrf_token(): string
{
    if (!isset($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function admin_require_csrf(): void
{
    admin_require_origin();
    $provided = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    $stored = (string) ($_SESSION['csrf_token'] ?? '');
    if ($provided === '' || $stored === '' || !hash_equals($stored, $provided)) {
        admin_json(419, ['ok' => false, 'error' => 'La sesión venció. Iniciá sesión nuevamente.']);
    }
}

function admin_current_user(): ?array
{
    $id = $_SESSION['admin_user_id'] ?? null;
    if (!is_int($id) && !ctype_digit((string) $id)) return null;
    $stmt = getConnection()->prepare('SELECT id, email, display_name, is_superadmin, is_active, credential_version FROM admin_users WHERE id = ? LIMIT 1');
    $id = (int) $id;
    $stmt->bind_param('i', $id);
    $stmt->execute();
    $user = $stmt->get_result()->fetch_assoc();
    $sessionCredentialVersion = (int) ($_SESSION['admin_credential_version'] ?? 0);
    if (!$user || !(int) $user['is_active'] || (int) $user['credential_version'] !== $sessionCredentialVersion) {
        $_SESSION = [];
        session_destroy();
        return null;
    }
    $areas = [];
    $stmt = getConnection()->prepare('SELECT area_key, can_write FROM admin_user_areas WHERE user_id = ?');
    $stmt->bind_param('i', $id);
    $stmt->execute();
    foreach ($stmt->get_result()->fetch_all(MYSQLI_ASSOC) as $row) {
        if (in_array($row['area_key'], ADMIN_AREAS, true)) $areas[$row['area_key']] = (bool) $row['can_write'];
    }
    $user['id'] = $id;
    $user['is_superadmin'] = (bool) $user['is_superadmin'];
    $user['areas'] = $areas;
    $user['csrf_token'] = admin_csrf_token();
    unset($user['is_active']);
    return $user;
}

function admin_require_user(): array
{
    admin_session_start();
    $user = admin_current_user();
    if (!$user) admin_json(401, ['ok' => false, 'error' => 'Iniciá sesión para continuar.']);
    return $user;
}

function admin_require_area(array $user, string $area, bool $write = false): void
{
    if (!in_array($area, ADMIN_AREAS, true)) admin_json(404, ['ok' => false, 'error' => 'Área no encontrada.']);
    if ($user['is_superadmin']) return;
    if (!array_key_exists($area, $user['areas']) || ($write && !$user['areas'][$area])) {
        admin_json(403, ['ok' => false, 'error' => 'Tu cuenta no tiene permiso para esta área.']);
    }
}

function admin_audit(int $userId, string $action, ?string $area = null, array $details = []): void
{
    $json = $details ? json_encode($details, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) : null;
    $stmt = getConnection()->prepare('INSERT INTO admin_audit_log (actor_user_id, action, area_key, details_json) VALUES (?, ?, ?, ?)');
    $stmt->bind_param('isss', $userId, $action, $area, $json);
    $stmt->execute();
}

function admin_document_path(string $area): string
{
    $paths = [
        'site' => 'site.json', 'hoy' => 'hoy.json', 'eventos' => 'eventos.json',
        'noticias' => 'noticias.json', 'medicamentos' => 'medicamentos.json',
    ];
    if (!isset($paths[$area])) admin_json(404, ['ok' => false, 'error' => 'Contenido no encontrado.']);
    return dirname(__DIR__, 2) . '/data/' . $paths[$area];
}

function admin_fallback_document(string $area): array
{
    $data = json_decode((string) file_get_contents(admin_document_path($area)), true, 64, JSON_THROW_ON_ERROR);
    if (!is_array($data)) admin_json(500, ['ok' => false, 'error' => 'El archivo de contenido no tiene el formato esperado.']);
    return $data;
}

function admin_merge_site_documents(array $document): array
{
    if (array_key_exists('documentos', $document)) return $document;
    $defaults = json_decode((string) file_get_contents(admin_document_path('site')), true, 64, JSON_THROW_ON_ERROR);
    if (!is_array($defaults) || !is_array($defaults['documentos'] ?? null)) {
        admin_json(500, ['ok' => false, 'error' => 'No se pudo cargar el catálogo de documentos municipales.']);
    }
    $document['documentos'] = $defaults['documentos'];
    return $document;
}

function admin_validate_document(string $area, array $document): void
{
    $required = [
        'site' => ['nombre', 'contacto', 'redes', 'emergencias', 'nav', 'footerLinks', 'documentos'],
        'hoy' => ['farmacia', 'avisos'],
        'eventos' => ['eventos'],
        'noticias' => ['noticias'],
        'medicamentos' => ['productos', 'movimientos'],
    ];
    foreach ($required[$area] as $key) {
        if (!array_key_exists($key, $document)) admin_json(422, ['ok' => false, 'error' => "Falta el campo requerido {$key}."]);
    }
    $listKeys = [
        'site' => ['redes', 'emergencias', 'nav', 'footerLinks', 'documentos'], 'hoy' => ['avisos'],
        'eventos' => ['eventos'], 'noticias' => ['noticias'],
        'medicamentos' => ['productos', 'movimientos'],
    ];
    foreach ($listKeys[$area] as $key) {
        if (!is_array($document[$key]) || !array_is_list($document[$key])) {
            admin_json(422, ['ok' => false, 'error' => "El campo {$key} debe ser una lista."]);
        }
    }
    if ($area === 'site' && !is_array($document['contacto'])) admin_json(422, ['ok' => false, 'error' => 'El contacto debe ser un objeto.']);
    if ($area === 'site') {
        if (count($document['documentos']) > 1000) {
            admin_json(422, ['ok' => false, 'error' => 'El catálogo supera el máximo de 1000 documentos.']);
        }
        $documentIds = [];
        $documentTypes = ['budget', 'balance', 'ordinance'];
        $documentRoot = dirname(__DIR__, 2) . '/';
        foreach ($document['documentos'] as $item) {
            $id = is_array($item) ? ($item['id'] ?? null) : null;
            $type = is_array($item) ? ($item['type'] ?? null) : null;
            $year = is_array($item) ? filter_var($item['year'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 2017, 'max_range' => 2100]]) : false;
            $number = is_array($item) ? ($item['number'] ?? '') : null;
            $title = is_array($item) ? ($item['title'] ?? null) : null;
            $description = is_array($item) ? ($item['description'] ?? '') : null;
            $file = is_array($item) ? ($item['file'] ?? null) : null;
            $pathMatchesYear = is_string($file) && preg_match('/\Aassets\/img\/PDFs\/(20\d{2}|2100)\/([^\/\\\\]+\.pdf)\z/iu', $file, $pathParts);
            $legacyRootPdf = is_string($file) && preg_match('/\Aassets\/img\/PDFs\/[^\/\\\\]+\.pdf\z/iu', $file) === 1 &&
                in_array($type, ['budget', 'balance'], true);
            $absolutePath = is_string($file) ? $documentRoot . str_replace('/', DIRECTORY_SEPARATOR, $file) : '';
            if (!is_array($item) || !is_string($id) || !preg_match('/\A[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}\z/', $id) ||
                isset($documentIds[$id]) || !is_string($type) || !in_array($type, $documentTypes, true) ||
                $year === false || !is_string($number) || strlen($number) > 40 ||
                !is_string($title) || trim($title) === '' || strlen($title) > 180 ||
                !is_string($description) || strlen($description) > 300 ||
                (!$pathMatchesYear && !$legacyRootPdf) ||
                ($pathMatchesYear && (int) $pathParts[1] !== $year) ||
                !is_file($absolutePath) || filesize($absolutePath) < 1) {
                admin_json(422, ['ok' => false, 'error' => 'Revisá tipo, año, título y archivo PDF de cada documento municipal.']);
            }
            $documentIds[$id] = true;
        }
    }
    if ($area === 'medicamentos') {
        if (count($document['productos']) > 2000 || count($document['movimientos']) > 300) {
            admin_json(422, ['ok' => false, 'error' => 'El banco supera el máximo de 2000 productos o 300 movimientos históricos.']);
        }
        $ids = [];
        $units = ['comprimidos', 'capsulas', 'frascos', 'ampollas', 'tubos', 'sobres', 'unidades'];
        $types = ['ingreso', 'entrega', 'ajuste', 'baja'];
        foreach ($document['productos'] as $product) {
            $id = is_array($product) ? filter_var($product['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) : false;
            $quantity = is_array($product) ? filter_var($product['cantidad'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 100000]]) : false;
            $name = is_array($product) ? ($product['nombre'] ?? null) : null;
            $presentation = is_array($product) ? ($product['presentacion'] ?? null) : null;
            $unit = is_array($product) ? ($product['unidad'] ?? null) : null;
            $publicNote = is_array($product) ? ($product['nota_publica'] ?? '') : '';
            $pendingType = is_array($product) ? ($product['_tipoMovimiento'] ?? null) : null;
            $pendingNote = is_array($product) ? ($product['_notaMovimiento'] ?? '') : '';
            if (!is_array($product) || $id === false || isset($ids[$id]) || $quantity === false ||
                !is_string($name) || trim($name) === '' || strlen($name) > 180 ||
                !is_string($presentation) || trim($presentation) === '' || strlen($presentation) > 180 ||
                !is_string($unit) || !in_array($unit, $units, true) ||
                !is_string($publicNote) || strlen($publicNote) > 240 ||
                ($pendingType !== null && (!is_string($pendingType) || !in_array($pendingType, $types, true))) ||
                !is_string($pendingNote) || strlen($pendingNote) > 240) {
                admin_json(422, ['ok' => false, 'error' => 'Revisá nombre, presentación, cantidad, unidad y notas de cada medicamento.']);
            }
            $ids[$id] = true;
        }
    }
    if ($area === 'hoy' && !is_array($document['farmacia'])) {
        admin_json(422, ['ok' => false, 'error' => 'La farmacia debe ser un objeto.']);
    }
    if ($area === 'hoy') {
        foreach (['farmacias', 'turnos_farmacia'] as $optionalList) {
            if (array_key_exists($optionalList, $document) && (!is_array($document[$optionalList]) || !array_is_list($document[$optionalList]))) {
                admin_json(422, ['ok' => false, 'error' => "El campo {$optionalList} debe ser una lista."]);
            }
        }
        $pharmacyIds = []; $pharmacyNames = [];
        foreach (($document['farmacias'] ?? []) as $pharmacy) {
            $id = is_array($pharmacy) ? filter_var($pharmacy['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) : false;
            $name = $pharmacy['nombre'] ?? null;
            $address = $pharmacy['direccion'] ?? '';
            $phone = $pharmacy['telefono'] ?? '';
            $tel = $pharmacy['tel'] ?? '';
            if (!is_array($pharmacy) || $id === false || isset($pharmacyIds[$id]) || !is_string($name) || trim($name) === '' || strlen($name) > 160 ||
                !is_string($address) || strlen($address) > 300 || !is_string($phone) || strlen($phone) > 80 ||
                !is_string($tel) || strlen($tel) > 40 || ($tel !== '' && !preg_match('/^[+0-9().\s-]+$/', $tel)) || !is_bool($pharmacy['activa'] ?? null)) {
                admin_json(422, ['ok' => false, 'error' => 'Revisá el nombre, los datos y los identificadores de las farmacias.']);
            }
            $normalizedName = strtolower(trim($name));
            if (isset($pharmacyNames[$normalizedName])) admin_json(422, ['ok' => false, 'error' => 'No puede haber dos farmacias con el mismo nombre.']);
            $pharmacyNames[$normalizedName] = true;
            $pharmacyIds[$id] = true;
        }
        $shiftDates = [];
        foreach (($document['turnos_farmacia'] ?? []) as $shift) {
            $date = is_array($shift) ? ($shift['fecha'] ?? null) : null;
            $dateParts = is_string($date) ? explode('-', $date) : [];
            $validDate = is_string($date) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) && count($dateParts) === 3
                && checkdate((int) $dateParts[1], (int) $dateParts[2], (int) $dateParts[0]);
            $pharmacyId = is_array($shift) ? filter_var($shift['farmacia_id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) : false;
            if (!$validDate || isset($shiftDates[$date]) || $pharmacyId === false || !isset($pharmacyIds[$pharmacyId])) {
                admin_json(422, ['ok' => false, 'error' => 'Cada turno debe tener una fecha única y una farmacia existente.']);
            }
            $shiftDates[$date] = true;
        }
        $noticeIds = [];
        foreach ($document['avisos'] as $notice) {
            $noticeId = is_array($notice) ? filter_var($notice['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) : false;
            if (!is_array($notice) || $noticeId === false || isset($noticeIds[$noticeId]) ||
                !is_string($notice['titulo'] ?? null) || trim($notice['titulo']) === '' || strlen($notice['titulo']) > 180) {
                admin_json(422, ['ok' => false, 'error' => 'Cada aviso debe tener un id único y un título de hasta 180 caracteres.']);
            }
            $noticeIds[$noticeId] = true;
            $duration = filter_var($notice['duracion_horas'] ?? 24, FILTER_VALIDATE_INT);
            if ($duration === false || $duration < 1 || $duration > 672) {
                admin_json(422, ['ok' => false, 'error' => 'La duración debe ser de 1 a 672 horas.']);
            }
            $detail = $notice['detalle'] ?? '';
            if (!is_string($detail) || strlen($detail) > 4000 || !in_array($notice['nivel'] ?? null, ['info', 'warn'], true)) {
                admin_json(422, ['ok' => false, 'error' => 'Revisá el detalle y la importancia de los avisos.']);
            }
        }
    }
    foreach (['eventos' => 'eventos', 'noticias' => 'noticias'] as $resource => $key) {
        if ($area !== $resource) continue;
        $newsIds = [];
        foreach ($document[$key] as $item) {
            if (!is_array($item) || !isset($item['id']) || !is_numeric($item['id'])) {
                admin_json(422, ['ok' => false, 'error' => "Cada elemento de {$key} debe tener un id numérico."]);
            }
            if ($resource === 'noticias') {
                $newsId = filter_var($item['id'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
                if ($newsId === false || isset($newsIds[$newsId])) admin_json(422, ['ok' => false, 'error' => 'Cada noticia debe tener un identificador único.']);
                $newsIds[$newsId] = true;
            }
            if ($resource === 'eventos') {
                $date = $item['fecha'] ?? null;
                $dateParts = is_string($date) ? explode('-', $date) : [];
                $validDate = count($dateParts) === 3
                    && preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)
                    && checkdate((int) $dateParts[1], (int) $dateParts[2], (int) $dateParts[0]);
                $validTime = is_string($item['hora'] ?? null) && preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/', $item['hora']);
                $validTitle = is_string($item['titulo'] ?? null) && trim($item['titulo']) !== '' && strlen($item['titulo']) <= 180;
                $validCategory = is_string($item['categoria'] ?? null) && trim($item['categoria']) !== '' && strlen($item['categoria']) <= 100;
                $validPlace = is_string($item['lugar'] ?? '') && strlen($item['lugar'] ?? '') <= 300;
                $validOrganizer = is_string($item['organiza'] ?? '') && strlen($item['organiza'] ?? '') <= 180;
                if (!$validDate || !$validTime || !$validTitle || !$validCategory || !$validPlace || !$validOrganizer) {
                    admin_json(422, ['ok' => false, 'error' => 'Cada actividad debe tener título, categoría, fecha y hora válidos.']);
                }
            }
            if ($resource === 'noticias') {
                $title = $item['titulo'] ?? null;
                $date = $item['fecha'] ?? null;
                $dateParts = is_string($date) ? explode('-', $date) : [];
                $validDate = is_string($date) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) && count($dateParts) === 3
                    && checkdate((int) $dateParts[1], (int) $dateParts[2], (int) $dateParts[0]);
                $summary = $item['resumen'] ?? '';
                $body = $item['contenido'] ?? '';
                $images = $item['imagenes'] ?? [];
                $videos = $item['videos'] ?? [];
                $cover = $item['imagen'] ?? null;
                $rawCategory = $item['categoria'] ?? null;
                $category = is_string($rawCategory) ? strtolower(trim($rawCategory)) : '';
                $validCategories = ['municipales', 'municipal', 'municipalidad', 'obras'];
                $validImage = static fn($path): bool => $path === null || (is_string($path) && preg_match('/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:jpe?g|png|webp|avif)$/i', $path) === 1);
                $validVideo = static fn($path): bool => is_string($path) && preg_match('/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:mp4|webm|mov)$/i', $path) === 1;
                if (!is_string($title) || trim($title) === '' || strlen($title) > 220 || !$validDate ||
                    !in_array($category, $validCategories, true) || !is_string($rawCategory) || strlen($rawCategory) > 60 ||
                    !is_string($summary) || strlen($summary) > 2000 || !is_string($body) || strlen($body) > 40000 ||
                    !is_array($images) || !array_is_list($images) || count($images) > 12 ||
                    !is_array($videos) || !array_is_list($videos) || count($videos) > 8 || !$validImage($cover) ||
                    (array_key_exists('resumen', $item) && trim($summary) === '') ||
                    (array_key_exists('contenido', $item) && (trim($body) === '' || !$cover))) {
                    admin_json(422, ['ok' => false, 'error' => 'Revisá título, fecha, sección, texto e imágenes de la noticia.']);
                }
                foreach ($images as $image) {
                    if (!$validImage($image) || $image === null) admin_json(422, ['ok' => false, 'error' => 'Las imágenes deben ser archivos JPG, PNG, WebP o AVIF dentro de la carpeta de noticias.']);
                }
                foreach ($videos as $video) {
                    if (!$validVideo($video)) admin_json(422, ['ok' => false, 'error' => 'Los videos deben ser archivos MP4, WebM o MOV dentro de la carpeta de noticias.']);
                }
            }
        }
    }
}

/** Server timestamps and immutable snapshots make inventory changes auditable. */
function admin_prepare_medication_movements(string $previousJson, array $document): array
{
    $previous = json_decode($previousJson, true, 64, JSON_THROW_ON_ERROR);
    $oldProducts = [];
    foreach (($previous['productos'] ?? []) as $old) {
        if (is_array($old) && isset($old['id'])) $oldProducts[(int) $old['id']] = $old;
    }
    $oldMovements = is_array($previous['movimientos'] ?? null) ? $previous['movimientos'] : [];
    $movements = $oldMovements;
    $nextMovementId = 1;
    foreach ($movements as $movement) $nextMovementId = max($nextMovementId, (int) ($movement['id'] ?? 0) + 1);
    $now = new DateTimeImmutable('now', new DateTimeZone('America/Argentina/Cordoba'));
    $seenProducts = [];

    foreach ($document['productos'] as &$product) {
        $id = (int) $product['id'];
        $seenProducts[$id] = true;
        $old = $oldProducts[$id] ?? null;
        $oldQuantity = (int) ($old['cantidad'] ?? 0);
        $quantity = (int) $product['cantidad'];
        $delta = $quantity - $oldQuantity;
        $type = (string) ($product['_tipoMovimiento'] ?? '');
        $detail = trim((string) ($product['_notaMovimiento'] ?? ''));
        unset($product['_tipoMovimiento'], $product['_notaMovimiento']);
        if ($delta === 0) continue;
        if ($detail === '') admin_json(422, ['ok' => false, 'error' => 'Cada cambio de stock requiere un motivo público.']);
        $validType = match ($type) {
            'ingreso' => $delta > 0,
            'entrega' => $delta < 0,
            'baja' => $delta < 0 && $quantity === 0,
            'ajuste' => true,
            default => false,
        };
        if (!$validType) admin_json(422, ['ok' => false, 'error' => 'El tipo de movimiento no coincide con el cambio de cantidad.']);
        $movements[] = [
            'id' => $nextMovementId++, 'medicamento_id' => $id,
            'nombre' => (string) $product['nombre'], 'tipo' => $type,
            'delta' => $delta, 'saldo' => $quantity, 'unidad' => (string) $product['unidad'],
            'detalle' => $detail, 'fecha' => $now->format(DateTimeInterface::ATOM),
        ];
    }
    unset($product);
    foreach ($oldProducts as $id => $old) {
        if (!isset($seenProducts[$id])) admin_json(422, ['ok' => false, 'error' => 'No se puede borrar un medicamento del historial. Dejalo en cero y registrá una baja.']);
    }
    $document['movimientos'] = array_slice($movements, -300);
    return $document;
}

function admin_notice_revision_hash(array $notice): string
{
    $content = [
        'titulo' => $notice['titulo'],
        'detalle' => $notice['detalle'] ?? '',
        'nivel' => $notice['nivel'],
        'vence_en' => $notice['vence_en'] ?? null,
    ];
    return hash('sha256', json_encode($content, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
}

function admin_queue_notice_pushes(mysqli $db, string $previousJson, array $document): array
{
    $previous = json_decode($previousJson, true, 64, JSON_THROW_ON_ERROR);
    $previousNotices = is_array($previous['avisos'] ?? null) ? $previous['avisos'] : [];
    $previousById = [];
    foreach ($previousNotices as $notice) {
        if (is_array($notice) && isset($notice['id']) && is_numeric($notice['id'])) $previousById[(int) $notice['id']] = $notice;
    }

    $config = require __DIR__ . '/../notification-config.php';
    $noticeConfig = $config['municipal_notice'] ?? null;
    if (!is_array($noticeConfig) || !is_string($noticeConfig['title'] ?? null) || trim($noticeConfig['title']) === '' ||
        strlen($noticeConfig['title']) > 120 || !is_string($noticeConfig['message'] ?? null) || trim($noticeConfig['message']) === '' ||
        strlen($noticeConfig['message']) > 1000) {
        throw new RuntimeException('La configuración de push municipal en api/notification-config.php no es válida.');
    }
    $link = filter_var($noticeConfig['link'] ?? null, FILTER_VALIDATE_URL);
    if (!$link || parse_url($link, PHP_URL_SCHEME) !== 'https' || parse_url($link, PHP_URL_HOST) !== parse_url(SITE_URL, PHP_URL_HOST)) {
        throw new RuntimeException('El enlace del push municipal debe pertenecer al sitio y usar HTTPS.');
    }

    $queued = [];
    foreach ($document['avisos'] as $notice) {
        $noticeId = (int) $notice['id'];
        $content = ['titulo' => $notice['titulo'], 'detalle' => $notice['detalle'] ?? '', 'nivel' => $notice['nivel']];
        $contentHash = admin_notice_revision_hash($notice);
        $old = $previousById[$noticeId] ?? null;
        if ($old) {
            $oldContent = ['titulo' => $old['titulo'] ?? '', 'detalle' => $old['detalle'] ?? '', 'nivel' => $old['nivel'] ?? 'info'];
            $oldHash = hash('sha256', json_encode($oldContent, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
            $expiryChanged = ($old['vence_en'] ?? null) !== ($notice['vence_en'] ?? null);
            if (hash_equals($oldHash, hash('sha256', json_encode($content, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR))) && !$expiryChanged) continue;
        }

        $templateValues = ['title' => $notice['titulo'], 'detail' => $notice['detalle'] ?? ''];
        $body = preg_replace_callback('/\{([a-z_]+)\}/', static function (array $match) use ($templateValues): string {
            if (!array_key_exists($match[1], $templateValues)) throw new RuntimeException('Campo inválido en mensaje de aviso: ' . $match[0]);
            return (string) $templateValues[$match[1]];
        }, $noticeConfig['message']);
        if (!is_string($body) || preg_match('/\{[^}]+\}/', $body) || strlen($body) > 1000) {
            throw new RuntimeException('El mensaje del push municipal no se pudo completar o supera el tamaño permitido.');
        }

        $stmt = $db->prepare("INSERT IGNORE INTO push_municipal_notice_runs (notice_id, content_sha256, title, body, target_url, status) VALUES (?, ?, ?, ?, ?, 'pending')");
        $stmt->bind_param('issss', $noticeId, $contentHash, $noticeConfig['title'], $body, $link);
        $stmt->execute();
        if ($stmt->affected_rows === 1) $queued[] = (int) $db->insert_id;
    }
    return $queued;
}

/** Add server-authoritative publish and expiry timestamps to each municipal notice. */
function admin_prepare_notice_expirations(string $previousJson, array $document): array
{
    $previous = json_decode($previousJson, true, 64, JSON_THROW_ON_ERROR);
    $previousById = [];
    foreach (($previous['avisos'] ?? []) as $old) {
        if (is_array($old) && isset($old['id']) && is_numeric($old['id'])) $previousById[(int) $old['id']] = $old;
    }
    $now = new DateTimeImmutable('now', new DateTimeZone('UTC'));
    foreach ($document['avisos'] as &$notice) {
        $id = (int) $notice['id'];
        $old = $previousById[$id] ?? null;
        $duration = (int) ($notice['duracion_horas'] ?? ($old['duracion_horas'] ?? 24));
        $content = ['titulo' => $notice['titulo'], 'detalle' => $notice['detalle'] ?? '', 'nivel' => $notice['nivel']];
        $oldContent = is_array($old) ? ['titulo' => $old['titulo'] ?? '', 'detalle' => $old['detalle'] ?? '', 'nivel' => $old['nivel'] ?? 'info'] : null;
        $changed = !$old || $content !== $oldContent || $duration !== (int) ($old['duracion_horas'] ?? 24);
        $oldExpiry = is_array($old) ? ($old['vence_en'] ?? null) : null;
        $validExpiry = false;
        if (is_string($oldExpiry) && $oldExpiry !== '') {
            try {
                $parsedExpiry = new DateTimeImmutable($oldExpiry);
                $validExpiry = true;
                if ($parsedExpiry->getTimestamp() <= $now->getTimestamp()) $changed = true;
            } catch (Throwable) { /* crear vencimiento */ }
        }
        $notice['duracion_horas'] = $duration;
        if ($changed || !$validExpiry) {
            $notice['publicado_en'] = $now->format(DateTimeInterface::ATOM);
            $notice['vence_en'] = $now->modify('+' . $duration . ' hours')->format(DateTimeInterface::ATOM);
        } else {
            $notice['publicado_en'] = $old['publicado_en'] ?? $now->format(DateTimeInterface::ATOM);
            $notice['vence_en'] = $oldExpiry;
        }
    }
    unset($notice);
    return $document;
}

function admin_active_notice_map(array $document): array
{
    $active = [];
    foreach (($document['avisos'] ?? []) as $notice) {
        if (!is_array($notice) || !isset($notice['id'])) continue;
        $expiry = $notice['vence_en'] ?? null;
        if (is_string($expiry) && $expiry !== '') {
            try { if ((new DateTimeImmutable($expiry))->getTimestamp() <= time()) continue; }
            catch (Throwable) { continue; }
        }
        $active[(int) $notice['id']] = $notice;
    }
    return $active;
}

/** Publish-time delivery; the minute cron processes jobs left pending. */
function admin_dispatch_notice_pushes(mysqli $db, array $ids, array $document): array
{
    $result = ['sent' => 0, 'deferred' => 0, 'failed' => 0, 'no_subscribers' => 0];
    if (!$ids) return $result;
    $autoload = dirname(__DIR__, 2) . '/vendor/autoload.php';
    if (!is_file($autoload)) { $result['deferred'] = count($ids); return $result; }
    try { $lock = $db->query("SELECT GET_LOCK('laborde_municipal_notice_push', 0) AS acquired")->fetch_assoc(); }
    catch (Throwable $error) {
        error_log('Municipal notice immediate lock: ' . $error->getMessage());
        $result['deferred'] = count($ids);
        return $result;
    }
    if ((int) ($lock['acquired'] ?? 0) !== 1) { $result['deferred'] = count($ids); return $result; }
    try {
        require_once $autoload;
        require_once dirname(__DIR__, 2) . '/cron/push-delivery.php';
        $active = admin_active_notice_map($document);
        foreach ($ids as $id) {
            $claim = $db->prepare("UPDATE push_municipal_notice_runs SET status = 'sending', attempt_count = attempt_count + 1, started_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'");
            $claim->bind_param('i', $id);
            $claim->execute();
            if ($claim->affected_rows !== 1) continue;
            try {
                $stmt = $db->prepare('SELECT notice_id, content_sha256, title, body, target_url FROM push_municipal_notice_runs WHERE id = ? LIMIT 1');
                $stmt->bind_param('i', $id);
                $stmt->execute();
                $job = $stmt->get_result()->fetch_assoc();
                $notice = $active[(int) ($job['notice_id'] ?? 0)] ?? null;
                $content = $notice ? ['titulo' => $notice['titulo'], 'detalle' => $notice['detalle'] ?? '', 'nivel' => $notice['nivel']] : null;
                $legacyHash = $content ? hash('sha256', json_encode($content, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)) : '';
                $revisionHash = $notice ? admin_notice_revision_hash($notice) : '';
                if (!$job || !$notice || (!hash_equals($job['content_sha256'], $legacyHash) && !hash_equals($job['content_sha256'], $revisionHash))) {
                    $cancel = $db->prepare("UPDATE push_municipal_notice_runs SET status = 'cancelled', error_message = 'El aviso ya no está vigente', finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
                    $cancel->bind_param('i', $id);
                    $cancel->execute();
                    continue;
                }
                $ttl = 86400;
                if (is_string($notice['vence_en'] ?? null)) {
                    $ttl = max(1, min(2419200, (new DateTimeImmutable($notice['vence_en']))->getTimestamp() - time()));
                }
                $counts = pushNotificationToAll([
                    'title' => $job['title'], 'body' => $job['body'], 'link' => $job['target_url'],
                    'type' => 'municipal_notice', 'notice_id' => (int) $job['notice_id'],
                    'tag' => 'laborde-notice-' . (int) $job['notice_id'],
                ], $ttl, 'high');
                $status = $counts['failure'] === 0 ? 'sent' : 'failed';
                $message = $counts['failure'] > 0 ? "{$counts['failure']} entrega(s) fallida(s); revisar logs antes de reintentar" : null;
                $finish = $db->prepare('UPDATE push_municipal_notice_runs SET status = ?, success_count = ?, failure_count = ?, error_message = ?, finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
                $finish->bind_param('siisi', $status, $counts['success'], $counts['failure'], $message, $id);
                $finish->execute();
                if ($counts['success'] === 0 && $counts['failure'] === 0) $result['no_subscribers']++;
                $result[$status === 'sent' ? 'sent' : 'failed']++;
            } catch (Throwable $error) {
                $message = substr($error->getMessage(), 0, 500);
                $failed = $db->prepare("UPDATE push_municipal_notice_runs SET status = 'failed', error_message = ?, finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
                $failed->bind_param('si', $message, $id);
                $failed->execute();
                error_log("Municipal notice immediate push #{$id}: " . $error->getMessage());
                $result['failed']++;
            }
        }
    } catch (Throwable $error) {
        error_log('Municipal notice immediate dispatcher: ' . $error->getMessage());
        $result['deferred'] = count($ids) - $result['sent'] - $result['failed'];
    } finally {
        $db->query("SELECT RELEASE_LOCK('laborde_municipal_notice_push')");
    }
    return $result;
}
