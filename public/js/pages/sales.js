// public/js/pages/sales.js

let currentSalesProducts = [];
let currentSalesStockMap = new Map();
let todayRealizedProfit = 0;
let todayRealizedRevenue = 0;
let todayRealizedOrders = 0;
let salesSearchQuery = '';
let salesStatusFilter = 'ALL';

const fmtSalesMoney = new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const fmtSalesCompactMoney = new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 0,
});

const fmtSalesInt = new Intl.NumberFormat('en-KE', {
    maximumFractionDigits: 0,
});

async function salesPage(view) {
    view.innerHTML = `
        <section class="sales-page">
            <div class="dash-skeleton" aria-busy="true" role="status">
                <span class="dash-sr">Loading sales data…</span>
                <i></i><i></i><i></i>
            </div>
        </section>`;

    try {
        const [productsRes, stockRes, overviewRes] = await Promise.all([
            window.api.get('/products'),
            window.api.get('/stock'),
            window.api.get('/dashboard/overview').catch(() => ({ data: {} })),
        ]);

        currentSalesProducts = productsRes?.data || [];

        const todayStats = overviewRes?.data?.today_sales || overviewRes?.data?.sales?.today || {};
        todayRealizedProfit = Number(todayStats.total_profit) || 0;
        todayRealizedRevenue = Number(todayStats.total_sales) || 0;
        todayRealizedOrders = Number(todayStats.orders_count) || 0;

        // Build stock lookup keyed by warehouse_id:product_id and product_id
        const defaultWarehouseId = Number(window.authState?.warehouseId) || 11;
        currentSalesStockMap = new Map();
        (stockRes?.data || []).forEach((sl) => {
            const productId = Number(sl.product_id);
            const warehouseId = Number(sl.warehouse_id) || defaultWarehouseId;
            const onHand = Number(sl.qty_on_hand) || 0;
            const reserved = Number(sl.qty_reserved) || 0;
            const cumulativeCost = Number(sl.avg_cost) || 0;
            const unitBuyingCost = onHand > 0 ? cumulativeCost / onHand : 0;

            const entry = {
                warehouseId,
                onHand,
                available: Math.max(0, onHand - reserved),
                cumulativeCost,
                unitBuyingCost,
            };

            currentSalesStockMap.set(`${warehouseId}:${productId}`, entry);
            if (!currentSalesStockMap.has(String(productId))) {
                currentSalesStockMap.set(String(productId), entry);
            }
        });

        renderSalesContent(view);
    } catch (err) {
        view.innerHTML = `
            <div class="card" role="alert">
                <p class="error">Failed to load sales page: ${window.ui.escapeHtml(err.message)}</p>
            </div>`;
    }
}

function getStockForSelection(warehouseId, productId) {
    return (
        currentSalesStockMap.get(`${warehouseId}:${productId}`) ||
        currentSalesStockMap.get(String(productId)) || {
            onHand: 0,
            available: 0,
            cumulativeCost: 0,
            unitBuyingCost: 0,
        }
    );
}

