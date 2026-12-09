// public/js/auth.js

window.authState = { loggedIn: false, tenantId: null, userId: null, tenantName: null, userName: null };

async function loginHandler(e) {
    e.preventDefault();
    const form = e.target;
    const errorSlot = document.getElementById('login-error');
    errorSlot.textContent = '';

    const email = form.email.value;
    const password = form.password.value;

    try {
        await window.api.post('/login', { email, password });
        await refreshAuthState();
        showApp();
        window.router.navigate('/dashboard');
    } catch (err) {
        errorSlot.textContent = err.message;
    }
}

async function logout() {
    try { await window.api.post('/logout', {}); } catch (err) {}
    showLogin();
}

async function refreshAuthState() {
    try {
        const data = await window.api.get('/whoami');
        window.authState = {
            loggedIn: true,
            tenantId: data.tenant_id,
            userId: data.user_id,
            tenantName: null,  // We don't have a name yet — use subdomain
            userName: null,
        };
        return true;
    } catch (err) {
        window.authState = { loggedIn: false };
        return false;
    }
}

function showLogin() {
    document.getElementById('app-view').hidden = true;
    document.getElementById('login-view').hidden = false;
    document.getElementById('login-form').reset();
    document.getElementById('login-error').textContent = '';
}

function showApp() {
    document.getElementById('login-view').hidden = true;
    document.getElementById('app-view').hidden = false;
    document.getElementById('tenant-name').textContent =
        window.location.hostname.split('.')[0] || 'tenant';
    document.getElementById('user-name').textContent = 'user ' + (window.authState.userId ?? '');
}

window.addEventListener('auth:unauthorized', showLogin);

window.auth = { loginHandler, logout, refreshAuthState, showLogin, showApp };