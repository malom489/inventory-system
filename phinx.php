<?php

declare(strict_types=1);

use Dotenv\Dotenv;

require __DIR__ . '/vendor/autoload.php';

Dotenv::createImmutable(__DIR__)->safeLoad();

return [
    'paths' => [
        'migrations' => 'config/database/migrations',
        'seeds'      => 'config/database/seeds',
    ],
    'environments' => [
        'default_migration_table' => 'phinxlog',
        'default_environment'     => 'development',
        'development' => [
            'adapter' => 'mysql',
            'host'    => $_ENV['DB_HOST'] ?? getenv('DB_HOST') ?: '127.0.0.1',
            'port'    => (int) ($_ENV['DB_PORT'] ?? getenv('DB_PORT') ?: 3306),
            'name'    => $_ENV['DB_NAME'] ?? getenv('DB_NAME') ?: 'inventory',
            'user'    => $_ENV['DB_MIGRATION_USER'] ?? getenv('DB_MIGRATION_USER') ?: 'inventory_app',
            'pass'    => $_ENV['DB_MIGRATION_PASS'] ?? getenv('DB_MIGRATION_PASS') ?: '',
            'charset' => 'utf8mb4',
        ],
    ],
];