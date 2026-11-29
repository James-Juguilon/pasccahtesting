# PASCCAH on XAMPP

The public site, admin dashboard, PHP API, and model uploads run through Apache. Archive records, viewer sections, hotspots, and undo data are stored in MySQL/MariaDB. Uploaded GLB files remain in `uploads/models/`.

## Set up XAMPP

1. Install XAMPP and start **Apache** and **MySQL** in the XAMPP Control Panel. Make sure the PHP `pdo_mysql` extension is enabled.
2. Configure an Apache virtual host whose document root points to this repository. The site uses root-relative URLs, so don't open it from a nested URL such as `/pasccah/`. For XAMPP, add an entry like this to `C:\xampp\apache\conf\extra\httpd-vhosts.conf`, replacing the project path:

   ```apache
   <VirtualHost *:80>
       DocumentRoot "C:/path/to/pascahtesting"
       ServerName pasccah.local
       <Directory "C:/path/to/pascahtesting">
           AllowOverride All
           Require all granted
       </Directory>
   </VirtualHost>
   ```

   If `httpd-vhosts.conf` is not enabled, uncomment its `Include` line in `httpd.conf`. Add `127.0.0.1 pasccah.local` to the Windows hosts file (`C:\Windows\System32\drivers\etc\hosts`), restart Apache, then use `http://pasccah.local/`.
3. Open `http://localhost/phpmyadmin`, import [`database.sql`](database.sql), and confirm it created the `pasccah` database.
4. The database connection defaults are `127.0.0.1`, port `3306`, database `pasccah`, user `root`, and an empty password. If your MySQL account differs, configure the PHP environment variables `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD`.
5. Configure `PASCCAH_ADMIN_USERNAME` and `PASCCAH_ADMIN_PASSWORD` in Windows **Environment Variables** (search Start for “Edit environment variables for your account”). Use a unique password; login is disabled until both values are configured. Close and reopen the XAMPP Control Panel so Apache inherits the new variables, then restart Apache.
6. In XAMPP's `php.ini`, set `upload_max_filesize = 110M` and `post_max_size = 110M`, then restart Apache to support the dashboard's 100 MB GLB upload limit.
7. Open `http://pasccah.local/admin/` and log in. The public site is at `http://pasccah.local/`.

On the first PHP API request, the application imports `storage/archive-records.json` if it exists; otherwise it loads the initial records from `content-seed.json`. This preserves existing archive edits, viewer sections, hotspots, and the most recent undo record. The import runs only once per database. Keep a backup of the existing `storage/` and `uploads/` folders until you confirm the imported content and models appear correctly.

## Test the setup

Use the same `pasccah.local` hostname for every browser test so the login session and same-origin API checks work.

### 1. Check Apache, PHP, and the database connection

1. In the XAMPP Control Panel, confirm **Apache** and **MySQL** both show as running.
2. Visit `http://pasccah.local/`. The public home page should load.
3. Visit `http://pasccah.local/api.php`. The browser should display JSON containing `records`, `models`, `legacyImportAllowed`, and `undoRecord`. An error response means the API could not connect to or initialize the database; see [Troubleshooting](#troubleshooting).

### 2. Check schema and migrated data in phpMyAdmin

1. Open `http://localhost/phpmyadmin` and select the `pasccah` database.
2. Confirm these tables exist: `archive_state`, `archive_items`, `viewer_sections`, and `item_hotspots`.
3. In the **SQL** tab, run:

   ```sql
   SELECT initialized, legacy_import_allowed FROM archive_state WHERE id = 1;
   SELECT COUNT(*) AS item_count FROM archive_items;
   SELECT COUNT(*) AS section_count FROM viewer_sections;
   SELECT COUNT(*) AS hotspot_count FROM item_hotspots;
   ```

   `initialized` should be `1`. If your existing `storage/archive-records.json` was present, the item count should match its records (19 in the provided working copy). Without that file, the initial count comes from `content-seed.json` (18). Section and hotspot counts depend on the imported records.
4. If testing the provided working copy, confirm its custom Dungdung record and child data were imported:

   ```sql
   SELECT id, name FROM archive_items WHERE id = 'item-70822ec7-cddf-4963-8d4c-106b3f4dfe0a';
   SELECT title, content FROM viewer_sections
     WHERE item_id = 'item-70822ec7-cddf-4963-8d4c-106b3f4dfe0a'
     ORDER BY section_order;
   SELECT title, position_x, position_y, position_z
     FROM item_hotspots
     WHERE item_id = 'item-70822ec7-cddf-4963-8d4c-106b3f4dfe0a'
     ORDER BY hotspot_order;
   ```

   The provided copy should show one Dungdung item, three viewer sections, and three hotspots. Skip this check if that local record is not in your data.

### 3. Test dashboard create, edit, delete, and undo

1. Sign in at `http://pasccah.local/admin/`.
2. Add a temporary item with a unique name such as **XAMPP Test Record**. Fill in the name, short description, province, category, and archive description; the 3D model is optional for this basic test.
3. Select **Add item**. The item should appear in the dashboard list. Allow up to a few seconds for the list to refresh.
4. In phpMyAdmin, run `SELECT id, name FROM archive_items WHERE name = 'XAMPP Test Record';`. The new item should be present.
5. Select **Edit**, change the name or description, and save. Confirm the change in the dashboard and with the same SQL query.
6. Select **Delete**. Confirm the item disappears, then select **Undo delete**. It should return with the latest saved values.
7. When finished, delete the temporary record again and do not undo that final deletion.

### 4. Check the public archive and viewer

1. Open `http://pasccah.local/Archives/abra-archive.html` in another tab. The test record should appear under the selected category after the archive refreshes.
2. Open the record from the archive and confirm its name and description appear on the item viewer. This verifies that public pages read the same SQL-backed records as the dashboard.
3. Optional model test: create another temporary item, upload a valid `.glb` file under 100 MB, add a viewer section, then save. Confirm the model and section appear on its viewer page. To test hotspots too, select **Add hotspot**, enter its title and information, choose **Place on model**, click the model surface, save, and confirm the hotspot appears in the viewer.
4. Delete temporary test records when done.

### Troubleshooting

- **404s or missing CSS/images:** check that the virtual host's document root is the repository root, not a nested `/pasccah/` URL. Confirm the hosts-file entry and restart Apache.
- **Database connection or “could not be loaded or saved” error:** make sure MySQL is running, `database.sql` was imported into the configured database, and the `DB_*` values match the MySQL account. Confirm `pdo_mysql` is enabled in the `php.ini` used by Apache.
- **Login says it is not configured:** verify both `PASCCAH_ADMIN_USERNAME` and `PASCCAH_ADMIN_PASSWORD` exist in Windows Environment Variables, then close/reopen the XAMPP Control Panel and restart Apache.
- **Model upload fails:** check `upload_max_filesize` and `post_max_size` in XAMPP's active `php.ini`, confirm the file is a valid GLB 2.0 model, and restart Apache after changing PHP settings.
- **Need more detail:** check the Apache/PHP error log from the XAMPP Control Panel. The API returns a generic server error to the browser and logs the underlying error server-side.

The database schema is in [`database.sql`](database.sql), and connection settings are read from [`db.php`](db.php). Back up the MySQL database and `uploads/` folder together. This local XAMPP setup is intended for development and trusted-network testing, not direct public production hosting.
