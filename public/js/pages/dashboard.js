// public/js/pages/dashboard.js

let currentStockLevels = [];
let dashboardProducts = [];
let dashboardCategories = [];
let dashboardOrders = [];
let dashboardRecentActivity = [];

let dashboardSearchQuery = '';
let dashboardStatusFilter = 'ALL'; // 'ALL' | 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK'
let dashboardChartMode = 'VALUATION'; // 'VALUATION' | 'QUANTITY'

async function dashboardPage(view) {
    view.innerHTML = '<p class="loading">Loading inventory analytics…</p>';

    try {
        // Fetch all available endpoints concurrently; non-critical endpoints degrade gracefully
        const [stockRes, productsRes, categoriesRes, ordersRes] = await Promise.allSettled([
            window.api.get('/stock'),
            window.api.get('/products'),
            window.api.get('/categories'),
            window.api.get('/sales-orders')
        ]);

        if (stockRes.status === 'rejected') {
            throw stockRes.reason;
        }

        currentStockLevels = stockRes.value.data || [];
        dashboardProducts = productsRes.status === 'fulfilled' ? (productsRes.value.data || []) : [];
        dashboardCategories = categoriesRes.status === 'fulfilled' ? (categoriesRes.value.data || []) : [];
        dashboardOrders = ordersRes.status === 'fulfilled' ? (ordersRes.value.data || []) : [];

        // Fetch recent movements for up to 5 active products to populate the Recent Activity feed
        const topProducts = currentStockLevels.slice(0, 5);
        if (topProducts.length > 0) {
            const movementResults = await Promise.allSettled(
                topProducts.map(sl =>
                    window.api.get(`/stock/${sl.product_id}/movements`).then(res =>
                        (res.data || []).map(m => ({ ...m, sku: sl.sku, product_name: sl.name }))
                    )
                )
            );

            dashboardRecentActivity = movementResults
                .filter(r => r.status === 'fulfilled')
                .flatMap(r => r.value)
                .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
                .slice(0, 5);
        } else {
            dashboardRecentActivity = [];
        }

        renderDashboardContent(view);
    } catch (err) {
        view.innerHTML = `<p class="error">Failed to load dashboard: ${window.ui.escapeHtml(err.message)}</p>`;
    }
}

/* ===== SVG Chart & Barcode Helpers ===== */

