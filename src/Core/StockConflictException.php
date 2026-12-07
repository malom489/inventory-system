<?php

declare(strict_types=1);

namespace App\Core;

use RuntimeException;

final class StockConflictException extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('Stock was updated by another process. Please retry.');
    }
}
