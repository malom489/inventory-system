// public/js/pages/stock.js

async function stockPage(view) {
    view.innerHTML = '<p class="loading">Loading inventory data…</p>';

    try {
        // Fetch products so we can populate the dropdown
        const { data: products } = await window.api.get('/products');
        
        // Fetch current stock levels
        const { data: stockLevels } = await window.api.get('/stock');

        const productOptions = products.map(p => 
            `<option value="${p.id}">${window.ui.escapeHtml(p.sku)} - ${window.ui.escapeHtml(p.name)}</option>`
        ).join('');

        const stockRows = stockLevels.map(sl => `
            <tr>
                <td>${window.ui.escapeHtml(sl.sku)}</td>
                <td>${window.ui.escapeHtml(sl.name)}</td>
                <td class="num">${Number(sl.qty_on_hand).toFixed(4)}</td>
                <td class="num">${Number(sl.qty_reserved).toFixed(4)}</td>
                <td class="num">${(Number(sl.qty_on_hand) - Number(sl.qty_reserved)).toFixed(4)}</td>
                <td class="num">$${Number(sl.avg_cost).toFixed(2)}</td>
            </tr>
        `).join('');

        // Check the user's role
        const role = window.authState?.role || 'viewer';
        const canReceive = role === 'admin';

        view.innerHTML = `
            <div class="page-header">
                <h1>Receiving & Inventory</h1>
            </div>

            ${canReceive ? `
            <div class="form-card">
                <h2>Receive Stock</h2>
                <form id="stock-form" class="form-row">
                    <label>Product
                        <select name="product_id" required>
                            <option value="">-- Select a product --</option>
                            ${productOptions}
                        </select>
                    </label>
                    <label>Warehouse ID
                        <input type="number" name="warehouse_id" value="11" required min="1">
                        <small style="text-transform: none; font-weight: normal; color: var(--text-muted); display: block; margin-top: 4px;">(Use 11 for local testing)</small>
                    </label>
                    <label>Quantity
                        <input type="text" name="qty" value="10.0000" required pattern="\\d+(\\.\\d{1,4})?">
                    </label>
                    <button type="submit" class="primary">Receive Stock</button>
                </form>
                <p id="stock-error" class="error" style="margin-top: 8px;"></p>
            </div>
            ` : `
            <div class="card" style="margin-bottom: 24px;">
                <p style="color: var(--text-muted);">Only Administrators can receive stock. You are logged in as a <strong>${role}</strong>.</p>
            </div>
            `}

            <h2 style="margin-top: 32px;">Current Stock Levels</h2>
            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>SKU</th>
                            <th>Product Name</th>
                            <th class="num">On Hand</th>
                            <th class="num">Reserved</th>
                            <th class="num">Available</th>
                            <th class="num">Avg Cost</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${stockLevels.length === 0 
                            ? '<tr><td colspan="6" style="text-align: center; padding: 24px; color: var(--text-muted);">No stock received yet.</td></tr>' 
                            : stockRows}
                    </tbody>
                </table>
            </div>
        `;

        // Only attach the submit listener if the form actually exists
        if (canReceive) {
            document.getElementById('stock-form').addEventListener('submit', async (e) => {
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
                    qty: formData.get('qty')
                };

                try {
                    await window.api.post('/stock/receive', payload);
                    window.ui.toast('Stock received successfully');
                    await stockPage(view); // Refresh the page
                } catch (err) {
                    errorSlot.textContent = err.message;
                    btn.disabled = false;
                    btn.textContent = 'Receive Stock';
                }
            });
        }

    } catch (err) {
        view.innerHTML = `<p class="error">Failed to load stock page: ${window.ui.escapeHtml(err.message)}</p>`;
    }
}

window.registerStockPage = () => window.router.registerRoute('/stock', stockPage);