<?php

declare(strict_types=1);

namespace App\Modules\Dashboard;

final class DashboardService
{
    public function __construct(
        private readonly DashboardRepository $dashboard,
    ) {
    }

    /**
     * @return array<string, mixed>
     */
    public function getOverview(): array
{
    return [
        'inventory' => [
            'total_products' => $this->dashboard->getTotalProducts(),
            'total_stock_value' => $this->dashboard->getTotalStockValue(),
            'low_stock_count' => $this->dashboard->getLowStockCount(),
            'low_stock_alerts' => $this->dashboard->getLowStockAlerts(),
        ],
        'sales' => [
            'today' => $this->dashboard->getTodaySales(),
            'overview' => $this->dashboard->getSalesOverview(),
        ],
        'transactions' => $this->dashboard->getRecentTransactions(),
        'popular_products' => $this->dashboard->getPopularProducts(),
    ];
}
}
