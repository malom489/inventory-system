<?php

declare(strict_types=1);

namespace App\Core;

use RuntimeException;

final class TenantSuspendedException extends RuntimeException
{
    public function __construct(string $slug, string $status)
    {
        parent::__construct("Tenant '{$slug}' is {$status}");
    }
}
