<?php

declare(strict_types=1);

use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;

/** Send one notification to every active Web Push subscription. */
function pushNotificationToAll(array $notification, int $ttl = 86400, string $urgency = 'normal'): array
{
    if (PUSH_PUBLIC_KEY === '' || PUSH_PRIVATE_KEY === '') {
        throw new RuntimeException('Faltan PUSH_PUBLIC_KEY o PUSH_PRIVATE_KEY en el entorno del servidor.');
    }
    $subscriptions = getSubscriptions();
    if (!$subscriptions) return ['success' => 0, 'failure' => 0];
    $ttl = max(1, min(2419200, $ttl));
    if (!in_array($urgency, ['very-low', 'low', 'normal', 'high'], true)) $urgency = 'normal';

    $push = new WebPush(['VAPID' => [
        'subject' => PUSH_SUBJECT,
        'publicKey' => PUSH_PUBLIC_KEY,
        'privateKey' => PUSH_PRIVATE_KEY,
    ]]);
    $payload = json_encode($notification + ['icon' => SITE_URL . '/assets/img/logo.webp'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    foreach ($subscriptions as $row) {
        $push->queueNotification(Subscription::create([
            'endpoint' => $row['endpoint'],
            'keys' => ['auth' => $row['auth_token'], 'p256dh' => $row['p256dh_key']],
        ]), $payload, ['TTL' => $ttl, 'urgency' => $urgency]);
    }

    $success = 0;
    $failure = 0;
    $expiredIds = [];
    foreach ($push->flush() as $report) {
        $endpoint = $report->getRequest()->getUri()->__toString();
        if ($report->isSuccess()) $success++;
        else {
            $failure++;
            error_log('Push delivery failed: ' . $report->getReason());
            if ($report->isSubscriptionExpired()) $expiredIds[] = endpointId($endpoint);
        }
    }
    if ($expiredIds) {
        $db = getConnection();
        $stmt = $db->prepare('DELETE FROM push_subscriptions WHERE endpoint_hash = ?');
        foreach (array_unique($expiredIds) as $id) { $stmt->bind_param('s', $id); $stmt->execute(); }
    }
    return compact('success', 'failure');
}
