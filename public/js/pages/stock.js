// public/js/pages/stock.js

let currentStockLevels = [];
let currentStockProducts = [];
let currentStockWarehouses = [];
let stockSearchQuery = '';
let stockStatusFilter = 'ALL';

const LOW_STOCK_THRESHOLD = 5;

const fmtStockMoney = new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const fmtStockInt = new Intl.NumberFormat('en-KE', {
    maximumFractionDigits: 0,
});

async function stockPage(view) {
    view.innerHTML = `
        <section class="stock-page">
            <div class="dash-skeleton" aria-busy="true" role="status">
                <span class="dash-sr">Loading inventory data…</span>
                <i></i><i></i><i></i>
            </div>
        </section>`;

    try {
        const [productsRes, stockRes, warehousesRes] = await Promise.all([
            window.api.get('/products'),
            window.api.get('/stock'),
            window.api.get('/warehouses'),
        ]);

        currentStockProducts = productsRes?.data || [];
        currentStockLevels = stockRes?.data || [];
        currentStockWarehouses = warehousesRes?.data || [];

        renderStockContent(view);
    } catch (err) {
        view.innerHTML = `
            <div class="card" role="alert">
                <p class="error">Failed to load stock page: ${window.ui.escapeHtml(err.message)}</p>
            </div>`;
    }
}

