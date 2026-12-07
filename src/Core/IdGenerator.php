<?php

declare(strict_types=1);

namespace App\Core;

final class IdGenerator
{
    public static function publicId(): string
    {
        // A simple 26-char random string for ULID format compliance
        // In production, use a real ULID library.
        return strtoupper(bin2hex(random_bytes(13)));
    }
}
