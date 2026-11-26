<?php

session_start();
require __DIR__ . '/db.php';

if (!isset($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

function escape(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES, 'UTF-8');
}

function submittedText(string $key): string
{
    $value = $_POST[$key] ?? '';
    return is_string($value) ? trim($value) : '';
}

$formValues = [
    'name' => '',
    'province' => '',
    'category' => 'Artifact',
    'description' => '',
];
$editingId = null;
$error = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $token = $_POST['csrf_token'] ?? '';
    if (!is_string($token) || !hash_equals($_SESSION['csrf_token'], $token)) {
        http_response_code(400);
        $error = 'The form expired or was invalid. Refresh the page and try again.';
    } else {
        $action = $_POST['action'] ?? '';

        if ($action === 'delete') {
            $id = filter_var($_POST['id'] ?? null, FILTER_VALIDATE_INT);
            if ($id === false || $id < 1) {
                http_response_code(400);
                $error = 'A valid artifact ID is required.';
            } else {
                $statement = $pdo->prepare('DELETE FROM artifacts WHERE id = ?');
                $statement->execute([$id]);
                header('Location: index.php?status=deleted');
                exit;
            }
        } elseif ($action === 'create' || $action === 'update') {
            $formValues = [
                'name' => submittedText('name'),
                'province' => submittedText('province'),
                'category' => submittedText('category'),
                'description' => submittedText('description'),
            ];
            $id = filter_var($_POST['id'] ?? null, FILTER_VALIDATE_INT);
            $editingId = $action === 'update' && $id !== false && $id > 0 ? $id : null;

            if ($action === 'update' && $editingId === null) {
                http_response_code(400);
                $error = 'A valid artifact ID is required.';
            } elseif (in_array('', $formValues, true)) {
                $error = 'Please fill in all fields.';
            } elseif (!in_array($formValues['category'], ['Artifact', 'Cultural value'], true)) {
                $error = 'Choose a valid category.';
            } elseif (strlen($formValues['name']) > 150
                || strlen($formValues['province']) > 100
                || strlen($formValues['category']) > 60) {
                $error = 'Name, province, or category is too long.';
            } else {
                if ($action === 'create') {
                    $statement = $pdo->prepare(
                        'INSERT INTO artifacts (name, province, category, description) VALUES (?, ?, ?, ?)'
                    );
                    $statement->execute(array_values($formValues));
                    header('Location: index.php?status=created');
                } else {
                    $statement = $pdo->prepare(
                        'UPDATE artifacts SET name = ?, province = ?, category = ?, description = ? WHERE id = ?'
                    );
                    $statement->execute([...array_values($formValues), $editingId]);
                    header('Location: index.php?status=updated');
                }
                exit;
            }
        } else {
            http_response_code(400);
            $error = 'Unknown form action.';
        }
    }
} elseif (isset($_GET['edit'])) {
    $id = filter_var($_GET['edit'], FILTER_VALIDATE_INT);
    if ($id === false || $id < 1) {
        http_response_code(400);
        $error = 'A valid artifact ID is required.';
    } else {
        $statement = $pdo->prepare('SELECT * FROM artifacts WHERE id = ?');
        $statement->execute([$id]);
        $artifact = $statement->fetch();
        if ($artifact === false) {
            http_response_code(404);
            $error = 'Artifact not found.';
        } else {
            $editingId = (int) $artifact['id'];
            $formValues = [
                'name' => $artifact['name'],
                'province' => $artifact['province'],
                'category' => $artifact['category'],
                'description' => $artifact['description'],
            ];
        }
    }
}

$artifacts = $pdo->query(
    'SELECT id, name, province, category, description FROM artifacts ORDER BY province, name'
)->fetchAll();

