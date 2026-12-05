<?php

declare(strict_types=1);

namespace App\Modules\Identity;

final class AuthService
{
    public function __construct(
        private readonly UserRepository $users,
    ) {
    }

    public function login(string $email, string $password): bool
    {
        $user = $this->users->findByEmail($email);

        // 1. Check if user exists and is active
        if ($user === null || (int) $user['is_active'] !== 1) {
            return false;
        }

        // 2. Verify password
        if (!password_verify($password, (string) $user['password_hash'])) {
            return false;
        }

        // 3. Prevent session fixation
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_regenerate_id(true);
        }

        // 4. Store identity in session
        $_SESSION['user_id'] = (int) $user['id'];
        $_SESSION['user_name'] = (string) $user['name'];

        return true;
    }

    public function logout(): void
    {
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $params = session_get_cookie_params();
            setcookie(
                (string) session_name(),
                '',
                time() - 42000,
                $params['path'],
                $params['domain'],
                $params['secure'],
                $params['httponly']
            );
        }
        session_destroy();
    }
}
