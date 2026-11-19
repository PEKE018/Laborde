<?php

declare(strict_types=1);

require_once dirname(__DIR__) . '/api/admin/common.php';

$failures = [];
$assertions = 0;

$assert = static function (bool $condition, string $message) use (&$failures, &$assertions): void {
    $assertions++;
    if (!$condition) $failures[] = $message;
};

foreach (ADMIN_AREAS as $area) {
    try {
        admin_validate_document($area, admin_fallback_document($area));
        $assert(true, $area . ': el contenido de respaldo debe ser válido');
    } catch (Throwable $error) {
        $assert(false, $area . ': el contenido de respaldo no es válido: ' . $error->getMessage());
    }
}

$previous = [
    'productos' => [
        ['id' => 1, 'nombre' => 'Producto A', 'presentacion' => 'Caja', 'cantidad' => 5, 'unidad' => 'comprimidos', 'nota_publica' => ''],
    ],
    'movimientos' => [],
];
$document = [
    'productos' => [
        ['id' => 1, 'nombre' => 'Producto A', 'presentacion' => 'Caja', 'cantidad' => 8, 'unidad' => 'comprimidos', 'nota_publica' => '', '_tipoMovimiento' => 'ingreso', '_notaMovimiento' => 'Recepción de prueba'],
    ],
    'movimientos' => [],
];
$result = admin_prepare_medication_movements(json_encode($previous, JSON_THROW_ON_ERROR), $document);
$assert(count($result['movimientos']) === 1, 'un ingreso de stock debe crear un movimiento');
$assert((int) ($result['movimientos'][0]['delta'] ?? 0) === 3, 'el movimiento debe conservar el delta de stock');
$assert((int) ($result['movimientos'][0]['saldo'] ?? 0) === 8, 'el movimiento debe conservar el saldo final');
$assert(!array_key_exists('_tipoMovimiento', $result['productos'][0]), 'los metadatos internos no deben guardarse en el producto público');

$previousNotices = ['avisos' => [[
    'id' => 1,
    'titulo' => 'Aviso vigente',
    'detalle' => 'Detalle',
    'nivel' => 'info',
    'duracion_horas' => 24,
    'publicado_en' => '2026-01-01T00:00:00+00:00',
    'vence_en' => '2099-01-02T00:00:00+00:00',
]]];
$nextNotices = ['avisos' => [[
    'id' => 1,
    'titulo' => 'Aviso vigente',
    'detalle' => 'Detalle',
    'nivel' => 'info',
    'duracion_horas' => 24,
]]];
$prepared = admin_prepare_notice_expirations(json_encode($previousNotices, JSON_THROW_ON_ERROR), $nextNotices);
$assert(($prepared['avisos'][0]['publicado_en'] ?? null) === '2026-01-01T00:00:00+00:00', 'un aviso sin cambios debe conservar su publicación');
$assert(($prepared['avisos'][0]['vence_en'] ?? null) === '2099-01-02T00:00:00+00:00', 'un aviso sin cambios debe conservar su vencimiento');

$active = admin_active_notice_map($prepared);
$assert(isset($active[1]), 'un aviso vigente debe permanecer activo');
$expired = admin_active_notice_map(['avisos' => [[
    'id' => 2,
    'titulo' => 'Aviso vencido',
    'detalle' => 'Detalle',
    'nivel' => 'info',
    'vence_en' => '2020-01-01T00:00:00+00:00',
]]]);
$assert(!isset($expired[2]), 'un aviso vencido no debe exponerse públicamente');

if ($failures) {
    fwrite(STDERR, "Fallaron " . count($failures) . " de {$assertions} comprobaciones:\n");
    foreach ($failures as $failure) fwrite(STDERR, "- {$failure}\n");
    exit(1);
}

echo "OK: {$assertions} comprobaciones correctas.\n";
