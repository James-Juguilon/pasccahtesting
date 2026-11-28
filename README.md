# PASCCAH local PHP server

The public site is available without an admin session. The dashboard is served only at `/admin/` after login; its API writes and GLB uploads also require the server-side session.

Set admin credentials in PowerShell before starting PHP:

```powershell
$env:PASCCAH_ADMIN_USERNAME = "your-admin-username"
$env:PASCCAH_ADMIN_PASSWORD = "use-a-long-unique-password"
php -d upload_max_filesize=110M -d post_max_size=110M -S 127.0.0.1:8000
```

Open `http://127.0.0.1:8000/admin/` to log in. Public archive and viewer pages remain available at their usual paths.

This PHP setup stores archive data in a local JSON file and uploaded models on the server filesystem. It is suitable for local testing, not persistent multi-instance hosting such as a standard Vercel static deployment.