function buildSparklineSvg(values, strokeColor) {
    const pts = values.length >= 2 ? values : [0, ...(values.length === 1 ? [values[0]] : [0])];
    const max = Math.max(...pts, 1);
    const min = Math.min(...pts, 0);
    const range = max - min || 1;
    const width = 92;
    const height = 34;

    const coords = pts.map((v, i) => {
        const x = (i / (pts.length - 1)) * width;
        const y = height - 4 - ((v - min) / range) * (height - 8);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    return `
        <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="overflow: visible;">
            <polyline
                fill="none"
                stroke="${strokeColor}"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                points="${coords.join(' ')}"
            />
        </svg>
    `;
}

function buildSmoothAreaChartSvg(items, mode) {
    const width = 640;
    const height = 210;
    const padLeft = 42;
    const padRight = 16;
    const padTop = 18;
    const padBottom = 28;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    if (items.length === 0) {
        return `<div style="height:${height}px;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:13px;">No inventory data available to plot.</div>`;
    }

    const slice = items.slice(0, 10);
    const seriesA = slice.map(sl => {
        const qty = Number(sl.qty_on_hand) || 0;
        return mode === 'VALUATION' ? qty * (Number(sl.sale_price) || 0) : qty;
    });
    const seriesB = slice.map(sl => {
        const qty = Number(sl.qty_on_hand) || 0;
        return mode === 'VALUATION' ? qty * (Number(sl.avg_cost) || 0) : Math.max(0, qty * ((Number(sl.sale_price) - Number(sl.avg_cost)) / (Number(sl.sale_price) || 1)));
    });

    const maxVal = Math.max(...seriesA, ...seriesB, 10);

    const toPoints = (arr) => {
        if (arr.length === 1) {
            const y = padTop + plotH - (arr[0] / maxVal) * plotH;
            return [{ x: padLeft, y }, { x: padLeft + plotW, y }];
        }
        return arr.map((val, idx) => ({
            x: padLeft + (idx / (arr.length - 1)) * plotW,
            y: padTop + plotH - (val / maxVal) * plotH
        }));
    };

    const buildSplinePath = (pts) => {
        if (pts.length === 0) return '';
        let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
        for (let i = 0; i < pts.length - 1; i++) {
            const p0 = pts[i];
            const p1 = pts[i + 1];
            const cx = ((p0.x + p1.x) / 2).toFixed(1);
            d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
        }
        return d;
    };

    const ptsA = toPoints(seriesA);
    const ptsB = toPoints(seriesB);
    const pathA = buildSplinePath(ptsA);
    const pathB = buildSplinePath(ptsB);
    const areaA = `${pathA} L ${ptsA[ptsA.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${ptsA[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;
    const areaB = `${pathB} L ${ptsB[ptsB.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${ptsB[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map(ratio => {
        const y = padTop + plotH - ratio * plotH;
        const val = maxVal * ratio;
        const label = mode === 'VALUATION'
            ? (val >= 1000 ? `$${(val / 1000).toFixed(1)}k` : `$${val.toFixed(0)}`)
            : val.toFixed(0);
        return `
            <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3,3" />
            <text x="${padLeft - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--text-muted)">${label}</text>
        `;
    }).join('');

    const xLabels = slice.map((sl, idx) => {
        const x = slice.length === 1
            ? padLeft + plotW / 2
            : padLeft + (idx / (slice.length - 1)) * plotW;
        return `<text x="${x.toFixed(1)}" y="${height - 6}" text-anchor="middle" font-size="10" fill="var(--text-muted)">${window.ui.escapeHtml(String(sl.sku || '').slice(0, 8))}</text>`;
    }).join('');

    return `
        <svg viewBox="0 0 ${width} ${height}" style="width: 100%; height: auto; display: block;">
            <defs>
                <linearGradient id="grad-primary" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.26" />
                    <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.01" />
                </linearGradient>
                <linearGradient id="grad-secondary" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#10b981" stop-opacity="0.22" />
                    <stop offset="100%" stop-color="#10b981" stop-opacity="0.01" />
                </linearGradient>
            </defs>
            ${yTicks}
            <path d="${areaA}" fill="url(#grad-primary)" />
            <path d="${areaB}" fill="url(#grad-secondary)" />
            <path d="${pathA}" fill="none" stroke="#3b82f6" stroke-width="2.5" />
            <path d="${pathB}" fill="none" stroke="#10b981" stroke-width="2.5" />
            ${xLabels}
        </svg>
    `;
}

function buildDonutChartSvg(segments) {
    const size = 156;
    const cx = size / 2;
    const cy = size / 2;
    const radius = 56;
    const strokeWidth = 20;
    const circumference = 2 * Math.PI * radius;

    const total = segments.reduce((sum, s) => sum + s.value, 0);
    if (total <= 0) {
        return `
            <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
                <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="var(--border)" stroke-width="${strokeWidth}" />
                <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" fill="var(--text-muted)">No Stock</text>
            </svg>
        `;
    }

    let offset = 0;
    const arcs = segments.map(seg => {
        const fraction = seg.value / total;
        const dashLength = fraction * circumference;
        const dashArray = `${dashLength.toFixed(2)} ${(circumference - dashLength).toFixed(2)}`;
        const dashOffset = (-offset).toFixed(2);
        offset += dashLength;

        return `
            <circle
                cx="${cx}"
                cy="${cy}"
                r="${radius}"
                fill="none"
                stroke="${seg.color}"
                stroke-width="${strokeWidth}"
                stroke-dasharray="${dashArray}"
                stroke-dashoffset="${dashOffset}"
                transform="rotate(-90 ${cx} ${cy})"
            />
        `;
    }).join('');

    return `
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
            ${arcs}
            <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="14" font-weight="700" fill="var(--text)">
                ${segments.length}
            </text>
            <text x="${cx}" y="${cy + 13}" text-anchor="middle" font-size="10" fill="var(--text-muted)">
                Groups
            </text>
        </svg>
    `;
}

function buildSkuBarcodeSvg(sku) {
    const str = String(sku || '000000');
    let bars = '';
    let x = 0;
    for (let i = 0; i < Math.min(str.length * 2, 22); i++) {
        const code = str.charCodeAt(i % str.length);
        const w = (code % 2 === 0) ? 2 : 1;
        bars += `<rect x="${x}" y="0" width="${w}" height="18" fill="var(--text)" />`;
        x += w + ((code % 3 === 0) ? 2 : 1);
    }
    return `<svg width="${Math.max(x, 48)}" height="18" viewBox="0 0 ${Math.max(x, 48)} 18" style="display:block;">${bars}</svg>`;
}

function formatRelativeTime(dateInput) {
    const date = new Date(dateInput);
    if (Number.isNaN(date.getTime())) return '—';
    const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatCompactCurrency(amount) {
    if (amount >= 1000000) return `$${(amount / 1000000).toFixed(2)}M`;
    if (amount >= 1000) return `$${(amount / 1000).toFixed(2)}K`;
    return `$${amount.toFixed(2)}`;
}

/* ===== Main Dashboard Renderer ===== */

function renderDashboardContent(view) {
    // 1. Lookup maps from /products and /categories
    const productById = new Map(dashboardProducts.map(p => [String(p.id), p]));
    const categoryById = new Map(dashboardCategories.map(c => [String(c.id), c.name]));

    // 2. Enrich stock rows with real category name and stock status
    let totalItems = 0;
    let totalValuation = 0;
    let totalRetailValue = 0;
    let inStockCount = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;

    const categoryTotals = new Map();
    const palette = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'];

    const enrichedStock = currentStockLevels.map(sl => {
        const qty = Number(sl.qty_on_hand) || 0;
        const avgCost = Number(sl.avg_cost) || 0;
        const salePrice = Number(sl.sale_price) || 0;
        const valuation = qty * avgCost;
        const margin = salePrice > 0 ? ((salePrice - avgCost) / salePrice) * 100 : 0;

        totalItems += qty;
        totalValuation += valuation;
        totalRetailValue += qty * salePrice;

        let statusKey = 'IN_STOCK';
        let statusLabel = 'In Stock';
        let statusColor = 'var(--good)';
        let badgeClass = 'badge-fulfilled';

        if (qty <= 0) {
            statusKey = 'OUT_OF_STOCK';
            statusLabel = 'Out of Stock';
            statusColor = 'var(--bad)';
            badgeClass = 'badge-low';
            outOfStockCount += 1;
        } else if (qty <= 10) {
            statusKey = 'LOW_STOCK';
            statusLabel = 'Low Stock';
            statusColor = 'var(--warn)';
            badgeClass = 'badge-draft';
            lowStockCount += 1;
        } else {
            inStockCount += 1;
        }

        const prod = productById.get(String(sl.product_id));
        const catId = sl.category_id ?? prod?.category_id;
        const categoryName = (catId && categoryById.has(String(catId)))
            ? categoryById.get(String(catId))
            : 'Uncategorized';

        if (!categoryTotals.has(categoryName)) {
            categoryTotals.set(categoryName, { name: categoryName, value: 0, inStock: 0, lowStock: 0, outOfStock: 0 });
        }
        const catEntry = categoryTotals.get(categoryName);
        catEntry.value += valuation > 0 ? valuation : qty;
        if (statusKey === 'IN_STOCK') catEntry.inStock += 1;
        else if (statusKey === 'LOW_STOCK') catEntry.lowStock += 1;
        else catEntry.outOfStock += 1;

        return {
            ...sl,
            qty,
            avgCost,
            salePrice,
            valuation,
            margin,
            statusKey,
            statusLabel,
            statusColor,
            badgeClass,
            categoryName
        };
    });

    // Order KPIs from /sales-orders (if available)
    const pendingOrdersCount = dashboardOrders.filter(o =>
        !['fulfilled', 'cancelled', 'completed'].includes(String(o.status || '').toLowerCase())
    ).length;
    const fulfilledOrdersCount = dashboardOrders.filter(o =>
        ['fulfilled', 'completed'].includes(String(o.status || '').toLowerCase())
    ).length;

    // Sparkline series derived from live rows
    const qtySeries = enrichedStock.slice(0, 8).map(s => s.qty);
    const valSeries = enrichedStock.slice(0, 8).map(s => s.valuation);
    const orderSeries = dashboardOrders.slice(0, 8).map(o => Number(o.total_amount || o.total || 1));

    // Donut segments by category
    const donutSegments = [...categoryTotals.values()]
        .sort((a, b) => b.value - a.value)
        .slice(0, 6)
        .map((c, idx) => ({
            label: c.name,
            value: c.value,
            color: palette[idx % palette.length]
        }));
    const donutTotal = donutSegments.reduce((sum, s) => sum + s.value, 0);

    // Stacked bar groups (by category, up to 7 groups)
    const barGroups = [...categoryTotals.values()].slice(0, 7);

    // Filtered table rows
    const filteredStock = enrichedStock.filter(item => {
        const matchesSearch = !dashboardSearchQuery ||
            String(item.sku || '').toLowerCase().includes(dashboardSearchQuery) ||
            String(item.name || '').toLowerCase().includes(dashboardSearchQuery) ||
            String(item.categoryName || '').toLowerCase().includes(dashboardSearchQuery);

        const matchesStatus = dashboardStatusFilter === 'ALL' || item.statusKey === dashboardStatusFilter;
        return matchesSearch && matchesStatus;
    });

    const tableRowsHtml = filteredStock.map(item => {
        const rawSku = String(item.sku || '');
        const safeSku = window.ui.escapeHtml(rawSku);
        const safeName = window.ui.escapeHtml(item.name || '');
        const safeCat = window.ui.escapeHtml(item.categoryName);

        return `
            <tr onclick="window.openLedger(${Number(item.product_id)}, '${safeSku.replace(/'/g, "\\'")}')" style="cursor: pointer;">
                <td><strong>${safeName}</strong></td>
                <td style="color: var(--text-muted);">${safeSku}</td>
                <td>${safeCat}</td>
                <td class="num"><strong>${item.qty.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></td>
                <td>
                    <span style="display: inline-flex; align-items: center; gap: 6px; font-weight: 600; font-size: 12px; color: ${item.statusColor};">
                        <span style="width: 7px; height: 7px; border-radius: 50%; background: ${item.statusColor};"></span>
                        ${item.statusLabel}
                    </span>
                </td>
                <td>
                    ${buildSkuBarcodeSvg(rawSku)}
                    <div style="font-size: 9px; color: var(--text-muted); letter-spacing: 1px; margin-top: 2px;">${safeSku}</div>
                </td>
                <td class="num">$${item.valuation.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td class="num">
                    <button
                        type="button"
                        class="primary"
                        style="padding: 4px 10px; font-size: 12px;"
                        onclick="event.stopPropagation(); window.openLedger(${Number(item.product_id)}, '${safeSku.replace(/'/g, "\\'")}')"
                    >
                        Ledger ▾
                    </button>
                </td>
            </tr>
        `;
    }).join('');

    view.innerHTML = `
        <div class="page-header" style="margin-bottom: 18px;">
            <div>
                <h1 style="margin-bottom: 2px;">Dashboard</h1>
                <span style="font-size: 12px; color: var(--text-muted);">Real-time multi-tenant stock valuation, movement flow, and SKU health</span>
            </div>
            <div style="display: flex; gap: 8px; align-items: center;">
                <input
                    id="dashboard-global-search"
                    type="text"
                    value="${window.ui.escapeHtml(dashboardSearchQuery)}"
                    placeholder="Search SKU, product, or category..."
                    style="width: 240px;"
                >
            </div>
        </div>

        <!-- Row 1: 4 KPI Cards with Live Sparklines -->
        <div class="stats-grid" style="grid-template-columns: repeat(4, 1fr); margin-bottom: 20px;">
            <div class="stat-card" style="display: flex; justify-content: space-between; align-items: center; gap: 12px;">
                <div>
                    <div class="stat-label" style="display: flex; align-items: center; gap: 6px;">
                        <span style="display:inline-flex;width:18px;height:18px;border-radius:4px;background:#eff6ff;color:var(--accent);align-items:center;justify-content:center;font-size:11px;">■</span>
                        Total Items
                    </div>
                    <div class="stat-value">${totalItems.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
                    <div style="font-size: 11px; color: var(--good); margin-top: 4px;">Across ${enrichedStock.length} active SKUs</div>
                </div>
                ${buildSparklineSvg(qtySeries, '#3b82f6')}
            </div>

            <div class="stat-card" style="display: flex; justify-content: space-between; align-items: center; gap: 12px;" title="Exact Valuation: $${totalValuation.toLocaleString(undefined, { minimumFractionDigits: 2 })}">
                <div>
                    <div class="stat-label" style="display: flex; align-items: center; gap: 6px;">
                        <span style="display:inline-flex;width:18px;height:18px;border-radius:4px;background:#ecfdf5;color:var(--good);align-items:center;justify-content:center;font-size:11px;">$</span>
                        Stock Value
                    </div>
                    <div class="stat-value">${formatCompactCurrency(totalValuation)}</div>
                    <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">Retail: ${formatCompactCurrency(totalRetailValue)}</div>
                </div>
                ${buildSparklineSvg(valSeries, '#10b981')}
            </div>

            <div class="stat-card" style="display: flex; justify-content: space-between; align-items: center; gap: 12px;">
                <div>
                    <div class="stat-label" style="display: flex; align-items: center; gap: 6px;">
                        <span style="display:inline-flex;width:18px;height:18px;border-radius:4px;background:#fffbeb;color:var(--warn);align-items:center;justify-content:center;font-size:11px;">◷</span>
                        Pending Orders
                    </div>
                    <div class="stat-value">${pendingOrdersCount}</div>
                    <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">${dashboardOrders.length} total orders</div>
                </div>
                ${buildSparklineSvg(orderSeries, '#f59e0b')}
            </div>

            <div class="stat-card" style="display: flex; justify-content: space-between; align-items: center; gap: 12px;">
                <div>
                    <div class="stat-label" style="display: flex; align-items: center; gap: 6px;">
                        <span style="display:inline-flex;width:18px;height:18px;border-radius:4px;background:#f0fdf4;color:var(--good);align-items:center;justify-content:center;font-size:11px;">✓</span>
                        Fulfilled Orders
                    </div>
                    <div class="stat-value">${fulfilledOrdersCount}</div>
                    <div style="font-size: 11px; color: var(--good); margin-top: 4px;">${lowStockCount} low-stock alerts</div>
                </div>
                ${buildSparklineSvg(valSeries.slice().reverse(), '#06b6d4')}
            </div>
        </div>

        <!-- Row 2: Inventory Flow Area Chart + Category Donut Distribution -->
        <div style="display: grid; grid-template-columns: 2fr 1fr; gap: 16px; margin-bottom: 20px;">
            <div class="card" style="padding: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 8px; flex-wrap: wrap;">
                    <div>
                        <h2 style="margin-bottom: 2px;">Inventory Flow & Valuation Curve</h2>
                        <div style="display: flex; gap: 14px; font-size: 11px; color: var(--text-muted);">
                            <span><strong style="color:#3b82f6;">●</strong> ${dashboardChartMode === 'VALUATION' ? 'Retail Value' : 'Qty on Hand'}</span>
                            <span><strong style="color:#10b981;">●</strong> ${dashboardChartMode === 'VALUATION' ? 'Weighted Cost' : 'Gross Margin Contribution'}</span>
                        </div>
                    </div>
                    <select id="dashboard-chart-mode" style="padding: 5px 10px; font-size: 12px;">
                        <option value="VALUATION" ${dashboardChartMode === 'VALUATION' ? 'selected' : ''}>Valuation ($)</option>
                        <option value="QUANTITY" ${dashboardChartMode === 'QUANTITY' ? 'selected' : ''}>Unit Volume</option>
                    </select>
                </div>
                ${buildSmoothAreaChartSvg(enrichedStock, dashboardChartMode)}
            </div>

            <div class="card" style="padding: 20px; display: flex; flex-direction: column; justify-content: space-between;">
                <h2 style="margin-bottom: 8px;">Stock Distribution by Category</h2>
                <div style="display: flex; align-items: center; justify-content: center; gap: 18px; flex-wrap: wrap; my-auto;">
                    ${buildDonutChartSvg(donutSegments)}
                    <div style="display: flex; flex-direction: column; gap: 8px; min-width: 120px;">
                        ${donutSegments.length === 0
                            ? '<span style="font-size: 12px; color: var(--text-muted);">No categorized stock</span>'
                            : donutSegments.map(seg => {
                                const pct = donutTotal > 0 ? ((seg.value / donutTotal) * 100).toFixed(0) : 0;
                                return `
                                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px;">
                                        <span style="display: flex; align-items: center; gap: 6px; color: var(--text);">
                                            <span style="width: 8px; height: 8px; border-radius: 50%; background: ${seg.color};"></span>
                                            ${window.ui.escapeHtml(seg.label)}
                                        </span>
                                        <strong style="color: var(--text-muted);">${pct}%</strong>
                                    </div>
                                `;
                            }).join('')}
                    </div>
                </div>
            </div>
        </div>

        <!-- Row 3: Stock Health Summary + Stock Levels Overview + Recent Activity -->
        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-bottom: 20px;">
            <!-- Column 1: Stock Health Breakdown -->
            <div class="card" style="padding: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
                    <h2 style="margin: 0;">Stock Health</h2>
                    <span style="font-size: 11px; color: var(--text-muted);">${enrichedStock.length} SKUs</span>
                </div>
                <div style="display: flex; flex-direction: column; gap: 14px;">
                    <div>
                        <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px;">
                            <span style="color: var(--good); font-weight: 600;">● In Stock (&gt; 10 units)</span>
                            <strong>${inStockCount}</strong>
                        </div>
                        <div style="height: 7px; background: var(--main-bg); border-radius: 99px; overflow: hidden;">
                            <div style="height: 100%; width: ${enrichedStock.length ? (inStockCount / enrichedStock.length) * 100 : 0}%; background: var(--good);"></div>
                        </div>
                    </div>
                    <div>
                        <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px;">
                            <span style="color: var(--warn); font-weight: 600;">● Low Stock (1–10 units)</span>
                            <strong>${lowStockCount}</strong>
                        </div>
                        <div style="height: 7px; background: var(--main-bg); border-radius: 99px; overflow: hidden;">
                            <div style="height: 100%; width: ${enrichedStock.length ? (lowStockCount / enrichedStock.length) * 100 : 0}%; background: var(--warn);"></div>
                        </div>
                    </div>
                    <div>
                        <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px;">
                            <span style="color: var(--bad); font-weight: 600;">● Out of Stock (0 units)</span>
                            <strong>${outOfStockCount}</strong>
                        </div>
                        <div style="height: 7px; background: var(--main-bg); border-radius: 99px; overflow: hidden;">
                            <div style="height: 100%; width: ${enrichedStock.length ? (outOfStockCount / enrichedStock.length) * 100 : 0}%; background: var(--bad);"></div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Column 2: Stock Levels Overview (Stacked Category Bars) -->
            <div class="card" style="padding: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                    <h2 style="margin: 0;">Stock Levels Overview</h2>
                    <span style="font-size: 11px; color: var(--text-muted);">By Category</span>
                </div>
                ${barGroups.length === 0
                    ? '<p style="color: var(--text-muted); font-size: 12px; padding-top: 16px;">No category stock data yet.</p>'
                    : `
                        <div style="display: flex; align-items: flex-end; justify-content: space-around; height: 128px; padding-top: 12px; gap: 8px;">
                            ${barGroups.map(g => {
                                const total = g.inStock + g.lowStock + g.outOfStock || 1;
                                const hIn = Math.round((g.inStock / total) * 90);
                                const hLow = Math.round((g.lowStock / total) * 90);
                                const hOut = Math.round((g.outOfStock / total) * 90);
                                return `
                                    <div style="display: flex; flex-direction: column; align-items: center; flex: 1; min-width: 0;">
                                        <div style="width: 18px; display: flex; flex-direction: column-reverse; border-radius: 4px; overflow: hidden; background: var(--main-bg);">
                                            <div style="height: ${hIn}px; background: #3b82f6;" title="In Stock: ${g.inStock}"></div>
                                            <div style="height: ${hLow}px; background: #f59e0b;" title="Low Stock: ${g.lowStock}"></div>
                                            <div style="height: ${hOut}px; background: #ef4444;" title="Out of Stock: ${g.outOfStock}"></div>
                                        </div>
                                        <span style="font-size: 10px; color: var(--text-muted); margin-top: 6px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                            ${window.ui.escapeHtml(g.name)}
                                        </span>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `}
            </div>

            <!-- Column 3: Recent Activity Feed -->
            <div class="card" style="padding: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                    <h2 style="margin: 0;">Recent Activity</h2>
                    <span style="font-size: 11px; color: var(--text-muted);">Latest Movements</span>
                </div>
                ${dashboardRecentActivity.length === 0
                    ? '<p style="color: var(--text-muted); font-size: 12px; padding-top: 12px;">No stock movements recorded yet.</p>'
                    : `
                        <div style="display: flex; flex-direction: column; gap: 10px;">
                            ${dashboardRecentActivity.map(act => {
                                const delta = Number(act.qty_change) || 0;
                                const isPos = delta > 0;
                                const badgeBg = isPos ? '#d1fae5' : '#fee2e2';
                                const badgeColor = isPos ? '#065f46' : '#991b1b';
                                return `
                                    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px; border-bottom: 1px solid var(--border); padding-bottom: 6px;">
                                        <div style="display: flex; align-items: center; gap: 8px; min-width: 0;">
                                            <span style="padding: 2px 6px; border-radius: 4px; font-weight: 700; font-size: 10px; background: ${badgeBg}; color: ${badgeColor};">
                                                ${isPos ? `+${delta}` : delta}
                                            </span>
                                            <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                                <strong>${window.ui.escapeHtml(act.sku)}</strong>
                                                <span style="color: var(--text-muted);"> · ${window.ui.escapeHtml(act.ref_type || 'Adjustment')}</span>
                                            </div>
                                        </div>
                                        <span style="font-size: 11px; color: var(--text-muted); white-space: nowrap; margin-left: 8px;">
                                            ${formatRelativeTime(act.created_at)}
                                        </span>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    `}
            </div>
        </div>

        <!-- Row 4: Inventory Items Table -->
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 12px; flex-wrap: wrap;">
            <h2 style="margin: 0;">Inventory Items (${filteredStock.length})</h2>
            <div style="display: flex; gap: 8px; align-items: center;">
                <select id="dashboard-status-filter" style="padding: 6px 12px;">
                    <option value="ALL" ${dashboardStatusFilter === 'ALL' ? 'selected' : ''}>Filter Item: All (${enrichedStock.length})</option>
                    <option value="IN_STOCK" ${dashboardStatusFilter === 'IN_STOCK' ? 'selected' : ''}>In Stock (${inStockCount})</option>
                    <option value="LOW_STOCK" ${dashboardStatusFilter === 'LOW_STOCK' ? 'selected' : ''}>Low Stock (${lowStockCount})</option>
                    <option value="OUT_OF_STOCK" ${dashboardStatusFilter === 'OUT_OF_STOCK' ? 'selected' : ''}>Out of Stock (${outOfStockCount})</option>
                </select>
            </div>
        </div>

        <div class="table-wrap">
            <table>
                <thead>
                    <tr>
                        <th>Product</th>
                        <th>SKU</th>
                        <th>Category</th>
                        <th class="num">Current Stock</th>
                        <th>Status</th>
                        <th>Barcode Data</th>
                        <th class="num">Valuation</th>
                        <th class="num">Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${currentStockLevels.length === 0
                        ? '<tr><td colspan="8" style="text-align: center; padding: 24px; color: var(--text-muted);">No stock received yet. Go to "Stock" to receive inventory.</td></tr>'
                        : filteredStock.length === 0
                            ? '<tr><td colspan="8" style="text-align: center; padding: 24px; color: var(--text-muted);">No inventory items match your current filter.</td></tr>'
                            : tableRowsHtml}
                </tbody>
            </table>
        </div>
    `;

    // Bind live search input
    const searchInput = document.getElementById('dashboard-global-search');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            dashboardSearchQuery = e.target.value.trim().toLowerCase();
            const cursorPos = e.target.selectionStart;
            renderDashboardContent(view);
            const updated = document.getElementById('dashboard-global-search');
            if (updated) {
                updated.focus();
                updated.setSelectionRange(cursorPos, cursorPos);
            }
        });
    }

    // Bind status filter dropdown
    const statusSelect = document.getElementById('dashboard-status-filter');
    if (statusSelect) {
        statusSelect.addEventListener('change', (e) => {
            dashboardStatusFilter = e.target.value;
            renderDashboardContent(view);
        });
    }

    // Bind chart mode selector
    const chartSelect = document.getElementById('dashboard-chart-mode');
    if (chartSelect) {
        chartSelect.addEventListener('change', (e) => {
            dashboardChartMode = e.target.value;
            renderDashboardContent(view);
        });
    }
}

/* ===== Slide-Out Stock Movement Ledger Drawer ===== */
window.openLedger = async function(productId, sku) {
    let panel = document.getElementById('ledger-panel');
    if (!panel) {
        panel = document.createElement('div');
        panel.id = 'ledger-panel';
        panel.className = 'ledger-panel';
        document.body.appendChild(panel);
    }

    const safeSku = window.ui.escapeHtml(sku);

    panel.innerHTML = `
        <div class="ledger-header">
            <div><h3 style="font-size: 14px; margin: 0;">Stock Movement Ledger: ${safeSku}</h3></div>
            <button class="link" onclick="document.getElementById('ledger-panel').classList.remove('open')">✕</button>
        </div>
        <div style="padding: 16px;"><p class="loading">Loading movements…</p></div>
    `;
    setTimeout(() => panel.classList.add('open'), 10);

    try {
        const response = await window.api.get(`/stock/${productId}/movements`);
        const movements = response.data || [];

        const rows = movements.map(m => {
            const qtyChange = Number(m.qty_change) || 0;
            const isPositive = qtyChange > 0;
            const qtyColor = isPositive ? 'var(--good)' : 'var(--bad)';
            const qtyString = isPositive ? `+${qtyChange}` : `${qtyChange}`;
            const date = window.ui.escapeHtml(new Date(m.created_at).toLocaleString());
            const refType = window.ui.escapeHtml(m.ref_type || '—');

            return `
                <tr>
                    <td style="padding: 8px; color: var(--text-muted); font-size: 11px;">${date}</td>
                    <td class="num" style="padding: 8px; color: ${qtyColor}; font-weight: 600;">${qtyString}</td>
                    <td class="num" style="padding: 8px;">$${(Number(m.unit_cost) || 0).toFixed(2)}</td>
                    <td style="padding: 8px; font-size: 11px;">${refType}</td>
                </tr>
            `;
        }).join('');

        panel.innerHTML = `
            <div class="ledger-header">
                <div><h3 style="font-size: 14px; margin: 0;">Stock Movement Ledger: ${safeSku}</h3></div>
                <button class="link" onclick="document.getElementById('ledger-panel').classList.remove('open')">✕</button>
            </div>
            <div style="padding: 16px;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 14px;">
                    <span style="font-size: 12px; font-weight: 600;">Immutable Audit Log (${movements.length})</span>
                </div>
                <table style="font-size: 12px;">
                    <thead>
                        <tr>
                            <th style="padding: 8px;">Date</th>
                            <th class="num" style="padding: 8px;">Qty</th>
                            <th class="num" style="padding: 8px;">Unit Cost</th>
                            <th style="padding: 8px;">Transaction</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${movements.length === 0 ? '<tr><td colspan="4" style="text-align:center; padding: 16px;">No movements found.</td></tr>' : rows}
                    </tbody>
                </table>
            </div>
        `;
    } catch (err) {
        panel.innerHTML = `
            <div class="ledger-header">
                <div><h3 style="font-size: 14px; margin: 0;">Stock Movement Ledger: ${safeSku}</h3></div>
                <button class="link" onclick="document.getElementById('ledger-panel').classList.remove('open')">✕</button>
            </div>
            <div style="padding: 16px;">
                <p class="error">Failed to load ledger: ${window.ui.escapeHtml(err.message)}</p>
            </div>
        `;
    }
};

window.registerDashboardPage = () => window.router.registerRoute('/dashboard', dashboardPage);