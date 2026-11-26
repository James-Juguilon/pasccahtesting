# PASCCAH CRUD demo

This standalone demo lets you add, view, edit, and delete artifact records. It does not change the existing static archive pages or 3D viewers.

## Run locally with XAMPP

1. Copy the `crud-demo` folder into your web server's document root (for example, `C:\xampp\htdocs\crud-demo`).
2. Start Apache and MySQL in the XAMPP Control Panel.
3. Open phpMyAdmin, select **Import**, and import `database.sql`. It creates the `pasccah_demo` database, an `artifacts` table, and one sample Solibao record.
4. Open `http://localhost/crud-demo/` in your browser.

The demo expects PHP's PDO MySQL extension. Its defaults (`root` with an empty password) are for a typical local XAMPP setup only. Set the `DB_HOST`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` environment variables in other environments. Do not expose this demo publicly without adding authentication and production database credentials.

## How CRUD maps to the page

- **Create:** Submit the “Add an artifact” form.
- **Read:** The table lists records loaded from MySQL.
- **Update:** Select **Edit**, change the form, and save.
- **Delete:** Select **Delete** and confirm.
