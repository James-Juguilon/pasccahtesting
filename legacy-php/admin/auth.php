<?php
declare(strict_types=1);

function startAdminSession(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    $forwardedProtocol = strtolower(trim(explode(',', $_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')[0]));
    $isSecure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || $forwardedProtocol === 'https';
    session_name('pasccah_admin');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => $isSecure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

function isAdminAuthenticated(): bool
{
    startAdminSession();
    return ($_SESSION['pasccah_admin_authenticated'] ?? false) === true;
}

function sameOriginRequest(): bool
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    $requestHost = $_SERVER['HTTP_HOST'] ?? '';
    if ($origin === '' || $requestHost === '') {
        return false;
    }

    $forwardedProtocol = strtolower(trim(explode(',', $_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')[0]));
    $requestScheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || $forwardedProtocol === 'https'
        ? 'https'
        : 'http';
    $originParts = parse_url($origin);
    $requestParts = parse_url($requestScheme . '://' . $requestHost);
    if (!is_array($originParts) || !is_array($requestParts)
        || isset($originParts['user']) || isset($originParts['pass'])
        || isset($originParts['path']) || isset($originParts['query']) || isset($originParts['fragment'])) {
        return false;
    }

    $originPort = $originParts['port'] ?? (($originParts['scheme'] ?? '') === 'https' ? 443 : 80);
    $requestPort = $requestParts['port'] ?? (($requestParts['scheme'] ?? '') === 'https' ? 443 : 80);
    return strtolower((string) ($originParts['scheme'] ?? '')) === $requestScheme
        && strtolower((string) ($originParts['host'] ?? '')) === strtolower((string) ($requestParts['host'] ?? ''))
        && $originPort === $requestPort;
}

function sendAuthApiError(int $status, string $message): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode(['error' => $message], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function requireSameOriginApi(): void
{
    if (!sameOriginRequest()) {
        sendAuthApiError(403, 'This request must come from the same site.');
    }
}

function requireSameOriginPage(): void
{
    if (!sameOriginRequest()) {
        http_response_code(403);
        exit('This request must come from the same site.');
    }
}

function requireAdminApi(): void
{
    if (!isAdminAuthenticated()) {
        sendAuthApiError(401, 'Please log in to manage archive content.');
    }
}

function requireAdminPage(): void
{
    header('Cache-Control: no-store, private');
    if (!isAdminAuthenticated()) {
        header('Location: /admin/login.php', true, 303);
        exit;
    }
}

function destroyAdminSession(): void
{
    startAdminSession();
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 42000,
            'path' => $params['path'],
            'domain' => $params['domain'],
            'secure' => $params['secure'],
            'httponly' => $params['httponly'],
            'samesite' => $params['samesite'] ?? 'Lax',
        ]);
    }
    session_destroy();
}
