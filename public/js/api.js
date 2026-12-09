// public/js/api.js

const API_BASE = '/api/v1';

async function apiCall(method, path, body = null, options = {}) {
    const headers = { 'Accept': 'application/json' };
    if (body !== null) headers['Content-Type'] = 'application/json';
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

    const config = {
        method,
        headers,
        credentials: 'same-origin',
    };
    if (body !== null) config.body = JSON.stringify(body);

    const response = await fetch(API_BASE + path, config);

    let data = null;
    const ct = response.headers.get('content-type');
    if (ct && ct.includes('application/json')) {
        data = await response.json();
    }

    if (!response.ok) {
        // 401 → session expired, go to login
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