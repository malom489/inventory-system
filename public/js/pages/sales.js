// public/js/pages/sales.js

async function salesPage(view) {
    view.innerHTML = '<p class="loading">Loading sales data…</p>';

    try {
        const { data: products } = await window.api.get('/products');
        
        // Get saved orders from sessionStorage (or an empty array)
        const savedOrders = JSON.parse(sessionStorage.getItem('recent_orders') || '[]');

        // Check the user's role
        const role = window.authState?.role || 'viewer';
        const canSell = role === 'manager' || role === 'admin';

        const productOptions = products.map(p => 
            `<option value="${p.id}" data-sku="${p.sku}" data-name="${p.name}" data-price="${p.sale_price}">${window.ui.escapeHtml(p.sku)} - ${window.ui.escapeHtml(p.name)}</option>`
        ).join('');

        const orderRows = savedOrders.map((o, index) => {
            let badgeClass = 'badge-draft';
            let actionBtn = '';

            // Only show action buttons if the user has permission to sell
            if (canSell) {
                if (o.status === 'draft') {
                    actionBtn = `<button class="primary" onclick="confirmOrder('${o.public_id}', ${index})">Confirm</button>`;
                } else if (o.status === 'confirmed') {
                    actionBtn = `<button class="primary" style="background: var(--good);" onclick="fulfillOrder('${o.public_id}', ${index})">Fulfill</button>`;
                } else {
                    actionBtn = '<span style="color: var(--text-muted); font-size: 12px;">Completed</span>';
                }
            } else {
                actionBtn = '<span style="color: var(--text-muted); font-size: 12px;">View only</span>';
            }

            if (o.status === 'confirmed') badgeClass = 'badge-confirmed';
            if (o.status === 'fulfilled') badgeClass = 'badge-fulfilled';

            return `
                <tr>
                    <td><strong>${window.ui.escapeHtml(o.doc_no)}</strong></td>
                    <td>$${Number(o.total).toFixed(2)}</td>
                    <td><span class="badge ${badgeClass}">${o.status}</span></td>
                    <td>${actionBtn}</td>
                </tr>
            `;
        }).join('');

        view.innerHTML = `
            <div class="page-header">
                <h1>Sales Orders</h1>
            </div>

            ${canSell ? `
            <div class="form-card">
                <h2>Create New Order</h2>
                <form id="sales-form" class="form-row">
                    <label>Customer ID
                        <input type="number" name="customer_id" value="1" required min="1">
                    </label>
                    <label>Warehouse ID
                        <input type="number" name="warehouse_id" value="11" required min="1">
                    </label>
                    <label>Product
                        <select name="product_id" id="sales-product" required>
                            <option value="">-- Select a product --</option>
                            ${productOptions}
                        </select>
                    </label>
                    <label>Quantity
                        <input type="text" name="qty" value="1.0000" required pattern="\\d+(\\.\\d{1,4})?">
                    </label>
                    <input type="hidden" name="sku">
                    <input type="hidden" name="name">
                    <input type="hidden" name="unit_price">
                    <button type="submit" class="primary">Create Draft Order</button>
                </form>
                <p id="sales-error" class="error" style="margin-top: 8px;"></p>
            </div>
            ` : `
            <div class="card" style="margin-bottom: 24px;">
                <p style="color: var(--text-muted);">Only Managers and Administrators can create or process sales orders. You are logged in as a <strong>${role}</strong>.</p>
            </div>
            `}

            <h2 style="margin-top: 32px;">Recent Orders (This Session)</h2>
            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>Order No</th>
                            <th class="num">Total</th>
                            <th>Status</th>
                            <th>Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${savedOrders.length === 0 
                            ? '<tr><td colspan="4" style="text-align: center; padding: 24px; color: var(--text-muted);">No orders created in this session.</td></tr>' 
                            : orderRows}
                    </tbody>
                </table>
            </div>
        `;

        // Only attach event listeners if the user can sell
        if (canSell) {
            // Auto-fill hidden fields when a product is selected
            const productSelect = document.getElementById('sales-product');
            productSelect.addEventListener('change', (e) => {
                const option = e.target.selectedOptions[0];
                if (option.value) {
                    document.querySelector('input[name="sku"]').value = option.dataset.sku;
                    document.querySelector('input[name="name"]').value = option.dataset.name;
                    document.querySelector('input[name="unit_price"]').value = option.dataset.price;
                }
            });

            // Handle order creation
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
                        tax_rate: '16.00' // Hardcoded for simplicity
                    }]
                };

                try {
                    const response = await window.api.post('/sales-orders', payload);
                    
                    // Save to sessionStorage
                    const newOrder = {
                        public_id: response.data.public_id,
                        doc_no: response.data.doc_no,
                        total: response.data.total,
                        status: 'draft'
                    };
                    
                    const currentOrders = JSON.parse(sessionStorage.getItem('recent_orders') || '[]');
                    currentOrders.unshift(newOrder);
                    sessionStorage.setItem('recent_orders', JSON.stringify(currentOrders));

                    window.ui.toast('Order created successfully');
                    await salesPage(view); // Refresh the page
                } catch (err) {
                    errorSlot.textContent = err.message;
                    btn.disabled = false;
                    btn.textContent = 'Create Draft Order';
                }
            });
        }

    } catch (err) {
        view.innerHTML = `<p class="error">Failed to load sales page: ${window.ui.escapeHtml(err.message)}</p>`;
    }
}

// Global functions for the action buttons
window.confirmOrder = async function(publicId, index) {
    try {
        await window.api.post(`/sales-orders/${publicId}/confirm`);
        updateOrderStatus(index, 'confirmed');
        window.ui.toast('Order confirmed');
    } catch (err) {
        window.ui.toast(err.message, true);
    }
};

window.fulfillOrder = async function(publicId, index) {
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
    currentOrders[index].status = newStatus;
    sessionStorage.setItem('recent_orders', JSON.stringify(currentOrders));
    
    // Refresh the view
    const view = document.getElementById('view');
    salesPage(view);
}

window.registerSalesPage = () => window.router.registerRoute('/sales', salesPage);