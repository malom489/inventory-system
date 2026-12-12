<?php

declare(strict_types=1);

namespace App\Core;
use App\Modules\Dashboard\DashboardRepository;
use App\Modules\Dashboard\DashboardService;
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
     * @return list<array{0: string, 1: string, 2: callable(?TenantContext, array<string, string>): void, 3: bool, 4: ?string}>
     */
    public function registerRoutes(): array
    {
        $pdo  = $this->pdoFactory->make();
        
        // Note: AuthService now requires TenantUserRepository for role lookup
        $auth = new AuthService(
            new UserRepository($pdo),
            new TenantUserRepository($pdo)
        );

        return [
            ['GET', '/health', function (?TenantContext $context, array $params): void {
                header('Content-Type: application/json');
                echo json_encode(['status' => 'ok', 'time' => gmdate('c')]);
            }, false, null],

            ['GET', '/api/v1/whoami', function (?TenantContext $context, array $params): void {
                header('Content-Type: application/json');
                echo json_encode([
                    'status'    => 'ok',
                    'tenant_id' => $context?->tenantId,
                    'user_id'   => $context?->userId,
                    'role'      => $context?->role, // Added role to response
                ]);
            }, true, 'viewer'],

            ['POST', '/api/v1/register', function (?TenantContext $context, array $params) use ($pdo): void {
                $raw   = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $email    = trim((string) ($input['email'] ?? ''));
                $password = (string) ($input['password'] ?? '');
                $name     = trim((string) ($input['name'] ?? 'User'));

                if (empty($email) || empty($password)) {
                    throw new HttpException(422, 'Email and password are required');
                }

                // Resolve tenant
                $host = $_SERVER['HTTP_HOST'] ?? '';
                if (isset($_GET['tenant']) && is_string($_GET['tenant']) && $_GET['tenant'] !== '') {
                    $host = $_GET['tenant'] . '.localhost';
                }

                $subdomain = \App\Core\SubdomainParser::extract($host);
                if ($subdomain === null) {
                    throw new HttpException(400, 'Cannot register without a tenant subdomain');
                }

                $tenantStmt = $pdo->prepare('SELECT id FROM tenants WHERE slug = ? AND status = "active"');
                $tenantStmt->execute([$subdomain]);
                $tenant = $tenantStmt->fetch();

                if (!$tenant) {
                    throw new HttpException(404, 'Tenant not found or inactive');
                }
                $tid = (int) $tenant['id'];

                // Check if user exists
                $check = $pdo->prepare('SELECT id FROM users WHERE email = ?');
                $check->execute([$email]);
                if ($check->fetch()) {
                    throw new HttpException(409, 'Email already exists');
                }

                // Create user
                $hash = password_hash($password, PASSWORD_BCRYPT);
                $st = $pdo->prepare('INSERT INTO users (email, password_hash, name) VALUES (?, ?, ?)');
                $st->execute([$email, $hash, $name]);
                $userId = (int) $pdo->lastInsertId();

                // Add membership as 'admin' for the first user of a tenant, otherwise 'viewer'
                $roleCheck = $pdo->prepare('SELECT COUNT(*) FROM tenant_users WHERE tenant_id = ?');
                $roleCheck->execute([$tid]);
                $isFirstUser = (int) $roleCheck->fetchColumn() === 0;

                $roleName = $isFirstUser ? 'admin' : 'viewer';
                
                $roleStmt = $pdo->prepare('SELECT id FROM roles WHERE tenant_id = ? AND name = ?');
                $roleStmt->execute([$tid, $roleName]);
                $roleId = $roleStmt->fetchColumn();

                if (!$roleId) {
                    throw new HttpException(500, 'Roles not configured for this tenant.');
                }

                $memStmt = $pdo->prepare('INSERT INTO tenant_users (tenant_id, user_id, role_id, status) VALUES (?, ?, ?, "active")');
                $memStmt->execute([$tid, $userId, $roleId]);

                // Log them in immediately
                session_regenerate_id(true);
                $_SESSION['user_id'] = $userId;
                $_SESSION['user_name'] = $name;
                $_SESSION['role'] = $roleName;
                $_SESSION['tenant_id'] = $tid;

                http_response_code(201);
                header('Content-Type: application/json');
                echo json_encode(['status' => 'ok', 'message' => 'Account created and logged in']);
            }, false, null],

            ['POST', '/api/v1/login', function (?TenantContext $context, array $params) use ($auth, $pdo): void {
                $raw   = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];
                $email = (string) ($input['email'] ?? '');
                $password = (string) ($input['password'] ?? '');

                $host = $_SERVER['HTTP_HOST'] ?? '';
                if (isset($_GET['tenant']) && is_string($_GET['tenant']) && $_GET['tenant'] !== '') {
                    $host = $_GET['tenant'] . '.localhost';
                }
                $subdomain = \App\Core\SubdomainParser::extract($host);
                
                if ($subdomain === null) {
                    throw new HttpException(400, 'No tenant in host');
                }

                $tenantStmt = $pdo->prepare('SELECT id FROM tenants WHERE slug = ? AND status = "active"');
                $tenantStmt->execute([$subdomain]);
                $tenant = $tenantStmt->fetch();

                if (!$tenant) {
                    throw new HttpException(404, 'Tenant not found');
                }

                if ($auth->login($email, $password, (int) $tenant['id'])) {
                    header('Content-Type: application/json');
                    echo json_encode(['status' => 'ok', 'message' => 'Logged in']);
                } else {
                    throw new HttpException(401, 'Invalid email, password, or not a member of this tenant');
                }
            }, false, null],

            ['POST', '/api/v1/logout', function (?TenantContext $context, array $params) use ($auth): void {
                $auth->logout();
                header('Content-Type: application/json');
                echo json_encode(['status' => 'ok', 'message' => 'Logged out']);
            }, false, null],

            // --- Catalog: Categories ---
            ['GET', '/api/v1/categories', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $service = new CategoryService(new CategoryRepository($pdo, $context));
                header('Content-Type: application/json');
                echo json_encode(['data' => $service->list()]);
            }, true, 'viewer'],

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
            }, true, 'admin'],

            // --- Catalog: Products ---
            ['GET', '/api/v1/products', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $service = new ProductService(new ProductRepository($pdo, $context));
                header('Content-Type: application/json');
                echo json_encode(['data' => $service->list()]);
            }, true, 'viewer'],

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
            }, true, 'admin'],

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
            }, true, 'admin'],

            // --- Inventory ---
            ['GET', '/api/v1/stock', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $repo = new StockLevelRepository($pdo, $context);
                $levels = $repo->getAllLevels();

                header('Content-Type: application/json');
                echo json_encode(['data' => $levels]);
            }, true, 'manager'],

            ['GET', '/api/v1/stock/{productId}/movements', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);
                $productId = (int) ($params['productId'] ?? 0);

                $repo = new StockMovementRepository($pdo, $context);
                $movements = $repo->getMovementsForProduct($productId);

                header('Content-Type: application/json');
                echo json_encode(['data' => $movements]);
            }, true, 'manager'],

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
            }, true, 'admin'],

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
            }, true, 'admin'],
            // --- Dashboard ---
          ['GET', '/api/v1/dashboard/overview', function (?TenantContext $context, array $params) use ($pdo): void {
              assert($context !== null);

             $repository = new DashboardRepository($pdo, $context);
             $service = new DashboardService($repository);

            header('Content-Type: application/json');
            echo json_encode([
                'data' => $service->getOverview(),
                ]);
            }, true, 'viewer'],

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
            }, true, 'manager'],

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
            }, true, 'manager'],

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
            }, true, 'manager'],
        ];
    }

    /**
     * @param list<array{0: string, 1: string, 2: callable(?TenantContext, array<string, string>): void, 3: bool, 4: ?string}> $routes
     */
    public function dispatch(array $routes): void
    {
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        $path   = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

        $host   = $_SERVER['HTTP_HOST'] ?? '';
        if (isset($_GET['tenant']) && is_string($_GET['tenant']) && $_GET['tenant'] !== '') {
            $host = $_GET['tenant'] . '.localhost';
        }

        $userId = (int) ($_SESSION['user_id'] ?? 0);

        $pdo        = $this->pdoFactory->make();
        $resolver   = new TenantResolver(
            new TenantRepository($pdo),
            new TenantUserRepository($pdo)
        );
        $middleware = new TenantResolutionMiddleware($resolver);

        foreach ($routes as [$routeMethod, $routePath, $handler, $requiresTenant, $requiredRole]) {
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
                    $middleware->run($host, $userId, function (TenantContext $context) use ($handler, $params, $requiredRole): void {
                        // --- ROLE ENFORCEMENT ---
                        if ($requiredRole !== null) {
                            $hierarchy = ['viewer' => 1, 'manager' => 2, 'admin' => 3];
                            $userLevel = $hierarchy[$context->role] ?? 0;
                            $requiredLevel = $hierarchy[$requiredRole] ?? 999;

                            if ($userLevel < $requiredLevel) {
                                throw new HttpException(403, "Access denied. Requires role '{$requiredRole}' or higher.");
                            }
                        }
                        
                        $handler($context, $params);
                    });
                } else {
                    $handler(null, $params);
                }
            } catch (HttpException $e) {
                http_response_code($e->statusCode);
                header('Content-Type: application/json');
                echo json_encode(['error' => ['code' => 'HTTP_ERROR', 'message' => $e->getMessage()]]);
            } catch (\Throwable $e) {
                error_log($e->getMessage() . "\n" . $e->getTraceAsString());
                http_response_code(500);
                header('Content-Type: application/json');
                echo json_encode(['error' => ['code' => 'INTERNAL_SERVER_ERROR', 'message' => 'An unexpected error occurred.']]);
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