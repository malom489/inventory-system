// public/js/pages/dashboard.js

// ==========================================
// 1. Configuration & Constants
// ==========================================
const LOW_MARGIN_PCT = 15;
const SEARCH_DEBOUNCE_MS = 150;
let CURRENCY = 'KES';

// ==========================================
// 2. Formatting Helpers (Kenyan Shillings)
// ==========================================
const esc = (v) => {
    const s = String(v ?? '');
    if (window.ui?.escapeHtml) return window.ui.escapeHtml(s);
    return s.replace(/[&<>"']/g, (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[c]));
};

const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

let fmtMoney = new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: CURRENCY,
    maximumFractionDigits: 0,
});

let fmtMoneyCompact = new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: CURRENCY,
    notation: 'compact',
    maximumFractionDigits: 1,
});

function setCurrency(currency) {
    if (!currency || currency === CURRENCY) return;

    try {
        CURRENCY = String(currency).toUpperCase();
        fmtMoney = new Intl.NumberFormat('en-KE', {
            style: 'currency',
            currency: CURRENCY,
            maximumFractionDigits: 0,
        });
        fmtMoneyCompact = new Intl.NumberFormat('en-KE', {
            style: 'currency',
            currency: CURRENCY,
            notation: 'compact',
            maximumFractionDigits: 1,
        });
    } catch {
        CURRENCY = 'KES';
    }
}

const fmtQty = new Intl.NumberFormat('en-KE', {
    maximumFractionDigits: 4,
});

const fmtDate = new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
});

const fmtPct = (n) => `${n.toFixed(1)}%`;
const fmtSigned = (n) => (n > 0 ? '+' : '') + fmtQty.format(n);

