<?php

declare(strict_types=1);

namespace App\Core;

use RuntimeException;

final class TenantNotFoundException extends RuntimeException
{
    public function __construct(string $slug)
    {
        parent::__construct("Tenant not found: {$slug}");
    }
}
