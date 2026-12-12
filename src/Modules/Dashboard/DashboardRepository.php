<?php

declare(strict_types=1);

namespace App\Modules\Dashboard;

use App\Core\TenantScopedRepository;

final class DashboardRepository extends TenantScopedRepository
{
    /**
     * Get today's fulfilled sales.
     *
     * @return array<string, mixed>
     */
    public function getTodaySales(): array
    {
        return $this->one(
            'SELECT
                COUNT(*) AS orders_count,
                COALESCE(SUM(so.total), 0) AS total_sales
             FROM sales_orders so
             WHERE so.{TENANT}
               AND so.status = :status
               AND so.created_at >= CURDATE()
               AND so.created_at < CURDATE() + INTERVAL 1 DAY',
            [':status' => 'fulfilled']
        ) ?? [
            'orders_count' => 0,
            'total_sales' => '0.00',
        ];
    }

    /**
     * Get daily fulfilled sales for the last seven days.
     *
     * @return array<int, array<string, mixed>>
     */
    public function getSalesOverview(): array
    {
        return $this->select(
            'SELECT
                DATE(so.created_at) AS sale_date,
                COUNT(*) AS orders_count,
                COALESCE(SUM(so.total), 0) AS total_sales
             FROM sales_orders so
             WHERE so.{TENANT}
               AND so.status = :status
               AND so.created_at >= CURDATE() - INTERVAL 6 DAY
               AND so.created_at < CURDATE() + INTERVAL 1 DAY
             GROUP BY DATE(so.created_at)
             ORDER BY sale_date ASC',
            [':status' => 'fulfilled']
        );
    }

    /**
     * Get the latest fulfilled sales orders.
     *
     * @return array<int, array<string, mixed>>
     */
    public function getRecentTransactions(): array
    {
        return $this->select(
            'SELECT
                so.public_id,
                so.doc_no,
                so.total,
                so.currency,
                so.status,
                so.created_at
             FROM sales_orders so
             WHERE so.{TENANT}
               AND so.status = :status
             ORDER BY so.created_at DESC
             LIMIT 8',
            [':status' => 'fulfilled']
        );
    }

    /**
     * Get the five most popular products over the last 30 days.
     *
     * @return array<int, array<string, mixed>>
     */
   public function getPopularProducts(): array
{

{
    return $this->select(
        'SELECT
            sol.product_id,
            sol.sku,
            MAX(NULLIF(sol.name, \'\')) AS name,
            SUM(sol.qty) AS quantity_sold,
            SUM(sol.line_total) AS sales_total
         FROM sales_order_lines sol
         INNER JOIN sales_orders so
            ON so.tenant_id = sol.tenant_id
            AND so.id = sol.order_id
         WHERE so.{TENANT}
           AND so.status = :status
           AND so.created_at >= CURDATE() - INTERVAL 29 DAY
           AND so.created_at < CURDATE() + INTERVAL 1 DAY
         GROUP BY sol.product_id, sol.sku
         ORDER BY quantity_sold DESC
         LIMIT 5',
        [':status' => 'fulfilled']
    );
} 
}
    
public function getTotalProducts(): array
{
    return $this->one(
        'SELECT COUNT(*) AS total_products
         FROM products p
         WHERE p.{TENANT}
           AND p.is_active = 1'
    ) ?? ['total_products' => 0];
}

public function getTotalStockValue(): array
{
    return $this->one(
        'SELECT
            COALESCE(SUM(sl.qty_on_hand * sl.avg_cost), 0)
                AS total_stock_value
         FROM stock_levels sl
         WHERE sl.{TENANT}'
    ) ?? ['total_stock_value' => '0.00'];
}

public function getLowStockCount(): array
{
    return $this->one(
        'SELECT COUNT(*) AS low_stock_count
         FROM (
             SELECT p.id
             FROM products p
             LEFT JOIN stock_levels sl
                ON sl.tenant_id = p.tenant_id
                AND sl.product_id = p.id
             WHERE p.{TENANT}
               AND p.is_active = 1
             GROUP BY p.id, p.reorder_level
             HAVING COALESCE(
                 SUM(sl.qty_on_hand - sl.qty_reserved), 0
             ) <= p.reorder_level
         ) AS low_stock'
    ) ?? ['low_stock_count' => 0];
}

public function getLowStockAlerts(): array
{
    return $this->select(
        'SELECT
            p.id AS product_id,
            p.sku,
            p.name,
            p.reorder_level,
            COALESCE(SUM(sl.qty_on_hand), 0) AS qty_on_hand,
            COALESCE(SUM(sl.qty_reserved), 0) AS qty_reserved,
            COALESCE(
                SUM(sl.qty_on_hand - sl.qty_reserved), 0
            ) AS qty_available
         FROM products p
         LEFT JOIN stock_levels sl
            ON sl.tenant_id = p.tenant_id
            AND sl.product_id = p.id
         WHERE p.{TENANT}
           AND p.is_active = 1
         GROUP BY p.id, p.sku, p.name, p.reorder_level
         HAVING qty_available <= p.reorder_level
         ORDER BY qty_available ASC
         LIMIT 8'
    );
}

}