<?php

declare(strict_types=1);

require_once __DIR__ . '/common.php';
admin_session_start();
$actor = admin_require_user();
if (!$actor['is_superadmin']) {
    admin_json(403, ['ok' => false, 'error' => 'Solo el superadministrador puede gestionar cuentas.']);
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? '');
if ($method === 'GET') {
    try {
        $db = getConnection();
        $users = $db->query(
            'SELECT id, email, display_name, is_active
             FROM admin_users WHERE is_superadmin = 0 ORDER BY display_name, email'
        )->fetch_all(MYSQLI_ASSOC);
        $stmt = $db->prepare('SELECT area_key FROM admin_user_areas WHERE user_id = ? ORDER BY area_key');
        foreach ($users as &$user) {
            $id = (int) $user['id'];
            $stmt->bind_param('i', $id);
            $stmt->execute();
            $user['id'] = $id;
            $user['is_active'] = (bool) $user['is_active'];
            $user['areas'] = array_values(array_filter(
                array_column($stmt->get_result()->fetch_all(MYSQLI_ASSOC), 'area_key'),
                static fn(string $area): bool => in_array($area, ADMIN_AREAS, true)
            ));
        }
        unset($user);
        admin_json(200, ['ok' => true, 'users' => $users]);
    } catch (Throwable $error) {
        error_log('Admin user list error: ' . $error->getMessage());
        admin_json(500, ['ok' => false, 'error' => 'No se pudieron cargar las cuentas.']);
    }
}

if (!in_array($method, ['POST', 'PATCH'], true)) {
    header('Allow: GET, POST, PATCH');
    admin_json(405, ['ok' => false, 'error' => 'Método no permitido.']);
}
admin_require_csrf();
$payload = admin_read_json(8192);
$email = $payload['email'] ?? null;
$name = $payload['display_name'] ?? null;
$areas = $payload['areas'] ?? null;
$isActive = $method === 'POST' ? true : ($payload['is_active'] ?? null);
$password = $payload['password'] ?? '';

if (!is_string($email) || !is_string($name)) {
    admin_json(400, ['ok' => false, 'error' => 'Ingresá un nombre y un correo válidos.']);
}
$email = strtolower(trim($email));
$name = trim($name);
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 190 || $name === '' || strlen($name) > 120) {
    admin_json(400, ['ok' => false, 'error' => 'Ingresá un nombre y un correo válidos.']);
}
if (!is_array($areas) || !$areas || count($areas) > count(ADMIN_AREAS)) {
    admin_json(400, ['ok' => false, 'error' => 'Seleccioná al menos un área válida.']);
}
foreach ($areas as $area) {
    if (!is_string($area) || !in_array($area, ADMIN_AREAS, true)) {
        admin_json(400, ['ok' => false, 'error' => 'Una de las áreas seleccionadas no es válida.']);
    }
}
$areas = array_values(array_unique($areas));
if ($method === 'PATCH' && !is_bool($isActive)) {
    admin_json(400, ['ok' => false, 'error' => 'El estado de la cuenta no es válido.']);
}
if (!is_string($password) || strlen($password) > 1024 || ($password !== '' && strlen($password) < 12)
    || ($method === 'POST' && $password === '')) {
    admin_json(400, ['ok' => false, 'error' => 'La contraseña debe tener al menos 12 caracteres.']);
}
$passwordHash = null;
if ($password !== '') {
    $passwordHash = password_hash($password, PASSWORD_DEFAULT);
    if (!is_string($passwordHash)) {
        error_log('Admin user password hashing failed.');
        admin_json(500, ['ok' => false, 'error' => 'No se pudo proteger la contraseña.']);
    }
}

$db = getConnection();
try {
    $db->begin_transaction();
    if ($method === 'POST') {
        $stmt = $db->prepare('INSERT INTO admin_users (email, display_name, password_hash, is_superadmin) VALUES (?, ?, ?, 0)');
        $stmt->bind_param('sss', $email, $name, $passwordHash);
        $stmt->execute();
        $userId = (int) $db->insert_id;
        $action = 'user_create';
    } else {
        $userId = filter_var($payload['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        if ($userId === false || $userId === null) {
            $db->rollback();
            admin_json(400, ['ok' => false, 'error' => 'La cuenta seleccionada no es válida.']);
        }
        $userId = (int) $userId;
        $stmt = $db->prepare('SELECT is_superadmin FROM admin_users WHERE id = ? FOR UPDATE');
        $stmt->bind_param('i', $userId);
        $stmt->execute();
        $target = $stmt->get_result()->fetch_assoc();
        if (!$target) {
            $db->rollback();
            admin_json(404, ['ok' => false, 'error' => 'No se encontró la cuenta.']);
        }
        if ((int) $target['is_superadmin'] === 1) {
            $db->rollback();
            admin_json(403, ['ok' => false, 'error' => 'Las cuentas de superadministrador solo se gestionan desde CLI.']);
        }
        if ($passwordHash !== null) {
            $stmt = $db->prepare('UPDATE admin_users SET email = ?, display_name = ?, is_active = ?, password_hash = ?, credential_version = credential_version + 1 WHERE id = ?');
            $stmt->bind_param('ssisi', $email, $name, $isActive, $passwordHash, $userId);
        } else {
            $stmt = $db->prepare('UPDATE admin_users SET email = ?, display_name = ?, is_active = ? WHERE id = ?');
            $stmt->bind_param('ssii', $email, $name, $isActive, $userId);
        }
        $stmt->execute();
        $stmt = $db->prepare('DELETE FROM admin_user_areas WHERE user_id = ?');
        $stmt->bind_param('i', $userId);
        $stmt->execute();
        $action = 'user_update';
    }

    $stmt = $db->prepare('INSERT INTO admin_user_areas (user_id, area_key, can_write) VALUES (?, ?, 1)');
    foreach ($areas as $area) {
        $stmt->bind_param('is', $userId, $area);
        $stmt->execute();
    }
    if ($method === 'PATCH' && $passwordHash === null && !$isActive) {
        $stmt = $db->prepare('UPDATE admin_users SET credential_version = credential_version + 1 WHERE id = ?');
        $stmt->bind_param('i', $userId);
        $stmt->execute();
    }
    admin_audit($actor['id'], $action, null, [
        'user_id' => $userId,
        'areas' => $areas,
        'is_active' => $isActive,
        'password_reset' => $passwordHash !== null,
    ]);
    $db->commit();
    admin_json($method === 'POST' ? 201 : 200, ['ok' => true, 'userId' => $userId]);
} catch (mysqli_sql_exception $error) {
    $db->rollback();
    if ((int) $error->getCode() === 1062) {
        admin_json(409, ['ok' => false, 'error' => 'Ya existe una cuenta con ese correo.']);
    }
    error_log('Admin user management database error: ' . $error->getMessage());
    admin_json(500, ['ok' => false, 'error' => 'No se pudo guardar la cuenta.']);
} catch (Throwable $error) {
    $db->rollback();
    error_log('Admin user management error: ' . $error->getMessage());
    admin_json(500, ['ok' => false, 'error' => 'No se pudo guardar la cuenta.']);
}
