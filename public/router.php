<?php
declare(strict_types=1);

$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);

// 1. API routes go to index.php
if (str_starts_with($uri, '/api/') || $uri === '/health') {
    require __DIR__ . '/index.php';
    return true;
}

// 2. Existing static files: let PHP's built-in server serve them
if ($uri !== '/' && is_file(__DIR__ . $uri)) {
    return false;
}

// 3. Missing files with extensions: return 404 (never fall through to HTML)
if ($uri !== '/' && preg_match('/\.(js|css|png|jpg|jpeg|gif|svg|woff|woff2|ttf|ico|map)$/', $uri)) {
    http_response_code(404);
    header('Content-Type: text/plain');
    echo 'Not Found: ' . $uri;
    return true;
}

// 4. Everything else: serve the SPA shell
readfile(__DIR__ . '/index.html');
return true;