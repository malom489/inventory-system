<?php

declare(strict_types=1);

namespace Tests\Isolation;

use App\Core\PdoFactory;
use App\Core\TenantNotFoundException;
use App\Core\TenantSuspendedException;
use App\Modules\Identity\TenantRepository;
use App\Modules\Identity\TenantResolver;
use App\Modules\Identity\TenantUserRepository;
use PDO;
use PHPUnit\Framework\TestCase;

final class TenantResolverTest extends TestCase
{
    private PDO $pdo;
    private TenantResolver $resolver;

    protected function setUp(): void
    {
        $this->pdo = PdoFactory::make();
        $this->resolver = new TenantResolver(
            new TenantRepository($this->pdo),
            new TenantUserRepository($this->pdo)
        );

        $this->pdo->exec("DELETE FROM tenant_users WHERE tenant_id IN (SELECT id FROM tenants WHERE slug LIKE 'resolver-test-%')");
        $this->pdo->exec("DELETE FROM tenants WHERE slug LIKE 'resolver-test-%'");
    }
    public function testResolveReturnsContextForActiveTenant(): void
    {
        $tenantId = $this->seedTenant('resolver-test-acme', 'active');
        $this->seedMembership($tenantId, 42);

        $context = $this->resolver->resolve('resolver-test-acme', 42);

        self::assertSame(42, $context->userId);
        self::assertSame($tenantId, $context->tenantId);
    }
    public function testResolveThrowsWhenUserIsNotMember(): void
    {
        $this->seedTenant('resolver-test-acme', 'active');
        // No seedMembership call → user 99 is not a member

        $this->expectException(\App\Core\TenantAccessDeniedException::class);
        $this->resolver->resolve('resolver-test-acme', 99);
    }

    public function testResolveThrowsForMissingTenant(): void
    {
        $this->expectException(TenantNotFoundException::class);
        $this->resolver->resolve('does-not-exist', 1);
    }

    public function testResolveThrowsForSuspendedTenant(): void
    {
        $this->seedTenant('resolver-test-suspended', 'suspended');

        $this->expectException(TenantSuspendedException::class);
        $this->resolver->resolve('resolver-test-suspended', 1);
    }

    public function testResolveThrowsForCancelledTenant(): void
    {
        $this->seedTenant('resolver-test-cancelled', 'cancelled');

        $this->expectException(TenantSuspendedException::class);
        $this->resolver->resolve('resolver-test-cancelled', 1);
    }

    private function seedTenant(string $slug, string $status): int
    {
        $st = $this->pdo->prepare(
            'INSERT INTO tenants (public_id, name, slug, status, plan, base_currency, timezone)
         VALUES (:public_id, :name, :slug, :status, :plan, :cur, :tz)'
        );
        $st->execute([
            ':public_id' => strtoupper(bin2hex(random_bytes(13))),
            ':name'      => "Test {$slug}",
            ':slug'      => $slug,
            ':status'    => $status,
            ':plan'      => 'basic',
            ':cur'       => 'KES',
            ':tz'        => 'Africa/Nairobi',
        ]);

        return (int) $this->pdo->lastInsertId();
    }
    private function seedMembership(int $tenantId, int $userId): void
    {
        $st = $this->pdo->prepare(
            'INSERT INTO tenant_users (tenant_id, user_id, role_id, status)
             VALUES (:tenant_id, :user_id, :role_id, :status)'
        );
        $st->execute([
            ':tenant_id' => $tenantId,
            ':user_id'   => $userId,
            ':role_id'   => 1,
            ':status'    => 'active',
        ]);
    }
}
