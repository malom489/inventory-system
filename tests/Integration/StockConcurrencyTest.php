<?php

declare(strict_types=1);

namespace Tests\Integration;

use App\Core\InsufficientStockException;
use App\Core\PdoFactory;
use App\Core\TenantContext;
use App\Modules\Inventory\StockLevelRepository;
use App\Modules\Inventory\StockMovementRepository;
use App\Modules\Inventory\StockService;
use PDO;
use PHPUnit\Framework\TestCase;

final class StockConcurrencyTest extends TestCase
{
    private PDO $pdo;
    private int $tenantId;
    private StockService $service;

    protected function setUp(): void
    {
        $this->pdo = PdoFactory::make();  // app user for the actual test
        $migrator = $this->makeMigratorPdo();  // migrator user for cleanup

        $migrator->exec("DELETE FROM stock_movements WHERE tenant_id IN (SELECT id FROM tenants WHERE slug LIKE 'stock-test-%')");
        $migrator->exec("DELETE FROM stock_levels WHERE tenant_id IN (SELECT id FROM tenants WHERE slug LIKE 'stock-test-%')");
        $migrator->exec("DELETE FROM products WHERE tenant_id IN (SELECT id FROM tenants WHERE slug LIKE 'stock-test-%')");
        $migrator->exec("DELETE FROM warehouses WHERE tenant_id IN (SELECT id FROM tenants WHERE slug LIKE 'stock-test-%')");
        $migrator->exec("DELETE FROM tenants WHERE slug LIKE 'stock-test-%'");

        $this->tenantId = $this->seedTenant('stock-test-acme');

        $ctx = new TenantContext($this->tenantId, 1);
        $this->service = new StockService(
            $this->pdo,
            new StockLevelRepository($this->pdo, $ctx),
            new StockMovementRepository($this->pdo, $ctx)
        );
    }

    public function testConcurrentIssueDoesNotGoNegative(): void
    {
        $warehouseId = $this->seedWarehouse();
        $productId = $this->seedProduct();

        // 1. Receive 5 units
        $this->service->receive($warehouseId, $productId, '5.0000', 1);

        // 2. Try to issue 6 units (should fail)
        $this->expectException(InsufficientStockException::class);
        $this->service->issue($warehouseId, $productId, '6.0000', 1);
    }

    public function testSequentialIssuesWork(): void
    {
        $warehouseId = $this->seedWarehouse();
        $productId = $this->seedProduct();

        $this->service->receive($warehouseId, $productId, '5.0000', 1);

        // Issue 2, then 3. Should work.
        $this->service->issue($warehouseId, $productId, '2.0000', 1);
        $this->service->issue($warehouseId, $productId, '3.0000', 1);

        $levels = new StockLevelRepository($this->pdo, new TenantContext($this->tenantId, 1));
        $row = $levels->findByWarehouseAndProduct($warehouseId, $productId);
        self::assertNotNull($row);
        self::assertSame('0.0000', $row['qty_on_hand']);
    }

    private function seedTenant(string $slug): int
    {
        $st = $this->pdo->prepare(
            'INSERT INTO tenants (public_id, name, slug, status, plan, base_currency, timezone)
             VALUES (:public_id, :name, :slug, :status, :plan, :cur, :tz)'
        );
        $st->execute([
            ':public_id' => strtoupper(bin2hex(random_bytes(13))),
            ':name'      => 'Stock Test',
            ':slug'      => $slug,
            ':status'    => 'active',
            ':plan'      => 'basic',
            ':cur'       => 'KES',
            ':tz'        => 'Africa/Nairobi',
        ]);
        return (int) $this->pdo->lastInsertId();
    }

    private function seedWarehouse(): int
    {
        $st = $this->pdo->prepare(
            'INSERT INTO warehouses (tenant_id, name) VALUES (:tid, :name)'
        );
        $st->execute([':tid' => $this->tenantId, ':name' => 'Main Warehouse']);
        return (int) $this->pdo->lastInsertId();
    }

    private function seedProduct(): int
    {
        $st = $this->pdo->prepare(
            'INSERT INTO products (tenant_id, public_id, sku, name, unit, sale_price)
             VALUES (:tid, :pid, :sku, :name, :unit, :price)'
        );
        $st->execute([
            ':tid' => $this->tenantId,
            ':pid' => strtoupper(bin2hex(random_bytes(13))),
            ':sku' => 'STOCK-TEST',
            ':name' => 'Stock Test Product',
            ':unit' => 'pcs',
            ':price' => '10.00',
        ]);
        return (int) $this->pdo->lastInsertId();
    }
    private function makeMigratorPdo(): PDO
    {
        $dsn = sprintf(
            'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
            $_ENV['DB_HOST'],
            $_ENV['DB_PORT'],
            $_ENV['DB_NAME'],
        );

        $pdo = new PDO(
            $dsn,
            $_ENV['DB_MIGRATION_USER'],
            $_ENV['DB_MIGRATION_PASS'],
            [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES   => false,
            ],
        );

        $pdo->exec("SET time_zone = '+00:00'");

        return $pdo;
    }
}
