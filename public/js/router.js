// public/js/router.js

const routes = {};

function registerRoute(path, handler) {
    routes[path] = handler;
}

function navigate(path) {
    if (window.location.hash === '#' + path) {
        // hash unchanged — force re-render
        renderRoute();
    } else {
        window.location.hash = path;
    }
}

function currentPath() {
    const hash = window.location.hash.replace(/^#/, '');
    return hash || '/';
}

async function renderRoute() {
    const path = currentPath();
    const handler = routes[path];
    const view = document.getElementById('view');

    if (!handler) {
        view.innerHTML = '<p class="error">404 — page not found</p>';
        return;
    }

    // Highlight active sidebar link
    document.querySelectorAll('.sidebar a[data-route]').forEach(a => {
        a.classList.toggle('active', a.dataset.route === path);
    });

    view.innerHTML = '<p class="loading">Loading…</p>';

    try {
        await handler(view);
    } catch (err) {
        view.innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
    }
}

window.addEventListener('hashchange', renderRoute);
window.addEventListener('DOMContentLoaded', renderRoute);

window.router = { registerRoute, navigate, currentPath, renderRoute };