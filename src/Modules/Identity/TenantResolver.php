<?php

declare(strict_types=1);

namespace App\Modules\Identity;

use App\Core\TenantContext;
use App\Core\TenantNotFoundException;
use App\Core\TenantSuspendedException;

final class TenantResolver
{
    public function __construct(
        private readonly TenantRepository $tenants,
    ) {
    }

    public function resolve(string $slug, int $userId): TenantContext
    {
        $row = $this->tenants->findBySlug($slug);

        if ($row === null) {
            throw new TenantNotFoundException($slug);
        }

        if ($row['status'] !== 'active') {
            throw new TenantSuspendedException($slug, (string) $row['status']);
        }

        return new TenantContext(
            tenantId: (int) $row['id'],
            userId: $userId,
        );
    }
}
