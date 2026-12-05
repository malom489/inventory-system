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
}
