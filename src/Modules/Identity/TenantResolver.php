<?php

declare(strict_types=1);

namespace App\Modules\Identity;

use App\Core\TenantContext;
use App\Core\TenantNotFoundException;
use App\Core\TenantSuspendedException;
use App\Core\TenantAccessDeniedException;

final class TenantResolver
{
    public function __construct(
        private readonly TenantRepository $tenants,
        private readonly TenantUserRepository $members,
    ) {}

    public function resolve(string $slug, int $userId): TenantContext
    {
        $row = $this->tenants->findBySlug($slug);

        if ($row === null) {
            throw new TenantNotFoundException($slug);
        }

        if ($row['status'] !== 'active') {
            throw new TenantSuspendedException($slug, (string) $row['status']);
        }

        $role = 'viewer';

        if ($userId > 0) {
            $membership = $this->members->findMembership((int) $row['id'], $userId);

            if ($membership === null || $membership['status'] !== 'active') {
                throw new TenantAccessDeniedException($slug);
            }

            $role = $membership['role_name'];
        }

        return new TenantContext(
            tenantId: (int) $row['id'],
            userId: $userId,
            role: $role,
        );
    }
}