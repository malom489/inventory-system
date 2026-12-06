<?php

declare(strict_types=1);

namespace App\Modules\Catalog;

use App\Core\TenantScopedRepository;

final class CategoryRepository extends TenantScopedRepository
{
    /**
     * @return array<int, array<string, mixed>>
     */
    public function listAll(): array
    {
        return $this->select(
            'SELECT id, name, is_active FROM categories WHERE {TENANT} ORDER BY name'
        );
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findById(int $id): ?array
    {
        return $this->one(
            'SELECT id, name, is_active FROM categories WHERE {TENANT} AND id = :id',
            [':id' => $id]
        );
    }

    /**
     * @param array<string, mixed> $data
     */
    public function create(array $data): int
    {
        return $this->insert('categories', $data);
    }

    public function update(int $id, string $name, bool $isActive): int
    {
        return $this->exec(
            'UPDATE categories SET name = :name, is_active = :active WHERE {TENANT} AND id = :id',
            [':name' => $name, ':active' => $isActive ? 1 : 0, ':id' => $id]
        );
    }
}
