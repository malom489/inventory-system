// public/js/pages/team.js

async function teamPage(view) {
    if (window.authState?.role !== 'admin') {
        view.innerHTML = `<div class="card"><p class="error">Access denied: Admins only.</p></div>`;
        return;
    }

    const esc = (v) => window.ui
        ? window.ui.escapeHtml(String(v ?? ''))
        : String(v ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');

    view.innerHTML = `
        <section class="dash team-page" aria-labelledby="team-page-title">
            <header class="dash-head">
                <div>
                    <h1 id="team-page-title">Team &amp; Branch Warehouses</h1>
                    <p class="dash-sub">Create store branches and assign staff login accounts to a role and warehouse.</p>
                </div>
            </header>

            <div style="display:grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; margin-bottom: 1.5rem;">
                <!-- Card 1: Create Branch / Warehouse -->
                <section class="dash-panel">
                    <div class="dash-panel-head">
                        <div>
                            <h2>1. Add Branch / Warehouse</h2>
                            <p>Create physical store or warehouse locations for this business.</p>
                        </div>
                    </div>

                    <form id="create-warehouse-form" class="stock-form-grid">
                        <label>
                            <span>Branch / Warehouse Name</span>
                            <input type="text" id="wh-name" name="name" placeholder="e.g., CBD Shop or Westlands Store" required />
                        </label>
                        <div class="prod-form-submit">
                            <button type="submit" class="primary">+ Create Warehouse</button>
                        </div>
                    </form>
                    <p id="wh-msg" class="form-feedback" style="margin-top: 10px;"></p>

                    <hr style="margin: 1rem 0; border-color: var(--border);" />
                    <h3 style="margin-bottom: 0.5rem;">Active Warehouses</h3>
                    <ul id="warehouse-list" style="padding-left: 1.2rem; margin: 0;">
                        <li>Loading warehouses...</li>
                    </ul>
                </section>

                <!-- Card 2: Create / Assign Staff Account -->
                <section class="dash-panel">
                    <div class="dash-panel-head">
                        <div>
                            <h2>2. Add or Reassign Staff Member</h2>
                            <p>Create a login account or update an existing user's branch &amp; role.</p>
                        </div>
                    </div>

                    <form id="assign-staff-form" class="stock-form-grid">
                        <label>
                            <span>Full Name</span>
                            <input type="text" id="staff-name" name="name" placeholder="Jane Doe" required />
                        </label>
                        <label>
                            <span>Login Email</span>
                            <input type="email" id="staff-email" name="email" placeholder="jane@shop.com" required />
                        </label>
                        <label>
                            <span>Password <small style="color: var(--text-muted);">(required for new user)</small></span>
                            <input type="password" id="staff-password" name="password" placeholder="Min 6 characters" />
                        </label>
                        <label>
                            <span>Role</span>
                            <select id="staff-role" name="role" required>
                                <option value="manager">Manager (Sales &amp; Stock View)</option>
                                <option value="admin">Admin (Full Access)</option>
                                <option value="viewer">Viewer (Read Only)</option>
                            </select>
                        </label>
                        <label>
                            <span>Assigned Warehouse / Branch</span>
                            <select id="staff-warehouse" name="warehouse_id" required>
                                <option value="">Loading warehouses...</option>
                            </select>
                        </label>
                        <div class="prod-form-submit">
                            <button type="submit" class="primary">Save Staff Assignment</button>
                        </div>
                    </form>
                    <p id="staff-msg" class="form-feedback" style="margin-top: 10px;"></p>
                </section>
            </div>

            <!-- Card 3: Current Staff Roster -->
            <section class="dash-inventory-panel">
                <div class="dash-panel-head">
                    <div>
                        <h2>Assigned Staff Roster</h2>
                        <p>Active staff members and their branch assignments.</p>
                    </div>
                </div>
                <div class="dash-table-wrap">
                    <table class="dash-table">
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Email</th>
                                <th>Role</th>
                                <th>Assigned Warehouse</th>
                                <th>Status</th>
                                <th class="num">Action</th>
                            </tr>
                        </thead>
                        <tbody id="team-table-body">
                            <tr><td colspan="6">Loading staff...</td></tr>
                        </tbody>
                    </table>
                </div>
            </section>
        </section>
    `;

    async function loadWarehouses() {
        const res = await window.api.get('/warehouses');
        const warehouses = res.data || [];

        const listEl = document.getElementById('warehouse-list');
        const selectEl = document.getElementById('staff-warehouse');

        if (warehouses.length === 0) {
            listEl.innerHTML = '<li>No warehouses found. Create one above.</li>';
            selectEl.innerHTML = '<option value="">No warehouses available</option>';
            return;
        }

        listEl.innerHTML = warehouses
            .map((w) => `<li><strong>${esc(w.name)}</strong></li>`)
            .join('');

        selectEl.innerHTML = warehouses
            .map((w) => `<option value="${esc(String(w.id))}">${esc(w.name)}</option>`)
            .join('');
    }

    async function loadTeam() {
        const res = await window.api.get('/team');
        const members = res.data || [];
        const tbody = document.getElementById('team-table-body');

        if (members.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6">No staff members found.</td></tr>';
            return;
        }

        tbody.innerHTML = members.map((m) => `
            <tr>
                <td><strong>${esc(m.name)}</strong></td>
                <td>${esc(m.email)}</td>
                <td><span class="topbar-pill">${esc(m.role)}</span></td>
                <td>${m.warehouse_name ? esc(m.warehouse_name) : '<em>Unassigned</em>'}</td>
                <td>${esc(m.status)}</td>
                <td class="num">
                    <button type="button" class="prod-action-btn edit-staff-btn"
                        data-name="${esc(m.name)}"
                        data-email="${esc(m.email)}"
                        data-role="${esc(m.role)}"
                        data-warehouse="${esc(String(m.warehouse_id || ''))}">
                        Edit
                    </button>
                </td>
            </tr>
        `).join('');

        tbody.querySelectorAll('.edit-staff-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                document.getElementById('staff-name').value = btn.dataset.name;
                document.getElementById('staff-email').value = btn.dataset.email;
                document.getElementById('staff-password').value = '';
                document.getElementById('staff-role').value = btn.dataset.role;
                if (btn.dataset.warehouse) {
                    document.getElementById('staff-warehouse').value = btn.dataset.warehouse;
                }
                document.getElementById('staff-name').focus();
            });
        });
    }

    document.getElementById('create-warehouse-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = document.getElementById('wh-msg');
        msg.textContent = '';
        const name = document.getElementById('wh-name').value.trim();

        try {
            await window.api.post('/warehouses', { name });
            document.getElementById('wh-name').value = '';
            if (window.ui?.toast) window.ui.toast('Warehouse created');
            msg.textContent = 'Warehouse created.';
            msg.style.color = 'green';
            await loadWarehouses();
        } catch (err) {
            msg.textContent = err.message;
            msg.style.color = 'crimson';
        }
    });

    document.getElementById('assign-staff-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = document.getElementById('staff-msg');
        msg.textContent = '';

        const payload = {
            name: document.getElementById('staff-name').value.trim(),
            email: document.getElementById('staff-email').value.trim(),
            password: document.getElementById('staff-password').value,
            role: document.getElementById('staff-role').value,
            warehouse_id: Number(document.getElementById('staff-warehouse').value),
        };

        try {
            await window.api.post('/team', payload);
            document.getElementById('assign-staff-form').reset();
            if (window.ui?.toast) window.ui.toast('Staff member saved and assigned');
            msg.textContent = 'Staff member saved and assigned.';
            msg.style.color = 'green';
            await loadTeam();
        } catch (err) {
            msg.textContent = err.message;
            msg.style.color = 'crimson';
        }
    });

    await Promise.all([loadWarehouses(), loadTeam()]);
}

window.registerTeamPage = () => window.router.registerRoute('/team', teamPage);