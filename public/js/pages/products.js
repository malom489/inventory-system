async function productsPage(view) {
    view.innerHTML = '<p class="loading">Products coming soon…</p>';
}
window.registerProductsPage = () => window.router.registerRoute('/products', productsPage);