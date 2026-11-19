<?php

declare(strict_types=1);

require_once __DIR__ . '/common.php';
admin_session_start();
$user = admin_require_user();
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? '');
$area = (string) ($_GET['area'] ?? '');
if (!in_array($area, ADMIN_AREAS, true)) admin_json(404, ['ok' => false, 'error' => 'Área no encontrada.']);

if ($method === 'GET') {
    admin_require_area($user, $area);
    $stmt = getConnection()->prepare('SELECT content_json, version FROM admin_content_documents WHERE area_key = ? LIMIT 1');
    $stmt->bind_param('s', $area);
    $stmt->execute();
    $row = $stmt->get_result()->fetch_assoc();
    if ($row) {
        try { $document = json_decode($row['content_json'], true, 64, JSON_THROW_ON_ERROR); }
        catch (JsonException) { admin_json(500, ['ok' => false, 'error' => 'El contenido guardado no es válido.']); }
        $version = (int) $row['version'];
    } else {
        $document = admin_fallback_document($area);
        $version = 0;
    }
    if ($area === 'site') $document = admin_merge_site_documents($document);
    admin_json(200, ['ok' => true, 'area' => $area, 'version' => $version, 'document' => $document]);
}

if ($method !== 'POST') {
    header('Allow: GET, POST');
    admin_json(405, ['ok' => false, 'error' => 'Método no permitido.']);
}
admin_require_csrf();
admin_require_area($user, $area, true);
$payload = admin_read_json();
$version = filter_var($payload['version'] ?? null, FILTER_VALIDATE_INT);
$document = $payload['document'] ?? null;
if ($version === false || $version === null || !is_array($document)) {
    admin_json(400, ['ok' => false, 'error' => 'Falta la versión o el contenido.']);
}
admin_validate_document($area, $document);
$json = json_encode($document, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
if (strlen($json) > 1572864) admin_json(413, ['ok' => false, 'error' => 'El archivo supera el tamaño permitido.']);
$hash = hash('sha256', $json);
$db = getConnection();
$queuedNoticeIds = [];
$db->begin_transaction();
try {
    $stmt = $db->prepare('SELECT content_json, version FROM admin_content_documents WHERE area_key = ? FOR UPDATE');
    $stmt->bind_param('s', $area);
    $stmt->execute();
    $previous = $stmt->get_result()->fetch_assoc();
    $currentVersion = $previous ? (int) $previous['version'] : 0;
    if ($version !== $currentVersion) {
        $db->rollback();
        admin_json(409, ['ok' => false, 'error' => 'Otra persona publicó cambios. Recargá el área antes de volver a guardar.']);
    }
    $previousJson = $previous['content_json'] ?? json_encode(admin_fallback_document($area), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    if ($area === 'hoy') {
        $document = admin_prepare_notice_expirations($previousJson, $document);
        admin_validate_document($area, $document);
    }
    if ($area === 'medicamentos') {
        $document = admin_prepare_medication_movements($previousJson, $document);
        admin_validate_document($area, $document);
    }
    $json = json_encode($document, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    if (strlen($json) > 1572864) {
        $db->rollback();
        admin_json(413, ['ok' => false, 'error' => 'El archivo supera el tamaño permitido.']);
    }
    $hash = hash('sha256', $json);
    $previousHash = hash('sha256', $previousJson);
    $nextVersion = $currentVersion + 1;
    $stmt = $db->prepare('INSERT INTO admin_content_revisions (area_key, version, content_json, content_sha256, changed_by) VALUES (?, ?, ?, ?, ?)');
    $stmt->bind_param('sissi', $area, $currentVersion, $previousJson, $previousHash, $user['id']);
    $stmt->execute();
    $stmt = $db->prepare('INSERT INTO admin_content_documents (area_key, content_json, version, updated_by) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE content_json = VALUES(content_json), version = VALUES(version), updated_by = VALUES(updated_by), updated_at = CURRENT_TIMESTAMP');
    $stmt->bind_param('ssii', $area, $json, $nextVersion, $user['id']);
    $stmt->execute();
    $queuedNoticeIds = $area === 'hoy' ? admin_queue_notice_pushes($db, $previousJson, $document) : [];
    admin_audit($user['id'], 'publish', $area, ['version' => $nextVersion, 'sha256' => $hash]);
    $db->commit();
} catch (Throwable $error) {
    $db->rollback();
    error_log('Admin content publish error: ' . $error->getMessage());
    admin_json(500, ['ok' => false, 'error' => 'No se pudieron publicar los cambios.']);
}
$delivery = $area === 'hoy' ? admin_dispatch_notice_pushes($db, $queuedNoticeIds, $document) : ['sent' => 0, 'deferred' => 0, 'failed' => 0, 'no_subscribers' => 0];
admin_json(200, [
    'ok' => true,
    'area' => $area,
    'version' => $nextVersion,
    'sha256' => $hash,
    'queuedNotifications' => count($queuedNoticeIds),
    'sentNotifications' => $delivery['sent'],
    'deferredNotifications' => $delivery['deferred'],
    'failedNotifications' => $delivery['failed'],
    'noSubscriberNotifications' => $delivery['no_subscribers'],
    'document' => in_array($area, ['hoy', 'medicamentos'], true) ? $document : null,
]);
