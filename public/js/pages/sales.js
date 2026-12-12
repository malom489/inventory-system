// public/js/pages/sales.js

let currentSalesProducts = [];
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
        const { data: products } = await window.api.get('/products');
        currentSalesProducts = products || [];

        renderSalesContent(view);
    } catch (err) {
        view.innerHTML = `
            <div class="card" role="alert">
                <p class="error">Failed to load sales page: ${window.ui.escapeHtml(err.message)}</p>
            </div>`;
    }
}

function renderSalesContent(view) {
    const esc = (v) => window.ui.escapeHtml(String(v ?? ''));

    // 1. Load saved orders from sessionStorage
    const savedOrders = JSON.parse(sessionStorage.getItem('recent_orders') || '[]');

    // Check user role
    const role = window.authState?.role || 'viewer';
    const canSell = role === 'manager' || role === 'admin';

    // 2. Compute live session metrics
    let totalOrderValue = 0;
    let draftCount = 0;
    let confirmedCount = 0;
    let fulfilledCount = 0;

    savedOrders.forEach((o) => {
        totalOrderValue += Number(o.total) || 0;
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

    // 4. Build product select options & order rows
    const productOptions = currentSalesProducts.map((p) => {
        const price = Number(p.sale_price) || 0;
        return `
            <option value="${esc(String(p.id))}"
                    data-sku="${esc(p.sku)}"
                    data-name="${esc(p.name)}"
                    data-price="${price}">
                ${esc(p.sku)} — ${esc(p.name)} (${esc(fmtSalesMoney.format(price))})
            </option>`;
    }).join('');

    const orderRows = filteredOrders.map((o) => {
        const statusKey = String(o.status || 'draft').toLowerCase();
        const safePublicId = esc(o.public_id);
        const idx = o._originalIndex;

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
                        <p>Generate a draft sales order in Kenyan Shillings (includes 16% VAT).</p>
                    </div>
                    <span class="topbar-pill" id="sales-live-estimate">Est. Total (incl. 16% VAT): KSh 0.00</span>
                </div>

                <form id="sales-form" class="sales-form-grid">
                    <label>
                        <span>Customer ID</span>
                        <input type="number" name="customer_id" value="1" required min="1">
                    </label>
                    <label>
                        <span>Warehouse ID</span>
                        <input type="number" name="warehouse_id" value="11" required min="1">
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

                    <input type="hidden" name="sku">
                    <input type="hidden" name="name">
                    <input type="hidden" name="unit_price">

                    <div class="prod-form-submit">
                        <button type="submit" class="primary">+ Create Draft Order</button>
                    </div>
                </form>
                <p id="sales-error" class="error" role="alert" style="margin-top: 10px;"></p>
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
                                <th class="num">Total (KES)</th>
                                <th>Status</th>
                                <th class="num">Workflow Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${filteredOrders.length === 0
                                ? `<tr>
                                    <td colspan="4" style="text-align: center; padding: 28px; color: var(--text-muted);">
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
                    <p class="dash-sub">Create draft orders, confirm reservations, and fulfill stock dispatches in Kenyan Shillings (KES).</p>
                </div>
            </header>

            <!-- 3-Card KPI Row -->
            <section class="prod-kpis" aria-label="Sales summary">
                <article class="dash-overview-kpi dash-overview-kpi--hero">
                    <div class="dash-overview-kpi__top">
                        <span>Session Order Volume</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">↗</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${esc(fmtSalesCompactMoney.format(totalOrderValue))}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        Across ${savedOrders.length} ${savedOrders.length === 1 ? 'order' : 'orders'} this session
                    </span>
                </article>

                <article class="dash-overview-kpi" data-color="blue">
                    <div class="dash-overview-kpi__top">
                        <span>Fulfilled Orders</span>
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

    // 5. Bind form listeners for managers/admins
    if (canSell) {
        const productSelect = document.getElementById('sales-product');
        const qtyInput = document.getElementById('sales-qty');
        const estimateBadge = document.getElementById('sales-live-estimate');

        const updateEstimate = () => {
            const option = productSelect?.selectedOptions[0];
            const unitPrice = option?.value ? Number(option.dataset.price) || 0 : 0;
            const qty = Number(qtyInput?.value) || 0;
            const grossTotal = unitPrice * qty * 1.16;
            if (estimateBadge) {
                estimateBadge.textContent = `Est. Total (incl. 16% VAT): ${fmtSalesMoney.format(grossTotal)}`;
            }
        };

        productSelect.addEventListener('change', (e) => {
            const option = e.target.selectedOptions[0];
            if (option && option.value) {
                document.querySelector('input[name="sku"]').value = option.dataset.sku;
                document.querySelector('input[name="name"]').value = option.dataset.name;
                document.querySelector('input[name="unit_price"]').value = option.dataset.price;
            } else {
                document.querySelector('input[name="sku"]').value = '';
                document.querySelector('input[name="name"]').value = '';
                document.querySelector('input[name="unit_price"]').value = '';
            }
            updateEstimate();
        });

        qtyInput.addEventListener('input', updateEstimate);

        document.getElementById('sales-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = e.target.querySelector('button[type="submit"]');
            const errorSlot = document.getElementById('sales-error');

            btn.disabled = true;
            btn.textContent = 'Creating...';
            errorSlot.textContent = '';

            const formData = new FormData(e.target);
            const payload = {
                customer_id: parseInt(formData.get('customer_id'), 10),
                warehouse_id: parseInt(formData.get('warehouse_id'), 10),
                lines: [{
                    product_id: parseInt(formData.get('product_id'), 10),
                    sku: formData.get('sku'),
                    name: formData.get('name'),
                    qty: formData.get('qty'),
                    unit_price: formData.get('unit_price'),
                    tax_rate: '16.00',
                }],
            };

            try {
                const response = await window.api.post('/sales-orders', payload);

                const newOrder = {
                    public_id: response.data.public_id,
                    doc_no: response.data.doc_no,
                    total: response.data.total,
                    status: 'draft',
                };

                const currentOrders = JSON.parse(sessionStorage.getItem('recent_orders') || '[]');
                currentOrders.unshift(newOrder);
                sessionStorage.setItem('recent_orders', JSON.stringify(currentOrders));

                window.ui.toast('Order created successfully');
                await salesPage(view);
            } catch (err) {
                errorSlot.textContent = err.message;
                btn.disabled = false;
                btn.textContent = '+ Create Draft Order';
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