<?php

declare(strict_types=1);

require_once __DIR__ . '/admin/common.php';
admin_require_method('GET');
$area = (string) ($_GET['area'] ?? '');
if (!in_array($area, ADMIN_AREAS, true)) admin_json(404, ['ok' => false, 'error' => 'Contenido no encontrado.']);
try {
    $stmt = getConnection()->prepare('SELECT content_json FROM admin_content_documents WHERE area_key = ? LIMIT 1');
    $stmt->bind_param('s', $area);
    $stmt->execute();
    $row = $stmt->get_result()->fetch_assoc();
    if ($row) {
        try { $document = json_decode($row['content_json'], true, 64, JSON_THROW_ON_ERROR); }
        catch (JsonException $error) {
            error_log('Invalid published content JSON: ' . $error->getMessage());
            admin_json(500, ['ok' => false, 'error' => 'El contenido publicado no está disponible.']);
        }
    } else {
        $document = admin_fallback_document($area);
    }
} catch (Throwable $error) {
    error_log('Public content database fallback: ' . $error->getMessage());
    if ($area === 'medicamentos') admin_json(503, ['ok' => false, 'error' => 'La disponibilidad del banco no se pudo consultar.']);
    $document = admin_fallback_document($area);
}
if ($area === 'site') $document = admin_merge_site_documents($document);
if ($area === 'hoy' && is_array($document['avisos'] ?? null)) {
    $document['avisos'] = array_values(admin_active_notice_map($document));
}
if ($area === 'site' && is_array($document['nav'] ?? null)) {
    $document['nav'] = array_values(array_filter(
        $document['nav'],
        static fn($item): bool => is_array($item) && ($item['id'] ?? null) !== 'donaciones'
    ));
    $document['nav'] = array_map(
        static fn($item): array => ($item['id'] ?? null) === 'tramites'
            ? array_merge($item, ['id' => 'hospital', 'label' => 'Hospital y áreas de salud', 'href' => 'hospital.html'])
            : $item,
        $document['nav']
    );
}
if ($area === 'noticias' && is_array($document['noticias'] ?? null)) {
    $document['noticias'] = array_values(array_filter(
        $document['noticias'],
        static function ($item): bool {
            if (!is_array($item) || !is_string($item['categoria'] ?? null)) return false;
            return in_array(strtolower(trim($item['categoria'])), ['municipal', 'municipales', 'municipalidad', 'obras'], true);
        }
    ));
}
if ($area === 'medicamentos') {
    $availableProducts = array_values(array_filter(
        is_array($document['productos'] ?? null) ? $document['productos'] : [],
        static fn($item): bool => is_array($item) && (int) ($item['cantidad'] ?? 0) > 0
    ));
    $document = ['productos' => array_map(
        static fn(array $item): array => [
            'nombre' => (string) ($item['nombre'] ?? ''),
            'presentacion' => (string) ($item['presentacion'] ?? ''),
            'disponible' => true,
        ],
        $availableProducts
    )];
}
$responseBody = json_encode($document, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
$etag = '"' . hash('sha256', $responseBody) . '"';
if (trim((string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? '')) === $etag) {
    http_response_code(304);
    header('ETag: ' . $etag);
    exit;
}
header('ETag: ' . $etag);
admin_json(200, $document, 'public, max-age=60, stale-while-revalidate=300');
