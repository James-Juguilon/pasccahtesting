<?php
declare(strict_types=1);

require_once __DIR__ . '/auth.php';
header('Cache-Control: no-store, private');
startAdminSession();

if (isAdminAuthenticated()) {
    header('Location: /admin/', true, 303);
    exit;
}

$loginError = '';
$status = 200;
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'POST') {
    requireSameOriginPage();
    $username = $_POST['username'] ?? null;
    $password = $_POST['password'] ?? null;
    $expectedUsername = getenv('PASCCAH_ADMIN_USERNAME') ?: '';
    $expectedPassword = getenv('PASCCAH_ADMIN_PASSWORD') ?: '';

    if ($expectedUsername === '' || $expectedPassword === '') {
        $loginError = 'Admin login is not configured on this server.';
        $status = 503;
    } elseif (is_string($username) && is_string($password)
        && hash_equals($expectedUsername, $username)
        && hash_equals($expectedPassword, $password)) {
        session_regenerate_id(true);
        $_SESSION['pasccah_admin_authenticated'] = true;
        header('Location: /admin/', true, 303);
        exit;
    } else {
        $loginError = 'The username or password was not accepted.';
        $status = 401;
    }
} elseif ($method !== 'GET') {
    http_response_code(405);
    header('Allow: GET, POST');
    exit('Use GET or POST.');
}
http_response_code($status);
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Admin login | PASCCAH</title>
  <link rel="stylesheet" href="/admin.css" />
</head>
<body>
  <main class="dashboard" style="max-width: 460px;">
    <section class="panel editor" aria-labelledby="login-title">
      <p class="eyebrow">PRIVATE ADMINISTRATION</p>
      <h1 id="login-title">PASCCAH admin login</h1>
      <?php if ($loginError !== ''): ?>
        <p class="feedback error" role="alert"><?= htmlspecialchars($loginError, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') ?></p>
      <?php endif; ?>
      <form action="/admin/login.php" method="post">
        <label for="username">Username</label>
        <input id="username" name="username" autocomplete="username" required />
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="current-password" required />
        <div class="form-actions">
          <button class="button primary" type="submit">Log in</button>
          <a class="button secondary" href="/index.html">Public site</a>
        </div>
      </form>
    </section>
  </main>
</body>
</html>
