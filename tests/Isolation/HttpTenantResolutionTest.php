<?php

declare(strict_types=1);

namespace Tests\Isolation;

use App\Core\PdoFactory;
use PDO;
use PHPUnit\Framework\TestCase;

final class HttpTenantResolutionTest extends TestCase
{
    private PDO $pdo;

    protected function setUp(): void
    {
        $this->pdo = PdoFactory::make();

        $this->pdo->exec("DELETE FROM tenant_users WHERE tenant_id IN (SELECT id FROM tenants WHERE slug LIKE 'http-test-%')");
        $this->pdo->exec("DELETE FROM tenants WHERE slug LIKE 'http-test-%'");
    }

    public function testHealthIsPublic(): void
    {
        $response = $this->request('GET', '/health', 'localhost:8000');

        self::assertSame(200, $response['status']);
        self::assertSame('ok', $response['body']['status'] ?? null);
    }

    public function testProtectedRouteRejectsNoTenant(): void
    {
        $response = $this->request('GET', '/api/v1/whoami', 'localhost:8000');

        self::assertSame(404, $response['status']);
        self::assertSame('NO_TENANT', $response['body']['error']['code'] ?? null);
    }

    public function testProtectedRouteRejectsUnknownTenant(): void
    {
        $response = $this->request('GET', '/api/v1/whoami', 'unknown.localhost:8000');

        self::assertSame(404, $response['status']);
        self::assertSame('TENANT_NOT_FOUND', $response['body']['error']['code'] ?? null);
    }

    public function testProtectedRouteAcceptsActiveTenant(): void
    {
        $tenantId = $this->seedTenant('http-test-acme', 'active');

        $response = $this->request('GET', '/api/v1/whoami', 'http-test-acme.localhost:8000');

        self::assertSame(200, $response['status']);
        self::assertSame($tenantId, $response['body']['tenant_id'] ?? null);
    }

    public function testProtectedRouteRejectsSuspendedTenant(): void
    {
        $this->seedTenant('http-test-suspended', 'suspended');

        $response = $this->request('GET', '/api/v1/whoami', 'http-test-suspended.localhost:8000');

        self::assertSame(403, $response['status']);
        self::assertSame('TENANT_SUSPENDED', $response['body']['error']['code'] ?? null);
    }

    /**
     * @return array{status: int, body: array<string, mixed>}
     */
    /**
     * @return array{status: int, body: array<string, mixed>}
     */
    private function request(string $method, string $path, string $host): array
    {
        $_SERVER['REQUEST_METHOD'] = $method;
        $_SERVER['REQUEST_URI']    = $path;
        $_SERVER['HTTP_HOST']      = $host;

        ob_start();
        (new \App\Core\App())->dispatch((new \App\Core\App())->registerRoutes());
        $output = ob_get_clean();

        $status = http_response_code();
        $body   = json_decode((string) $output, true);

        http_response_code(200);

        return [
            'status' => (int) ($status === false ? 200 : $status),
            'body'   => is_array($body) ? $body : [],
        ];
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
}
