<?php
declare(strict_types=1);

require_once __DIR__ . '/admin/auth.php';

function respond(int $status, array $payload): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function failUpload(string $message, int $status = 400): never
{
    respond($status, ['error' => $message]);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    failUpload('Upload a model using a POST request.', 405);
}

requireSameOriginApi();
requireAdminApi();

const MAX_MODEL_SIZE = 104857600;
$upload = $_FILES['model'] ?? null;
if (!is_array($upload)) {
    $contentLength = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    failUpload(
        $contentLength > MAX_MODEL_SIZE
            ? 'The upload exceeds the 100 MB model limit.'
            : 'Choose a GLB model to upload.',
        $contentLength > MAX_MODEL_SIZE ? 413 : 400,
    );
}

if (($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    $error = $upload['error'] ?? UPLOAD_ERR_NO_FILE;
    if (in_array($error, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)) {
        $contentLength = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
        failUpload(
            $contentLength > MAX_MODEL_SIZE
                ? 'The upload exceeds the 100 MB model limit.'
                : 'PHP’s upload limit is too low. Restart the server with the documented upload settings.',
            413,
        );
    }
    if ($error === UPLOAD_ERR_NO_FILE) {
        failUpload('Choose a GLB model to upload.');
    }
    failUpload('The model upload did not complete. Please try again.', 400);
}

$temporaryUpload = $upload['tmp_name'] ?? null;
$originalName = basename(str_replace('\\', '/', (string) ($upload['name'] ?? '')));
$fileSize = (int) ($upload['size'] ?? 0);
if (!is_string($temporaryUpload) || !is_uploaded_file($temporaryUpload)) {
    failUpload('The uploaded model could not be verified.');
}
if ($fileSize < 20 || $fileSize > MAX_MODEL_SIZE) {
    failUpload('The model must be a valid GLB file no larger than 100 MB.', $fileSize > MAX_MODEL_SIZE ? 413 : 400);
}
if (strtolower(pathinfo($originalName, PATHINFO_EXTENSION)) !== 'glb') {
    failUpload('Only binary glTF (.glb) models are supported.');
}

$file = fopen($temporaryUpload, 'rb');
if ($file === false) {
    failUpload('The uploaded model could not be read.', 500);
}
$header = fread($file, 20);
if ($header === false || strlen($header) !== 20) {
    fclose($file);
    failUpload('The file is not a valid GLB model.');
}
$glbHeader = unpack('Vversion/Vlength', substr($header, 4, 8));
$jsonChunkHeader = unpack('Vlength/Vtype', substr($header, 12, 8));
$jsonChunkLength = $jsonChunkHeader['length'];
$declaredLength = $glbHeader['length'];
$fileValid = substr($header, 0, 4) === 'glTF'
    && $glbHeader['version'] === 2
    && $declaredLength === $fileSize
    && $jsonChunkHeader['type'] === 0x4E4F534A
    && $jsonChunkLength >= 4
    && 20 + $jsonChunkLength <= $fileSize;
$jsonChunk = $fileValid ? fread($file, $jsonChunkLength) : false;
fclose($file);

if (!$fileValid || !is_string($jsonChunk) || strlen($jsonChunk) !== $jsonChunkLength) {
    failUpload('The file is not a valid GLB 2.0 model.');
}

try {
    $modelDocument = json_decode(rtrim($jsonChunk, " \t\n\r\0"), true, 512, JSON_THROW_ON_ERROR);
} catch (JsonException) {
    failUpload('The GLB model contains invalid JSON.');
}
if (!is_array($modelDocument) || ($modelDocument['asset']['version'] ?? null) !== '2.0') {
    failUpload('The GLB model must declare glTF version 2.0.');
}

$modelDirectory = __DIR__ . '/uploads/models';
if (!is_dir($modelDirectory) && !mkdir($modelDirectory, 0775, true) && !is_dir($modelDirectory)) {
    failUpload('The model upload directory could not be created.', 500);
}

$baseName = pathinfo($originalName, PATHINFO_FILENAME);
$safeBaseName = trim((string) preg_replace('/[^A-Za-z0-9_-]+/', '-', $baseName), '-_');
$safeBaseName = substr($safeBaseName !== '' ? $safeBaseName : 'model', 0, 60);
$fileName = bin2hex(random_bytes(8)) . '-' . $safeBaseName . '.glb';
$temporaryPath = $modelDirectory . '/.' . $fileName . '.uploading';
$modelPath = $modelDirectory . '/' . $fileName;

if (!move_uploaded_file($temporaryUpload, $temporaryPath)) {
    failUpload('The uploaded model could not be saved.', 500);
}
if (!rename($temporaryPath, $modelPath)) {
    unlink($temporaryPath);
    failUpload('The uploaded model could not be saved.', 500);
}

respond(201, [
    'name' => $safeBaseName,
    'path' => 'uploads/models/' . $fileName,
]);
