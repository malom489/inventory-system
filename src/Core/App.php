<?php

declare(strict_types=1);

namespace App\Core;

use App\Modules\Identity\AuthService;
use App\Modules\Identity\TenantRepository;
use App\Modules\Identity\TenantResolver;
use App\Modules\Identity\TenantUserRepository;
use App\Modules\Identity\UserRepository;

final class App
{
    /**
     * @return list<array{0: string, 1: string, 2: callable(?TenantContext): void, 3: bool}>
     */
    public function registerRoutes(): array
    {
        return [
            ['GET', '/health', function (?TenantContext $context): void {
                header('Content-Type: application/json');
                echo json_encode(['status' => 'ok', 'time' => gmdate('c')]);
            }, false],

            ['GET', '/api/v1/whoami', function (?TenantContext $context): void {
                header('Content-Type: application/json');
                echo json_encode([
                    'status'    => 'ok',
                    'tenant_id' => $context?->tenantId,
                    'user_id'   => $context?->userId,
                ]);
            }, true],

            ['POST', '/api/v1/login', function (?TenantContext $context): void {
                $raw   = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];
                $email = $input['email'] ?? '';
                $password = $input['password'] ?? '';

                $pdo = PdoFactory::make();
                $auth = new AuthService(new UserRepository($pdo));

                if ($auth->login($email, $password)) {
                    header('Content-Type: application/json');
                    echo json_encode(['status' => 'ok', 'message' => 'Logged in']);
                } else {
                    http_response_code(401);
                    header('Content-Type: application/json');
                    echo json_encode(['error' => ['code' => 'INVALID_CREDENTIALS', 'message' => 'Invalid email or password']]);
                }
            }, false],
        ];
    }

    /**
     * @param list<array{0: string, 1: string, 2: callable(?TenantContext): void, 3: bool}> $routes
     */
    public function dispatch(array $routes): void
    {
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        $path   = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
        $host   = $_SERVER['HTTP_HOST'] ?? '';
        $userId = (int) ($_SESSION['user_id'] ?? 0);

        $pdo        = PdoFactory::make();
        $resolver   = new TenantResolver(
            new TenantRepository($pdo),
            new TenantUserRepository($pdo)
        );
        $middleware = new TenantResolutionMiddleware($resolver);

        foreach ($routes as [$routeMethod, $routePath, $handler, $requiresTenant]) {
            if ($routeMethod !== $method || $routePath !== $path) {
                continue;
            }

            if ($requiresTenant) {
                $middleware->run($host, $userId, $handler);
            } else {
                $handler(null);
            }

            return;
        }

        http_response_code(404);
        header('Content-Type: application/json');
        echo json_encode(['error' => ['code' => 'NOT_FOUND', 'message' => 'Not found']]);
    }

    public function run(): void
    {
        $this->dispatch($this->registerRoutes());
    }
}
