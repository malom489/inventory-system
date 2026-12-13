// public/js/app.js

// Parse ?tenant=test from URL and save it
const urlParams = new URLSearchParams(window.location.search);
const urlTenant = urlParams.get('tenant');
if (urlTenant) {
    sessionStorage.setItem('tenant_slug', urlTenant);
} else if (!sessionStorage.getItem('tenant_slug')) {
    // Fallback for existing sessions if no URL param
    sessionStorage.setItem('tenant_slug', 'test');
}

// Register routes
window.registerDashboardPage();
window.registerProductsPage();
window.registerCategoriesPage();
window.registerStockPage();
window.registerSalesPage();
window.registerTeamPage();

// Wire up forms and toggles
document.getElementById('login-form').addEventListener('submit', window.auth.loginHandler);
document.getElementById('register-form').addEventListener('submit', window.auth.registerHandler);
document.getElementById('logout-btn').addEventListener('click', window.auth.logout);

document.getElementById('show-register').addEventListener('click', (e) => {
    e.preventDefault();
    window.auth.toggleAuthForms(true);
});

document.getElementById('show-login').addEventListener('click', (e) => {
    e.preventDefault();
    window.auth.toggleAuthForms(false);
});

// Bootstrap
(async function init() {
    const ok = await window.auth.refreshAuthState();
    if (ok) {
        window.auth.showApp();
        const path = window.router.currentPath();
        if (path === '/' || path === '/login') {
            window.router.navigate('/dashboard');
        } else {
            window.router.renderRoute();
        }
    } else {
        window.auth.showLogin();
    }
})();