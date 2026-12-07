<?php

declare(strict_types=1);

namespace App\Core;

use App\Modules\Catalog\CategoryRepository;
use App\Modules\Catalog\CategoryService;
use App\Modules\Catalog\ProductRepository;
use App\Modules\Catalog\ProductService;
use App\Modules\Identity\AuthService;
use App\Modules\Identity\TenantRepository;
use App\Modules\Identity\TenantResolver;
use App\Modules\Identity\TenantUserRepository;
use App\Modules\Identity\UserRepository;
use App\Modules\Inventory\StockLevelRepository;
use App\Modules\Inventory\StockMovementRepository;
use App\Modules\Inventory\StockService;
use App\Modules\Sales\DocumentNumberGenerator;
use App\Modules\Sales\SalesOrderRepository;
use App\Modules\Sales\SalesOrderService;

final class App
{
    private readonly PdoFactory $pdoFactory;

    public function __construct()
    {
        $this->pdoFactory = new PdoFactory();
    }

    /**
     * @return list<array{0: string, 1: string, 2: callable(?TenantContext, array<string, string>): void, 3: bool}>
     */
    public function registerRoutes(): array
    {
        $pdo  = $this->pdoFactory->make();
        $auth = new AuthService(new UserRepository($pdo));

        return [
            ['GET', '/health', function (?TenantContext $context, array $params): void {
                header('Content-Type: application/json');
                echo json_encode(['status' => 'ok', 'time' => gmdate('c')]);
            }, false],

            ['GET', '/api/v1/whoami', function (?TenantContext $context, array $params): void {
                header('Content-Type: application/json');
                echo json_encode([
                    'status'    => 'ok',
                    'tenant_id' => $context?->tenantId,
                    'user_id'   => $context?->userId,
                ]);
            }, true],

            ['POST', '/api/v1/login', function (?TenantContext $context, array $params) use ($auth): void {
                $raw      = file_get_contents('php://input');
                $input    = json_decode((string) $raw, true);
                $input    = is_array($input) ? $input : [];
                $email    = (string) ($input['email'] ?? '');
                $password = (string) ($input['password'] ?? '');

                if ($auth->login($email, $password)) {
                    header('Content-Type: application/json');
                    echo json_encode(['status' => 'ok', 'message' => 'Logged in']);
                } else {
                    http_response_code(401);
                    header('Content-Type: application/json');
                    echo json_encode(['error' => ['code' => 'INVALID_CREDENTIALS', 'message' => 'Invalid email or password']]);
                }
            }, false],

            ['POST', '/api/v1/logout', function (?TenantContext $context, array $params) use ($auth): void {
                $auth->logout();
                header('Content-Type: application/json');
                echo json_encode(['status' => 'ok', 'message' => 'Logged out']);
            }, false],

            // --- Catalog: Categories ---
            ['GET', '/api/v1/categories', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $service = new CategoryService(new CategoryRepository($pdo, $context));
                header('Content-Type: application/json');
                echo json_encode(['data' => $service->list()]);
            }, true],

            ['POST', '/api/v1/categories', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $raw   = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $service  = new CategoryService(new CategoryRepository($pdo, $context));
                $category = $service->create((string) ($input['name'] ?? ''));

                http_response_code(201);
                header('Content-Type: application/json');
                echo json_encode(['data' => $category]);
            }, true],

