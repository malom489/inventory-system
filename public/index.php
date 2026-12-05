<?php

declare(strict_types=1);

require __DIR__ . '/../vendor/autoload.php';

use App\Core\App;
use Dotenv\Dotenv;

Dotenv::createImmutable(dirname(__DIR__))->safeLoad();

if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

(new App())->run();