<?php

declare(strict_types=1);

namespace App\Core;

use RuntimeException;

final class InsufficientStockException extends RuntimeException
{
    public function __construct(string $productId, string $requested)
    {
        parent::__construct("Insufficient stock for product {$productId}. Requested: {$requested}");
    }
}
