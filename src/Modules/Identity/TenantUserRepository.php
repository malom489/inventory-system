<?php

declare(strict_types=1);

namespace App\Modules\Identity;

use App\Core\PlatformRepository;

final class TenantUserRepository extends PlatformRepository
{
    public function isActiveMember(int $tenantId, int $userId): bool
    {
        $row = $this->one(
            'SELECT 1 FROM tenant_users
             WHERE tenant_id = :tenant_id
               AND user_id = :user_id
               AND status = \'active\'',
            [
                ':tenant_id' => $tenantId,
                ':user_id'   => $userId,
            ]
        );

        return $row !== null;
    }

    /**
     * @return array{role_id: int, role_name: string, status: string}|null
     */
    public function findMembership(int $tenantId, int $userId): ?array
    {
        $row = $this->one(
            'SELECT tu.role_id, r.name AS role_name, tu.status
             FROM tenant_users tu
             JOIN roles r ON r.id = tu.role_id AND r.tenant_id = tu.tenant_id
             WHERE tu.tenant_id = :tid AND tu.user_id = :uid',
            [':tid' => $tenantId, ':uid' => $userId]
        );

        if ($row === null) {
            return null;
        }

        return [
            'role_id'   => (int) $row['role_id'],
            'role_name' => (string) $row['role_name'],
            'status'    => (string) $row['status'],
        ];
    }
}