const parseUtc = (s) => {
    const t = String(s ?? '');
    const d = new Date(
        /[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t.replace(' ', 'T')}Z`
    );
    return Number.isNaN(d.getTime()) ? null : d;
};

function parseLocalDateTime(value) {
    const text = String(value ?? '').replace(' ', 'T');
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
}

const labelize = (s) => {
    const t = String(s ?? '').replace(/_/g, ' ').trim();
    return t ? t[0].toUpperCase() + t.slice(1) : 'Unknown';
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const debounce = (fn, ms) => {
    let t;
    return (...a) => {
        clearTimeout(t);
        t = setTimeout(() => fn(...a), ms);
    };
};

function localDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

// ==========================================
// 3. Inventory Data Processing
// ==========================================
function enrich(sl) {
    const qty = num(sl.qty_on_hand);
    const cost = num(sl.avg_cost);
    const price = num(sl.sale_price);

    return {
        id: num(sl.product_id),
        sku: String(sl.sku ?? ''),
        name: String(sl.name ?? ''),
        qty,
        cost,
        price,
        reserved: sl.qty_reserved == null ? null : num(sl.qty_reserved),
        value: qty * cost,
        retail: qty * price,
        margin: price > 0 ? ((price - cost) / price) * 100 : null,
    };
}

const isLow = (r) => r.margin !== null && r.margin < LOW_MARGIN_PCT;
const isOut = (r) => r.qty <= 0;
const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] ?? 0), 0);

function weightedMargin(rows) {
    const priced = rows.filter((r) => r.price > 0);
    const retail = sum(priced, 'retail');
    return retail > 0 ? ((retail - sum(priced, 'value')) / retail) * 100 : null;
}

// ==========================================
// 4. Inventory Table Columns & Helpers
// ==========================================
const COLUMNS = [
    { key: 'sku', label: 'SKU', type: 'text' },
    { key: 'name', label: 'Product', type: 'text' },
    { key: 'qty', label: 'On hand', type: 'num' },
    { key: 'cost', label: 'Avg cost', type: 'num', needsCost: true },
    { key: 'price', label: 'Sale price', type: 'num' },
    { key: 'value', label: 'Stock value', type: 'num', needsCost: true },
    { key: 'margin', label: 'Gross margin', type: 'margin', needsCost: true },
];

function compare(a, b, { key, dir }) {
    const x = a[key];
    const y = b[key];

    if (x == null && y == null) return a.sku.localeCompare(b.sku);
    if (x == null) return 1;
    if (y == null) return -1;

    const result = typeof x === 'string'
        ? x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' })
        : x - y;

    return (dir === 'asc' ? result : -result) || a.sku.localeCompare(b.sku);
}

function marginCell(r) {
    if (r.margin === null) return '<span class="dash-muted">No price</span>';

    const level = isLow(r) ? 'low' : 'ok';
    const width = (Math.max(0, Math.min(r.margin, 60)) / 60) * 64;

    return `
        <span class="dash-margin" data-level="${level}">
            <svg class="dash-bar" width="64" height="6" viewBox="0 0 64 6" aria-hidden="true">
                <rect class="dash-bar__track" width="64" height="6" rx="3"/>
                <rect class="dash-bar__fill" width="${width.toFixed(1)}" height="6" rx="3"/>
            </svg>
            <span class="dash-margin__value">${fmtPct(r.margin)}</span>
            ${level === 'low' ? '<span class="dash-flag">Low</span>' : ''}
        </span>`;
}

function cell(col, r) {
    switch (col.key) {
        case 'sku':
            return `
                <td>
                    <button type="button" class="dash-sku" aria-haspopup="dialog">
                        ${esc(r.sku)}
                    </button>
                </td>`;
        case 'name':
            return `<td class="dash-name"><strong>${esc(r.name)}</strong></td>`;
        case 'qty':
            return `<td class="num${isOut(r) ? ' is-zero' : ''}">${fmtQty.format(r.qty)}</td>`;
        case 'cost':
            return `<td class="num">${fmtMoney.format(r.cost)}</td>`;
        case 'price':
            return `<td class="num">${r.price > 0 ? fmtMoney.format(r.price) : '<span class="dash-muted">&mdash;</span>'}</td>`;
        case 'value':
            return `<td class="num"><strong>${fmtMoney.format(r.value)}</strong></td>`;
        case 'margin':
            return `<td>${marginCell(r)}</td>`;
        default:
            return '<td></td>';
    }
}

function footerCell(col, shown) {
    switch (col.key) {
        case 'sku':
            return `<td colspan="2">Total for ${shown.length} ${shown.length === 1 ? 'product' : 'products'} shown</td>`;
        case 'name':
            return '';
        case 'qty':
            return `<td class="num">${fmtQty.format(sum(shown, 'qty'))}</td>`;
        case 'value':
            return `<td class="num">${fmtMoney.format(sum(shown, 'value'))}</td>`;
        case 'margin': {
            const margin = weightedMargin(shown);
            return `<td>${margin === null ? '' : fmtPct(margin)}</td>`;
        }
        default:
            return '<td></td>';
    }
}

// ==========================================
// 5. Stock Movements Drawer
// ==========================================
const ledger = {
    overlay: null,
    panel: null,
    opener: null,
    seq: 0,

    frame(sku, name, body) {
        return `
            <header class="dash-drawer__head">
                <div>
                    <h2 id="dash-drawer-title">${esc(sku)}</h2>
                    ${name ? `<p class="dash-muted">${esc(name)}</p>` : ''}
                </div>
                <button type="button" class="dash-iconbtn" data-close aria-label="Close stock movements">
                    &times;
                </button>
            </header>
            <div class="dash-drawer__body">${body}</div>`;
    },

    ensure() {
        if (this.panel) return;
        this.overlay = document.createElement('div');
        this.overlay.className = 'dash-overlay';
        this.overlay.addEventListener('click', () => this.close());

        this.panel = document.createElement('aside');
        this.panel.className = 'dash-drawer';
        this.panel.setAttribute('role', 'dialog');
        this.panel.setAttribute('aria-modal', 'true');
        this.panel.setAttribute('aria-labelledby', 'dash-drawer-title');
        this.panel.tabIndex = -1;

        this.panel.addEventListener('click', (e) => {
            if (e.target.closest('[data-close]')) this.close();
        });

        document.body.append(this.overlay, this.panel);
    },

    onKey(e) {
        if (e.key === 'Escape') {
            e.preventDefault();
            this.close();
            return;
        }
        if (e.key !== 'Tab') return;

        const items = [...this.panel.querySelectorAll('button, [href], input, select, textarea')]
            .filter((el) => !el.disabled);

        if (!items.length) {
            e.preventDefault();
            this.panel.focus();
            return;
        }

        const first = items[0];
        const last = items[items.length - 1];

        if (e.shiftKey && (document.activeElement === first || document.activeElement === this.panel)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    },

    movementsHtml(list) {
        if (!list.length) {
            return `<p class="dash-empty-note">No movements recorded for this product yet.</p>`;
        }

        const inTotal = list.reduce((t, m) => t + Math.max(num(m.qty_change), 0), 0);
        const outTotal = list.reduce((t, m) => t + Math.min(num(m.qty_change), 0), 0);

        const rows = list.map((movement) => {
            const quantity = num(movement.qty_change);
            const date = parseUtc(movement.created_at);
            return `
                <tr>
                    <td>${date ? esc(fmtDate.format(date)) : '&mdash;'}</td>
                    <td>${esc(labelize(movement.ref_type))}</td>
                    <td class="num dash-qty" data-dir="${quantity >= 0 ? 'in' : 'out'}">
                        ${fmtSigned(quantity)}
                    </td>
                    <td class="num">${fmtMoney.format(num(movement.unit_cost))}</td>
                </tr>`;
        }).join('');

        return `
            <p class="dash-status">
                ${list.length} ${list.length === 1 ? 'entry' : 'entries'}.
                <span class="dash-qty" data-dir="in">${fmtSigned(inTotal)} in</span>,
                <span class="dash-qty" data-dir="out">${fmtQty.format(outTotal)} out</span>.
            </p>
            <div class="dash-table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th scope="col">Date</th>
                            <th scope="col">Type</th>
                            <th scope="col" class="num">Qty</th>
                            <th scope="col" class="num">Unit cost</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>`;
    },

    async open(productId, sku, name = '') {
        this.ensure();
        const mine = ++this.seq;
        this.opener = document.activeElement;

        this.panel.innerHTML = this.frame(
            sku,
            name,
            '<p class="dash-muted" role="status">Loading movements…</p>'
        );

        this.overlay.classList.add('is-open');
        this.panel.classList.add('is-open');
        document.addEventListener('keydown', this.onKeyBound);
        this.panel.querySelector('[data-close]').focus();

        const body = this.panel.querySelector('.dash-drawer__body');
        try {
            const res = await window.api.get(`/stock/${encodeURIComponent(productId)}/movements`);
            if (mine === this.seq) {
                body.innerHTML = this.movementsHtml(res?.data ?? []);
            }
        } catch (err) {
            if (mine === this.seq) {
                body.innerHTML = `<p class="error" role="alert">Could not load movements: ${esc(err.message)}</p>`;
            }
        }
    },

    close() {
        if (!this.panel?.classList.contains('is-open')) return;
        this.seq++;
        this.overlay.classList.remove('is-open');
        this.panel.classList.remove('is-open');
        document.removeEventListener('keydown', this.onKeyBound);
        if (this.opener?.isConnected) this.opener.focus();
        this.opener = null;
    },
};
ledger.onKeyBound = (e) => ledger.onKey(e);

// ==========================================
// 6. Quantro KPI Row (Dark Hero + 3 Cards)
// ==========================================
function renderOverviewKpis(data, stockRows) {
    const inventory = data.inventory ?? {};
    const today = data.sales?.today ?? {};

    const products = num(inventory.total_products?.total_products ?? stockRows.length);
    const stockValue = num(inventory.total_stock_value?.total_stock_value);
    const lowStock = num(inventory.low_stock_count?.low_stock_count);
    const todaySales = num(today.total_sales);
    const orders = num(today.orders_count);
    const margin = weightedMargin(stockRows);

    return `
        <section class="dash-overview-kpis" aria-label="Business overview">
            <!-- Hero Dark Card: Today's Revenue -->
            <article class="dash-overview-kpi dash-overview-kpi--hero">
                <div class="dash-overview-kpi__top">
                    <span>Today's Revenue</span>
                    <span class="dash-overview-kpi__icon" aria-hidden="true">↗</span>
                </div>
                <div class="dash-overview-kpi__mid">
                    <strong class="dash-overview-kpi__value">${esc(fmtMoney.format(todaySales))}</strong>
                    <svg width="68" height="28" viewBox="0 0 68 28" fill="none" aria-hidden="true">
                        <path d="M2 22 C14 20, 20 11, 30 14 C40 17, 46 6, 56 8 C61 9, 64 5, 66 3"
                              stroke="#fb923c" stroke-width="2.4" stroke-linecap="round"/>
                    </svg>
                </div>
                <span class="dash-overview-kpi__note">
                    <span class="dash-trend-up">${plural(orders, 'order')}</span> recorded today
                </span>
            </article>

            <!-- Card 2: Total Stock Value -->
            <article class="dash-overview-kpi" data-color="blue">
                <div class="dash-overview-kpi__top">
                    <span>Total Stock Value</span>
                    <span class="dash-overview-kpi__icon" aria-hidden="true">◇</span>
                </div>
                <div class="dash-overview-kpi__mid">
                    <strong class="dash-overview-kpi__value">${esc(fmtMoney.format(stockValue))}</strong>
                </div>
                <span class="dash-overview-kpi__note">
                    ${margin !== null
                        ? `<span class="dash-trend-up">${fmtPct(margin)}</span> weighted gross margin`
                        : 'Inventory value at cost'}
                </span>
            </article>

            <!-- Card 3: Total Products -->
            <article class="dash-overview-kpi" data-color="purple">
                <div class="dash-overview-kpi__top">
                    <span>Total Products</span>
                    <span class="dash-overview-kpi__icon" aria-hidden="true">▦</span>
                </div>
                <div class="dash-overview-kpi__mid">
                    <strong class="dash-overview-kpi__value">${fmtQty.format(products)}</strong>
                </div>
                <span class="dash-overview-kpi__note">
                    Active SKUs in catalogue
                </span>
            </article>

            <!-- Card 4: Low Stock Items -->
            <article class="dash-overview-kpi" data-color="orange">
                <div class="dash-overview-kpi__top">
                    <span>Low Stock Alerts</span>
                    <span class="dash-overview-kpi__icon" aria-hidden="true">!</span>
                </div>
                <div class="dash-overview-kpi__mid">
                    <strong class="dash-overview-kpi__value">${fmtQty.format(lowStock)}</strong>
                </div>
                <span class="dash-overview-kpi__note">
                    ${lowStock > 0
                        ? `<span class="dash-trend-warn">Needs restock</span> below reorder level`
                        : 'All stock levels healthy'}
                </span>
            </article>
        </section>`;
}

// ==========================================
// 7. Interactive 7-Day Revenue Area Chart
// ==========================================
function buildSalesSeries(rows) {
    const salesByDate = new Map();
    const ordersByDate = new Map();

    rows.forEach((row) => {
        const key = String(row.sale_date);
        salesByDate.set(key, num(row.total_sales));
        ordersByDate.set(key, num(row.orders_count ?? 0));
    });

    const today = new Date();
    const series = [];

    for (let i = 6; i >= 0; i--) {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
        const key = localDateKey(date);
        series.push({
            key,
            label: date.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric' }),
            amount: salesByDate.get(key) ?? 0,
            orders: ordersByDate.get(key) ?? 0,
        });
    }
    return series;
}

function renderSalesChartHtml(series, mode = 'revenue') {
    const width = 680;
    const height = 225;
    const left = 64;
    const right = 20;
    const top = 22;
    const bottom = 36;

    const chartWidth = width - left - right;
    const chartHeight = height - top - bottom;

    const values = series.map((item) => (mode === 'orders' ? item.orders : item.amount));
    const maxValue = Math.max(...values, 1);

    const points = series.map((item, index) => {
        const val = mode === 'orders' ? item.orders : item.amount;
        const x = left + (index / (series.length - 1)) * chartWidth;
        const y = top + chartHeight - (val / maxValue) * chartHeight;
        return { ...item, val, x, y };
    });

    // Smooth curve path
    let linePath = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
        const curr = points[i];
        const next = points[i + 1];
        const midX = (curr.x + next.x) / 2;
        linePath += ` C ${midX} ${curr.y}, ${midX} ${next.y}, ${next.x} ${next.y}`;
    }

    const areaPath = `
        ${linePath}
        L ${points[points.length - 1].x} ${top + chartHeight}
        L ${points[0].x} ${top + chartHeight}
        Z`;

    const grid = [0, 0.5, 1].map((fraction) => {
        const y = top + chartHeight * fraction;
        const value = maxValue * (1 - fraction);
        const formatted = mode === 'orders'
            ? fmtQty.format(Math.round(value))
            : fmtMoneyCompact.format(value);

        return `
            <line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}" class="dash-chart-grid"/>
            <text x="${left - 10}" y="${y + 4}" text-anchor="end" class="dash-chart-axis">
                ${esc(formatted)}
            </text>`;
    }).join('');

    const labels = points.map((p) => `
        <text x="${p.x}" y="${height - 8}" text-anchor="middle" class="dash-chart-label">
            ${esc(p.label)}
        </text>`).join('');

    const circles = points.map((p) => {
        const displayVal = mode === 'orders'
            ? plural(p.val, 'order')
            : fmtMoney.format(p.val);
        return `
            <circle cx="${p.x}" cy="${p.y}" r="4.5"
                    class="dash-chart-point"
                    data-tip="${esc(`${p.label}: ${displayVal}`)}">
                <title>${esc(`${p.label}: ${displayVal}`)}</title>
            </circle>`;
    }).join('');

    const latestPoint = points[points.length - 1];
    const defaultTip = mode === 'orders'
        ? `${latestPoint.label}: ${plural(latestPoint.val, 'order')}`
        : `${latestPoint.label}: ${fmtMoney.format(latestPoint.val)}`;

    return `
        <div class="dash-chart-tooltip" data-chart-tip>${esc(defaultTip)}</div>
        <svg class="dash-sales-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="7-day sales overview">
            <defs>
                <linearGradient id="quantroAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#ea580c" stop-opacity="0.24"/>
                    <stop offset="100%" stop-color="#ea580c" stop-opacity="0.0"/>
                </linearGradient>
            </defs>
            ${grid}
            <path d="${areaPath}" fill="url(#quantroAreaGrad)"/>
            <path d="${linePath}" class="dash-chart-line"/>
            ${circles}
            ${labels}
        </svg>`;
}

function renderSalesPanel(rows) {
    const series = buildSalesSeries(rows ?? []);
    const total = series.reduce((s, item) => s + item.amount, 0);

    return `
        <section class="dash-panel dash-sales-panel">
            <div class="dash-panel-head">
                <div>
                    <h2>Revenue Overview</h2>
                    <p>7-day total: <strong>${esc(fmtMoney.format(total))}</strong></p>
                </div>
                <div class="dash-pill-toggle" role="group" aria-label="Chart metric">
                    <button type="button" data-chart-mode="revenue" aria-pressed="true">Revenue</button>
                    <button type="button" data-chart-mode="orders" aria-pressed="false">Orders</button>
                </div>
            </div>
            <div class="dash-chart-wrap" data-chart-container>
                ${renderSalesChartHtml(series, 'revenue')}
            </div>
        </section>`;
}

// ==========================================
// 8. Inventory Health Donut Card
// ==========================================
function renderStockHealthDonut(stockRows, totalStockValue) {
    const healthy = stockRows.filter((r) => !isOut(r) && !isLow(r)).length;
    const low = stockRows.filter((r) => !isOut(r) && isLow(r)).length;
    const out = stockRows.filter(isOut).length;
    const total = Math.max(stockRows.length, 1);

    const segments = [
        { label: 'Healthy Margin', count: healthy, color: '#ea580c' },
        { label: `Low Margin (<${LOW_MARGIN_PCT}%)`, count: low, color: '#f59e0b' },
        { label: 'Out of Stock', count: out, color: '#27272a' },
    ];

    const radius = 54;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    const arcs = segments.map((seg) => {
        const pct = seg.count / total;
        const dash = pct * circumference;
        const arc = `
            <circle cx="72" cy="72" r="${radius}"
                    fill="none"
                    stroke="${seg.color}"
                    stroke-width="18"
                    stroke-dasharray="${dash.toFixed(2)} ${circumference.toFixed(2)}"
                    stroke-dashoffset="${(-offset).toFixed(2)}"
                    transform="rotate(-90 72 72)"/>`;
        offset += dash;
        return arc;
    }).join('');

    return `
        <section class="dash-panel">
            <div class="dash-panel-head">
                <div>
                    <h2>Inventory Health</h2>
                    <p>Stock distribution across ${plural(stockRows.length, 'SKU')}</p>
                </div>
            </div>

            <div class="dash-donut-wrap">
                <svg width="144" height="144" viewBox="0 0 144 144" role="img" aria-label="Inventory health breakdown">
                    <circle cx="72" cy="72" r="${radius}" fill="none" stroke="#f4f4f5" stroke-width="18"/>
                    ${arcs}
                    <text x="72" y="68" text-anchor="middle" font-size="14" font-weight="700" fill="#18181b">
                        ${esc(fmtMoneyCompact.format(totalStockValue))}
                    </text>
                    <text x="72" y="84" text-anchor="middle" font-size="10.5" fill="#71717a">
                        Stock Value
                    </text>
                </svg>

                <div class="dash-donut-legend">
                    ${segments.map((seg) => {
                        const pct = stockRows.length ? Math.round((seg.count / stockRows.length) * 100) : 0;
                        return `
                            <div class="dash-donut-row">
                                <span class="dash-donut-label">
                                    <span class="dash-donut-dot" style="background:${seg.color}"></span>
                                    ${esc(seg.label)}
                                </span>
                                <span class="dash-donut-val">${seg.count} (${pct}%)</span>
                            </div>`;
                    }).join('')}
                </div>
            </div>
        </section>`;
}

// ==========================================
// 9. Bottom Row Panels (Popular, Orders, Alerts)
// ==========================================
function renderPopularProducts(rows) {
    rows = rows ?? [];
    const content = rows.length
        ? `<div class="dash-popular-list">
            ${rows.slice(0, 5).map((product, index) => `
                <article class="dash-popular-item">
                    <span class="dash-popular-rank">${index + 1}</span>
                    <div class="dash-popular-info">
                        <strong>${esc(product.name)}</strong>
                        <span>${esc(product.sku)}</span>
                    </div>
                    <div class="dash-popular-metrics">
                        <strong>${esc(fmtMoney.format(num(product.sales_total)))}</strong>
                        <span>${fmtQty.format(num(product.quantity_sold))} sold</span>
                    </div>
                </article>
            `).join('')}
           </div>`
        : `<div class="dash-empty-note">No product sales recorded in the last 30 days.</div>`;

    return `
        <section class="dash-panel">
            <div class="dash-panel-head">
                <div>
                    <h2>Top Selling Products</h2>
                    <p>Best performers over the last 30 days</p>
                </div>
                <a href="#/products" class="link">View All &rarr;</a>
            </div>
            ${content}
        </section>`;
}

function renderRecentTransactions(rows) {
    rows = rows ?? [];
    const content = rows.length
        ? `<div class="dash-transactions-list">
            ${rows.slice(0, 5).map((tx) => {
                const date = parseLocalDateTime(tx.created_at);
                const statusKey = String(tx.status ?? '').toLowerCase();
                return `
                    <article class="dash-transaction">
                        <div class="dash-transaction__info">
                            <strong>${esc(tx.doc_no)}</strong>
                            <span>${date ? esc(fmtDate.format(date)) : '&mdash;'}</span>
                        </div>
                        <div class="dash-transaction__right">
                            <strong>${esc(fmtMoney.format(num(tx.total)))}</strong>
                            <span class="dash-badge" data-status="${esc(statusKey)}">
                                ${esc(labelize(tx.status))}
                            </span>
                        </div>
                    </article>`;
            }).join('')}
           </div>`
        : `<div class="dash-empty-note">No completed transactions yet.</div>`;

    return `
        <section class="dash-panel">
            <div class="dash-panel-head">
                <div>
                    <h2>Recent Orders</h2>
                    <p>Latest sales documents</p>
                </div>
                <a href="#/sales" class="link">View All &rarr;</a>
            </div>
            ${content}
        </section>`;
}

function renderLowStockAlerts(rows) {
    rows = rows ?? [];
    const content = rows.length
        ? `<div class="dash-alert-list">
            ${rows.slice(0, 5).map((product) => `
                <article class="dash-alert-item">
                    <span class="dash-alert-icon" aria-hidden="true">!</span>
                    <div class="dash-alert-info">
                        <strong>${esc(product.name)}</strong>
                        <span>${esc(product.sku)}</span>
                    </div>
                    <div class="dash-alert-quantity">
                        <strong>${fmtQty.format(num(product.qty_available))} left</strong>
                        <span>Reorder at ${fmtQty.format(num(product.reorder_level))}</span>
                    </div>
                </article>
            `).join('')}
           </div>`
        : `<div class="dash-empty-note">No low-stock alerts. Inventory is well stocked.</div>`;

    return `
        <section class="dash-panel">
            <div class="dash-panel-head">
                <div>
                    <h2>Low-Stock Alerts</h2>
                    <p>Items at or below reorder threshold</p>
                </div>
                <span class="dash-alert-count">${rows.length}</span>
            </div>
            ${content}
        </section>`;
}

// ==========================================
// 10. Render Complete Overview + Chart Interactions
// ==========================================
function renderOverview(slot, data, stockRows) {
    const transactions = data.transactions ?? [];
    if (transactions.length && transactions[0].currency) {
        setCurrency(transactions[0].currency);
    }

    const series = buildSalesSeries(data.sales?.overview ?? []);
    const stockValue = num(data.inventory?.total_stock_value?.total_stock_value);

    slot.innerHTML = `
        ${renderOverviewKpis(data, stockRows)}

        <div class="dash-overview-grid--top">
            ${renderSalesPanel(data.sales?.overview ?? [])}
            ${renderStockHealthDonut(stockRows, stockValue)}
        </div>

        <div class="dash-overview-grid--bottom">
            ${renderPopularProducts(data.popular_products ?? [])}
            ${renderRecentTransactions(transactions)}
            ${renderLowStockAlerts(data.inventory?.low_stock_alerts ?? [])}
        </div>`;

    // Wire Revenue / Orders chart toggle & point hover tooltip
    const chartContainer = slot.querySelector('[data-chart-container]');
    slot.querySelectorAll('[data-chart-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.chartMode;
            slot.querySelectorAll('[data-chart-mode]').forEach((b) =>
                b.setAttribute('aria-pressed', String(b === btn))
            );
            chartContainer.innerHTML = renderSalesChartHtml(series, mode);
        });
    });

    chartContainer.addEventListener('mouseover', (e) => {
        const pt = e.target.closest('[data-tip]');
        if (!pt) return;
        const tipBox = chartContainer.querySelector('[data-chart-tip]');
        if (tipBox) tipBox.textContent = pt.dataset.tip;
    });
}

// ==========================================
// 11. Interactive Inventory Details Table
// ==========================================
function mount(slot, rows, raw) {
    if (!rows.length) {
        slot.innerHTML = `
            <section class="dash-inventory-panel">
                <div class="dash-panel-head">
                    <div>
                        <h2>Inventory Details</h2>
                        <p>Receive stock on the Stock page to populate your live valuation ledger.</p>
                    </div>
                </div>
            </section>`;
        return;
    }

    const showCost = raw.some((r) => r.avg_cost != null);
    const cols = COLUMNS.filter((column) => showCost || !column.needsCost);

    const state = {
        search: '',
        filter: 'all',
        sort: { key: showCost ? 'value' : 'qty', dir: 'desc' },
    };

    const counts = {
        all: rows.length,
        low: rows.filter(isLow).length,
        out: rows.filter(isOut).length,
    };

    const filters = [
        ['all', 'All'],
        ...(showCost ? [['low', `Under ${LOW_MARGIN_PCT}% margin`]] : []),
        ['out', 'Out of stock'],
    ];

    slot.innerHTML = `
        <section class="dash-inventory-panel" aria-label="Inventory by product">
            <div class="dash-panel-head">
                <div>
                    <h2>Inventory Details</h2>
                    <p>Click any product row or SKU to inspect its audit movement ledger.</p>
                </div>
            </div>

            <div class="dash-toolbar">
                <div class="dash-search">
                    <label class="dash-sr" for="dash-search">Search by SKU or product name</label>
                    <input id="dash-search" type="search" data-search placeholder="Search SKU or product..." autocomplete="off">
                </div>

                <div class="dash-seg" role="group" aria-label="Filter products">
                    ${filters.map(([key, label]) => `
                        <button type="button" data-filter="${key}" aria-pressed="${key === 'all'}">
                            ${esc(label)} <span class="dash-count">(${counts[key]})</span>
                        </button>
                    `).join('')}
                </div>
            </div>

            <p class="dash-status" role="status" aria-live="polite" data-status></p>

            <div class="dash-table-wrap">
                <table class="dash-table">
                    <thead>
                        <tr>
                            ${cols.map((column) => `
                                <th scope="col" data-key="${column.key}" ${column.type !== 'text' ? 'class="num"' : ''}>
                                    <button type="button" class="dash-sort" data-sort="${column.key}">
                                        ${esc(column.label)}
                                    </button>
                                </th>
                            `).join('')}
                        </tr>
                    </thead>
                    <tbody data-body></tbody>
                    <tfoot data-foot></tfoot>
                </table>
            </div>
        </section>`;

    const body = slot.querySelector('[data-body]');
    const foot = slot.querySelector('[data-foot]');
    const status = slot.querySelector('[data-status]');
    const search = slot.querySelector('[data-search]');

    function update() {
        const tokens = state.search.split(/\s+/).filter(Boolean);
        const shown = rows
            .filter((row) => {
                if (state.filter === 'low' && !isLow(row)) return false;
                if (state.filter === 'out' && !isOut(row)) return false;
                const haystack = `${row.sku} ${row.name}`.toLowerCase();
                return tokens.every((token) => haystack.includes(token));
            })
            .sort((a, b) => compare(a, b, state.sort));

        body.innerHTML = shown.length
            ? shown.map((row) => `
                <tr data-id="${row.id}" data-sku="${esc(row.sku)}" data-name="${esc(row.name)}">
                    ${cols.map((column) => cell(column, row)).join('')}
                </tr>`).join('')
            : `<tr><td colspan="${cols.length}">No products match. <button type="button" class="link" data-reset>Reset filters</button></td></tr>`;

        foot.innerHTML = shown.length
            ? `<tr>${cols.map((column) => footerCell(column, shown)).join('')}</tr>`
            : '';

        status.textContent = `Showing ${shown.length} of ${plural(rows.length, 'product')}`;

        slot.querySelectorAll('th[data-key]').forEach((th) => {
            th.setAttribute(
                'aria-sort',
                th.dataset.key === state.sort.key
                    ? (state.sort.dir === 'asc' ? 'ascending' : 'descending')
                    : 'none'
            );
        });

        slot.querySelectorAll('[data-filter]').forEach((button) => {
            button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter));
        });
    }

    const applySearch = debounce((val) => {
        state.search = val.trim().toLowerCase();
        update();
    }, SEARCH_DEBOUNCE_MS);

    search.addEventListener('input', () => applySearch(search.value));

    // Sync global topbar search with dashboard table search
    const globalSearch = document.getElementById('global-quick-search');
    if (globalSearch) {
        globalSearch.oninput = () => {
            search.value = globalSearch.value;
            applySearch(globalSearch.value);
        };
    }

    slot.addEventListener('click', (e) => {
        const sortButton = e.target.closest('[data-sort]');
        if (sortButton) {
            const key = sortButton.dataset.sort;
            const column = COLUMNS.find((item) => item.key === key);
            state.sort = state.sort.key === key
                ? { key, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' }
                : { key, dir: column.type === 'text' ? 'asc' : 'desc' };
            return update();
        }

        const filterButton = e.target.closest('[data-filter]');
        if (filterButton) {
            state.filter = filterButton.dataset.filter;
            return update();
        }

        if (e.target.closest('[data-reset]')) {
            search.value = '';
            if (globalSearch) globalSearch.value = '';
            state.search = '';
            state.filter = 'all';
            return update();
        }

        const row = e.target.closest('tr[data-id]');
        if (row) {
            ledger.open(Number(row.dataset.id), row.dataset.sku, row.dataset.name);
        }
    });

    update();
}

// ==========================================
// 12. Dashboard Page Entry Point
// ==========================================
async function dashboardPage(view) {
    ledger.close();

    const root = document.createElement('section');
    root.className = 'dash';
    root.setAttribute('aria-labelledby', 'dash-title');

    root.innerHTML = `
        <header class="dash-head">
            <div>
                <h1 id="dash-title">Sales & Inventory Dashboard</h1>
                <p class="dash-sub">Track your Kenyan Shilling revenue, stock valuation, and order activity in real time.</p>
            </div>
            <div class="dash-head-actions">
                <a href="#/sales" class="primary button">+ New Sale Order</a>
            </div>
        </header>

        <div class="dash-main-overview" data-overview-slot>
            <div class="dash-skeleton" aria-busy="true" role="status">
                <span class="dash-sr">Loading business overview…</span>
                <i></i><i></i><i></i><i></i>
            </div>
        </div>

        <div data-inventory-slot>
            <div class="dash-skeleton" aria-busy="true" role="status">
                <span class="dash-sr">Loading inventory…</span>
                <i></i><i></i><i></i>
            </div>
        </div>`;

    view.replaceChildren(root);

    const overviewSlot = root.querySelector('[data-overview-slot]');
    const inventorySlot = root.querySelector('[data-inventory-slot]');

    async function load() {
        if (!root.isConnected) return;

        const [overviewResult, inventoryResult] = await Promise.allSettled([
            window.api.get('/dashboard/overview'),
            window.api.get('/stock'),
        ]);

        if (!root.isConnected) return;

        const rawStock = inventoryResult.status === 'fulfilled'
            ? (inventoryResult.value?.data ?? [])
            : [];
        const enrichedStock = rawStock.map(enrich);

        if (overviewResult.status === 'fulfilled') {
            renderOverview(overviewSlot, overviewResult.value?.data ?? {}, enrichedStock);
        } else {
            const message = overviewResult.reason?.message ?? 'Unknown error';
            overviewSlot.innerHTML = `
                <div class="card" role="alert">
                    <p class="error">Could not load business overview: ${esc(message)}</p>
                    <button type="button" data-retry>Try again</button>
                </div>`;
            overviewSlot.querySelector('[data-retry]').addEventListener('click', load);
        }

        if (inventoryResult.status === 'fulfilled') {
            mount(inventorySlot, enrichedStock, rawStock);
        } else {
            const message = inventoryResult.reason?.message ?? 'Unknown error';
            inventorySlot.innerHTML = `
                <div class="card" role="alert">
                    <p class="error">Could not load inventory: ${esc(message)}</p>
                    <button type="button" data-retry>Try again</button>
                </div>`;
            inventorySlot.querySelector('[data-retry]').addEventListener('click', load);
        }
    }

    return load();
}

// ==========================================
// 13. Global Bindings
// ==========================================
window.addEventListener('hashchange', () => ledger.close());
window.addEventListener('popstate', () => ledger.close());

window.openLedger = (productId, sku, name) => {
    ledger.open(Number(productId), String(sku ?? ''), String(name ?? ''));
};

window.registerDashboardPage = () =>
    window.router.registerRoute('/dashboard', dashboardPage);