<?php

declare(strict_types=1);

namespace App\Core;

use RuntimeException;

final class TenantAccessDeniedException extends RuntimeException
{
    public function __construct(string $slug)
    {
        parent::__construct("Access denied to tenant: {$slug}");
    }
}
