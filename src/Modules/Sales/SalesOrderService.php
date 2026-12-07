<?php

declare(strict_types=1);

namespace App\Modules\Sales;

use App\Core\HttpException;
use App\Core\IdGenerator;
use App\Modules\Inventory\StockService;
use PDO;
use RuntimeException;
use Throwable;

final class SalesOrderService
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly SalesOrderRepository $orders,
        private readonly DocumentNumberGenerator $numbers,
        private readonly StockService $stock,
    ) {
    }

    /**
     * @param array<int, array{product_id: int, sku: string, name: string, qty: string, unit_price: string, tax_rate: string}> $lines
     * @return array<string, mixed>
     */
    public function createDraft(int $tenantId, int $customerId, int $warehouseId, int $userId, array $lines): array
    {
        if (empty($lines)) {
            throw new HttpException(422, 'An order must have at least one line');
        }

        /** @var numeric-string $subtotal */
        $subtotal = '0.00';

        /** @var numeric-string $taxTotal */
        $taxTotal = '0.00';

        // Calculate totals and prepare lines
        $preparedLines = [];
        foreach ($lines as $line) {
            $qty       = $this->assertNumeric($line['qty']);
            $unitPrice = $this->assertNumeric($line['unit_price']);
            $taxRate   = $this->assertNumeric($line['tax_rate']);

            $lineTotal = bcmul($qty, $unitPrice, 2);
            $subtotal  = bcadd($subtotal, $lineTotal, 2);

            $taxFraction = bcdiv($taxRate, '100', 4);
            $lineTax     = bcmul($lineTotal, $taxFraction, 2);
            $taxTotal    = bcadd($taxTotal, $lineTax, 2);

            $preparedLines[] = [
                'product_id' => $line['product_id'],
                'sku'        => $line['sku'],
                'name'       => $line['name'],
                'qty'        => $qty,
                'unit_price' => $unitPrice,
                'tax_rate'   => $taxRate,
                'line_total' => $lineTotal,
            ];
        }

        $total = bcadd($subtotal, $taxTotal, 2);

        $this->pdo->beginTransaction();
        try {
            // 1. Generate the gap-free document number
            $docNo = $this->numbers->next($tenantId, 'SO', 'SO');

            // 2. Insert the order
            $publicId = IdGenerator::publicId();
            $this->orders->createDraft([
                'public_id'    => $publicId,
                'doc_no'       => $docNo,
                'customer_id'  => $customerId,
                'warehouse_id' => $warehouseId,
                'status'       => 'draft',
                'subtotal'     => $subtotal,
                'tax_total'    => $taxTotal,
                'total'        => $total,
                'currency'     => 'KES',
                'created_by'   => $userId,
                'version'      => 1,
            ], $preparedLines);

            $this->pdo->commit();

            return $this->orders->findByPublicId($publicId) ?? throw new RuntimeException('Created order not found');
        } catch (Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    public function confirm(string $publicId): void
    {
        $order = $this->orders->findByPublicId($publicId);
        if ($order === null) {
            throw new HttpException(404, 'Order not found');
        }

        if ($order['status'] !== 'draft') {
            throw new HttpException(409, 'Only draft orders can be confirmed');
        }

        $ok = $this->orders->updateStatus((int) $order['id'], 'confirmed', 'draft');
        if (!$ok) {
            throw new HttpException(409, 'Order was modified by another process');
        }
    }

    public function fulfill(string $publicId, int $userId): void
    {
        $order = $this->orders->findByPublicId($publicId);
        if ($order === null) {
            throw new HttpException(404, 'Order not found');
        }

        if ($order['status'] !== 'confirmed') {
            throw new HttpException(409, 'Only confirmed orders can be fulfilled');
        }

        $orderId     = (int) $order['id'];
        $warehouseId = (int) $order['warehouse_id'];

        $lines = $this->orders->getLines($orderId);
        if (empty($lines)) {
            throw new HttpException(422, 'Order has no lines to fulfil');
        }

        $this->pdo->beginTransaction();
        try {
            foreach ($lines as $line) {
                $productId = (int) $line['product_id'];
                $qty       = $this->assertNumeric((string) $line['qty']);

                // This throws InsufficientStockException if the level is too low.
                // It inserts a stock_movement row (sale_issue).
                $this->stock->issue($warehouseId, $productId, $qty, $userId);
            }

            // All lines succeeded — mark the order fulfilled.
            // The guarded UPDATE ensures no concurrent change can slip in.
            $ok = $this->orders->updateStatus($orderId, 'fulfilled', 'confirmed');
            if (!$ok) {
                throw new HttpException(409, 'Order was modified by another process');
            }

            $this->pdo->commit();
        } catch (Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    /**
     * @return numeric-string
     */
    private function assertNumeric(string $value): string
    {
        if (!is_numeric($value)) {
            throw new HttpException(422, "Expected numeric value, got: {$value}");
        }

        /** @var numeric-string $value */
        return $value;
    }
}
