<?php

declare(strict_types=1);

namespace App\Core;

use App\Modules\Catalog\CategoryRepository;
use App\Modules\Catalog\CategoryService;
use App\Modules\Catalog\ProductRepository;
use App\Modules\Catalog\ProductService;
use App\Modules\Dashboard\DashboardRepository;
use App\Modules\Dashboard\DashboardService;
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
     * Resolve effective warehouse ID: non-admin users are locked to their assigned warehouse.
     */
    private function resolveEffectiveWarehouseId(TenantContext $context, mixed $requestedWarehouseId): int
    {
        $requested = (int) ($requestedWarehouseId ?? 0);

        if ($context->role !== 'admin' && $context->warehouseId !== null) {
            return $context->warehouseId;
        }

        if ($requested > 0) {
            return $requested;
        }

        if ($context->warehouseId !== null) {
            return $context->warehouseId;
        }

        throw new HttpException(422, 'No warehouse assigned or selected for this operation.');
    }

    /**
     * @return list<array{0: string, 1: string, 2: callable(?TenantContext, array<string, string>): void, 3: bool, 4: ?string}>
     */
    public function registerRoutes(): array
    {
        $pdo = $this->pdoFactory->make();

        $auth = new AuthService(
            new UserRepository($pdo),
            new TenantUserRepository($pdo),
            $pdo
        );

        return [
            // Health
            ['GET', '/health', function (?TenantContext $context, array $params): void {
                header('Content-Type: application/json');
                echo json_encode([
                    'status' => 'ok',
                    'time' => gmdate('c'),
                ]);
            }, false, null],

            // Identity
            ['GET', '/api/v1/whoami', function (?TenantContext $context, array $params) use ($pdo): void {
                $warehouseName = $_SESSION['warehouse_name'] ?? null;

                if ($context !== null && $context->warehouseId !== null) {
                    $whStmt = $pdo->prepare(
                        'SELECT name FROM warehouses WHERE tenant_id = ? AND id = ? LIMIT 1'
                    );
                    $whStmt->execute([$context->tenantId, $context->warehouseId]);
                    $resolvedName = $whStmt->fetchColumn();
                    if ($resolvedName !== false) {
                        $warehouseName = (string) $resolvedName;
                        $_SESSION['warehouse_id'] = $context->warehouseId;
                        $_SESSION['warehouse_name'] = $warehouseName;
                    }
                }

                header('Content-Type: application/json');
                echo json_encode([
                    'status'         => 'ok',
                    'tenant_id'      => $context?->tenantId,
                    'user_id'        => $context?->userId,
                    'user_name'      => $_SESSION['user_name'] ?? null,
                    'role'           => $context?->role,
                    'warehouse_id'   => $context?->warehouseId,
                    'warehouse_name' => $warehouseName,
                ]);
            }, true, 'viewer'],

            // Warehouses list for current tenant
            ['GET', '/api/v1/warehouses', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $stmt = $pdo->prepare(
                    'SELECT id, name, is_active
                     FROM warehouses
                     WHERE tenant_id = :tenant_id
                       AND is_active = 1
                     ORDER BY id ASC'
                );
                $stmt->execute([':tenant_id' => $context->tenantId]);

                header('Content-Type: application/json');
                echo json_encode([
                    'data' => $stmt->fetchAll(\PDO::FETCH_ASSOC),
                ]);
            }, true, 'viewer'],

            // Admin: Create a new branch warehouse
            ['POST', '/api/v1/warehouses', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $raw = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $name = trim((string) ($input['name'] ?? ''));
                if ($name === '') {
                    throw new HttpException(422, 'Warehouse name is required.');
                }

                $dupStmt = $pdo->prepare(
                    'SELECT id FROM warehouses WHERE tenant_id = ? AND name = ? LIMIT 1'
                );
                $dupStmt->execute([$context->tenantId, $name]);
                if ($dupStmt->fetchColumn()) {
                    throw new HttpException(409, 'A warehouse with that name already exists.');
                }

                $stmt = $pdo->prepare(
                    'INSERT INTO warehouses (tenant_id, name, is_active) VALUES (?, ?, 1)'
                );
                $stmt->execute([$context->tenantId, $name]);

                http_response_code(201);
                header('Content-Type: application/json');
                echo json_encode([
                    'status' => 'ok',
                    'data' => [
                        'id' => (int) $pdo->lastInsertId(),
                        'name' => $name,
                        'is_active' => 1,
                    ],
                ]);
            }, true, 'admin'],

            // Admin: List all staff in this tenant with role & assigned warehouse
            ['GET', '/api/v1/team', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $stmt = $pdo->prepare(
                    'SELECT
                        u.id AS user_id,
                        u.name,
                        u.email,
                        r.name AS role,
                        tu.warehouse_id,
                        w.name AS warehouse_name,
                        tu.status
                     FROM tenant_users tu
                     INNER JOIN users u ON u.id = tu.user_id
                     INNER JOIN roles r ON r.id = tu.role_id AND r.tenant_id = tu.tenant_id
                     LEFT JOIN warehouses w ON w.id = tu.warehouse_id AND w.tenant_id = tu.tenant_id
                     WHERE tu.tenant_id = :tenant_id
                     ORDER BY u.name ASC'
                );
                $stmt->execute([':tenant_id' => $context->tenantId]);

                header('Content-Type: application/json');
                echo json_encode(['data' => $stmt->fetchAll(\PDO::FETCH_ASSOC)]);
            }, true, 'admin'],

            // Admin: Create/link a staff member and assign role + warehouse
            ['POST', '/api/v1/team', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $raw = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $name        = trim((string) ($input['name'] ?? ''));
                $email       = strtolower(trim((string) ($input['email'] ?? '')));
                $password    = (string) ($input['password'] ?? '');
                $roleName    = trim((string) ($input['role'] ?? 'viewer'));
                $warehouseId = (int) ($input['warehouse_id'] ?? 0);

                if ($name === '' || $email === '' || $warehouseId <= 0) {
                    throw new HttpException(422, 'Name, email, and warehouse are required.');
                }

                // 1. Validate role in this tenant
                $roleStmt = $pdo->prepare('SELECT id FROM roles WHERE tenant_id = ? AND name = ? LIMIT 1');
                $roleStmt->execute([$context->tenantId, $roleName]);
                $roleId = $roleStmt->fetchColumn();
                if (!$roleId) {
                    throw new HttpException(422, 'Invalid role selected.');
                }

                // 2. Validate warehouse belongs to this tenant
                $whStmt = $pdo->prepare(
                    'SELECT id FROM warehouses WHERE tenant_id = ? AND id = ? AND is_active = 1 LIMIT 1'
                );
                $whStmt->execute([$context->tenantId, $warehouseId]);
                if (!$whStmt->fetchColumn()) {
                    throw new HttpException(422, 'Selected warehouse does not belong to this tenant.');
                }

                $pdo->beginTransaction();
                try {
                    // 3. Find existing global user or create a new user account
                    $userStmt = $pdo->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
                    $userStmt->execute([$email]);
                    $existingUserId = $userStmt->fetchColumn();

                    if ($existingUserId) {
                        $userId = (int) $existingUserId;
                        if ($password !== '') {
                            $hash = password_hash($password, PASSWORD_BCRYPT);
                            $updUser = $pdo->prepare('UPDATE users SET name = ?, password_hash = ? WHERE id = ?');
                            $updUser->execute([$name, $hash, $userId]);
                        } else {
                            $updUser = $pdo->prepare('UPDATE users SET name = ? WHERE id = ?');
                            $updUser->execute([$name, $userId]);
                        }
                    } else {
                        if ($password === '') {
                            throw new HttpException(422, 'Password is required when creating a new user.');
                        }
                        $hash = password_hash($password, PASSWORD_BCRYPT);
                        $insUser = $pdo->prepare('INSERT INTO users (email, password_hash, name) VALUES (?, ?, ?)');
                        $insUser->execute([$email, $hash, $name]);
                        $userId = (int) $pdo->lastInsertId();
                    }

                    // 4. Upsert tenant_users assignment
                    $upsert = $pdo->prepare(
                        'INSERT INTO tenant_users (tenant_id, user_id, role_id, warehouse_id, status)
                         VALUES (:tenant_id, :user_id, :role_id, :warehouse_id, "active")
                         ON DUPLICATE KEY UPDATE
                            role_id = VALUES(role_id),
                            warehouse_id = VALUES(warehouse_id),
                            status = "active"'
                    );
                    $upsert->execute([
                        ':tenant_id'    => $context->tenantId,
                        ':user_id'      => $userId,
                        ':role_id'      => (int) $roleId,
                        ':warehouse_id' => $warehouseId,
                    ]);

                    $pdo->commit();
                } catch (\Throwable $e) {
                    if ($pdo->inTransaction()) {
                        $pdo->rollBack();
                    }
                    throw $e;
                }

                http_response_code(201);
                header('Content-Type: application/json');
                echo json_encode([
                    'status'  => 'ok',
                    'message' => 'Staff member assigned to role and warehouse.',
                ]);
            }, true, 'admin'],

            ['POST', '/api/v1/register', function (?TenantContext $context, array $params) use ($pdo): void {
                $raw = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $email = trim((string) ($input['email'] ?? ''));
                $password = (string) ($input['password'] ?? '');
                $name = trim((string) ($input['name'] ?? 'User'));

                if ($email === '' || $password === '') {
                    throw new HttpException(422, 'Email and password are required');
                }

                $host = $_SERVER['HTTP_HOST'] ?? '';

                if (isset($_GET['tenant']) && is_string($_GET['tenant']) && $_GET['tenant'] !== '') {
                    $host = $_GET['tenant'] . '.localhost';
                }

                $subdomain = SubdomainParser::extract($host);

                if ($subdomain === null) {
                    throw new HttpException(400, 'Cannot register without a tenant subdomain');
                }

                $tenantStmt = $pdo->prepare(
                    'SELECT id FROM tenants WHERE slug = ? AND status = "active"'
                );
                $tenantStmt->execute([$subdomain]);
                $tenant = $tenantStmt->fetch();

                if (!$tenant) {
                    throw new HttpException(404, 'Tenant not found or inactive');
                }

                $tenantId = (int) $tenant['id'];

                $check = $pdo->prepare('SELECT id FROM users WHERE email = ?');
                $check->execute([$email]);

                if ($check->fetch()) {
                    throw new HttpException(409, 'Email already exists');
                }

                $hash = password_hash($password, PASSWORD_BCRYPT);

                $st = $pdo->prepare(
                    'INSERT INTO users (email, password_hash, name) VALUES (?, ?, ?)'
                );
                $st->execute([$email, $hash, $name]);

                $userId = (int) $pdo->lastInsertId();

                $roleCheck = $pdo->prepare(
                    'SELECT COUNT(*) FROM tenant_users WHERE tenant_id = ?'
                );
                $roleCheck->execute([$tenantId]);

                $isFirstUser = (int) $roleCheck->fetchColumn() === 0;
                $roleName = $isFirstUser ? 'admin' : 'viewer';

                $roleStmt = $pdo->prepare(
                    'SELECT id FROM roles WHERE tenant_id = ? AND name = ?'
                );
                $roleStmt->execute([$tenantId, $roleName]);

                $roleId = $roleStmt->fetchColumn();

                if (!$roleId) {
                    throw new HttpException(500, 'Roles not configured for this tenant.');
                }

                // Resolve or auto-create default warehouse for this tenant
                $whStmt = $pdo->prepare(
                    'SELECT id, name FROM warehouses WHERE tenant_id = ? AND is_active = 1 ORDER BY id ASC LIMIT 1'
                );
                $whStmt->execute([$tenantId]);
                $warehouse = $whStmt->fetch(\PDO::FETCH_ASSOC);

                if (!$warehouse) {
                    $createWh = $pdo->prepare(
                        'INSERT INTO warehouses (tenant_id, name, is_active) VALUES (?, ?, 1)'
                    );
                    $createWh->execute([$tenantId, 'Main Branch']);
                    $warehouseId = (int) $pdo->lastInsertId();
                    $warehouseName = 'Main Branch';
                } else {
                    $warehouseId = (int) $warehouse['id'];
                    $warehouseName = (string) $warehouse['name'];
                }

                $memStmt = $pdo->prepare(
                    'INSERT INTO tenant_users (tenant_id, user_id, role_id, warehouse_id, status)
                     VALUES (?, ?, ?, ?, "active")'
                );
                $memStmt->execute([$tenantId, $userId, $roleId, $warehouseId]);

                session_regenerate_id(true);

                $_SESSION['user_id']        = $userId;
                $_SESSION['user_name']      = $name;
                $_SESSION['role']           = $roleName;
                $_SESSION['tenant_id']      = $tenantId;
                $_SESSION['warehouse_id']   = $warehouseId;
                $_SESSION['warehouse_name'] = $warehouseName;

                http_response_code(201);
                header('Content-Type: application/json');
                echo json_encode([
                    'status'  => 'ok',
                    'message' => 'Account created and logged in',
                ]);
            }, false, null],

            ['POST', '/api/v1/login', function (?TenantContext $context, array $params) use ($auth, $pdo): void {
                $raw = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $email = (string) ($input['email'] ?? '');
                $password = (string) ($input['password'] ?? '');

                $host = $_SERVER['HTTP_HOST'] ?? '';

                if (isset($_GET['tenant']) && is_string($_GET['tenant']) && $_GET['tenant'] !== '') {
                    $host = $_GET['tenant'] . '.localhost';
                }

                $subdomain = SubdomainParser::extract($host);

                if ($subdomain === null) {
                    throw new HttpException(400, 'No tenant in host');
                }

                $tenantStmt = $pdo->prepare(
                    'SELECT id FROM tenants WHERE slug = ? AND status = "active"'
                );
                $tenantStmt->execute([$subdomain]);
                $tenant = $tenantStmt->fetch();

                if (!$tenant) {
                    throw new HttpException(404, 'Tenant not found');
                }

                if ($auth->login($email, $password, (int) $tenant['id'])) {
                    header('Content-Type: application/json');
                    echo json_encode([
                        'status'  => 'ok',
                        'message' => 'Logged in',
                    ]);
                } else {
                    throw new HttpException(
                        401,
                        'Invalid email, password, or not a member of this tenant'
                    );
                }
            }, false, null],

            ['POST', '/api/v1/logout', function (?TenantContext $context, array $params) use ($auth): void {
                $auth->logout();

                header('Content-Type: application/json');
                echo json_encode([
                    'status'  => 'ok',
                    'message' => 'Logged out',
                ]);
            }, false, null],

            // Catalog: Categories
            ['GET', '/api/v1/categories', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $service = new CategoryService(
                    new CategoryRepository($pdo, $context)
                );

                header('Content-Type: application/json');
                echo json_encode(['data' => $service->list()]);
            }, true, 'viewer'],

            ['POST', '/api/v1/categories', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $raw = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $service = new CategoryService(
                    new CategoryRepository($pdo, $context)
                );

                $category = $service->create(
                    (string) ($input['name'] ?? '')
                );

                http_response_code(201);
                header('Content-Type: application/json');
                echo json_encode(['data' => $category]);
            }, true, 'admin'],

            // Catalog: Products
            ['GET', '/api/v1/products', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $service = new ProductService(
                    new ProductRepository($pdo, $context),
                    new CategoryRepository($pdo, $context)
                );

                header('Content-Type: application/json');
                echo json_encode(['data' => $service->list()]);
            }, true, 'viewer'],

            ['POST', '/api/v1/products', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $raw = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $service = new ProductService(
                    new ProductRepository($pdo, $context),
                    new CategoryRepository($pdo, $context)
                );

                $product = $service->create(
                    (string) ($input['sku'] ?? ''),
                    (string) ($input['name'] ?? ''),
                    (string) ($input['unit'] ?? 'pcs'),
                    (string) ($input['sale_price'] ?? '0.00'),
                    isset($input['category_id'])
                        ? (int) $input['category_id']
                        : null
                );

                http_response_code(201);
                header('Content-Type: application/json');
                echo json_encode(['data' => $product]);
            }, true, 'admin'],

            ['PUT', '/api/v1/products/{publicId}', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $raw = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $version = (int) ($input['version'] ?? 0);
                $publicId = (string) ($params['publicId'] ?? '');

                $service = new ProductService(
                    new ProductRepository($pdo, $context),
                    new CategoryRepository($pdo, $context)
                );

                $product = $service->update($publicId, $version, $input);

                header('Content-Type: application/json');
                echo json_encode(['data' => $product]);
            }, true, 'admin'],

            // Inventory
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

                $raw = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $warehouseId = $this->resolveEffectiveWarehouseId($context, $input['warehouse_id'] ?? null);

                $service = new StockService(
                    $pdo,
                    new StockLevelRepository($pdo, $context),
                    new StockMovementRepository($pdo, $context)
                );

                $service->receive(
                    $warehouseId,
                    (int) ($input['product_id'] ?? 0),
                    (string) ($input['qty'] ?? '0.0000'),
                    $context->userId,
                    (string) ($input['unit_cost'] ?? '0.00')
                );

                header('Content-Type: application/json');
                echo json_encode([
                    'status'  => 'ok',
                    'message' => 'Stock received',
                ]);
            }, true, 'admin'],

            ['POST', '/api/v1/stock/issue', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $raw = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $warehouseId = $this->resolveEffectiveWarehouseId($context, $input['warehouse_id'] ?? null);

                $service = new StockService(
                    $pdo,
                    new StockLevelRepository($pdo, $context),
                    new StockMovementRepository($pdo, $context)
                );

                $service->issue(
                    $warehouseId,
                    (int) ($input['product_id'] ?? 0),
                    (string) ($input['qty'] ?? '0.0000'),
                    $context->userId
                );

                header('Content-Type: application/json');
                echo json_encode([
                    'status'  => 'ok',
                    'message' => 'Stock issued',
                ]);
            }, true, 'admin'],

            // Dashboard
            ['GET', '/api/v1/dashboard/overview', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $repository = new DashboardRepository($pdo, $context);
                $service = new DashboardService($repository);

                header('Content-Type: application/json');
                echo json_encode([
                    'data' => $service->getOverview(),
                ]);
            }, true, 'viewer'],

            // Sales Orders
            ['POST', '/api/v1/sales-orders', function (?TenantContext $context, array $params) use ($pdo): void {
                assert($context !== null);

                $raw = file_get_contents('php://input');
                $input = json_decode((string) $raw, true);
                $input = is_array($input) ? $input : [];

                $warehouseId = $this->resolveEffectiveWarehouseId($context, $input['warehouse_id'] ?? null);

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
                    $warehouseId,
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
                echo json_encode([
                    'status'  => 'ok',
                    'message' => 'Order confirmed',
                ]);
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
                echo json_encode([
                    'status'  => 'ok',
                    'message' => 'Order fulfilled',
                ]);
            }, true, 'manager'],
        ];
    }

    /**
     * @param list<array{0: string, 1: string, 2: callable(?TenantContext, array<string, string>): void, 3: bool, 4: ?string}> $routes
     */
    public function dispatch(array $routes): void
    {
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

        $host = $_SERVER['HTTP_HOST'] ?? '';

        if (isset($_GET['tenant']) && is_string($_GET['tenant']) && $_GET['tenant'] !== '') {
            $host = $_GET['tenant'] . '.localhost';
        }

        $userId = (int) ($_SESSION['user_id'] ?? 0);

        $pdo = $this->pdoFactory->make();

        $resolver = new TenantResolver(
            new TenantRepository($pdo),
            new TenantUserRepository($pdo)
        );

        $middleware = new TenantResolutionMiddleware($resolver);

        $roleRank = [
            'viewer'  => 1,
            'manager' => 2,
            'admin'   => 3,
        ];

        foreach ($routes as [$routeMethod, $routePath, $handler, $requiresTenant, $requiredRole]) {
            if ($routeMethod !== $method) {
                continue;
            }

            $pattern = '#^' . preg_replace(
                '/\{([a-zA-Z0-9_]+)\}/',
                '(?P<$1>[^/]+)',
                $routePath
            ) . '$#';

            if (!preg_match($pattern, $path, $matches)) {
                continue;
            }

            /** @var array<string, string> $params */
            $params = array_filter(
                $matches,
                static fn ($k): bool => is_string($k),
                ARRAY_FILTER_USE_KEY
            );

            if (!$requiresTenant) {
                $handler(null, $params);
                return;
            }

            if ($userId <= 0) {
                throw new HttpException(401, 'Authentication required');
            }

            $middleware->run($host, $userId, function (TenantContext $context) use ($handler, $params, $requiredRole, $roleRank): void {
                if ($requiredRole !== null) {
                    $userRank = $roleRank[$context->role] ?? 0;
                    $neededRank = $roleRank[$requiredRole] ?? 0;

                    if ($userRank < $neededRank) {
                        throw new HttpException(403, 'Insufficient permissions');
                    }
                }

                $handler($context, $params);
            });

            return;
        }

        throw new HttpException(404, 'Route not found');
    }

    public function run(): void
    {
        if (session_status() === PHP_SESSION_NONE) {
            session_start();
        }

        try {
            $routes = $this->registerRoutes();
            $this->dispatch($routes);
        } catch (HttpException $e) {
            http_response_code($e->statusCode);
            header('Content-Type: application/json');
            echo json_encode([
                'status'  => 'error',
                'message' => $e->getMessage(),
            ]);
        } catch (\Throwable $e) {
            http_response_code(500);
            header('Content-Type: application/json');
            echo json_encode([
                'status'  => 'error',
                'message' => $e->getMessage(),
            ]);
        }
    }
}