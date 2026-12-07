<?php

declare(strict_types=1);

namespace Tests\Integration;

use App\Core\PdoFactory;
use App\Core\TenantContext;
use App\Modules\Catalog\ProductRepository;
use PDO;
use PHPUnit\Framework\TestCase;

final class ProductOptimisticLockTest extends TestCase
{
    private PDO $pdo;
    private int $tenantId;

    protected function setUp(): void
    {
        $this->pdo = PdoFactory::make();

        $this->pdo->exec("DELETE FROM tenant_users WHERE tenant_id IN (SELECT id FROM tenants WHERE slug LIKE 'optlock-test-%')");
        $this->pdo->exec("DELETE FROM products WHERE tenant_id IN (SELECT id FROM tenants WHERE slug LIKE 'optlock-test-%')");
        $this->pdo->exec("DELETE FROM tenants WHERE slug LIKE 'optlock-test-%'");

        $this->tenantId = $this->seedTenant('optlock-test-acme');
    }

    public function testUpdateSucceedsWithCorrectVersion(): void
    {
        $repo = $this->makeRepo();
        $publicId = $this->seedProduct($repo, 'SKU-1', 'Widget', 1);

        $ok = $repo->updateWithVersion($publicId, 1, ['name' => 'Updated Widget']);

        self::assertTrue($ok);

        $updated = $repo->findByPublicId($publicId);
        self::assertNotNull($updated);
        self::assertSame('Updated Widget', $updated['name']);
        self::assertSame(2, (int) $updated['version']);
    }

    public function testUpdateFailsWithStaleVersion(): void
    {
        $repo = $this->makeRepo();
        $publicId = $this->seedProduct($repo, 'SKU-2', 'Gadget', 1);

        // Simulate: another user updates it first (version becomes 2)
        $repo->updateWithVersion($publicId, 1, ['name' => 'First Update']);

        // Our attempt with stale version 1 must fail
        $ok = $repo->updateWithVersion($publicId, 1, ['name' => 'Second Update']);

        self::assertFalse($ok);

        $final = $repo->findByPublicId($publicId);
        self::assertNotNull($final);
        self::assertSame('First Update', $final['name'], 'First update must win');
    }

    private function makeRepo(): ProductRepository
    {
        return new ProductRepository($this->pdo, new TenantContext($this->tenantId, 1));
    }

    private function seedProduct(ProductRepository $repo, string $sku, string $name, int $version): string
    {
        $publicId = strtoupper(bin2hex(random_bytes(13)));
        $repo->create([
            'public_id'  => $publicId,
            'sku'        => $sku,
            'name'       => $name,
            'unit'       => 'pcs',
            'sale_price' => '10.00',
            'version'    => $version,
            'is_active'  => 1,
        ]);

        return $publicId;
    }

    private function seedTenant(string $slug): int
    {
        $st = $this->pdo->prepare(
            'INSERT INTO tenants (public_id, name, slug, status, plan, base_currency, timezone)
             VALUES (:public_id, :name, :slug, :status, :plan, :cur, :tz)'
        );
        $st->execute([
            ':public_id' => strtoupper(bin2hex(random_bytes(13))),
            ':name'      => 'OptLock Test',
            ':slug'      => $slug,
            ':status'    => 'active',
            ':plan'      => 'basic',
            ':cur'       => 'KES',
            ':tz'        => 'Africa/Nairobi',
        ]);

        return (int) $this->pdo->lastInsertId();
    }
}
