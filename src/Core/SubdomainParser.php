<?php

declare(strict_types=1);

namespace App\Core;

final class SubdomainParser
{
    private const RESERVED = ['www', 'api', 'admin'];

    public static function extract(string $host): ?string
    {
        // Strip port
        $host = strtolower(explode(':', $host, 2)[0]);

        // Split hostname into labels
        $parts = explode('.', $host);

        if (count($parts) < 2) {
            return null;
        }

        $first = $parts[0];

        if ($first === '') {
            return null;
        }

        if (in_array($first, self::RESERVED, true)) {
            return null;
        }

        return $first;
    }
}
