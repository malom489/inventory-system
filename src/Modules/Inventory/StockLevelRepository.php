<?php

declare(strict_types=1);

namespace App\Modules\Inventory;

use App\Core\TenantScopedRepository;

final class StockLevelRepository extends TenantScopedRepository
{
    /**
     * @return array<string, mixed>|null
     */
    public function findByWarehouseAndProduct(int $warehouseId, int $productId): ?array
    {
        return $this->one(
            'SELECT warehouse_id, product_id, qty_on_hand, qty_reserved, avg_cost 
             FROM stock_levels 
             WHERE {TENANT} AND warehouse_id = :wh AND product_id = :p',
            [':wh' => $warehouseId, ':p' => $productId]
        );
    }

    /**
     * Atomically adjust the stock. Returns true if successful, false if insufficient stock.
     */
    /**
     * Atomically adjust the stock. Returns true if successful, false if insufficient stock.
     */
    public function adjustWithLocking(
        int $warehouseId,
        int $productId,
        string $qtyChange,
        bool $allowNegative = false
    ): bool {
        if ($allowNegative) {
            $sql = "UPDATE stock_levels 
                    SET qty_on_hand = qty_on_hand + :qty_change_set 
                    WHERE {TENANT} AND warehouse_id = :wh AND product_id = :p";
            $params = [
                ':qty_change_set' => $qtyChange,
                ':wh'             => $warehouseId,
                ':p'              => $productId,
            ];
        } else {
            $sql = "UPDATE stock_levels 
                    SET qty_on_hand = qty_on_hand + :qty_change_set 
                    WHERE {TENANT} AND warehouse_id = :wh AND product_id = :p
                      AND (qty_on_hand + :qty_change_check) >= 0";
            $params = [
                ':qty_change_set'   => $qtyChange,
                ':qty_change_check' => $qtyChange,
                ':wh'               => $warehouseId,
                ':p'                => $productId,
            ];
        }

        $affected = $this->exec($sql, $params);

        return $affected === 1;
    }

    public function insertInitialLevel(int $warehouseId, int $productId): void
    {
        $this->insert('stock_levels', [
            'warehouse_id' => $warehouseId,
            'product_id'   => $productId,
            'qty_on_hand'  => '0.0000',
            'qty_reserved' => '0.0000',
            'avg_cost'     => '0.0000',
        ]);
    }
}
