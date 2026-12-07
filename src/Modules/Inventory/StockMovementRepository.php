<?php

declare(strict_types=1);

namespace App\Modules\Inventory;

use App\Core\TenantScopedRepository;

final class StockMovementRepository extends TenantScopedRepository
{
    public function record(
        int $warehouseId,
        int $productId,
        string $type,
        string $qtyChange,
        string $refType,
        int $refId,
        int $userId
    ): int {
        return $this->insert('stock_movements', [
            'warehouse_id' => $warehouseId,
            'product_id'   => $productId,
            'type'         => $type,
            'qty_change'   => $qtyChange,
            'unit_cost'    => '0.0000', // In Phase 5, this will be calculated
            'ref_type'     => $refType,
            'ref_id'       => $refId,
            'created_by'   => $userId,
        ]);
    }
}
