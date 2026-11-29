# PASCCAH

Protect, Access, Share Cordilleran Culture and Heritage: a public archive of Cordilleran artifacts and cultural values, with interactive 3D models and an admin dashboard.

## How it runs

| Part | Where it lives |
| --- | --- |
| Public site, admin pages, viewer scripts | Static files served by Vercel |
| API (`/api/*`) | Vercel Node.js functions in [`api/`](api) |
| Archive records, viewer sections, hotspots, undo data | Managed MySQL/MariaDB |
| Uploaded 3D models (`.glb`, up to 100 MB) | Vercel Blob (public store) |
| Bundled models (`3D ASSETS/`, `3D ASSETS VALUES/`) | Static files in this repo |

Admin pages are static (`/admin/login.html`, `/admin/`). Logging in sets a signed, HTTP-only session cookie; every write to the archive is checked on the server. Model files never pass through a function: the browser uploads them straight to Blob using a short-lived token that `/api/upload-model` hands only to a logged-in admin.

The original PHP/XAMPP backend is kept for reference in [`legacy-php/`](legacy-php) and is excluded from deployments.

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/archive` | `{ records, legacyImportAllowed, undoRecord, models }` (public) |
| `POST /api/archive` | Create a record (admin) |
| `PUT /api/archive` | Update a record (admin) |
| `DELETE /api/archive` with `{ "id": "..." }` | Delete a record, keeping it for one undo (admin) |
| `POST /api/archive` with `{ "action": "undo" }` | Restore the last deleted record (admin) |
| `POST /api/login`, `POST /api/logout`, `GET /api/session` | Admin session |
| `POST /api/upload-model` | Issues a Blob upload token for a `.glb` (admin) |
| `GET /api/health` | Database connectivity check |

`/api.php` is rewritten to `/api/archive` for old links.

## Environment variables

See [`.env.example`](.env.example). Set these under **Project Settings > Environment Variables** in Vercel (Production and Preview), and in `.env.local` for local work.

| Name | Notes |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | From your managed MySQL provider |
| `DB_SSL` | `true` for most managed databases |
| `PASCCAH_ADMIN_USERNAME`, `PASCCAH_ADMIN_PASSWORD` | Admin login. Use a unique password |
| `SESSION_SECRET` | 32+ random characters. Login is disabled until all three admin values are set. Changing the admin password or this secret signs everyone out |
| `BLOB_READ_WRITE_TOKEN` | Added automatically when you connect a Blob store to the project |

## Set up and deploy

1. **Database.** Create a MySQL/MariaDB database (TiDB Cloud, Aiven, Railway, or similar). In its SQL console, run [`schema.sql`](schema.sql). It creates the tables and does not create or select a database, so it works with whatever database name your provider gave you.
2. **Blob store.** In the Vercel project, open **Storage**, create a **Blob** store with **Public** access, and connect it to the project.
3. **Environment variables.** Add everything from the table above.
4. **Deploy.** Push this branch (or `vercel --prod`). Vercel installs the dependencies in [`package.json`](package.json) and serves the site and API together.
5. Open `/api/health` (should show `{"ok":true}`), then `/api/archive` (18 seed records on a fresh database), then `/admin/`.

On the first `GET /api/archive`, an empty database is filled from `content-seed.json`.

## Move your existing XAMPP data

Skip this if you are starting fresh.

1. In phpMyAdmin, export the `pasccah` database (SQL format). Remove the `CREATE DATABASE` and `USE` lines, or export only the table data, then import it into the managed database after step 1 above. The `archive_state.initialized` value of `1` stops the app from re-seeding.
2. Copy your local `.env.example` to `.env.local`, fill in the `DB_*` values and `BLOB_READ_WRITE_TOKEN` (`vercel env pull .env.local` fetches Vercel's values).
3. Dry run, then the real migration, from the repo root and with your old `uploads/models/` folder next to it:

   ```
   npm install
   npm run migrate:models -- --dry-run
   npm run migrate:models
   ```

   It uploads every legacy `uploads/models/*.glb` to Blob and rewrites the matching `model_path` values. Re-running skips what is already migrated. Keep the old `uploads/` folder as a backup.

## Local development

```
npm install
npm run dev        # vercel dev: needs the Vercel CLI and a linked project
```

For a quick check of the API without Vercel, the integration tests run against any MySQL/MariaDB database that has `schema.sql` loaded:

```
TEST_DB_HOST=127.0.0.1 TEST_DB_PORT=3306 TEST_DB_NAME=pasccah_test TEST_DB_USER=root TEST_DB_PASSWORD= npm test
```

The tests wipe the archive tables in that database, so point them at a scratch database.

The Blob uploader used by the dashboard is pre-bundled in [`vendor/vercel-blob-client.js`](vendor/vercel-blob-client.js). Rebuild it with `npm run build:blob-client` after upgrading `@vercel/blob`.

## Test the deployment

1. Public home page and a province archive page load their records.
2. `/admin/` redirects to the login page when logged out; a wrong password is rejected; the right one opens the dashboard.
3. Add, edit, delete, and **Undo delete** a temporary item. Confirm it in the public archive and viewer within a few seconds.
4. Upload a `.glb` (try one close to 100 MB), add a viewer section and a hotspot, save, and confirm the model and hotspot appear in the viewer.
5. Log out, then confirm `/admin/` sends you back to the login page.

## Troubleshooting

- **`/api/health` returns an error:** check the `DB_*` values and `DB_SSL`, and that your database provider allows connections from Vercel (some need an "allow all IPs" rule).
- **`The archive_state table is not initialized`:** run `schema.sql` in the database named by `DB_NAME`.
- **Login says it is not configured:** all of `PASCCAH_ADMIN_USERNAME`, `PASCCAH_ADMIN_PASSWORD`, and a 32+ character `SESSION_SECRET` must be set, then redeploy.
- **Model upload says storage is not configured:** connect a Blob store to the project so `BLOB_READ_WRITE_TOKEN` exists, then redeploy.
- **Upload fails right away:** the dashboard checks the file first. It must be a valid GLB 2.0 file of 100 MB or less.
- **Admin sent back to login unexpectedly:** sessions last 8 hours, and changing the admin password or `SESSION_SECRET` ends them.
- **Function errors:** open the deployment's **Logs** in Vercel; the API returns a generic message and logs the real error there.

## Known limits

- Logout clears the browser cookie but cannot revoke a copied one; sessions simply expire after 8 hours (or when the password/secret changes).
- Failed logins are slowed by a short delay, not locked out, because serverless instances share no memory.
- GLB validation now happens in the browser before upload, since the server never receives the file. Only admins can upload, and the token limits files to `.glb` under 100 MB.
