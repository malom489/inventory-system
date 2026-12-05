<?php

declare(strict_types=1);

namespace App\Core;

use App\Modules\Identity\TenantResolver;

final class TenantResolutionMiddleware
{
    public function __construct(
        private readonly TenantResolver $resolver,
    ) {
    }

    /**
     * @param callable(TenantContext): void $handler
     */
    public function run(string $host, int $userId, callable $handler): void
    {
        $subdomain = SubdomainParser::parse($host);

        if ($subdomain === null) {
            http_response_code(404);
            header('Content-Type: application/json');

            echo json_encode([
                'error' => [
                    'code' => 'NO_TENANT',
                    'message' => 'No tenant in host',
                ],
            ]);

            return;
        }

        try {
            $context = $this->resolver->resolve($subdomain, $userId);
        } catch (TenantNotFoundException) {
            http_response_code(404);
            header('Content-Type: application/json');

            echo json_encode([
                'error' => [
                    'code' => 'TENANT_NOT_FOUND',
                    'message' => 'Tenant not found',
                ],
            ]);

            return;
        } catch (TenantSuspendedException) {
            http_response_code(403);
            header('Content-Type: application/json');

            echo json_encode([
                'error' => [
                    'code' => 'TENANT_SUSPENDED',
                    'message' => 'Tenant is not active',
                ],
            ]);

            return;
        }
        try {
            $context = $this->resolver->resolve($subdomain, $userId);
        } catch (TenantNotFoundException) {
            http_response_code(404);
            header('Content-Type: application/json');
            echo json_encode(['error' => ['code' => 'TENANT_NOT_FOUND', 'message' => 'Tenant not found']]);
            return;
        } catch (TenantSuspendedException) {
            http_response_code(403);
            header('Content-Type: application/json');
            echo json_encode(['error' => ['code' => 'TENANT_SUSPENDED', 'message' => 'Tenant is not active']]);
            return;
        } catch (TenantAccessDeniedException) {
            http_response_code(403);
            header('Content-Type: application/json');
            echo json_encode(['error' => ['code' => 'ACCESS_DENIED', 'message' => 'You do not have access to this tenant']]);
            return;
        }

        $handler($context);
    }
}