$statusMessages = [
    'created' => 'Artifact added.',
    'updated' => 'Artifact updated.',
    'deleted' => 'Artifact deleted.',
];
$status = $_GET['status'] ?? '';
$success = is_string($status) ? ($statusMessages[$status] ?? '') : '';
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Artifact CRUD Demo | PASCCAH</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
</head>
<body class="bg-light">
  <main class="container py-5">
    <h1 class="mb-2">Artifact Archive Manager</h1>
    <p class="text-secondary">A small PHP and MySQL CRUD demo for PASCCAH.</p>

    <?php if ($success !== ''): ?>
      <div class="alert alert-success"><?= escape($success) ?></div>
    <?php endif; ?>
    <?php if ($error !== ''): ?>
      <div class="alert alert-danger"><?= escape($error) ?></div>
    <?php endif; ?>

    <section class="card mb-4">
      <div class="card-header">
        <?= $editingId === null ? 'Add an artifact' : 'Edit artifact' ?>
      </div>
      <div class="card-body">
        <form method="post">
          <input type="hidden" name="csrf_token" value="<?= escape($_SESSION['csrf_token']) ?>">
          <input type="hidden" name="action" value="<?= $editingId === null ? 'create' : 'update' ?>">
          <?php if ($editingId !== null): ?>
            <input type="hidden" name="id" value="<?= $editingId ?>">
          <?php endif; ?>

          <div class="row g-3">
            <div class="col-md-4">
              <label class="form-label" for="name">Name</label>
              <input class="form-control" id="name" name="name" maxlength="150" required value="<?= escape($formValues['name']) ?>">
            </div>
            <div class="col-md-4">
              <label class="form-label" for="province">Province</label>
              <input class="form-control" id="province" name="province" maxlength="100" required value="<?= escape($formValues['province']) ?>">
            </div>
            <div class="col-md-4">
              <label class="form-label" for="category">Category</label>
              <select class="form-select" id="category" name="category" required>
                <?php foreach (['Artifact', 'Cultural value'] as $category): ?>
                  <option value="<?= escape($category) ?>" <?= $formValues['category'] === $category ? 'selected' : '' ?>>
                    <?= escape($category) ?>
                  </option>
                <?php endforeach; ?>
              </select>
            </div>
            <div class="col-12">
              <label class="form-label" for="description">Description</label>
              <textarea class="form-control" id="description" name="description" rows="3" required><?= escape($formValues['description']) ?></textarea>
            </div>
            <div class="col-12">
              <button class="btn btn-primary" type="submit">
                <?= $editingId === null ? 'Add artifact' : 'Save changes' ?>
              </button>
              <?php if ($editingId !== null): ?>
                <a class="btn btn-outline-secondary" href="index.php">Cancel</a>
              <?php endif; ?>
            </div>
          </div>
        </form>
      </div>
    </section>

    <section class="card">
      <div class="card-header">Saved artifacts (<?= count($artifacts) ?>)</div>
      <div class="table-responsive">
        <table class="table table-striped mb-0 align-middle">
          <thead>
            <tr><th>Name</th><th>Province</th><th>Category</th><th>Description</th><th>Actions</th></tr>
          </thead>
          <tbody>
            <?php foreach ($artifacts as $artifact): ?>
              <tr>
                <td><?= escape($artifact['name']) ?></td>
                <td><?= escape($artifact['province']) ?></td>
                <td><?= escape($artifact['category']) ?></td>
                <td><?= escape($artifact['description']) ?></td>
                <td class="text-nowrap">
                  <a class="btn btn-sm btn-outline-primary" href="?edit=<?= (int) $artifact['id'] ?>">Edit</a>
                  <form class="d-inline" method="post" onsubmit="return confirm('Delete this artifact?');">
                    <input type="hidden" name="csrf_token" value="<?= escape($_SESSION['csrf_token']) ?>">
                    <input type="hidden" name="action" value="delete">
                    <input type="hidden" name="id" value="<?= (int) $artifact['id'] ?>">
                    <button class="btn btn-sm btn-outline-danger" type="submit">Delete</button>
                  </form>
                </td>
              </tr>
            <?php endforeach; ?>
            <?php if ($artifacts === []): ?>
              <tr><td class="text-center text-secondary py-4" colspan="5">No artifacts yet. Add one above.</td></tr>
            <?php endif; ?>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</body>
</html>
