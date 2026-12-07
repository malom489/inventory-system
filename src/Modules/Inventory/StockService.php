<?php

declare(strict_types=1);

namespace App\Modules\Inventory;

use App\Core\InsufficientStockException;
use PDO;
use RuntimeException;
use Throwable;

final class StockService
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly StockLevelRepository $levels,
        private readonly StockMovementRepository $movements,
    ) {
    }

    /**
     * Receives stock into a warehouse.
     */
    public function receive(
        int $warehouseId,
        int $productId,
        string $qty,
        int $userId
    ): void {
        $ownsTransaction = !$this->pdo->inTransaction();
        if ($ownsTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            // 1. Ensure a stock level row exists
            $current = $this->levels->findByWarehouseAndProduct($warehouseId, $productId);
            if ($current === null) {
                $this->levels->insertInitialLevel($warehouseId, $productId);
            }

            // 2. Update the balance
            $ok = $this->levels->adjustWithLocking($warehouseId, $productId, $qty, true);
            if (!$ok) {
                throw new RuntimeException('Failed to update stock level');
            }

            // 3. Record the ledger entry
            $this->movements->record(
                $warehouseId,
                $productId,
                'purchase_receipt',
                $qty,
                'manual_receipt',
                0,
                $userId
            );

            if ($ownsTransaction) {
                $this->pdo->commit();
            }
        } catch (Throwable $e) {
            if ($ownsTransaction) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Issues stock out of a warehouse.
     */
    public function issue(
        int $warehouseId,
        int $productId,
        string $qty,
        int $userId
    ): void {
        $ownsTransaction = !$this->pdo->inTransaction();
        if ($ownsTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            // 1. Convert to a negative change for the DB
            $negativeQty = '-' . ltrim($qty, '-');

            // 2. Try to deduct
            $ok = $this->levels->adjustWithLocking($warehouseId, $productId, $negativeQty, false);

            if (!$ok) {
                throw new InsufficientStockException((string) $productId, $qty);
            }

            // 3. Record the ledger entry
            $this->movements->record(
                $warehouseId,
                $productId,
                'sale_issue',
                $negativeQty,
                'manual_issue',
                0,
                $userId
            );

            if ($ownsTransaction) {
                $this->pdo->commit();
            }
        } catch (Throwable $e) {
            if ($ownsTransaction) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }
}
