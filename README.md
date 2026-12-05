# PASCCAH

PASCCAH (Protect, Access, Share Cordilleran Culture and Heritage) is a public digital archive for Cordilleran artifacts and cultural values. The site combines province archive pages, detailed item pages, interactive GLB models, hotspots, and an authenticated administration dashboard.

## Architecture

```text
Browser
├── Static HTML, CSS, and JavaScript
├── Province archive pages
├── <model-viewer> 3D and AR viewer
└── /admin dashboard
          │
          ▼
Vercel Node.js API functions (/api)
          │
          ├── Managed MySQL/MariaDB
          └── Vercel Blob public model storage
```

| Component | Location | Responsibility |
| --- | --- | --- |
| Public site | [`Home/`](Home), [`Map/`](Map), [`About Us/`](About%20Us), and [`Archive/`](Archive) | Static browsing and navigation |
| Shared archive client | [`content-store.js`](content-store.js) | Fetches `/api/archive`, resolves model paths, and handles upload, migration, and viewer rendering helpers |
| Province archives | [`Archive/archive.js`](Archive/archive.js) | Displays artifacts and cultural values and refreshes them from the API |
| 3D viewer | [`Archive/item-viewer.html`](Archive/item-viewer.html), [`Archive/item-viewer.js`](Archive/item-viewer.js) | Loads item metadata, models, viewer sections, and hotspots |
| API functions | [`api/`](api) | Archive CRUD, login/logout/session, Blob upload tokens, and health checks |
| Server helpers | [`lib/`](lib) | Database pools, archive queries, authentication, validation, HTTP responses, seeding, and Blob cleanup |
| Database schema | [`schema.sql`](schema.sql) | Creates the archive tables |
| Seed data | [`content-seed.json`](content-seed.json) | Supplies the initial 18 records |
| Admin interface | [`Admin/`](Admin) | Manages records, models, viewer sections, and hotspots |
| Bundled models | [`3D ASSETS/`](3D%20ASSETS), [`3D ASSETS VALUES/`](3D%20ASSETS%20VALUES) | Repository-hosted GLB models |
| Other assets | [`CORDI MAP ASSETS/`](CORDI%20MAP%20ASSETS), [`LOGO ASSETS/`](LOGO%20ASSETS), [`AUDIOASSETS/`](AUDIOASSETS) | Maps, branding, and audio |

The public site is static. The database is the shared source of truth after initialization, and province/viewer pages poll `/api/archive` every three seconds.

## Data model

Each archive record contains:

- ID, name, subtitle, province, category, and an archive description
- An optional, separate description shown beside the 3D model
- A detail page URL
- One optional GLB model path or public Blob URL
- Ordered viewer-content sections
- Up to 20 hotspots with title, description, position, and surface normal; each uses an automatically numbered marker, an audio marker (♪), or a video marker (▶︎)
- Audio and video hotspots can each store one uploaded media file

[`schema.sql`](schema.sql) defines these tables:

| Table | Purpose |
| --- | --- |
| `archive_state` | Initialization state, browser-migration state, and the latest undo record |
| `archive_items` | Main archive record fields |
| `viewer_sections` | Ordered information sections for an item |
| `item_hotspots` | Ordered 3D hotspot positions, descriptions, marker types, and optional media URLs |

The database uses `utf8mb4` and `InnoDB`. Hotspots and sections are deleted or replaced when their parent record changes.

