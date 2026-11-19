<?php

declare(strict_types=1);

require_once __DIR__ . '/../api/config.php';
require_once __DIR__ . '/../api/admin/common.php';

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
if (array_slice($argv, 1) !== ['--scheduled']) {
    fwrite(STDERR, "Uso: php cron/dispatch-municipal-notices.php --scheduled\n");
    exit(2);
}
if (!is_file(__DIR__ . '/../vendor/autoload.php')) {
    fwrite(STDERR, "Falta vendor/autoload.php.\n");
    exit(1);
}
require_once __DIR__ . '/../vendor/autoload.php';
require_once __DIR__ . '/push-delivery.php';

$db = null;
$lockHeld = false;
$exitCode = 0;
try {
    $db = getConnection();
    $db->query('SELECT id FROM push_municipal_notice_runs LIMIT 0');
    $lock = $db->query("SELECT GET_LOCK('laborde_municipal_notice_push', 0) AS acquired")->fetch_assoc();
    if ((int) ($lock['acquired'] ?? 0) !== 1) {
        fwrite(STDOUT, "Otro proceso de avisos activo; este ciclo se omite.\n");
        exit(0);
    }
    $lockHeld = true;

    // A worker crash must not cause an automatic duplicate push on the next cron.
    $db->query("UPDATE push_municipal_notice_runs SET status = 'failed', error_message = 'Proceso interrumpido; revisar antes de reintentar', finished_at = CURRENT_TIMESTAMP WHERE status = 'sending' AND updated_at < (CURRENT_TIMESTAMP - INTERVAL 15 MINUTE)");
    $content = $db->query("SELECT content_json FROM admin_content_documents WHERE area_key = 'hoy' LIMIT 1")->fetch_assoc();
    $noticeDocument = $content ? json_decode($content['content_json'], true, 64, JSON_THROW_ON_ERROR) : admin_fallback_document('hoy');
    $activeNotices = admin_active_notice_map($noticeDocument);
    foreach (($noticeDocument['avisos'] ?? []) as $notice) {
        if (!is_array($notice) || !isset($notice['id'])) continue;
        $expiresAt = $notice['vence_en'] ?? null;
        if (!is_string($expiresAt) || $expiresAt === '') continue;
        try { $expired = (new DateTimeImmutable($expiresAt))->getTimestamp() <= time(); }
        catch (Throwable) { $expired = true; }
        if (!$expired) continue;
        $noticeId = (int) $notice['id'];
        $expiryHash = hash('sha256', 'dismiss:' . $noticeId . ':' . $expiresAt);
        $dismissTag = 'laborde-notice-' . $noticeId;
        $dismiss = $db->prepare("INSERT IGNORE INTO push_municipal_notice_runs (notice_id, content_sha256, title, body, target_url, status) VALUES (?, ?, '__dismiss_notice__', ?, ?, 'pending')");
        $destination = rtrim(SITE_URL, '/') . '/index.html#hoy';
        $dismiss->bind_param('isss', $noticeId, $expiryHash, $dismissTag, $destination);
        $dismiss->execute();
    }
    $jobs = $db->query("SELECT id, notice_id, content_sha256, title, body, target_url FROM push_municipal_notice_runs WHERE status = 'pending' ORDER BY created_at, id LIMIT 50")->fetch_all(MYSQLI_ASSOC);

    foreach ($jobs as $job) {
        $id = (int) $job['id'];
        $claim = $db->prepare("UPDATE push_municipal_notice_runs SET status = 'sending', attempt_count = attempt_count + 1, started_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'");
        $claim->bind_param('i', $id);
        $claim->execute();
        if ($claim->affected_rows !== 1) continue;

        try {
            if ($job['title'] === '__dismiss_notice__') {
                $counts = pushNotificationToAll(['type' => 'dismiss_notice', 'tag' => $job['body']], 86400, 'high');
                $status = $counts['failure'] === 0 ? 'sent' : 'failed';
                $message = $counts['failure'] > 0 ? "{$counts['failure']} entrega(s) fallida(s); revisar logs antes de reintentar" : null;
                $finish = $db->prepare('UPDATE push_municipal_notice_runs SET status = ?, success_count = ?, failure_count = ?, error_message = ?, finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
                $finish->bind_param('siisi', $status, $counts['success'], $counts['failure'], $message, $id);
                $finish->execute();
                fwrite(STDOUT, sprintf("Vencimiento del aviso #%d: %s; %d exitosos, %d fallidos.\n", (int) $job['notice_id'], $status, $counts['success'], $counts['failure']));
                if ($counts['failure'] > 0) $exitCode = 1;
                continue;
            }
            $notice = $activeNotices[(int) $job['notice_id']] ?? null;
            $content = $notice ? ['titulo' => $notice['titulo'], 'detalle' => $notice['detalle'] ?? '', 'nivel' => $notice['nivel']] : null;
            $legacyHash = $content ? hash('sha256', json_encode($content, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)) : '';
            $revisionHash = $notice ? admin_notice_revision_hash($notice) : '';
            if (!$notice || (!hash_equals($job['content_sha256'], $legacyHash) && !hash_equals($job['content_sha256'], $revisionHash))) {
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
                'title' => $job['title'],
                'body' => $job['body'],
                'link' => $job['target_url'],
                'type' => 'municipal_notice',
                'notice_id' => (int) $job['notice_id'],
                'tag' => 'laborde-notice-' . (int) $job['notice_id'],
            ], $ttl, 'high');
            $status = $counts['failure'] === 0 ? 'sent' : 'failed';
            $message = $counts['failure'] > 0 ? "{$counts['failure']} entrega(s) fallida(s); revisar logs antes de reintentar" : null;
            $finish = $db->prepare('UPDATE push_municipal_notice_runs SET status = ?, success_count = ?, failure_count = ?, error_message = ?, finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
            $finish->bind_param('siisi', $status, $counts['success'], $counts['failure'], $message, $id);
            $finish->execute();
            fwrite(STDOUT, sprintf("Aviso #%d: %s; %d exitosos, %d fallidos.\n", $id, $status, $counts['success'], $counts['failure']));
            if ($counts['failure'] > 0) $exitCode = 1;
        } catch (Throwable $error) {
            $message = substr($error->getMessage(), 0, 500);
            $failed = $db->prepare("UPDATE push_municipal_notice_runs SET status = 'failed', error_message = ?, finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?");
            $failed->bind_param('si', $message, $id);
            $failed->execute();
            error_log("Municipal notice push #{$id}: " . $error->getMessage());
            fwrite(STDERR, "Aviso #{$id} fallido: {$message}\n");
            $exitCode = 1;
        }
    }
    if (!$jobs) fwrite(STDOUT, "No hay avisos pendientes.\n");
} catch (Throwable $error) {
    error_log('Municipal notice push dispatcher: ' . $error->getMessage());
    fwrite(STDERR, $error->getMessage() . "\n");
    $exitCode = 1;
} finally {
    if ($lockHeld && $db instanceof mysqli) $db->query("SELECT RELEASE_LOCK('laborde_municipal_notice_push')");
}
exit($exitCode);