function renderStockContent(view) {
    const esc = (v) => window.ui.escapeHtml(String(v ?? ''));

    // 1. Compute live stock KPIs (avg_cost stores cumulative total cost per product)
    let totalValuation = 0;
    let totalOnHand = 0;
    let totalReserved = 0;
    let lowOrOutCount = 0;
    let availableCount = 0;
    let lowCount = 0;
    let outCount = 0;

    currentStockLevels.forEach((sl) => {
        const onHand = Number(sl.qty_on_hand) || 0;
        const reserved = Number(sl.qty_reserved) || 0;
        const available = onHand - reserved;
        const rowTotalCost = Number(sl.avg_cost) || 0;

        totalValuation += rowTotalCost;
        totalOnHand += onHand;
        totalReserved += reserved;

        if (available <= 0) {
            outCount += 1;
            lowOrOutCount += 1;
        } else if (available <= LOW_STOCK_THRESHOLD) {
            lowCount += 1;
            lowOrOutCount += 1;
        } else {
            availableCount += 1;
        }
    });

    const totalAvailableUnits = Math.max(0, totalOnHand - totalReserved);

    // 2. Apply live search & filter pills
    const filteredStock = currentStockLevels.filter((sl) => {
        const onHand = Number(sl.qty_on_hand) || 0;
        const reserved = Number(sl.qty_reserved) || 0;
        const available = onHand - reserved;

        const matchesSearch = !stockSearchQuery
            || String(sl.sku || '').toLowerCase().includes(stockSearchQuery)
            || String(sl.name || '').toLowerCase().includes(stockSearchQuery);

        if (!matchesSearch) return false;

        if (stockStatusFilter === 'AVAILABLE') return available > LOW_STOCK_THRESHOLD;
        if (stockStatusFilter === 'LOW') return available > 0 && available <= LOW_STOCK_THRESHOLD;
        if (stockStatusFilter === 'OUT') return available <= 0;
        return true;
    });

    // 3. Build product & warehouse select options + table rows
    const productOptions = currentStockProducts.map((p) =>
        `<option value="${esc(String(p.id))}">${esc(p.sku)} - ${esc(p.name)}</option>`
    ).join('');

    const assignedWarehouseId = window.authState?.warehouseId ?? null;
    const assignedWarehouseName = window.authState?.warehouseName ?? '';

    const warehouseOptions = currentStockWarehouses.length > 0
        ? currentStockWarehouses.map((w) => {
            const selected = assignedWarehouseId !== null && Number(w.id) === Number(assignedWarehouseId)
                ? 'selected'
                : '';
            return `<option value="${esc(String(w.id))}" ${selected}>${esc(w.name)}</option>`;
        }).join('')
        : (assignedWarehouseId !== null
            ? `<option value="${esc(String(assignedWarehouseId))}" selected>${esc(assignedWarehouseName || 'Assigned Branch')}</option>`
            : '<option value="">— No warehouses available —</option>');

    let shownTotalValue = 0;
    let shownTotalOnHand = 0;

    const stockRows = filteredStock.map((sl) => {
        const productId = Number(sl.product_id);
        const rawSku = String(sl.sku || '');
        const rawName = String(sl.name || '');
        const safeSku = esc(rawSku);
        const safeName = esc(rawName);

        const onHand = Number(sl.qty_on_hand) || 0;
        const reserved = Number(sl.qty_reserved) || 0;
        const available = onHand - reserved;
        const rowTotalCost = Number(sl.avg_cost) || 0;

        shownTotalValue += rowTotalCost;
        shownTotalOnHand += onHand;

        const availClass = available <= 0
            ? 'is-zero'
            : (available <= LOW_STOCK_THRESHOLD ? 'stock-low-val' : '');

        return `
            <tr data-ledger-id="${productId}" data-ledger-sku="${safeSku}" data-ledger-name="${safeName}">
                <td><span class="dash-sku">${safeSku}</span></td>
                <td><strong>${safeName}</strong></td>
                <td class="num">${onHand.toFixed(4)}</td>
                <td class="num" style="color: var(--text-muted);">${reserved.toFixed(4)}</td>
                <td class="num ${availClass}"><strong>${available.toFixed(4)}</strong></td>
                <td class="num"><strong>${esc(fmtStockMoney.format(rowTotalCost))}</strong></td>
                <td class="num">
                    <button type="button"
                            class="prod-action-btn"
                            data-ledger-btn="${productId}"
                            data-ledger-sku="${safeSku}"
                            data-ledger-name="${safeName}">
                        Ledger
                    </button>
                </td>
            </tr>`;
    }).join('');

    // Check user role
    const role = window.authState?.role || 'viewer';
    const canReceive = role === 'admin';

    const receiveSectionHtml = canReceive
        ? `
            <section class="dash-panel" aria-labelledby="receive-stock-heading">
                <div class="dash-panel-head">
                    <div>
                        <h2 id="receive-stock-heading">Receive Stock</h2>
                        <p>Select a product and branch warehouse, then enter the buying price per item in KES.</p>
                    </div>
                    <span class="topbar-pill" id="stock-receipt-preview">Batch Cost: KSh 0.00</span>
                </div>

                <form id="stock-form" class="stock-form-grid">
                    <label>
                        <span>Product</span>
                        <select name="product_id" required>
                            <option value="">— Select a product —</option>
                            ${productOptions}
                        </select>
                    </label>
                    <label>
                        <span>Warehouse / Branch</span>
                        <select name="warehouse_id" required>
                            ${warehouseOptions}
                        </select>
                    </label>
                    <label>
                        <span>Quantity</span>
                        <input type="text" name="qty" id="stock-qty-input" value="10.0000" required pattern="\\d+(\\.\\d{1,4})?">
                    </label>
                    <label>
                        <span>Buying Price / Item (KES)</span>
                        <input type="number" name="unit_cost" id="stock-cost-input" step="0.01" min="0" placeholder="0.00" required>
                    </label>
                    <div class="prod-form-submit">
                        <button type="submit" class="primary">+ Receive Stock</button>
                    </div>
                </form>
                <p id="stock-error" class="error" role="alert" style="margin-top: 10px;"></p>
            </section>`
        : `
            <section class="dash-panel">
                <p style="color: var(--text-muted); margin: 0;">
                    Only Administrators can receive stock. You are logged in as a <strong>${esc(role)}</strong>.
                </p>
            </section>`;

    const tableSectionHtml = currentStockLevels.length === 0
        ? `
            <section class="dash-inventory-panel">
                <div class="dash-panel-head">
                    <div>
                        <h2>Current Stock Levels</h2>
                        <p>No stock received yet. Use the form above to record your first stock receipt.</p>
                    </div>
                </div>
            </section>`
        : `
            <section class="dash-inventory-panel" aria-label="Current stock levels">
                <div class="dash-panel-head">
                    <div>
                        <h2>Current Stock Levels</h2>
                        <p>
                            Showing ${filteredStock.length} of ${currentStockLevels.length}
                            ${currentStockLevels.length === 1 ? 'SKU' : 'SKUs'}
                        </p>
                    </div>
                </div>

                <div class="dash-toolbar">
                    <div class="dash-search">
                        <label class="dash-sr" for="stock-search-input">Search stock by SKU or name</label>
                        <input
                            id="stock-search-input"
                            type="search"
                            value="${esc(stockSearchQuery)}"
                            placeholder="Search SKU or product name..."
                            autocomplete="off"
                        >
                    </div>

                    <div class="dash-seg" role="group" aria-label="Filter stock status">
                        <button type="button" data-stock-filter="ALL" aria-pressed="${stockStatusFilter === 'ALL'}">
                            All <span class="dash-count">(${currentStockLevels.length})</span>
                        </button>
                        <button type="button" data-stock-filter="AVAILABLE" aria-pressed="${stockStatusFilter === 'AVAILABLE'}">
                            Available <span class="dash-count">(${availableCount})</span>
                        </button>
                        <button type="button" data-stock-filter="LOW" aria-pressed="${stockStatusFilter === 'LOW'}">
                            Low Stock <span class="dash-count">(${lowCount})</span>
                        </button>
                        <button type="button" data-stock-filter="OUT" aria-pressed="${stockStatusFilter === 'OUT'}">
                            Out of Stock <span class="dash-count">(${outCount})</span>
                        </button>
                    </div>
                </div>

                <div class="dash-table-wrap">
                    <table class="dash-table stock-table">
                        <thead>
                            <tr>
                                <th>SKU</th>
                                <th>Product Name</th>
                                <th class="num">On Hand</th>
                                <th class="num">Reserved</th>
                                <th class="num">Available</th>
                                <th class="num">Total Cost (KES)</th>
                                <th class="num">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${filteredStock.length === 0
                                ? `<tr>
                                    <td colspan="7" style="text-align: center; padding: 28px; color: var(--text-muted);">
                                        No stock items match your filter criteria.
                                        <button type="button" class="link" id="stock-reset-filters">Reset filters</button>
                                    </td>
                                   </tr>`
                                : stockRows}
                        </tbody>
                        ${filteredStock.length > 0 ? `
                        <tfoot>
                            <tr>
                                <td colspan="2">Total for ${filteredStock.length} ${filteredStock.length === 1 ? 'item' : 'items'} shown</td>
                                <td class="num">${shownTotalOnHand.toFixed(4)}</td>
                                <td></td>
                                <td></td>
                                <td class="num">${esc(fmtStockMoney.format(shownTotalValue))}</td>
                                <td></td>
                            </tr>
                        </tfoot>` : ''}
                    </table>
                </div>
            </section>`;

    view.innerHTML = `
        <section class="dash stock-page" aria-labelledby="stock-page-title">
            <header class="dash-head">
                <div>
                    <h1 id="stock-page-title">Receiving &amp; Inventory</h1>
                    <p class="dash-sub">Record incoming warehouse stock with item buying prices and track total inventory cost in Kenyan Shillings (KES).</p>
                </div>
            </header>

            <!-- 3-Card KPI Row -->
            <section class="prod-kpis" aria-label="Stock summary">
                <article class="dash-overview-kpi dash-overview-kpi--hero">
                    <div class="dash-overview-kpi__top">
                        <span>Total Stock Cost</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">◇</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${esc(fmtStockMoney.format(totalValuation))}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        Cumulative purchase cost of stock
                    </span>
                </article>

                <article class="dash-overview-kpi" data-color="blue">
                    <div class="dash-overview-kpi__top">
                        <span>Units Available</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">▦</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${fmtStockInt.format(totalAvailableUnits)}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        <span class="dash-trend-up">${fmtStockInt.format(totalReserved)} units</span> currently reserved
                    </span>
                </article>

                <article class="dash-overview-kpi" data-color="orange">
                    <div class="dash-overview-kpi__top">
                        <span>Low / Out of Stock</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">!</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${fmtStockInt.format(lowOrOutCount)}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        ${lowOrOutCount > 0
                            ? `<span class="dash-trend-warn">Needs attention</span> (&le; ${LOW_STOCK_THRESHOLD} units available)`
                            : 'All SKUs above reorder threshold'}
                    </span>
                </article>
            </section>

            ${receiveSectionHtml}
            ${tableSectionHtml}
        </section>
    `;

    // 4. Bind live batch cost preview & stock receiving form
    if (canReceive) {
        const stockForm = document.getElementById('stock-form');
        const qtyInput = document.getElementById('stock-qty-input');
        const costInput = document.getElementById('stock-cost-input');
        const previewBadge = document.getElementById('stock-receipt-preview');

        const updateBatchPreview = () => {
            const qty = Number(qtyInput?.value) || 0;
            const unitCost = Number(costInput?.value) || 0;
            const batchTotal = qty * unitCost;
            if (previewBadge) {
                previewBadge.textContent = `Batch Cost: ${fmtStockMoney.format(batchTotal)}`;
            }
        };

        qtyInput?.addEventListener('input', updateBatchPreview);
        costInput?.addEventListener('input', updateBatchPreview);

        if (stockForm) {
            stockForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const btn = e.target.querySelector('button[type="submit"]');
                const errorSlot = document.getElementById('stock-error');

                btn.disabled = true;
                btn.textContent = 'Processing...';
                errorSlot.textContent = '';

                const formData = new FormData(e.target);
                const payload = {
                    product_id: parseInt(formData.get('product_id'), 10),
                    warehouse_id: parseInt(formData.get('warehouse_id'), 10),
                    qty: formData.get('qty'),
                    unit_cost: Number(formData.get('unit_cost')).toFixed(2),
                };

                try {
                    await window.api.post('/stock/receive', payload);
                    window.ui.toast('Stock received successfully');
                    await stockPage(view);
                } catch (err) {
                    errorSlot.textContent = err.message;
                    btn.disabled = false;
                    btn.textContent = '+ Receive Stock';
                }
            });
        }
    }

    // 5. Bind live search (local + global topbar search sync)
    const searchInput = document.getElementById('stock-search-input');
    const globalSearch = document.getElementById('global-quick-search');

    const handleSearchInput = (rawVal, restoreFocus = true) => {
        stockSearchQuery = rawVal.trim().toLowerCase();
        const cursorPos = searchInput ? searchInput.selectionStart : null;
        renderStockContent(view);
        if (restoreFocus) {
            const updated = document.getElementById('stock-search-input');
            if (updated) {
                updated.focus();
                if (cursorPos !== null) {
                    updated.setSelectionRange(cursorPos, cursorPos);
                }
            }
        }
    };

    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            if (globalSearch) globalSearch.value = e.target.value;
            handleSearchInput(e.target.value, true);
        });
    }

    if (globalSearch) {
        globalSearch.oninput = (e) => {
            handleSearchInput(e.target.value, false);
        };
    }

    // 6. Bind status filter pills, reset button, and Ledger drawer triggers
    view.querySelectorAll('[data-stock-filter]').forEach((pill) => {
        pill.addEventListener('click', () => {
            stockStatusFilter = pill.dataset.stockFilter;
            renderStockContent(view);
        });
    });

    const resetBtn = document.getElementById('stock-reset-filters');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            stockSearchQuery = '';
            stockStatusFilter = 'ALL';
            if (globalSearch) globalSearch.value = '';
            renderStockContent(view);
        });
    }

    view.querySelectorAll('[data-ledger-btn]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (typeof window.openLedger === 'function') {
                window.openLedger(
                    Number(btn.dataset.ledgerBtn),
                    btn.dataset.ledgerSku,
                    btn.dataset.ledgerName
                );
            }
        });
    });
}

window.registerStockPage = () => window.router.registerRoute('/stock', stockPage);