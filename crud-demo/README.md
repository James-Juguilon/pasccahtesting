# PASCCAH archive content management

The connected manager is [`../admin.html`](../admin.html). It supports CRUD for artifacts and cultural values and shares updates across archive and viewer pages through [`../api.php`](../api.php). Records are stored on the PHP server in `storage/archive-records.json`; the first API request seeds the data from `content-seed.json`. The storage file is ignored by Git so normal code updates do not overwrite collection edits.

Admins upload GLB 2.0 model files directly from the item form; there is no separate model selector. The uploaded model is automatically assigned to that item when the form is saved. Uploads are stored in `uploads/models/` and ignored by Git. Each upload is limited to 100 MB. After uploading, admins can add up to 20 hotspots per item, enter each hotspot's title and information, and place it by clicking the model preview. Viewer content can also be added as an introduction and up to 20 editable heading-and-text sections. Existing hotspots embedded in older viewer pages remain alongside dashboard-managed hotspots.

## Run on your computer

From the project root, start PHP's built-in development server:

```powershell
$env:PASCCAH_ADMIN_USERNAME = "your-admin-username"
$env:PASCCAH_ADMIN_PASSWORD = "use-a-long-unique-password"
php -d upload_max_filesize=110M -d post_max_size=110M -S 127.0.0.1:8000
```

Keep this PowerShell window open, then open `http://127.0.0.1:8000/admin/` and log in with the credentials you set above. If another PHP server is already using port 8000, stop it with Ctrl+C in its terminal or choose another port. Do not use VS Code Live Server; it does not run the PHP login or API. Dashboard deletions can be undone with the **Undo delete** button, and archive/viewer pages refresh from the shared API every few seconds.

## View the public site

The public pages use the same PHP server and API as the dashboard; do not open them with VS Code Live Server.

- Open the public Abra archive at `http://127.0.0.1:8765/Archives/abra-archive.html` (replace `abra` with `apayao`, `benguet`, `ifugao`, `kalinga`, or `mountain-province` for another province).
- To browse all provinces, open `http://127.0.0.1:8765/Map/map.html`.
- Choose the **Artifacts** or **Values** tab, then select an item to open its viewer page. The viewer shows its 3D model, hotspots, and any admin-managed viewer content.

On a phone, use the computer's IP address in place of `127.0.0.1`, for example `http://<computer-ip>:8765/Archives/abra-archive.html`, then tap an item to view it. Touch-based model controls should work; augmented-reality features depend on the phone, browser, and security context.

## Test on a phone

Connect the phone to the same Wi-Fi network as the computer, find the computer's local IPv4 address with `ipconfig`, then start PHP bound to `0.0.0.0` on port 8000 and open `http://<computer-ip>:8000/admin/` on the phone to manage content. Log in with the configured credentials. Use the same address for the public archive or map links above. If Windows Firewall prompts, allow PHP on the **private network**. Do not use `localhost` on the phone; that points to the phone itself.

This PHP installation has no PDO SQL drivers, so this local test uses a locked server-side JSON file rather than MySQL. Admin pages, API writes, and model uploads require the configured login. Keep the dev server on a trusted network; this local file-based setup is not intended for public production hosting or a static Vercel deployment. The earlier PHP/MySQL CRUD files remain a standalone prototype and are not used by this dashboard.
