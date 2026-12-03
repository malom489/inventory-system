<?php

declare(strict_types=1);

require __DIR__ . '/../vendor/autoload.php';

use Dotenv\Dotenv;

Dotenv::createImmutable(dirname(__DIR__))->safeLoad();

function registerRoutes(): array
{
    return [
        ['GET', '/health', function (): void {
            header('Content-Type: application/json');
            echo json_encode(['status' => 'ok', 'time' => gmdate('c')]);
        }],
    ];
}


function dispatch(array $routes): void
{
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $path   = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

    foreach ($routes as [$routeMethod, $routePath, $handler]) {
        if ($routeMethod === $method && $routePath === $path) {
            $handler();

            return;
        }
    }

    http_response_code(404);
    header('Content-Type: application/json');
    echo json_encode(['error' => ['code' => 'NOT_FOUND', 'message' => 'Not found']]);
}

dispatch(registerRoutes());