## API

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/archive` | Public | Returns archive records, migration state, undo data, and available models |
| `POST /api/archive` | Admin | Creates a record or performs an allowed migration action |
| `PUT /api/archive` | Admin | Updates a record |
| `DELETE /api/archive` | Admin | Deletes a record and stores it for undo |
| `POST /api/archive` with `{ "action": "undo" }` | Admin | Restores the most recently deleted record |
| `POST /api/login` | Public | Authenticates credentials and sets an HTTP-only session cookie |
| `POST /api/logout` | Public | Clears the admin cookie |
| `GET /api/session` | Public | Reports the current authentication state |
| `POST /api/upload-model` | Admin | Issues a short-lived public Blob upload token for models or hotspot media |
| `GET /api/health` | Public | Checks database connectivity |

Write endpoints require an authenticated session and a same-origin `Origin` header. Sessions last eight hours and are invalidated when the admin password or `SESSION_SECRET` changes.

[`vercel.json`](vercel.json) provides compatibility routes for `/api.php`, previous admin/archive paths, and the root homepage.

## Initialization

When `archive_state.initialized` is still `0`, the first archive request initializes the database:

1. It checks for local compatibility archive data used during development.
2. If none exists, it imports [`content-seed.json`](content-seed.json).
3. It inserts records, viewer sections, and hotspots in a database transaction.
4. It marks the archive initialized.

A fresh database therefore receives the 18 bundled seed records. Initialization runs once per database.
On first use, the API also adds the viewer-description column to an existing `archive_items` table and hotspot marker/media columns to an existing `item_hotspots` table when needed.

## 3D models

Bundled models use repository-relative paths such as `3D ASSETS/abra-pasiking.glb`. Admin-uploaded models use public Vercel Blob URLs.

Before upload, [`content-store.js`](content-store.js) verifies that the file:

- Is named with a `.glb` extension
- Is at least 20 bytes
- Is no larger than 100 MB
- Has a valid GLB 2.0 header and JSON chunk

The `/api/upload-model` endpoint issues a restricted token rather than receiving file bodies. Model uploads are limited to the `models/` path and GLB content types. Hotspot audio supports MP3, WAV, OGG, M4A, AAC, and FLAC; video supports MP4, WebM, MOV, OGV, and M4V. Both media types are limited to 100 MB per file.

Replacing or deleting a model may trigger orphan cleanup. A Blob is retained while it is still referenced by a current record or the latest undo record.

## Environment variables

Copy [`.env.example`](.env.example) to `.env.local` for local development. Add the same variables in Vercel Project Settings for Production and Preview.

| Variable | Purpose |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Managed MySQL/MariaDB connection |
| `DB_SSL` | Set `true` for providers requiring TLS |
| `DB_SSL_REJECT_UNAUTHORIZED` | Optional TLS verification override |
| `DB_CONNECTION_LIMIT` | Optional pool limit; defaults to 3 |
| `PASCCAH_ADMIN_USERNAME` | Dashboard login username |
| `PASCCAH_ADMIN_PASSWORD` | Dashboard login password |
| `SESSION_SECRET` | At least 32 characters used to sign admin sessions |
| `BLOB_READ_WRITE_TOKEN` | Added automatically when a public Vercel Blob store is connected |

## Setup

1. Provision a managed MySQL/MariaDB database.
2. Run [`schema.sql`](schema.sql) in the database selected by `DB_NAME`. The SQL file does not create or select a database.
3. Create a public Vercel Blob store and connect it to the Vercel project.
4. Configure the database, admin, session, and Blob environment variables.
5. Install dependencies and deploy:

   ```sh
   npm install
   npx vercel --prod
   ```

6. Verify:
   - `/api/health` returns `{"ok":true}`
   - `/api/archive` returns 18 seed records on a fresh database
   - `/Admin/login.html` opens the login page

## Local development

```sh
npm install
cp .env.example .env.local
npx vercel env pull .env.local
npm run dev
```

`npm run dev` uses `vercel dev`, so the Vercel CLI and linked project are required.

Run the API integration suite against a dedicated scratch database:

```sh
TEST_DB_HOST=127.0.0.1 \
TEST_DB_PORT=3306 \
TEST_DB_NAME=pasccah_test \
TEST_DB_USER=root \
TEST_DB_PASSWORD= \
npm test
```

The tests reset archive tables and must not use a production database.

Rebuild the bundled browser Blob uploader after changing `@vercel/blob`:

```sh
npm run build:blob-client
```

## Repository layout

```text
api/                 Vercel API functions
lib/                 Database, auth, HTTP, seed, and Blob helpers
Home/                Public homepage
Admin/               Login and dashboard pages
Archive/             Shared archive/viewer code and province folders
  Abra/              Province index, Artifacts/, and Values/
  Apayao/            Province index, Artifacts/, and Values/
  Benguet/           Province index, Artifacts/, and Values/
  Ifugao/            Province index, Artifacts/, and Values/
  Kalinga/           Province index, Artifacts/, and Values/
  Mountain Province/ Province index, Artifacts/, and Values/
Map/                 Province map
About Us/            About page
3D ASSETS/           Bundled artifact models
3D ASSETS VALUES/    Bundled cultural-value models
CORDI MAP ASSETS/    Map and province images
AUDIOASSETS/         Bundled audio
scripts/             Upload bundle build and model migration utilities
test/                Node API integration tests
vendor/              Pre-bundled browser Blob uploader
```

## Deployment notes

- Public archive and viewer pages poll for updates.
- A failed login is delayed, but serverless instances do not share attempt counters.
- Logout clears only the browser cookie; a copied session expires instead of being revoked immediately.
- Blob validation in the browser does not replace server-side upload-token restrictions.
- Archive writes use transactions and retain at most one deleted record for undo.