function renderSalesContent(view) {
    const esc = (v) => window.ui.escapeHtml(String(v ?? ''));

    // 1. Load saved orders from sessionStorage
    const savedOrders = JSON.parse(sessionStorage.getItem('recent_orders') || '[]');

    // Check user role & assigned warehouse
    const role = window.authState?.role || 'viewer';
    const canSell = role === 'manager' || role === 'admin';
    const assignedWarehouseId = Number(window.authState?.warehouseId) || 11;
    const assignedWarehouseName = window.authState?.warehouseName || '';

    // 2. Compute live session metrics
    let totalOrderValue = 0;
    let totalSessionProfit = 0;
    let draftCount = 0;
    let confirmedCount = 0;
    let fulfilledCount = 0;

    savedOrders.forEach((o) => {
        totalOrderValue += Number(o.total) || 0;
        totalSessionProfit += Number(o.profit) || 0;
        const st = String(o.status || 'draft').toLowerCase();
        if (st === 'fulfilled') fulfilledCount += 1;
        else if (st === 'confirmed') confirmedCount += 1;
        else draftCount += 1;
    });

    const pendingCount = draftCount + confirmedCount;

    // 3. Apply live search & status filter
    const filteredOrders = savedOrders
        .map((o, originalIndex) => ({ ...o, _originalIndex: originalIndex }))
        .filter((o) => {
            const st = String(o.status || 'draft').toLowerCase();
            const matchesSearch = !salesSearchQuery
                || String(o.doc_no || '').toLowerCase().includes(salesSearchQuery)
                || st.includes(salesSearchQuery);

            if (!matchesSearch) return false;
            if (salesStatusFilter !== 'ALL' && st !== salesStatusFilter.toLowerCase()) {
                return false;
            }
            return true;
        });

    // 4. Build product options anchored strictly to Stock Unit Buying Cost & Available Qty
    const productOptions = currentSalesProducts.map((p) => {
        const productId = Number(p.id);
        const stockInfo = getStockForSelection(assignedWarehouseId, productId);
        const unitBuyingCost = stockInfo.unitBuyingCost;
        const available = stockInfo.available;

        return `
            <option value="${esc(String(productId))}"
                    data-sku="${esc(p.sku)}"
                    data-name="${esc(p.name)}"
                    data-buy-cost="${unitBuyingCost.toFixed(2)}"
                    data-available="${available.toFixed(4)}">
                ${esc(p.sku)} — ${esc(p.name)} (Min / Cost: ${esc(fmtSalesMoney.format(unitBuyingCost))} | Avail: ${available.toFixed(0)})
            </option>`;
    }).join('');

    const orderRows = filteredOrders.map((o) => {
        const statusKey = String(o.status || 'draft').toLowerCase();
        const safePublicId = esc(o.public_id);
        const idx = o._originalIndex;
        const orderProfit = Number(o.profit) || 0;

        let actionBtn = '';
        if (canSell) {
            if (statusKey === 'draft') {
                actionBtn = `
                    <button type="button"
                            class="sales-step-btn sales-step-btn--confirm"
                            onclick="confirmOrder('${safePublicId}', ${idx})">
                        Confirm Order
                    </button>`;
            } else if (statusKey === 'confirmed') {
                actionBtn = `
                    <button type="button"
                            class="sales-step-btn sales-step-btn--fulfill"
                            onclick="fulfillOrder('${safePublicId}', ${idx})">
                        Fulfill Order
                    </button>`;
            } else {
                actionBtn = `<span class="dash-muted" style="font-size: 12px; font-weight: 600;">Completed</span>`;
            }
        } else {
            actionBtn = `<span class="dash-muted" style="font-size: 12px;">View only</span>`;
        }

        const statusLabel = statusKey.charAt(0).toUpperCase() + statusKey.slice(1);

        return `
            <tr>
                <td><span class="dash-sku">${esc(o.doc_no)}</span></td>
                <td class="num"><strong>${esc(fmtSalesMoney.format(Number(o.total) || 0))}</strong></td>
                <td class="num" style="color: var(--good, #15803d); font-weight: 600;">
                    +${esc(fmtSalesMoney.format(orderProfit))}
                </td>
                <td>
                    <span class="dash-badge" data-status="${esc(statusKey)}">
                        ${esc(statusLabel)}
                    </span>
                </td>
                <td class="num">${actionBtn}</td>
            </tr>`;
    }).join('');

    const createOrderSectionHtml = canSell
        ? `
            <section class="dash-panel" aria-labelledby="create-order-heading">
                <div class="dash-panel-head">
                    <div>
                        <h2 id="create-order-heading">Create New Order</h2>
                        <p>Negotiate and enter the selling price at or above the stock unit cost (16% VAT excluded).</p>
                    </div>
                    <div class="sales-live-badges">
                        <span class="topbar-pill" id="sales-buy-cost-badge">Min Price (Stock Cost): KSh 0.00</span>
                        <span class="topbar-pill" id="sales-live-estimate">Order Total (Excl. VAT): KSh 0.00</span>
                    </div>
                </div>

                <form id="sales-form" class="sales-form-grid">
                    <label>
                        <span>Customer ID</span>
                        <input type="number" name="customer_id" value="1" required min="1">
                    </label>
                    <label>
                        <span>Branch / Warehouse${assignedWarehouseName ? ` (${esc(assignedWarehouseName)})` : ''}</span>
                        <input type="hidden" name="warehouse_id" id="sales-warehouse" value="${esc(String(assignedWarehouseId))}">
                        <input type="text" value="${esc(assignedWarehouseName || `Warehouse #${assignedWarehouseId}`)}" readonly>
                    </label>
                    <label>
                        <span>Product</span>
                        <select name="product_id" id="sales-product" required>
                            <option value="">— Select a product —</option>
                            ${productOptions}
                        </select>
                    </label>
                    <label>
                        <span>Quantity</span>
                        <input type="text" name="qty" id="sales-qty" value="1.0000" required pattern="\\d+(\\.\\d{1,4})?">
                    </label>
                    <label>
                        <span>Negotiated Selling Price (KES)</span>
                        <input type="number" name="unit_price" id="sales-unit-price" step="0.01" min="0" placeholder="Enter price" required>
                    </label>

                    <input type="hidden" name="sku">
                    <input type="hidden" name="name">

                    <div class="prod-form-submit">
                        <button type="submit" id="sales-submit-btn" class="primary">+ Create Draft Order</button>
                    </div>
                </form>
                <p id="sales-margin-hint" style="margin-top: 8px; font-size: 12.5px; color: var(--text-muted);"></p>
                <p id="sales-error" class="error" role="alert" style="margin-top: 6px;"></p>
            </section>`
        : `
            <section class="dash-panel">
                <p style="color: var(--text-muted); margin: 0;">
                    Only Managers and Administrators can create or process sales orders. You are logged in as a <strong>${esc(role)}</strong>.
                </p>
            </section>`;

    const ordersTableSectionHtml = savedOrders.length === 0
        ? `
            <section class="dash-inventory-panel">
                <div class="dash-panel-head">
                    <div>
                        <h2>Recent Orders (This Session)</h2>
                        <p>No orders created in this session yet. Create a draft order above to begin.</p>
                    </div>
                </div>
            </section>`
        : `
            <section class="dash-inventory-panel" aria-label="Recent session orders">
                <div class="dash-panel-head">
                    <div>
                        <h2>Recent Orders (This Session)</h2>
                        <p>
                            Showing ${filteredOrders.length} of ${savedOrders.length}
                            ${savedOrders.length === 1 ? 'order' : 'orders'}
                        </p>
                    </div>
                </div>

                <div class="dash-toolbar">
                    <div class="dash-search">
                        <label class="dash-sr" for="sales-search-input">Search orders by document number</label>
                        <input
                            id="sales-search-input"
                            type="search"
                            value="${esc(salesSearchQuery)}"
                            placeholder="Search order number..."
                            autocomplete="off"
                        >
                    </div>

                    <div class="dash-seg" role="group" aria-label="Filter order status">
                        <button type="button" data-sales-filter="ALL" aria-pressed="${salesStatusFilter === 'ALL'}">
                            All <span class="dash-count">(${savedOrders.length})</span>
                        </button>
                        <button type="button" data-sales-filter="DRAFT" aria-pressed="${salesStatusFilter === 'DRAFT'}">
                            Draft <span class="dash-count">(${draftCount})</span>
                        </button>
                        <button type="button" data-sales-filter="CONFIRMED" aria-pressed="${salesStatusFilter === 'CONFIRMED'}">
                            Confirmed <span class="dash-count">(${confirmedCount})</span>
                        </button>
                        <button type="button" data-sales-filter="FULFILLED" aria-pressed="${salesStatusFilter === 'FULFILLED'}">
                            Fulfilled <span class="dash-count">(${fulfilledCount})</span>
                        </button>
                    </div>
                </div>

                <div class="dash-table-wrap">
                    <table class="dash-table sales-table">
                        <thead>
                            <tr>
                                <th>Order No</th>
                                <th class="num">Total (KES, Excl. VAT)</th>
                                <th class="num">Net Profit (KES)</th>
                                <th>Status</th>
                                <th class="num">Workflow Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${filteredOrders.length === 0
                                ? `<tr>
                                    <td colspan="5" style="text-align: center; padding: 28px; color: var(--text-muted);">
                                        No orders match your filter criteria.
                                        <button type="button" class="link" id="sales-reset-filters">Reset filters</button>
                                    </td>
                                   </tr>`
                                : orderRows}
                        </tbody>
                    </table>
                </div>
            </section>`;

    view.innerHTML = `
        <section class="dash sales-page" aria-labelledby="sales-page-title">
            <header class="dash-head">
                <div>
                    <h1 id="sales-page-title">Sales Orders</h1>
                    <p class="dash-sub">Create negotiated sales orders above unit stock cost, confirm reservations, and fulfill dispatches in KES (Excl. VAT).</p>
                </div>
            </header>

            <!-- 4-Card KPI Row -->
            <section class="dash-overview-kpis" aria-label="Sales and daily profit summary">
                <article class="dash-overview-kpi dash-overview-kpi--hero">
                    <div class="dash-overview-kpi__top">
                        <span>Today's Realized Profit</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">↗</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${esc(fmtSalesMoney.format(todayRealizedProfit))}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        From ${fmtSalesInt.format(todayRealizedOrders)} fulfilled ${todayRealizedOrders === 1 ? 'order' : 'orders'} (${esc(fmtSalesCompactMoney.format(todayRealizedRevenue))} rev)
                    </span>
                </article>

                <article class="dash-overview-kpi" data-color="green">
                    <div class="dash-overview-kpi__top">
                        <span>Session Order Volume</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">KES</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${esc(fmtSalesCompactMoney.format(totalOrderValue))}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        Est. session profit: <strong>${esc(fmtSalesMoney.format(totalSessionProfit))}</strong>
                    </span>
                </article>

                <article class="dash-overview-kpi" data-color="blue">
                    <div class="dash-overview-kpi__top">
                        <span>Fulfilled Orders (Session)</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">✓</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${fmtSalesInt.format(fulfilledCount)}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        <span class="dash-trend-up">Dispatched</span> &amp; deducted from stock
                    </span>
                </article>

                <article class="dash-overview-kpi" data-color="orange">
                    <div class="dash-overview-kpi__top">
                        <span>Pending / Draft Orders</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">◷</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${fmtSalesInt.format(pendingCount)}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        ${draftCount} draft, ${confirmedCount} confirmed awaiting fulfillment
                    </span>
                </article>
            </section>

            ${createOrderSectionHtml}
            ${ordersTableSectionHtml}
        </section>
    `;

    // 5. Bind form listeners & stock-cost floor validation
    if (canSell) {
        const warehouseInput = document.getElementById('sales-warehouse');
        const productSelect = document.getElementById('sales-product');
        const qtyInput = document.getElementById('sales-qty');
        const priceInput = document.getElementById('sales-unit-price');
        const buyCostBadge = document.getElementById('sales-buy-cost-badge');
        const estimateBadge = document.getElementById('sales-live-estimate');
        const marginHint = document.getElementById('sales-margin-hint');
        const submitBtn = document.getElementById('sales-submit-btn');

        const getCurrentBuyCost = () => {
            const option = productSelect?.selectedOptions[0];
            if (!option || !option.value) return 0;
            const whId = Number(warehouseInput?.value) || assignedWarehouseId;
            const prodId = Number(option.value);
            return getStockForSelection(whId, prodId).unitBuyingCost;
        };

        const validateAndEstimate = () => {
            const option = productSelect?.selectedOptions[0];
            const hasProduct = Boolean(option && option.value);
            const buyCost = getCurrentBuyCost();
            const rawPrice = priceInput?.value ?? '';
            const hasPriceInput = rawPrice !== '';
            const sellingPrice = Number(rawPrice) || 0;
            const qty = Number(qtyInput?.value) || 0;
            const netTotal = sellingPrice * qty; // 16% VAT excluded

            if (buyCostBadge) {
                buyCostBadge.textContent = `Min Price (Stock Cost): ${fmtSalesMoney.format(buyCost)}`;
            }
            if (estimateBadge) {
                estimateBadge.textContent = `Order Total (Excl. VAT): ${fmtSalesMoney.format(netTotal)}`;
            }

            if (!hasProduct) {
                marginHint.textContent = '';
                submitBtn.disabled = false;
                return true;
            }

            if (!hasPriceInput) {
                marginHint.style.color = 'var(--text-muted)';
                marginHint.textContent = `Enter negotiated selling price (minimum ${fmtSalesMoney.format(buyCost)} based on stock cost).`;
                submitBtn.disabled = true;
                return false;
            }

            if (sellingPrice < buyCost) {
                marginHint.style.color = 'var(--bad, #dc2626)';
                marginHint.textContent = `Loss alert: Negotiated price (${fmtSalesMoney.format(sellingPrice)}) cannot be below the stock unit cost (${fmtSalesMoney.format(buyCost)}).`;
                submitBtn.disabled = true;
                return false;
            }

            const profitPerUnit = sellingPrice - buyCost;
            const totalProfit = profitPerUnit * qty;
            marginHint.style.color = 'var(--good, #15803d)';
            marginHint.textContent = `Net profit (Excl. VAT): ${fmtSalesMoney.format(totalProfit)} (${fmtSalesMoney.format(profitPerUnit)} / unit above stock cost)`;
            submitBtn.disabled = false;
            return true;
        };

        const syncProductSelection = () => {
            const option = productSelect?.selectedOptions[0];
            if (option && option.value) {
                document.querySelector('input[name="sku"]').value = option.dataset.sku;
                document.querySelector('input[name="name"]').value = option.dataset.name;

                const buyCost = getCurrentBuyCost();
                priceInput.min = buyCost.toFixed(2);
                priceInput.placeholder = `Min ${buyCost.toFixed(2)}`;
                priceInput.value = '';
                priceInput.focus();
            } else {
                document.querySelector('input[name="sku"]').value = '';
                document.querySelector('input[name="name"]').value = '';
                priceInput.min = '0';
                priceInput.placeholder = 'Enter price';
                priceInput.value = '';
            }
            validateAndEstimate();
        };

        productSelect.addEventListener('change', syncProductSelection);
        warehouseInput.addEventListener('input', () => {
            const buyCost = getCurrentBuyCost();
            priceInput.min = buyCost.toFixed(2);
            priceInput.placeholder = `Min ${buyCost.toFixed(2)}`;
            validateAndEstimate();
        });
        qtyInput.addEventListener('input', validateAndEstimate);
        priceInput.addEventListener('input', validateAndEstimate);

        document.getElementById('sales-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const errorSlot = document.getElementById('sales-error');

            if (!validateAndEstimate()) {
                errorSlot.textContent = 'Please enter a selling price equal to or greater than the stock unit cost.';
                return;
            }

            submitBtn.disabled = true;
            submitBtn.textContent = 'Creating...';
            errorSlot.textContent = '';

            const formData = new FormData(e.target);
            const sellingPrice = Number(formData.get('unit_price')).toFixed(2);
            const qtyVal = Number(formData.get('qty')) || 0;
            const buyCost = getCurrentBuyCost();

            const payload = {
                customer_id: parseInt(formData.get('customer_id'), 10),
                warehouse_id: parseInt(formData.get('warehouse_id'), 10),
                lines: [{
                    product_id: parseInt(formData.get('product_id'), 10),
                    sku: formData.get('sku'),
                    name: formData.get('name'),
                    qty: formData.get('qty'),
                    unit_price: sellingPrice,
                    tax_rate: '0.00', // 16% VAT excluded
                }],
            };

            try {
                const response = await window.api.post('/sales-orders', payload);
                const computedProfit = response.data.profit ?? ((Number(sellingPrice) - buyCost) * qtyVal).toFixed(2);

                const newOrder = {
                    public_id: response.data.public_id,
                    doc_no: response.data.doc_no,
                    total: response.data.total,
                    profit: computedProfit,
                    status: 'draft',
                };

                const currentOrders = JSON.parse(sessionStorage.getItem('recent_orders') || '[]');
                currentOrders.unshift(newOrder);
                sessionStorage.setItem('recent_orders', JSON.stringify(currentOrders));

                window.ui.toast('Order created successfully');
                await salesPage(view);
            } catch (err) {
                errorSlot.textContent = err.message;
                submitBtn.disabled = false;
                submitBtn.textContent = '+ Create Draft Order';
            }
        });
    }

    // 6. Bind live search & status filter pills
    const searchInput = document.getElementById('sales-search-input');
    const globalSearch = document.getElementById('global-quick-search');

    const handleSearchInput = (rawVal, restoreFocus = true) => {
        salesSearchQuery = rawVal.trim().toLowerCase();
        const cursorPos = searchInput ? searchInput.selectionStart : null;
        renderSalesContent(view);
        if (restoreFocus) {
            const updated = document.getElementById('sales-search-input');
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

    view.querySelectorAll('[data-sales-filter]').forEach((pill) => {
        pill.addEventListener('click', () => {
            salesStatusFilter = pill.dataset.salesFilter;
            renderSalesContent(view);
        });
    });

    const resetBtn = document.getElementById('sales-reset-filters');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            salesSearchQuery = '';
            salesStatusFilter = 'ALL';
            if (globalSearch) globalSearch.value = '';
            renderSalesContent(view);
        });
    }
}

// Global functions for the workflow action buttons
window.confirmOrder = async function (publicId, index) {
    try {
        await window.api.post(`/sales-orders/${publicId}/confirm`);
        updateOrderStatus(index, 'confirmed');
        window.ui.toast('Order confirmed');
    } catch (err) {
        window.ui.toast(err.message, true);
    }
};

window.fulfillOrder = async function (publicId, index) {
    try {
        await window.api.post(`/sales-orders/${publicId}/fulfil`);
        updateOrderStatus(index, 'fulfilled');
        window.ui.toast('Order fulfilled. Stock reduced.');
    } catch (err) {
        window.ui.toast(err.message, true);
    }
};

function updateOrderStatus(index, newStatus) {
    const currentOrders = JSON.parse(sessionStorage.getItem('recent_orders') || '[]');
    if (currentOrders[index]) {
        currentOrders[index].status = newStatus;
        sessionStorage.setItem('recent_orders', JSON.stringify(currentOrders));
    }

    const view = document.getElementById('view');
    if (view) salesPage(view);
}

window.registerSalesPage = () => window.router.registerRoute('/sales', salesPage);