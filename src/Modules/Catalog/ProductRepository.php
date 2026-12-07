<?php

declare(strict_types=1);

namespace App\Modules\Catalog;

use App\Core\TenantScopedRepository;

final class ProductRepository extends TenantScopedRepository
{
    /**
     * @return array<int, array<string, mixed>>
     */
    public function listAll(): array
    {
        return $this->select(
            'SELECT id, public_id, sku, name, sale_price, version, is_active 
             FROM products 
             WHERE {TENANT} AND is_active = 1 
             ORDER BY name'
        );
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findByPublicId(string $publicId): ?array
    {
        return $this->one(
            'SELECT * FROM products WHERE {TENANT} AND public_id = :pid',
            [':pid' => $publicId]
        );
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findBySku(string $sku): ?array
    {
        return $this->one(
            'SELECT * FROM products WHERE {TENANT} AND sku = :sku',
            [':sku' => $sku]
        );
    }

    /**
     * @param array<string, mixed> $data
     */
    public function create(array $data): int
    {
        return $this->insert('products', $data);
    }


    /**
     * Optimistic locking update.
     * Returns true if successful, false if version mismatch.
     *
     * @param array<string, mixed> $data
     */
    public function updateWithVersion(string $publicId, int $expectedVersion, array $data): bool
    {
        // The new version value to write
        $data['version'] = $expectedVersion + 1;

        $sets = [];
        foreach (array_keys($data) as $col) {
            $sets[] = "{$col} = :{$col}";
        }
        $setSql = implode(', ', $sets);

        // Build params: $data's keys are unprefixed; the condition params need their own names
        $params = $data;
        $params['public_id'] = $publicId;
        $params['expected_version'] = $expectedVersion;  // distinct param name!

        $affected = $this->exec(
            "UPDATE products SET {$setSql}
             WHERE {TENANT} AND public_id = :public_id AND version = :expected_version",
            $params
        );

        return $affected === 1;
    }
}
