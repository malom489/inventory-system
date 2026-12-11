// public/js/api.js

const API_BASE = '/api/v1';

async function apiCall(method, path, body = null, options = {}) {
    const headers = {
        'Accept': 'application/json',
    };

    if (body !== null) {
        headers['Content-Type'] = 'application/json';
    }

    if (options.idempotencyKey) {
        headers['Idempotency-Key'] = options.idempotencyKey;
    }

    // Read the tenant slug from sessionStorage (set by app.js)
    // Default to 'test' if it's not set for some reason.
    const tenantSlug = sessionStorage.getItem('tenant_slug') || 'test';
    
    // Append the tenant as a query parameter for local development
    const separator = path.includes('?') ? '&' : '?';
    const fullPath = `${API_BASE}${path}${separator}tenant=${encodeURIComponent(tenantSlug)}`;

    const config = {
        method,
        headers,
        credentials: 'same-origin',
    };

    if (body !== null) {
        config.body = JSON.stringify(body);
    }

    const response = await fetch(fullPath, config);

    let data = null;
    const ct = response.headers.get('content-type');
    if (ct && ct.includes('application/json')) {
        data = await response.json();
    }

    if (!response.ok) {
        if (response.status === 401 && path !== '/login') {
            window.dispatchEvent(new Event('auth:unauthorized'));
        }
        const err = new Error(data?.error?.message || `Request failed (${response.status})`);
        err.status = response.status;
        err.code = data?.error?.code;
        throw err;
    }

    return data;
}

window.api = {
    get:  (path, options)       => apiCall('GET',    path, null, options),
    post: (path, body, options) => apiCall('POST',   path, body, options),
    put:  (path, body, options) => apiCall('PUT',    path, body, options),
    del:  (path, options)       => apiCall('DELETE', path, null, options),
};