// public/js/pages/products.js

let currentProducts = [];
let availableCategories = [];
let productSearchQuery = '';
let productUnitFilter = 'ALL';

async function productsPage(view) {
    view.innerHTML = '<p class="loading">Loading products…</p>';

    try {
        // Fetch products (and categories if endpoint is active)
        const [productsRes, categoriesRes] = await Promise.allSettled([
            window.api.get('/products'),
            window.api.get('/categories')
        ]);

        if (productsRes.status === 'rejected') {
            throw productsRes.reason;
        }

        currentProducts = productsRes.value.data || [];
        availableCategories = categoriesRes.status === 'fulfilled'
            ? (categoriesRes.value.data || [])
            : [];

        renderProductsContent(view);
    } catch (err) {
        view.innerHTML = `<p class="error">Failed to load products: ${window.ui.escapeHtml(err.message)}</p>`;
    }
}

function renderProductsContent(view) {
    // 1. Compute real catalog metrics
    const totalSkus = currentProducts.length;
    const avgPrice = totalSkus > 0
        ? currentProducts.reduce((sum, p) => sum + (Number(p.sale_price) || 0), 0) / totalSkus
        : 0;

    // Collect distinct units present in the catalog
    const distinctUnits = [...new Set(
        currentProducts
            .map(p => String(p.unit || '').trim())
            .filter(Boolean)
    )].sort();

    // Map category IDs to names if categories exist
    const categoryMap = new Map(
        availableCategories.map(c => [String(c.id), c.name])
    );

    // 2. Apply live search and unit filters
    const filteredProducts = currentProducts.filter(p => {
        const matchesSearch = !productSearchQuery ||
            String(p.sku || '').toLowerCase().includes(productSearchQuery) ||
            String(p.name || '').toLowerCase().includes(productSearchQuery);

        const matchesUnit = productUnitFilter === 'ALL' ||
            String(p.unit || '').trim() === productUnitFilter;

        return matchesSearch && matchesUnit;
    });

    // 3. Build table rows
    const rowsHtml = filteredProducts.map(p => {
        const rawSku = String(p.sku || '');
        const safeSku = window.ui.escapeHtml(rawSku);
        const safeName = window.ui.escapeHtml(p.name || '');
        const safeUnit = window.ui.escapeHtml(p.unit || 'pcs');
        const salePrice = Number(p.sale_price) || 0;
        const version = p.version !== undefined && p.version !== null ? Number(p.version) : 1;
        const categoryName = p.category_id && categoryMap.has(String(p.category_id))
            ? window.ui.escapeHtml(categoryMap.get(String(p.category_id)))
            : null;

        return `
            <tr>
                <td>
                    <strong>${safeSku}</strong>
                    ${categoryName ? `<div style="font-size: 11px; color: var(--text-muted);">${categoryName}</div>` : ''}
                </td>
                <td>${safeName}</td>
                <td><span class="badge">${safeUnit}</span></td>
                <td class="num">$${salePrice.toFixed(2)}</td>
                <td class="num" style="color: var(--text-muted);">v${version}</td>
            </tr>
        `;
    }).join('');

    const tableHtml = currentProducts.length === 0
        ? `
            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>SKU</th>
                            <th>Name</th>
                            <th>Unit</th>
                            <th class="num">Sale Price</th>
                            <th class="num">Version</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td colspan="5" style="text-align: center; padding: 24px; color: var(--text-muted);">
                                No products yet. Use the form above to add your first SKU.
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
        `
        : `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 12px; flex-wrap: wrap;">
                <h2 style="margin: 0;">Product Catalog (${filteredProducts.length}${filteredProducts.length !== totalSkus ? ` of ${totalSkus}` : ''})</h2>
                <div style="display: flex; gap: 8px; align-items: center;">
                    ${distinctUnits.length > 1 ? `
                        <select id="product-unit-filter" style="padding: 6px 10px; border: 1px solid var(--border); border-radius: 4px; background: var(--surface, #fff);">
                            <option value="ALL" ${productUnitFilter === 'ALL' ? 'selected' : ''}>All Units</option>
                            ${distinctUnits.map(u => `
                                <option value="${window.ui.escapeHtml(u)}" ${productUnitFilter === u ? 'selected' : ''}>${window.ui.escapeHtml(u)}</option>
                            `).join('')}
                        </select>
                    ` : ''}
                    <input
                        id="product-search-input"
                        type="text"
                        value="${window.ui.escapeHtml(productSearchQuery)}"
                        placeholder="Search SKU or product name..."
                        style="padding: 6px 12px; border: 1px solid var(--border); border-radius: 4px;"
                    >
                </div>
            </div>

            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>SKU</th>
                            <th>Name</th>
                            <th>Unit</th>
                            <th class="num">Sale Price</th>
                            <th class="num">Version</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filteredProducts.length === 0
                            ? '<tr><td colspan="5" style="text-align: center; padding: 24px; color: var(--text-muted);">No products match your search criteria.</td></tr>'
                            : rowsHtml}
                    </tbody>
                </table>
            </div>
        `;

    view.innerHTML = `
        <div class="page-header" style="margin-bottom: 16px;">
            <h1>Products</h1>
        </div>

        <div class="stats-grid" style="grid-template-columns: repeat(2, 1fr); margin-bottom: 16px;">
            <div class="stat-card">
                <div class="stat-label">Total Catalog SKUs</div>
                <div class="stat-value">${totalSkus}</div>
            </div>
            <div class="stat-card">
                <div class="stat-label">Average Sale Price</div>
                <div class="stat-value">SH.${avgPrice.toFixed(2)}</div>
            </div>
        </div>

        <div class="form-card" style="margin-bottom: 20px;">
            <h2 style="margin-bottom: 12px;">Add a product</h2>
            <form id="product-form" class="form-row">
                <label>SKU <input type="text" name="sku" required></label>
                <label>Name <input type="text" name="name" required></label>
                ${availableCategories.length > 0 ? `
                    <label>Category
                        <select name="category_id">
                            <option value="">— None —</option>
                            ${availableCategories.map(c => `
                                <option value="${window.ui.escapeHtml(String(c.id))}">${window.ui.escapeHtml(c.name)}</option>
                            `).join('')}
                        </select>
                    </label>
                ` : ''}
                <label>Unit <input type="text" name="unit" value="pcs" required></label>
                <label>Sale Price <input type="number" name="sale_price" step="0.01" min="0" value="0.00" required></label>
                <button type="submit" class="primary">Add Product</button>
            </form>
            <p id="product-error" class="error" style="margin-top: 8px;"></p>
        </div>

        ${tableHtml}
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

            // Clean optional empty category_id so backend doesn't receive ""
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

    // 5. Bind live search & unit filter
    const searchInput = document.getElementById('product-search-input');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            productSearchQuery = e.target.value.trim().toLowerCase();
            const cursorPos = e.target.selectionStart;
            renderProductsContent(view);
            const updated = document.getElementById('product-search-input');
            if (updated) {
                updated.focus();
                updated.setSelectionRange(cursorPos, cursorPos);
            }
        });
    }

    const unitSelect = document.getElementById('product-unit-filter');
    if (unitSelect) {
        unitSelect.addEventListener('change', (e) => {
            productUnitFilter = e.target.value;
            renderProductsContent(view);
        });
    }
}

window.registerProductsPage = () => window.router.registerRoute('/products', productsPage);