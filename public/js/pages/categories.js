// public/js/pages/categories.js

let currentCategories = [];
let categoryProducts = [];
let categorySearchQuery = '';

const fmtCategoryMoney = new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const fmtCategoryInt = new Intl.NumberFormat('en-KE', {
    maximumFractionDigits: 0,
});

async function categoriesPage(view) {
    view.innerHTML = `
        <section class="cat-page">
            <div class="dash-skeleton" aria-busy="true" role="status">
                <span class="dash-sr">Loading categories…</span>
                <i></i><i></i><i></i>
            </div>
        </section>`;

    try {
        const [categoriesRes, productsRes] = await Promise.allSettled([
            window.api.get('/categories'),
            window.api.get('/products'),
        ]);

        if (categoriesRes.status === 'rejected') {
            throw categoriesRes.reason;
        }

        currentCategories = categoriesRes.value?.data || [];
        categoryProducts = productsRes.status === 'fulfilled'
            ? (productsRes.value?.data || [])
            : [];

        renderCategoriesContent(view);
    } catch (err) {
        view.innerHTML = `
            <div class="card" role="alert">
                <p class="error">Failed to load categories: ${window.ui.escapeHtml(err.message)}</p>
            </div>`;
    }
}

function renderCategoriesContent(view) {
    const esc = (v) => window.ui.escapeHtml(String(v ?? ''));

    // 1. Group products by category_id to calculate counts & average prices
    const statsByCategoryId = new Map();
    let categorizedSkuCount = 0;

    categoryProducts.forEach((p) => {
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

    const totalProductsCount = categoryProducts.length;
    const uncategorizedSkuCount = Math.max(0, totalProductsCount - categorizedSkuCount);
    const coveragePct = totalProductsCount > 0
        ? Math.round((categorizedSkuCount / totalProductsCount) * 100)
        : 0;

    // 2. Filter categories by live search
    const filteredCategories = currentCategories.filter((c) => {
        if (!categorySearchQuery) return true;
        return String(c.name || '').toLowerCase().includes(categorySearchQuery);
    });

    // 3. Build table rows
    const rowsHtml = filteredCategories.map((c) => {
        const rawName = String(c.name || '');
        const safeName = esc(rawName);
        const key = c.id !== undefined && c.id !== null ? String(c.id) : '';
        const stats = statsByCategoryId.get(key) || { count: 0, totalPrice: 0 };
        const avgSalePrice = stats.count > 0 ? stats.totalPrice / stats.count : 0;

        return `
            <tr>
                <td>
                    <strong>${safeName}</strong>
                </td>
                <td class="num">
                    <span class="badge">${fmtCategoryInt.format(stats.count)} ${stats.count === 1 ? 'item' : 'items'}</span>
                </td>
                <td class="num">
                    <strong>${stats.count > 0 ? esc(fmtCategoryMoney.format(avgSalePrice)) : '<span class="dash-muted">&mdash;</span>'}</strong>
                </td>
                <td class="num">
                    <button type="button"
                            class="prod-action-btn"
                            data-view-category-name="${safeName}">
                        View SKUs
                    </button>
                </td>
            </tr>`;
    }).join('');

    const directorySectionHtml = currentCategories.length === 0
        ? `
            <section class="dash-inventory-panel">
                <div class="dash-panel-head">
                    <div>
                        <h2>Category Directory</h2>
                        <p>No categories yet. Create your first category above to organize your catalog.</p>
                    </div>
                </div>
            </section>`
        : `
            <section class="dash-inventory-panel" aria-label="Category directory">
                <div class="dash-panel-head">
                    <div>
                        <h2>Category Directory</h2>
                        <p>
                            Showing ${filteredCategories.length} of ${currentCategories.length}
                            ${currentCategories.length === 1 ? 'category' : 'categories'}
                        </p>
                    </div>

                    <div class="cat-dir-search">
                        <label class="dash-sr" for="category-search-input">Search categories</label>
                        <input
                            id="category-search-input"
                            type="search"
                            value="${esc(categorySearchQuery)}"
                            placeholder="Search categories..."
                            autocomplete="off"
                        >
                    </div>
                </div>

                <div class="dash-table-wrap">
                    <table class="dash-table cat-table">
                        <thead>
                            <tr>
                                <th>Category Name</th>
                                <th class="num">Assigned SKUs</th>
                                <th class="num">Avg Sale Price (KES)</th>
                                <th class="num">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${filteredCategories.length === 0
                                ? `<tr>
                                    <td colspan="4" style="text-align: center; padding: 28px; color: var(--text-muted);">
                                        No categories match your search.
                                        <button type="button" class="link" id="category-reset-search">Reset search</button>
                                    </td>
                                   </tr>`
                                : rowsHtml}
                        </tbody>
                    </table>
                </div>
            </section>`;

    view.innerHTML = `
        <section class="dash cat-page" aria-labelledby="categories-page-title">
            <header class="dash-head">
                <div>
                    <h1 id="categories-page-title">Categories</h1>
                    <p class="dash-sub">Organize your product catalog, track SKU distribution, and monitor average pricing in Kenyan Shillings (KES).</p>
                </div>
            </header>

            <!-- 3-Card KPI Row -->
            <section class="prod-kpis" aria-label="Category summary">
                <article class="dash-overview-kpi dash-overview-kpi--hero">
                    <div class="dash-overview-kpi__top">
                        <span>Total Categories</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">▤</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${fmtCategoryInt.format(currentCategories.length)}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        Active product categories
                    </span>
                </article>

                <article class="dash-overview-kpi" data-color="blue">
                    <div class="dash-overview-kpi__top">
                        <span>Categorized SKUs</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">✓</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${fmtCategoryInt.format(categorizedSkuCount)}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        <span class="dash-trend-up">${coveragePct}% coverage</span> assigned to a category
                    </span>
                </article>

                <article class="dash-overview-kpi" data-color="orange">
                    <div class="dash-overview-kpi__top">
                        <span>Uncategorized SKUs</span>
                        <span class="dash-overview-kpi__icon" aria-hidden="true">!</span>
                    </div>
                    <div class="dash-overview-kpi__mid">
                        <strong class="dash-overview-kpi__value">${fmtCategoryInt.format(uncategorizedSkuCount)}</strong>
                    </div>
                    <span class="dash-overview-kpi__note">
                        ${uncategorizedSkuCount > 0
                            ? `<span class="dash-trend-warn">Needs attention</span> missing a category`
                            : 'All catalog items categorized'}
                    </span>
                </article>
            </section>

            <!-- Add a Category Card -->
            <section class="dash-panel" aria-labelledby="add-category-heading">
                <div class="dash-panel-head">
                    <div>
                        <h2 id="add-category-heading">Add a Category</h2>
                        <p>Create a new category to group and organize catalog SKUs.</p>
                    </div>
                </div>

                <form id="category-form" class="cat-form-grid">
                    <label>
                        <span>Category Name</span>
                        <input type="text" name="name" placeholder="e.g., Beverages & Refreshments" required>
                    </label>
                    <div class="prod-form-submit">
                        <button type="submit" class="primary">Add Category</button>
                    </div>
                </form>
                <p id="category-error" class="error" role="alert" style="margin-top: 10px;"></p>
            </section>

            ${directorySectionHtml}
        </section>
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

    // 5. Bind live search (local + global topbar search sync)
    const searchInput = document.getElementById('category-search-input');
    const globalSearch = document.getElementById('global-quick-search');

    const handleSearchInput = (rawVal, restoreFocus = true) => {
        categorySearchQuery = rawVal.trim().toLowerCase();
        const cursorPos = searchInput ? searchInput.selectionStart : null;
        renderCategoriesContent(view);
        if (restoreFocus) {
            const updated = document.getElementById('category-search-input');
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

    const resetBtn = document.getElementById('category-reset-search');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            categorySearchQuery = '';
            if (globalSearch) globalSearch.value = '';
            renderCategoriesContent(view);
        });
    }

    // 6. Jump to Products page filtered by category when clicking "View SKUs"
    view.querySelectorAll('[data-view-category-name]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const catName = btn.dataset.viewCategoryName || '';
            if (typeof productSearchQuery !== 'undefined') {
                productSearchQuery = catName.toLowerCase();
            }
            if (globalSearch) {
                globalSearch.value = catName;
            }
            window.location.hash = '#/products';
        });
    });
}

window.registerCategoriesPage = () => window.router.registerRoute('/categories', categoriesPage);