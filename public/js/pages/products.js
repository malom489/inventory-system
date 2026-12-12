// public/js/pages/products.js

let currentProducts = [];
let availableCategories = [];
let productSearchQuery = '';
let productUnitFilter = 'ALL';

const fmtProductMoney = new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const fmtProductInt = new Intl.NumberFormat('en-KE', {
    maximumFractionDigits: 0,
});

async function productsPage(view) {
    view.innerHTML = `
        <section class="prod-page">
            <div class="dash-skeleton" aria-busy="true" role="status">
                <span class="dash-sr">Loading products…</span>
                <i></i><i></i><i></i>
            </div>
        </section>`;

    try {
        const [productsRes, categoriesRes] = await Promise.allSettled([
            window.api.get('/products'),
            window.api.get('/categories'),
        ]);

        if (productsRes.status === 'rejected') {
            throw productsRes.reason;
        }

        currentProducts = productsRes.value?.data || [];
        availableCategories = categoriesRes.status === 'fulfilled'
            ? (categoriesRes.value?.data || [])
            : [];

        renderProductsContent(view);
    } catch (err) {
        view.innerHTML = `
            <div class="card" role="alert">
                <p class="error">Failed to load products: ${window.ui.escapeHtml(err.message)}</p>
            </div>`;
    }
}