            // --- Catalog: Products ---
            ['GET', '/api/v1/products', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $service = new ProductService(new ProductRepository($pdo, $context));
                header('Content-Type: application/json');
                echo json_encode(['data' => $service->list()]);
            }, true],

            ['POST', '/api/v1/products', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $raw   = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $service = new ProductService(new ProductRepository($pdo, $context));
                $product = $service->create(
                    (string) ($input['sku'] ?? ''),
                    (string) ($input['name'] ?? ''),
                    (string) ($input['unit'] ?? 'pcs'),
                    (string) ($input['sale_price'] ?? '0.00')
                );

                http_response_code(201);
                header('Content-Type: application/json');
                echo json_encode(['data' => $product]);
            }, true],

            ['PUT', '/api/v1/products/{publicId}', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $raw      = file_get_contents('php://input');
                $input    = json_decode((string) $raw, true);
                $input    = is_array($input) ? $input : [];
                $version  = (int) ($input['version'] ?? 0);
                $publicId = (string) ($params['publicId'] ?? '');

                $service = new ProductService(new ProductRepository($pdo, $context));
                $product = $service->update($publicId, $version, $input);

                header('Content-Type: application/json');
                echo json_encode(['data' => $product]);
            }, true],

            // --- Inventory ---
            ['POST', '/api/v1/stock/receive', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $raw   = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $service = new StockService(
                    $pdo,
                    new StockLevelRepository($pdo, $context),
                    new StockMovementRepository($pdo, $context)
                );

                $service->receive(
                    (int) ($input['warehouse_id'] ?? 0),
                    (int) ($input['product_id'] ?? 0),
                    (string) ($input['qty'] ?? '0.0000'),
                    $context->userId
                );

                header('Content-Type: application/json');
                echo json_encode(['status' => 'ok', 'message' => 'Stock received']);
            }, true],

            ['POST', '/api/v1/stock/issue', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $raw   = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $service = new StockService(
                    $pdo,
                    new StockLevelRepository($pdo, $context),
                    new StockMovementRepository($pdo, $context)
                );

                $service->issue(
                    (int) ($input['warehouse_id'] ?? 0),
                    (int) ($input['product_id'] ?? 0),
                    (string) ($input['qty'] ?? '0.0000'),
                    $context->userId
                );

                header('Content-Type: application/json');
                echo json_encode(['status' => 'ok', 'message' => 'Stock issued']);
            }, true],

            // --- Sales Orders ---
            ['POST', '/api/v1/sales-orders', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $raw   = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $stock = new StockService(
                    $pdo,
                    new StockLevelRepository($pdo, $context),
                    new StockMovementRepository($pdo, $context)
                );

                $service = new SalesOrderService(
                    $pdo,
                    new SalesOrderRepository($pdo, $context),
                    new DocumentNumberGenerator($pdo),
                    $stock
                );

                /** @var array<int, array{product_id: int, sku: string, name: string, qty: string, unit_price: string, tax_rate: string}> $lines */
                $lines = $input['lines'] ?? [];

                $order = $service->createDraft(
                    $context->tenantId,
                    (int) ($input['customer_id'] ?? 0),
                    (int) ($input['warehouse_id'] ?? 0),
                    $context->userId,
                    $lines
                );

                http_response_code(201);
                header('Content-Type: application/json');
                echo json_encode(['data' => $order]);
            }, true],

            ['POST', '/api/v1/sales-orders/{publicId}/confirm', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $publicId = (string) ($params['publicId'] ?? '');

                $stock = new StockService(
                    $pdo,
                    new StockLevelRepository($pdo, $context),
                    new StockMovementRepository($pdo, $context)
                );

                $service = new SalesOrderService(
                    $pdo,
                    new SalesOrderRepository($pdo, $context),
                    new DocumentNumberGenerator($pdo),
                    $stock
                );

                $service->confirm($publicId);

                header('Content-Type: application/json');
                echo json_encode(['status' => 'ok', 'message' => 'Order confirmed']);
            }, true],

            ['POST', '/api/v1/sales-orders/{publicId}/fulfil', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $publicId = (string) ($params['publicId'] ?? '');

                $stock = new StockService(
                    $pdo,
                    new StockLevelRepository($pdo, $context),
                    new StockMovementRepository($pdo, $context)
                );

                $service = new SalesOrderService(
                    $pdo,
                    new SalesOrderRepository($pdo, $context),
                    new DocumentNumberGenerator($pdo),
                    $stock
                );

                $service->fulfill($publicId, $context->userId);

                header('Content-Type: application/json');
                echo json_encode(['status' => 'ok', 'message' => 'Order fulfilled']);
            }, true],
        ];
    }

    /**
     * @param list<array{0: string, 1: string, 2: callable(?TenantContext, array<string, string>): void, 3: bool}> $routes
     */
    public function dispatch(array $routes): void
    {
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        $path   = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
        $host   = $_SERVER['HTTP_HOST'] ?? '';
        $userId = (int) ($_SESSION['user_id'] ?? 0);

        $pdo        = $this->pdoFactory->make();
        $resolver   = new TenantResolver(
            new TenantRepository($pdo),
            new TenantUserRepository($pdo)
        );
        $middleware = new TenantResolutionMiddleware($resolver);

        foreach ($routes as [$routeMethod, $routePath, $handler, $requiresTenant]) {
            if ($routeMethod !== $method) {
                continue;
            }

            $pattern = '#^' . preg_replace('/\{([a-zA-Z0-9_]+)\}/', '(?P<$1>[^/]+)', $routePath) . '$#';

            if (!preg_match($pattern, $path, $matches)) {
                continue;
            }

            /** @var array<string, string> $params */
            $params = [];
            foreach ($matches as $key => $value) {
                if (is_string($key)) {
                    $params[$key] = $value;
                }
            }

            try {
                if ($requiresTenant) {
                    $middleware->run($host, $userId, function (TenantContext $context) use ($handler, $params): void {
                        $handler($context, $params);
                    });
                } else {
                    $handler(null, $params);
                }
            } catch (HttpException $e) {
                http_response_code($e->statusCode);
                header('Content-Type: application/json');
                echo json_encode(['error' => ['code' => 'HTTP_ERROR', 'message' => $e->getMessage()]]);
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
