async function dashboardPage(view) {
    view.innerHTML = '<p class="loading">Dashboard coming soon…</p>';
}
window.registerDashboardPage = () => window.router.registerRoute('/dashboard', dashboardPage);