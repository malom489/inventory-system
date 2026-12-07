<?php

declare(strict_types=1);

namespace App\Modules\Sales;

use App\Core\TenantScopedRepository;

final class SalesOrderRepository extends TenantScopedRepository
{
    /**
     * @return array<string, mixed>|null
     */
    public function findByPublicId(string $publicId): ?array
    {
        return $this->one(
            'SELECT * FROM sales_orders WHERE {TENANT} AND public_id = :pid',
            [':pid' => $publicId]
        );
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function getLines(int $orderId): array
    {
        return $this->select(
            'SELECT * FROM sales_order_lines WHERE {TENANT} AND order_id = :oid',
            [':oid' => $orderId]
        );
    }

    /**
     * @param array<string, mixed> $header
     * @param array<int, array<string, mixed>> $lines
     */
    public function createDraft(array $header, array $lines): int
    {
        // 1. Insert the header
        $orderId = $this->insert('sales_orders', $header);

        // 2. Insert the lines
        foreach ($lines as $line) {
            $line['order_id'] = $orderId;
            $this->insert('sales_order_lines', $line);
        }

        return $orderId;
    }

    public function updateStatus(int $orderId, string $newStatus, string $currentStatus): bool
    {
        $affected = $this->exec(
            'UPDATE sales_orders SET status = :new 
             WHERE {TENANT} AND id = :id AND status = :current',
            [':new' => $newStatus, ':id' => $orderId, ':current' => $currentStatus]
        );

        return $affected === 1;
    }
}