function renderProductsContent(view) {
    const esc = (v) => window.ui.escapeHtml(String(v ?? ''));

    // 1. Compute live catalog metrics
    const totalSkus = currentProducts.length;
    const avgPrice = totalSkus > 0
        ? currentProducts.reduce((sum, p) => sum + (Number(p.sale_price) || 0), 0) / totalSkus
        : 0;

    // Collect distinct units present in the catalog
    const distinctUnits = [...new Set(
        currentProducts
            .map((p) => String(p.unit || '').trim())
            .filter(Boolean)
    )].sort();

    // Map category IDs to names
    const categoryMap = new Map(
        availableCategories.map((c) => [String(c.id), c.name])
    );

    // Count active categories represented or available
    const activeCategoriesCount = availableCategories.length > 0
        ? availableCategories.length
        : new Set(currentProducts.map((p) => p.category_id).filter(Boolean)).size;

    // 2. Apply live search and unit filters
    const filteredProducts = currentProducts.filter((p) => {
        const categoryName = p.category_id && categoryMap.has(String(p.category_id))
            ? String(categoryMap.get(String(p.category_id)))
            : '';

        const matchesSearch = !productSearchQuery
            || String(p.sku || '').toLowerCase().includes(productSearchQuery)
            || String(p.name || '').toLowerCase().includes(productSearchQuery)
            || categoryName.toLowerCase().includes(productSearchQuery);

        const matchesUnit = productUnitFilter === 'ALL'
            || String(p.unit || '').trim() === productUnitFilter;

        return matchesSearch && matchesUnit;
    });

    // 3. Build table rows
    const rowsHtml = filteredProducts.map((p) => {
        const productId = Number(p.id);
        const rawSku = String(p.sku || '');
        const rawName = String(p.name || '');
        const safeSku = esc(rawSku);
        const safeName = esc(rawName);
        const safeUnit = esc(p.unit || 'pcs');
        const salePrice = Number(p.sale_price) || 0;
        const version = p.version !== undefined && p.version !== null ? Number(p.version) : 1;
        const categoryName = p.category_id && categoryMap.has(String(p.category_id))
            ? esc(categoryMap.get(String(p.category_id)))
            : '<span class="dash-muted">Uncategorized</span>';

        return `
            <tr data-product-id="${productId}" data-sku="${safeSku}" data-name="${safeName}">
                <td>
                    <span class="dash-sku">${safeSku}</span>
                </td>
                <td>
                    <strong>${safeName}</strong>
                </td>
                <td>${categoryName}</td>
                <td><span class="badge">${safeUnit}</span></td>
                <td class="num"><strong>${esc(fmtProductMoney.format(salePrice))}</strong></td>
                <td class="num" style="color: var(--text-muted);">v${version}</td>
                <td class="num">
                    <button type="button"
                            class="prod-action-btn"
                            data-movements-id="${productId}"
                            data-movements-sku="${safeSku}"
                            data-movements-name="${safeName}">
                        Movements
                    </button>
                </td>
            </tr>`;
    }).join('');

    const unitPillsHtml = distinctUnits.length > 1
        ? `
            <div class="dash-seg" role="group" aria-label="Filter by unit">
                <button type="button" data-unit-pill="ALL" aria-pressed="${productUnitFilter === 'ALL'}">
                    All <span class="dash-count">(${totalSkus})</span>
                </button>
                ${distinctUnits.map((u) => {
                    const count = currentProducts.filter((p) => String(p.unit || '').trim() === u).length;
                    return `
                        <button type="button"
                                data-unit-pill="${esc(u)}"
                                aria-pressed="${productUnitFilter === u}">
                            ${esc(u)} <span class="dash-count">(${count})</span>
                        </button>`;
                }).join('')}
            </div>`
        : '';

    const catalogSectionHtml = currentProducts.length === 0
        ? `
            <section class="dash-inventory-panel">
                <div class="dash-panel-head">
                    <div>
                        <h2>Product Catalog</h2>
                        <p>No products yet. Use the form above to add your first SKU.</p>
                    </div>
                </div>
            </section>`
        : `
            <section class="dash-inventory-panel" aria-label="Product catalog">
                <div class="dash-panel-head">
                    <div>
                        <h2>Product Catalog</h2>
                        <p>
                            Showing ${filteredProducts.length} of ${totalSkus}
                            ${totalSkus === 1 ? 'product' : 'products'}
                        </p>
                    </div>
                </div>

                <div class="dash-toolbar">
                    <div class="dash-search">
                        <label class="dash-sr" for="product-search-input">Search products</label>
                        <input
                            id="product-search-input"
                            type="search"
                            value="${esc(productSearchQuery)}"
                            placeholder="Search SKU, product name, or category..."
                            autocomplete="off"
                        >
                    </div>
                    ${unitPillsHtml}
                </div>

                <div class="dash-table-wrap">
                    <table class="dash-table">
                        <thead>
                            <tr>
                                <th>SKU</th>
                                <th>Name</th>
                                <th>Category</th>
                                <th>Unit</th>
                                <th class="num">Sale Price</th>
                                <th class="num">Version</th>
                                <th class="num">Ledger</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${filteredProducts.length === 0
                                ? `<tr>
                                    <td colspan="7" style="text-align: center; padding: 28px; color: var(--text-muted);">
                                        No products match your search criteria.
                                        <button type="button" class="link" id="product-reset-filters">Reset filters</button>
                                    </td>
                                   </tr>`
                                : rowsHtml}
                        </tbody>
                    </table>
                </div>
            </section>`;

    view.innerHTML = `
        <section class="dash prod-page" aria-labelledby="products-page-title">
            <header class="dash-head">
                <div>
                    <h1 id="products-page-title">Products</h1>
                    <p class="dash-sub">Manage your SKU catalog, unit pricing, and categories in Kenyan Shillings (KES).</p>
                </div>
            </header>

            <!-- 3-Card KPI Row -->
            <section class="prod-kpis" aria-label="Catalog summary">
                <article class="dash-overview-kpi dash-overview-kpi--hero">
                    <div class="dash-overview-kpi__top">
                        <span>Total Catalog SKUs</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">▣</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${fmtProductInt.format(totalSkus)}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        Active catalog items
                    </span>
                </article>

                <article class="dash-overview-kpi" data-color="blue">
                    <div class="dash-overview-kpi__top">
                        <span>Average Sale Price</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">◇</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${esc(fmtProductMoney.format(avgPrice))}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        Across all priced SKUs
                    </span>
                </article>

                <article class="dash-overview-kpi" data-color="orange">
                    <div class="dash-overview-kpi__top">
                        <span>Active Categories</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">▤</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${fmtProductInt.format(activeCategoriesCount)}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        Organized product groups
                    </span>
                </article>
            </section>

            <!-- Add a Product Card -->
            <section class="dash-panel" aria-labelledby="add-product-heading">
                <div class="dash-panel-head">
                    <div>
                        <h2 id="add-product-heading">Add a Product</h2>
                        <p>Register a new SKU with its unit of measure and retail price in KES.</p>
                    </div>
                </div>

                <form id="product-form" class="prod-form-grid">
                    <label>
                        <span>SKU</span>
                        <input type="text" name="sku" placeholder="e.g., SKU-10024" required>
                    </label>
                    <label>
                        <span>Product Name</span>
                        <input type="text" name="name" placeholder="e.g., Premium Maize Flour 2kg" required>
                    </label>
                    ${availableCategories.length > 0 ? `
                        <label>
                            <span>Category</span>
                            <select name="category_id">
                                <option value="">— Uncategorized —</option>
                                ${availableCategories.map((c) => `
                                    <option value="${esc(String(c.id))}">${esc(c.name)}</option>
                                `).join('')}
                            </select>
                        </label>
                    ` : ''}
                    <label>
                        <span>Unit</span>
                        <input type="text" name="unit" value="pcs" placeholder="e.g., Pack, Bottle, kg" required>
                    </label>
                    <label>
                        <span>Sale Price (KES)</span>
                        <input type="number" name="sale_price" step="0.01" min="0" value="0.00" required>
                    </label>
                    <div class="prod-form-submit">
                        <button type="submit" class="primary">Add Product</button>
                    </div>
                </form>
                <p id="product-error" class="error" role="alert" style="margin-top: 10px;"></p>
            </section>

            ${catalogSectionHtml}
        </section>
    `;

    // 4. Bind form submission
    const form = document.getElementById('product-form');
    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = e.target.querySelector('button[type="submit"]');
            const errorSlot = document.getElementById('product-error');

            btn.disabled = true;
            errorSlot.textContent = '';

            const formData = new FormData(e.target);
            const payload = Object.fromEntries(formData);

            if (!payload.category_id) {
                delete payload.category_id;
            }

            try {
                await window.api.post('/products', payload);
                window.ui.toast('Product added successfully');
                await productsPage(view);
            } catch (err) {
                errorSlot.textContent = err.message;
                btn.disabled = false;
            }
        });
    }

    // 5. Bind live search (local + global topbar search sync)
    const searchInput = document.getElementById('product-search-input');
    const globalSearch = document.getElementById('global-quick-search');

    const handleSearchInput = (rawVal, restoreFocus = true) => {
        productSearchQuery = rawVal.trim().toLowerCase();
        const cursorPos = searchInput ? searchInput.selectionStart : null;
        renderProductsContent(view);
        if (restoreFocus) {
            const updated = document.getElementById('product-search-input');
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

    // 6. Bind unit filter pills, reset button, and Movements ledger trigger
    view.querySelectorAll('[data-unit-pill]').forEach((pill) => {
        pill.addEventListener('click', () => {
            productUnitFilter = pill.dataset.unitPill;
            renderProductsContent(view);
        });
    });

    const resetBtn = document.getElementById('product-reset-filters');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            productSearchQuery = '';
            productUnitFilter = 'ALL';
            if (globalSearch) globalSearch.value = '';
            renderProductsContent(view);
        });
    }

    view.querySelectorAll('[data-movements-id]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (typeof window.openLedger === 'function') {
                window.openLedger(
                    Number(btn.dataset.movementsId),
                    btn.dataset.movementsSku,
                    btn.dataset.movementsName
                );
            }
        });
    });
}

window.registerProductsPage = () => window.router.registerRoute('/products', productsPage);