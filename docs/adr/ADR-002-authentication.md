# ADR-002: Authentication and Session Management

**Status:** Accepted
**Date:** 2026-12-05

## Context
The system needs to authenticate users and bind them to a tenant. A single user
can belong to multiple tenants (§2.2), so identity (who you are) and membership
(which tenants you can access) must be separate concepts.

## Decision
- **Passwords**: hashed with `password_hash($pw, PASSWORD_BCRYPT)` and verified with
  `password_verify()`.
- **Session**: PHP's native `$_SESSION` with `session_regenerate_id(true)` on login
  to prevent fixation.
- **Identity** lives in `users` (global). **Membership** lives in `tenant_users`
  (per-tenant, with role). A user with no membership in a tenant cannot access
  it — enforced by `TenantResolver`.
- **Logout** uses `POST`, not `GET`, to prevent CSRF-based logout.

## Deferred to future phases
- **2FA / TOTP**: §8.1 recommends it for owners and admins. Deferred to Phase 9
  hardening.
- **Password reset flow**: out of scope for MVP. Would add `password_resets` table
  and email delivery.
- **Rate limiting on login**: deferred to Phase 6 (API hardening). Currently
  vulnerable to brute-force if the login endpoint is exposed.

## Consequences
- `AuthService::login()` checks `is_active = 1` on the user row.
- `TenantResolver::resolve()` throws `TenantAccessDeniedException` if `userId > 0`
  and no active `tenant_users` row exists for `(tenantId, userId)`.
- Session stores only `user_id` and `user_name` — no sensitive data in cookies.
- Admin users will be created by seeding (not self-registration) until Phase 3.