<?php

declare(strict_types=1);

require __DIR__ . '/../vendor/autoload.php';

use App\Core\PdoFactory;
use App\Core\TenantContext;
use App\Core\TenantResolutionMiddleware;
use App\Modules\Identity\TenantRepository;
use App\Modules\Identity\TenantResolver;
use Dotenv\Dotenv;

Dotenv::createImmutable(dirname(__DIR__))->safeLoad();

/**
 * @return list<array{0: string, 1: string, 2: callable(?TenantContext): void, 3: bool}>
 */
if (!function_exists('registerRoutes')) {
function registerRoutes(): array
{
    return [
        // Public route — no tenant resolution needed
        ['GET', '/health', function (?TenantContext $context): void {
            header('Content-Type: application/json');
            echo json_encode(['status' => 'ok', 'time' => gmdate('c')]);
        }, false],

        // Protected route — requires a valid tenant in the Host header
        ['GET', '/api/v1/whoami', function (?TenantContext $context): void {
            header('Content-Type: application/json');
            echo json_encode([
                'status'    => 'ok',
                'tenant_id' => $context?->tenantId,
                'user_id'   => $context?->userId,
            ]);
        }, true],
    ];
}
}

/**
 * @param list<array{0: string, 1: string, 2: callable(?TenantContext): void, 3: bool}> $routes
 */
if (!function_exists('dispatch')) {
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
            // Middleware resolves the context, then calls the handler WITH it
            $middleware->run($host, 0, $handler);
        } else {
            // Public route: call handler with null context
            $handler(null);
        }

        return;
    }

    http_response_code(404);
    header('Content-Type: application/json');
    echo json_encode(['error' => ['code' => 'NOT_FOUND', 'message' => 'Not found']]);
}
}

dispatch(registerRoutes());