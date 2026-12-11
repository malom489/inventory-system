// public/js/pages/categories.js

let currentCategories = [];
let categoryProducts = [];
let categorySearchQuery = '';

async function categoriesPage(view) {
    view.innerHTML = '<p class="loading">Loading categories…</p>';

    try {
        const [categoriesRes, productsRes] = await Promise.allSettled([
            window.api.get('/categories'),
            window.api.get('/products')
        ]);

        if (categoriesRes.status === 'rejected') {
            throw categoriesRes.reason;
        }

        currentCategories = categoriesRes.value.data || [];
        categoryProducts = productsRes.status === 'fulfilled'
            ? (productsRes.value.data || [])
            : [];

        renderCategoriesContent(view);
    } catch (err) {
        view.innerHTML = `<p class="error">Failed to load categories: ${window.ui.escapeHtml(err.message)}</p>`;
    }
}

function renderCategoriesContent(view) {
    // 1. Group products by category_id to calculate real counts & average prices
    const statsByCategoryId = new Map();
    let categorizedSkuCount = 0;

    categoryProducts.forEach(p => {
        if (p.category_id !== undefined && p.category_id !== null && String(p.category_id) !== '') {
            const key = String(p.category_id);
            categorizedSkuCount += 1;

            if (!statsByCategoryId.has(key)) {
                statsByCategoryId.set(key, { count: 0, totalPrice: 0 });
            }
            const entry = statsByCategoryId.get(key);
            entry.count += 1;
            entry.totalPrice += Number(p.sale_price) || 0;
        }
    });

    const uncategorizedSkuCount = Math.max(0, categoryProducts.length - categorizedSkuCount);

    // 2. Filter categories by live search
    const filteredCategories = currentCategories.filter(c => {
        if (!categorySearchQuery) return true;
        return String(c.name || '').toLowerCase().includes(categorySearchQuery);
    });

    // 3. Build table rows
    const rowsHtml = filteredCategories.map(c => {
        const safeName = window.ui.escapeHtml(c.name || '');
        const key = c.id !== undefined && c.id !== null ? String(c.id) : '';
        const stats = statsByCategoryId.get(key) || { count: 0, totalPrice: 0 };
        const avgSalePrice = stats.count > 0 ? stats.totalPrice / stats.count : 0;

        return `
            <tr>
                <td><strong>${safeName}</strong></td>
                <td class="num">${stats.count}</td>
                <td class="num">${stats.count > 0 ? `$${avgSalePrice.toFixed(2)}` : '—'}</td>
            </tr>
        `;
    }).join('');

    const tableHtml = currentCategories.length === 0
        ? `
            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>Category Name</th>
                            <th class="num">Assigned SKUs</th>
                            <th class="num">Avg Sale Price</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td colspan="3" style="text-align: center; padding: 24px; color: var(--text-muted);">
                                No categories yet. Create your first category above.
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
        `
        : `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 12px; flex-wrap: wrap;">
                <h2 style="margin: 0;">Category Directory (${filteredCategories.length}${filteredCategories.length !== currentCategories.length ? ` of ${currentCategories.length}` : ''})</h2>
                <input
                    id="category-search-input"
                    type="text"
                    value="${window.ui.escapeHtml(categorySearchQuery)}"
                    placeholder="Filter categories..."
                    style="padding: 6px 12px; border: 1px solid var(--border); border-radius: 4px;"
                >
            </div>

            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>Category Name</th>
                            <th class="num">Assigned SKUs</th>
                            <th class="num">Avg Sale Price</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filteredCategories.length === 0
                            ? '<tr><td colspan="3" style="text-align: center; padding: 24px; color: var(--text-muted);">No categories match your search.</td></tr>'
                            : rowsHtml}
                    </tbody>
                </table>
            </div>
        `;

    view.innerHTML = `
        <div class="page-header" style="margin-bottom: 16px;">
            <h1>Categories</h1>
        </div>

        <div class="stats-grid" style="grid-template-columns: repeat(3, 1fr); margin-bottom: 16px;">
            <div class="stat-card">
                <div class="stat-label">Total Categories</div>
                <div class="stat-value">${currentCategories.length}</div>
            </div>
            <div class="stat-card">
                <div class="stat-label">Categorized SKUs</div>
                <div class="stat-value">${categorizedSkuCount}</div>
            </div>
            <div class="stat-card">
                <div class="stat-label">Uncategorized SKUs</div>
                <div class="stat-value">${uncategorizedSkuCount}</div>
            </div>
        </div>

        <div class="form-card" style="margin-bottom: 20px;">
            <h2 style="margin-bottom: 12px;">Add a category</h2>
            <form id="category-form" class="form-row">
                <label>Category Name <input type="text" name="name" required></label>
                <button type="submit" class="primary">Add Category</button>
            </form>
            <p id="category-error" class="error" style="margin-top: 8px;"></p>
        </div>

        ${tableHtml}
    `;

    // 4. Bind form submission
    const form = document.getElementById('category-form');
    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = e.target.querySelector('button[type="submit"]');
            const errorSlot = document.getElementById('category-error');

            btn.disabled = true;
            errorSlot.textContent = '';

            const formData = new FormData(e.target);
            const payload = Object.fromEntries(formData);

            try {
                await window.api.post('/categories', payload);
                window.ui.toast('Category added');
                await categoriesPage(view);
            } catch (err) {
                errorSlot.textContent = err.message;
                btn.disabled = false;
            }
        });
    }

    // 5. Bind live search without losing cursor focus
    const searchInput = document.getElementById('category-search-input');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            categorySearchQuery = e.target.value.trim().toLowerCase();
            const cursorPos = e.target.selectionStart;
            renderCategoriesContent(view);
            const updated = document.getElementById('category-search-input');
            if (updated) {
                updated.focus();
                updated.setSelectionRange(cursorPos, cursorPos);
            }
        });
    }
}

window.registerCategoriesPage = () => window.router.registerRoute('/categories', categoriesPage);