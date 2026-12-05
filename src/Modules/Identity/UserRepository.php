<?php

declare(strict_types=1);

namespace App\Modules\Identity;

use App\Core\PlatformRepository;

final class UserRepository extends PlatformRepository
{
    /**
     * @return array<string, mixed>|null
     */
    public function findByEmail(string $email): ?array
    {
        return $this->one(
            'SELECT id, email, password_hash, name, is_active
             FROM users
             WHERE email = :email',
            [':email' => $email]
        );
    }

    public function create(string $email, string $name, string $passwordHash): int
    {
        $st = $this->pdo->prepare(
            'INSERT INTO users (email, name, password_hash)
             VALUES (:email, :name, :hash)'
        );
        $st->execute([
            ':email' => $email,
            ':name'  => $name,
            ':hash'  => $passwordHash,
        ]);

        return (int) $this->pdo->lastInsertId();
    }
}
