// public/js/components.js

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
}

function toast(message, isError = false) {
    const t = document.getElementById('toast');
    t.textContent = message;
    t.classList.toggle('error', isError);
    t.classList.add('visible');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => t.classList.remove('visible'), 4000);
}

function renderTable(headers, rows) {
    if (rows.length === 0) {
        return '<p class="loading">Nothing here yet.</p>';
    }
    return `
        <div class="table-wrap">
            <table>
                <thead>
                    <tr>${headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr>
                </thead>
                <tbody>
                    ${rows.map(row => `
                        <tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

window.ui = { escapeHtml, toast, renderTable };