<?php

declare(strict_types=1);

require __DIR__ . '/../vendor/autoload.php';

use App\Core\PdoFactory;
use App\Core\TenantResolutionMiddleware;
use App\Modules\Identity\TenantRepository;
use App\Modules\Identity\TenantResolver;
use Dotenv\Dotenv;

Dotenv::createImmutable(dirname(__DIR__))->safeLoad();

/**
 * @return list<array{0: string, 1: string, 2: callable(): void, 3: bool}>
 */
function registerRoutes(): array
{
    return [
        ['GET', '/health', function (): void {
            header('Content-Type: application/json');
            echo json_encode(['status' => 'ok', 'time' => gmdate('c')]);
        }, false],
    ];
}

/**
 * @param list<array{0: string, 1: string, 2: callable(): void, 3: bool}> $routes
 */
function dispatch(array $routes): void
{
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $path   = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    $host   = $_SERVER['HTTP_HOST'] ?? '';

    $pdo        = PdoFactory::make();
    $resolver   = new TenantResolver(new TenantRepository($pdo));
    $middleware = new TenantResolutionMiddleware($resolver);

    foreach ($routes as [$routeMethod, $routePath, $handler, $requiresTenant]) {
        if ($routeMethod !== $method || $routePath !== $path) {
            continue;
        }

        if ($requiresTenant) {
            $middleware->run($host, 0, function ($context) use ($handler): void {
                $handler();
            });
        } else {
            $handler();
        }

        return;
    }

    http_response_code(404);
    header('Content-Type: application/json');
    echo json_encode(['error' => ['code' => 'NOT_FOUND', 'message' => 'Not found']]);
}

dispatch(registerRoutes());