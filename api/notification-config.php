<?php

declare(strict_types=1);

require_once __DIR__ . '/config.php';

// Editá este archivo para cambiar el contenido de las notificaciones push.
// Clima: {temperature}, {condition}, {maximum}, {minimum}, {precipitation_probability}.
// Aviso municipal: {title}, {detail}.
return [
    'title' => 'Clima de hoy en Laborde',
    'message' => 'Ahora: {temperature} °C, {condition}. Máx. {maximum} °C, mín. {minimum} °C. Probabilidad de lluvia: {precipitation_probability}.',
    'link' => rtrim(SITE_URL, '/') . '/index.html',
    'municipal_notice' => [
        'title' => 'Información de Laborde',
        'message' => 'Aviso municipal: {title}. {detail}',
        'link' => rtrim(SITE_URL, '/') . '/index.html#hoy',
    ],
];
