<?php
declare(strict_types=1);

$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);

// Serve real static files (css, js, images)
if ($uri !== '/' && file_exists(__DIR__ . $uri) && is_file(__DIR__ . $uri)) {
    return false;
}

// Route API and health through index.php
if (str_starts_with($uri, '/api/') || $uri === '/health') {
    require __DIR__ . '/index.php';
    return true;
}

// Everything else: serve the SPA shell
readfile(__DIR__ . '/index.html');
return true;