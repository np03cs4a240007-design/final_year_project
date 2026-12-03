# EquipShare

An equipment sharing and rental management system that connects equipment owners with renters. It covers listings, booking requests, availability, payment and deposit records, QR-verified pickup and return, condition reports, reviews and administration.

> **Status:** three parts are done:
> - **Foundation:** schema, migrations and a connectivity status page.
> - **Module 1, authentication and profiles:** register, log in and log out; server-side sessions; role-based authorisation; profile editing; password change.
> - **Module 2, listings:** an owner workspace to create, edit, photograph, publish and deactivate listings; administrator intervention with an audit log.
> - **Module 3, marketplace:** keyword and filter search with relevance sorting; category navigation; detail pages with an availability check and a price calculated on the server; login required before booking.
>
> - **Module 4, bookings:**
>   - booking requests with date and time ranges, and prices and deposits calculated on the server
>   - owner approval and rejection, and the cancellation policy
>   - expiring requests and a status history
>   - double-booking prevention by row locking, proven under concurrency
>
> - **Module 5, payment and deposit records:**
>   - separate rental-fee and deposit records, created on approval with snapshot amounts
>   - owner recording, labelled as manual or simulated (administrators cannot record that money was paid or refunded)
>   - renter confirmation and dispute
>   - a full audit trail
>
>   EquipShare does not move money.
>
> - **Module 6, QR pickup and return:**
>   - the renter shows a short-lived, single-use QR code (plus a manual fallback code)
>   - the listing owner scans it with the phone camera
>   - the server checks who is scanning, the booking, the status, the time window and the token, then records the event with its own clock
>   - `approved → active → returned → completed`; completion happens automatically once the payment records are settled
>   - duplicate and concurrent scans create one event
>   - refused attempts are logged
>
> - **Module 7, condition records:**
>   - before-pickup and after-return reports (grade, notes, 1–8 photos) by the renter and the owner, each stamped with the server time
>   - prompted inside the QR pickup and return screens
>   - shown side by side, with missing reports shown as missing, and listed in the booking history
>   - photos are checked from their content, stripped of location metadata, hashed, stored privately and served only to the booking's parties and admins
>   - reports can't be edited or deleted; corrections are appended
>
> - **Module 8, ratings and reviews:**
>   - the renter of a completed rental rates the equipment and the owner (1–5 stars, optional text), once each
>   - listing and owner averages and counts come only from stored, published reviews
>   - empty states instead of placeholder scores
>   - reviews can't be edited or deleted
>   - administrators hide or restore reviews with a reason, recorded in an audit trail
>
> - **Module 9, administration and reports:**
>   - a protected admin area with a dashboard counted from the database and a list of pending issues (open reports, deposit claims, disputes, failed refunds, overdue returns)
>   - searchable, paginated lists of users, listings, bookings, payment records, reports, reviews and the audit log
>   - account suspension and reactivation: signs the user out, keeps all history, and blocks self-suspension and suspending the last admin
>   - listing moderation on a listing detail page: approve, reject (remove from the marketplace) or restore, each with a confirmed reason
>   - a disputes and refunds queue; administrators decide deposit claims and record a decision on disputed records without changing the amount, status or history
>   - report pages show the linked booking's condition reports and payment records as evidence
>   - problem reports from renters and owners, reviewed by admins with recorded notes and outcomes (no automated resolution)
>   - every admin change in the audit log
>
> - **Maps and nearby equipment:**
>   - a list view / map view toggle on the marketplace (Leaflet with OpenStreetMap tiles), with a plain list of the same results beside the map
>   - nearby search around the device's location (asked only when "Use my location" is pressed), a searched place, a city, or a point clicked on the map; radius, category, price and "available for these dates" filters; distances calculated by MySQL (`ST_Distance_Sphere`)
>   - owners set an optional pickup point and private address; the public only ever sees an approximate area (about 1 km), and the exact point is shared with the renter once a booking is confirmed (copied at approval)
>   - place search through the server, following the OpenStreetMap Nominatim usage policy; no API keys in the frontend

## Interface

- **Navigation.** Phones and tablets have a fixed bottom bar (Explore, Map, Bookings, My Equipment, Profile), within thumb reach and clear of the device's safe area; wide screens have a header with the same destinations, "List equipment", the theme menu and an account menu. The destinations depend on the role: renters have no "My Equipment", administrators get "Admin", guests get "Log in". Hiding links is only a convenience; the API checks every permission.
- **Workspaces.** The owner workspace (overview, listings, bookings and rentals, availability, payments and deposits, QR scanning) and the administration area use a sidebar that collapses to icons on wide screens and becomes a row of tabs on phones.
- **Themes.** Light, dark or system (follow the device), chosen in the header menu or on the profile page. Guests' choice is kept in the browser; signed-in users' choice is saved to their account (`PATCH /api/users/me/preferences`) and applied after login on any device. Colours are CSS variables (`client/src/index.css`) behind the usual Tailwind class names, with both themes designed separately and contrast checked (text at least 4.5:1, form field outlines at least 3:1). `client/public/theme-init.js` sets the theme before the first paint, so there is no flash of the wrong theme; it is a separate file because the Content Security Policy blocks inline scripts. QR codes stay dark-on-white in the dark theme so they scan reliably.
- **Icons.** [Lucide](https://lucide.dev) (`lucide-react`), used consistently with text labels.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite 5, Tailwind CSS 3, React Router |
| Backend | Node.js (>= 20.11), Express 4 |
| Database | MySQL 8.0.16+ via `mysql2` (connection pool, parameterised queries) |
| Tests | Node's built-in test runner (`node --test`) + Supertest |

MariaDB, including the version bundled with XAMPP, is **not supported**: the schema uses MySQL 8 collations and `CHECK` constraints.

## Prerequisites

- Node.js 20.11 or newer (22 LTS recommended), which includes npm
- MySQL Community Server 8.0.16 or newer, running locally
- Git

## Setup from a fresh checkout

Commands are given for PowerShell (Windows). macOS and Linux equivalents are noted.

```powershell
# 1. Get the code and install dependencies for both client and server
git clone <repository-url> EquipShare
cd EquipShare
npm install

# 2. Create your local environment file and edit the DB_* values
Copy-Item server/.env.example server/.env      # macOS/Linux: cp server/.env.example server/.env
```

**3. Create a MySQL user for the app** (once). In MySQL Workbench or the `mysql` client, logged in as root:

```sql
CREATE USER 'equipshare'@'localhost' IDENTIFIED BY 'choose-a-password';
GRANT ALL PRIVILEGES ON equipshare_dev.* TO 'equipshare'@'localhost';
```

Put the same user name and password into `server/.env`. Also replace `SESSION_SECRET` with a long random value:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

```powershell
# 4. Create the database and apply all migrations
npm run db:migrate

# 5. (Optional) Add clearly labelled development demo data
npm run db:seed

# 6. Start the backend (port 4000) and frontend (port 5173) together
npm run dev
```

Open <http://localhost:5173>. The **System status** page should show the API as reachable, the database as connected and 0 pending migrations.

```powershell
# 7. In a second terminal, while `npm run dev` is running
npm run check     # Node version, .env, API health, frontend -> backend via proxy
npm test          # backend tests (the health test needs the migrated database)
npm run build     # production build of the frontend
```

### Local MySQL without admin rights (this development machine)

On this machine MySQL 8.4 runs as a normal user process rather than as a Windows service:

- Data, configuration (`my.ini`) and the error log are in `%LOCALAPPDATA%\EquipShare-MySQL`.
- It listens on `127.0.0.1:3306` only.
- It does **not** start with Windows. After a reboot, run `npm run db:start` before `npm run dev`.
- The root password is in `%LOCALAPPDATA%\EquipShare-MySQL\root-password.txt`. Move it to a password manager and delete the file.
- To stop the server, end the `mysqld` process in Task Manager, or run `Stop-Process -Name mysqld`.

## Scripts (run from the project root)

| Script | What it does |
|---|---|
| `npm run dev` | Starts the API (nodemon) and the Vite dev server together |
| `npm run dev:server` / `npm run dev:client` | Starts one side only |
| `npm run db:start` | Starts the no-admin local MySQL process, if it is not already running (Windows) |
| `npm run db:migrate` | Creates the database if it is missing and applies pending migrations |
| `npm run db:status` | Lists each migration as applied or pending |
| `npm run db:reset -- --yes` | **Development only.** Drops the database and re-applies every migration from scratch |
| `npm run db:seed` | **Development only.** Inserts demo users and listings marked `is_demo_data = 1` |
| `npm run admin:create -- --email <email> --name "<name>"` | Creates an administrator. The password is read from `ADMIN_PASSWORD` (see below) |
| `npm run admin:create -- --email <email> --promote` | Makes an existing account an administrator |
| `npm test` | Runs the backend tests against the database in `server/.env` |
| `npm run test:isolated` | **Recommended.** Drops, recreates and migrates the dedicated `equipshare_test` database (or `TEST_DB_NAME`), then runs the backend tests there |
| `npm run test:client` | Runs the frontend unit tests (Vitest) |
| `npm run lint` | ESLint over the client, server and scripts |
| `npm run build` | Builds the frontend into `client/dist` |
| `npm run check` | End-to-end setup check (needs `npm run dev` running) |

## Environment variables

`server/.env` (required). Copy it from `server/.env.example`.

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | `development` | `production` disables the reset and seed scripts |
| `PORT` | `4000` | API port |
| `CLIENT_ORIGIN` | `http://localhost:5173` | The site's public origin: allowed by CORS and the Origin check, and used in QR links. In production, the public `https://` address |
| `TRUST_PROXY` | (unset) | Production behind a reverse proxy only: `1` (one hop) or `loopback`, so rate limits see each visitor's address |
| `CLIENT_DIST_DIR` | (unset) | Production only: path (relative to `server/`) of the built frontend for this server to deliver, e.g. `../client/dist` |
| `DB_HOST` / `DB_PORT` | `localhost` / `3306` | MySQL server |
| `DB_USER` / `DB_PASSWORD` | (none) | MySQL credentials (`DB_USER` is required) |
| `DB_NAME` | (none, required) | Database name; letters, numbers and `_` only |
| `DB_CONNECTION_LIMIT` | `10` | Pool size |
| `SESSION_SECRET` | (none, required) | Derives CSRF tokens. In production it must be random and at least 32 characters |
| `SESSION_TTL_DAYS` | `7` | Login session lifetime |
| `BCRYPT_ROUNDS` | `12` | Password hashing cost |
| `PAYMENT_SIMULATION_ENABLED` | `true` (`false` in production) | Allows payment records labelled "simulated" for demonstrations |
| `HANDOVER_TOKEN_TTL_MINUTES` | `10` | How long a pickup/return code (QR and manual) stays valid. Each code works once |
| `HANDOVER_PICKUP_EARLY_MINUTES` | `60` | How early before the agreed start a pickup may be verified. Pickup closes at the agreed end |
| `CONDITION_PICKUP_GRACE_MINUTES` | `30` | How long after the QR pickup a before-pickup condition report can still be added |
| `CONDITION_RETURN_GRACE_HOURS` | `24` | How long after the QR return an after-return condition report can still be added |
| `REVIEW_WINDOW_DAYS` | `90` | How long after completion the renter can review a rental |
| `PRIVATE_UPLOAD_DIR` | `private-uploads` | Private storage for condition-report photos, relative to `server/`. Never served statically; must not be inside `UPLOAD_DIR` |
| `UPLOAD_DIR` | `uploads` | Public image storage folder (listing photos), relative to `server/` |
| `GEOCODER_USER_AGENT` | (unset: place search off) | Identifies this app to the geocoding service, as the Nominatim usage policy requires, e.g. `EquipShare/0.1 (contact: you@example.com)`. Without it place search answers 503 and the page offers the city list and map clicks instead |
| `GEOCODER_URL` | `https://nominatim.openstreetmap.org/search` | A Nominatim-compatible search endpoint (for example your own instance) |
| `MAP_TILE_ORIGIN` | `https://tile.openstreetmap.org` | Tile server origin allowed in the CSP when this server delivers the built frontend. Must match `VITE_MAP_TILE_URL` |

`client/.env` (optional). Copy it from `client/.env.example`.

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | `/api` | Base path for API requests from the browser |
| `VITE_API_PROXY_TARGET` | `http://localhost:4000` | Where the Vite dev server forwards `/api` |
| `VITE_MAP_TILE_URL` | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | Map tile URL template. No keys: use a provider whose terms allow your traffic |
| `VITE_MAP_ATTRIBUTION` | OpenStreetMap contributors | Attribution shown on every map (required by the tile provider) |

### Maps and place search

- **Tiles.** The default is the OpenStreetMap Foundation's tile server, which is fine for development and light use but has a [usage policy](https://operations.osmfoundation.org/policies/tiles/) that forbids heavy use. For a real deployment, switch `VITE_MAP_TILE_URL` (and `MAP_TILE_ORIGIN`) to a tile provider or your own server. The attribution must stay visible.
- **Place search** uses [Nominatim](https://operations.osmfoundation.org/policies/nominatim/): at most one request per second, an identifying User-Agent, cached results, no autocomplete. The server enforces all of this; set `GEOCODER_USER_AGENT` to turn it on.
- **Privacy.** Exact pickup points and addresses never appear in public responses. Searchers' locations are rounded to about 100 m in the browser, sent only as query parameters, and never stored or logged.
- **Sample data.** `npm run db:seed` gives the demo listings sample pickup points at public neighbourhood centres (Jawalakhel Chowk, New Baneshwor, Lakeside…). They are flagged as demo data and their address says "Sample pickup point (demo data)". Real listings have no coordinates until their owner sets them.

## Project structure

```
EquipShare/
├── package.json              npm workspaces (client, server) and root scripts
├── scripts/check-setup.mjs   end-to-end setup check
├── docs/database.md          ER diagram, relationships and design decisions
├── docs/api.md               API reference (endpoints, errors, auth, rate limits)
├── client/                   React + Vite + Tailwind frontend
│   ├── index.html
│   ├── vite.config.js        dev server, /api proxy to the backend
│   ├── tailwind.config.js    EquipShare colour palette and font
│   └── src/
│       ├── api/              API client (fetch wrapper) and one file per resource
│       ├── components/       shared UI: form fields, messages, route guards
│       ├── context/          AuthContext (who is signed in)
│       ├── hooks/            useAuth, data-loading hooks (loading / success / error state)
│       ├── layouts/          page shell and role-aware navigation config
│       ├── pages/            one component per route
│       └── utils/            formatting (NPR, Nepal time), validation, role labels
└── server/                   Express API
    ├── .env.example
    ├── uploads/              local image storage (contents git-ignored)
    ├── tests/                node:test + Supertest
    └── src/
        ├── app.js            builds the Express app (used by tests)
        ├── server.js         starts the HTTP server
        ├── config/env.js     loads and validates environment variables
        ├── controllers/      HTTP layer: read the request, call a service, send JSON
        ├── services/         business logic and database queries
        ├── routes/           URL to controller mapping, mounted under /api
        ├── middleware/       auth (requireAuth, requireRole), CSRF/origin, validation, rate limits, errors
        ├── validation/       Zod request schemas (strict: unknown fields are rejected)
        ├── cli/              trusted admin provisioning
        ├── utils/            AppError, asyncHandler
        └── db/
            ├── pool.js       MySQL connection pool (UTC, decimal-safe)
            ├── migrator.js   migration runner
            ├── migrations/   versioned schema files NNN_description.sql
            ├── seeds/        optional development demo data (not migrations)
            └── cli/          migrate / reset / seed commands
```

## API

[docs/api.md](docs/api.md) has the full reference: request and response shapes, error codes, the authentication design and the rate limits.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | none | API, database and migration status |
| POST | `/api/auth/register` | none | Create a renter or owner account and sign in |
| POST | `/api/auth/login` | none | Sign in (rate-limited) |
| POST | `/api/auth/logout` | session | End the session on the server |
| GET | `/api/auth/me` | session | Current account and CSRF token |
| PATCH | `/api/users/me/profile` | session | Update own profile fields |
| PUT | `/api/users/me/password` | session | Change password; signs out other sessions |
| GET | `/api/users/:id` | session | Another member's public profile |
| GET | `/api/categories` | none | Active equipment categories |
| GET | `/api/equipment` | none | Search active listings: keywords, category, city, condition, price range, dates; relevance, newest or price sort; pages |
| GET | `/api/equipment/:id/availability` | none | Check one listing for a date range, with a price quote calculated on the server |
| GET | `/api/equipment/:id` | none | Listing details. Non-public listings are visible only to their owner or an admin |
| POST | `/api/equipment` | owner | Create a listing (always a draft owned by the caller) |
| PATCH | `/api/equipment/:id` | owner of the listing, or admin | Edit listing fields |
| PATCH | `/api/equipment/:id/status` | owner of the listing, or admin | Publish, deactivate, or suspend (admin only) |
| POST | `/api/equipment/:id/images` | owner of the listing, or admin | Upload photos (multipart field `photos`) |
| DELETE | `/api/equipment/:id/images/:imageId` | owner of the listing, or admin | Remove a photo |
| GET | `/api/owner/equipment` | owner | Own listings with status counts |
| POST | `/api/bookings` | renter | Request a booking for `[startAt, endAt)`; price calculated and stored on the server |
| GET | `/api/bookings/mine` | renter | Own booking requests and rentals |
| GET | `/api/owner/bookings` | owner | Bookings on own listings |
| GET | `/api/bookings/:id` | renter, listing owner or admin | Booking details, history and permitted actions |
| POST | `/api/bookings/:id/approve` | listing owner | Approve a pending request (rechecked under a lock) |
| POST | `/api/bookings/:id/reject` | listing owner | Decline a pending request |
| POST | `/api/bookings/:id/cancel` | renter, listing owner or admin | Cancel, following the cancellation policy |
| GET | `/api/bookings/:id/payments` | renter, listing owner or admin | Payment and deposit records, history and permitted actions |
| POST | `/api/payments/:id/actions` | owner or admin record; renter confirms or disputes | Record a payment, deposit, refund or return (manual or simulated) |
| POST | `/api/bookings/:id/handover/code` | the booking's renter | Open a pickup or return code (the server picks the stage); returns the QR payload and manual code |
| POST | `/api/handovers/preview` | listing owner of the code's booking | Check a scanned or typed code without recording anything |
| POST | `/api/handovers/confirm` | listing owner of the code's booking | Verify the code and record the pickup or return with the server's timestamp |
| GET | `/api/bookings/:id/condition-reports` | renter, listing owner or admin | Before-pickup and after-return reports of both parties, the windows, and what the viewer may do |
| POST | `/api/bookings/:id/condition-reports` | renter or listing owner | Submit a report (multipart: stage, grade, notes, photos) |
| POST | `/api/bookings/:id/condition-reports/:reportId/amendments` | the report's submitter | Append a correction (the original is unchanged) |
| GET | `/api/bookings/:id/condition-photos/:photoId` | renter, listing owner or admin | Stream a private evidence photo (`no-store`, SHA-256 header) |
| GET | `/api/bookings/:id/reviews` | renter, listing owner or admin | This booking's reviews, their moderation status, and what the renter may still review |
| POST | `/api/bookings/:id/reviews` | renter of a completed booking | Review the `equipment` or the `owner` (1–5, optional comment), once each |
| GET | `/api/equipment/:id/reviews` | none | Published reviews of a listing, its average and distribution, and the owner's average |
| GET | `/api/admin/reviews` | admin | Review moderation queue |
| POST | `/api/admin/reviews/:id/moderation` | admin | Hide or restore a review, with a reason (audit-logged) |
| POST | `/api/reports` | renter or owner | Report a problem with a booking, a listing or a person you have a booking with |
| GET | `/api/reports/mine` | renter or owner | Your reports and their outcome |
| GET | `/api/admin/dashboard` | admin | Counts of users, listings, bookings, rentals, reports, payments and reviews, from the database |
| GET | `/api/admin/users`, `/api/admin/users/:id` | admin | Search accounts; account details with current and past bookings, reports and audit entries |
| POST | `/api/admin/users/:id/suspend`, `/reactivate` | admin | Suspend (signs out, keeps history) or reactivate, with a reason |
| GET | `/api/admin/listings`, `/bookings`, `/payments` | admin | Inspection lists with search, filters and pages |
| GET | `/api/admin/reports`, `/api/admin/reports/:id` | admin | Report queue and details |
| POST | `/api/admin/reports/:id/status` | admin | Change a report's status or add a note (audit-logged) |
| GET | `/api/admin/audit-logs` | admin | The audit log, filterable by record type, record, action and admin |

## Authentication and security

- **Sessions:** the server keeps sessions in `user_sessions`. The browser holds only a random token, in an HttpOnly, SameSite=Lax cookie that is Secure in production. Logging out deletes the session row, so the cookie stops working immediately.
- **CSRF:** change requests need the `X-CSRF-Token` header and an allowed `Origin`.
- **Passwords:** hashed with bcrypt. A login for an unknown email gets the same response and takes the same time as a wrong password.
- **Mass assignment:** request schemas are strict. Unknown fields such as `role` or `accountStatus` are rejected.
- **Authorisation** is enforced in Express middleware (`requireAuth`, `requireRole`). The frontend route guards only improve the experience.

**Administrator accounts** can't be created through the website. Create one from the server, with the password in an environment variable so it stays out of shell history:

```powershell
$env:ADMIN_PASSWORD = 'a-strong-password-1'
npm run admin:create -- --email admin@example.com --name "Site Administrator"
Remove-Item Env:ADMIN_PASSWORD
```

## Tests

Use the **dedicated test database**: `npm run test:isolated` drops, recreates and migrates `equipshare_test` from an empty database, then runs every backend test there, so your development data is never touched. It refuses any database name that does not end in `_test`. One-time setup, as the MySQL root user:

```sql
CREATE DATABASE equipshare_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
GRANT ALL PRIVILEGES ON equipshare_test.* TO 'equipshare'@'localhost';
```

`npm test` runs the same tests against the database in `server/.env`. Test accounts use reserved `*-test.invalid` domains (`auth`, `equipment`, `marketplace`, `booking`, `payment`, `handover`, `condition`, `review`, `admin`, `audit`, `deposit`). They are deleted afterwards, together with their listings and photo files. If a run is interrupted, clean up with `node server/src/db/cli/cleanup-test-users.js`.

Frontend unit tests: `npm run test:client` (Vitest; formatting, Nepal time, QR token parsing, photo checks, labels). Lint: `npm run lint`.

The full audit (requirements traceability, defects, results, deployment) is in [docs/AUDIT.md](docs/AUDIT.md).

| File | Covers |
|---|---|
| `tests/app.test.js` | 404 and invalid-JSON handling, health endpoint |
| `tests/migrations.test.js` | Migration file naming and checksum normalisation |
| `tests/auth.test.js` | Registration, duplicates, login, invalid credentials, rate limiting, suspension, unauthenticated access, role escalation, mass assignment, profile ownership and privacy, CSRF and origin checks, logout invalidation, password change invalidation |
| `tests/authorization.test.js` | `requireRole` and `requireAuth` behaviour for each role |
| `tests/equipment.test.js` | Owner creates and edits listings; the browser can't supply `ownerId`; another owner is blocked; admin intervention is audit-logged; invalid prices and deposits, unknown categories, disguised and oversized uploads are rejected; publishing needs a photo; inactive and draft listings are hidden from search; deactivation keeps bookings; only active listings are bookable; date-availability flags; owner counts |

| `tests/marketplace.test.js` | Keyword search (title and description, every word, relevance order, literal `%`/`_`, injection-like input); category + location; combined price range; condition lists; newest/price sorts and pagination metadata; inactive, draft and suspended-owner listings hidden; no owner contact data; 15 invalid-filter cases → 400; availability (free, blocked, approved vs pending bookings, rental-length limits, past dates, hidden listings) and exact price quotes |

| `tests/bookings.test.js` | Server-side price and deposit; client-supplied prices rejected; invalid periods (end before or equal to start, past, no zone, seconds, too long, listing limits); unbookable listings; owners and admins can't book; owner can't book own listing; non-overlapping and back-to-back bookings succeed; overlapping, contained and covering requests rejected; owner blocks; **8 simultaneous overlapping requests → exactly 1 succeeds (5 rounds)**; simultaneous non-overlapping requests all succeed; **simultaneous approvals → exactly 1 approved**; approval re-checks blocks; rejected, cancelled and expired requests free their dates; unauthorised and self approval rejected; decided requests can't be re-decided; privacy of bookings; renter, owner and admin cancellation rules and audit log; price snapshot; lists |

| `tests/payments.test.js` | Records created on approval from the snapshot (none for pending requests or zero deposits); owner records payments with method, reference and mode; amount mismatches rejected; statuses and card numbers can't be submitted; failed → paid; simultaneous recording → exactly 1 succeeds; renters can't mark their own fee paid or deposit held/returned; other users get 404; admin-only cancel is audit-logged; deposit transitions (not before held, not before rental end, returned is final, partial or full retention rules); renter confirm and dispute; privacy; booking cancellation cancels unpaid records, keeps paid ones for refund and frees the dates |

| `tests/deposit.test.js` | Deposit workflow: **normal return and refund** (blocked until QR return and the owner's inspection, a renter's report doesn't count, never while the item is out; manual refund needs a method; booking completes on the confirmed refund); renters cannot release, confirm refunds or decide; **damaged equipment** (a damaged inspection auto-opens a claim, nothing deducted; proposal over the deposit refused; only the renter accepts, and only the exact current amount; refund of the remainder → partly kept); admin decision with note, audit-logged; keeping the whole deposit closes it without a refund; a withdrawn claim gives a full refund; **cancelled booking** releases without return or inspection; **failed refund** recorded with a reason and retried (simulated, `SIM-` reference); **repeated and simultaneous refunds**: 3 releases at once → 1, 2 completions at once → 1, the database refuses a second active refund; card numbers and invented fields refused; client amounts ignored |


| `tests/handover.test.js` | **End to end:** API request → owner approval → pickup refused too early → pickup by QR → active → deposit return refused while out → return by manual code → returned (deposit outstanding) → deposit settled → completed, with server timestamps checked against the request time. Also: one event per valid pickup and return; late returns flagged; wrong-booking QR and manual code rejected; unauthenticated (401); other owners, other renters, the renter and admins can't confirm (403); refusals logged without the token and not consuming it; duplicate pickup and return → 409 with the original event; return before pickup; browser can't send stage, time or status; only hashes stored; expired, unknown, malformed and replaced tokens; manual code lockout after 5 wrong attempts; **6 simultaneous confirmations → exactly 1 event**; pickup windows; second rental blocked while the previous one is out; cancelled and pending bookings |

| `tests/condition.test.js` | **Full lifecycle:** both parties report before pickup, QR pickup, renter reports while the item is out, QR return, owner reports after return; all four visible to both parties and admins, matched to the handover times, and in the booking history in time order. Also: outsiders 404 for reports and photos; signed out 401; admins read but can't submit; photos not reachable via `/uploads` and storage paths never sent; invalid files rejected with nothing stored (text as `.jpg`, SVG, truncated or CRC-corrupted PNG, cut JPEG, oversized dimensions, over 5 MB, 9 files, none, wrong field, one bad among good); EXIF GPS and PNG text removed with image data intact; reports, photos and corrections can't be attached to or read through another booking; client can't set booking, submitter or time; closed stages refused (too early, return before pickup, after the grace periods); second submission refused without replacing anything or leaving files; no edit or delete routes; corrections appended by the submitter only; repeated downloads match the recorded SHA-256; simultaneous duplicate submissions leave one report and no stray files |

| `tests/reviews.test.js` | Renter of a rental completed through QR pickup, QR return and settled payments reviews the equipment and the owner; public summary, listing details, marketplace and owner profile averages match the stored reviews (no reviews gives no average); pending, approved, active, returned, rejected, cancelled and expired bookings refused; review window closes; duplicates refused, also when simultaneous; other renters and owners 404, the listing owner 403 (also for a self-booking, and the database `CHECK`), admin 403, signed out 401; client can't set reviewer, booking, status or date; no edit or delete routes; only admins moderate; ratings 0, 6, −1, 3.5, "4", null, "five", true and 100 refused (and by the database); reviewing changes nothing in the booking, history or payments; hide and restore need a reason, keep the content, update lists and averages, show the author the reason, and are audit-logged |

| `tests/admin.test.js` | Every admin endpoint refuses signed-out (401), renter and owner (403) requests; no password hashes or session tokens in admin responses; dashboard figures equal direct counts in the same database snapshot; search, filters, pagination and empty results; unknown filters refused; suspending an owner (reason required) ends their session, refuses login, hides and blocks their listing, and changes no booking, condition or listing record; reactivation restores access; both actions audit-logged with open-booking and session counts; self-suspension refused; two admins suspending each other at once: exactly one succeeds; listing suspension with a reason keeps bookings and condition history and the owner cannot undo it; booking and payment inspection with current/history split; reports about bookings, listings and people, with refusals (no relationship, not a party, self, own listing, admin, duplicate, bad input); admin notes, status transitions, outcome shown to the reporter (internal notes not), reopening; suspended users cannot file reports; audit entries carry admin, action, record, reason and time |

| `tests/audit-fixes.test.js` | Regressions for the integration audit: listing photos stripped of metadata and broken images refused; production delivery (client routes, CSP, camera policy); owner can close a booking whose period ended without a pickup, but not while it runs; booking-request and report rate limits |

| `tests/transaction.test.js` | Deadlock victims are retried (up to 3 attempts); other errors are not |

Last run (deposit workflow, on the dedicated test database migrated from empty, 18 migrations): **205 backend tests, 205 passed, 0 failed**, on 2 runs in a row; **10 frontend tests passed**; lint clean; production build succeeded. See also [docs/AUDIT.md](docs/AUDIT.md).

**Camera scanning needs a secure context:** `localhost`, or HTTPS. On a phone that opens the dev server by LAN IP over plain `http://`, browsers block the camera. The scanner says so, and the manual code works instead.

## Conventions

- **Money:** `DECIMAL(10,2)` in NPR. The API sends amounts as strings, and the UI formats them as `Rs. 1,50,000`.
- **Time:** stored in UTC and shown in Nepal time (Asia/Kathmandu, UTC+05:45). Booking dates are calendar dates (`YYYY-MM-DD`).
- **Payments:** EquipShare records payments and deposits. It **does not transfer money**.
  - Records are made by the owner, who received the money, or by an admin, and each is labelled "Manual record" or "Simulated".
  - The renter can't mark their own payment paid or their own deposit returned. They confirm or dispute refund and deposit outcomes instead.
  - Amounts must equal the booking snapshot.
  - No card or bank credentials are stored. The authorisation table is in [docs/api.md](docs/api.md#payments-and-deposits).
- **Images:** saved as files under `server/uploads/equipment/<listing id>/` with random file names, and served at `/uploads/...`.
  - The database stores the relative path, the type and the size, never the image bytes.
  - The type is detected from the file's own bytes, never from its name or the browser's MIME type. Only JPEG, PNG and WebP are accepted.
  - Limits: 5 MB per photo and 8 photos per listing.
  - **Known limitation:** photos are stored unmodified, so camera EXIF metadata, including GPS position, is kept. Stripping it needs an image-processing library such as `sharp`, which is planned for production.
- **Listing lifecycle:** `draft` → `active` (publishing needs a photo) ⇄ `inactive`. Only an admin can set `suspended`. Listings are never deleted, and changing their status never changes bookings.
- **Booking periods:** half-open `[start, end)` in UTC, in whole minutes, shown in Nepal time. A rental may start exactly when another ends.
- **Booking price:** every started 24-hour period is charged as one day. Amount = daily rate × days, calculated in whole paisa, so no rounding happens. The amount is stored on the booking as a snapshot.
- **What blocks availability:** `approved` and `active` bookings, `pending` requests until they expire (48 hours, or the pickup time if sooner), and owner blocks. Rejected, cancelled and expired requests don't block. The full policy is in [docs/api.md](docs/api.md#bookings).
- **Schema changes:** always add a new migration file. Never edit one that has already been applied. The runner checks checksums and refuses edited files.

## Development demo data

`npm run db:seed` creates four demo accounts and nine demo listings (power tools, construction, photography, audio and outdoor equipment). It creates no bookings, payments, reviews or reports. Every demo row has `is_demo_data = 1`.

| Role | Email |
|---|---|
| Owner | `owner.a@equipshare.test` |
| Owner | `owner.b@equipshare.test` |
| Renter | `renter@equipshare.test` |
| Admin | `admin@equipshare.test` |

All four accounts use the development-only password `DemoPass123!`. The seed refuses to run when `NODE_ENV=production`.

### Sample catalogue (100 listings with photos)

`npm run db:seed:catalogue` adds 100 sample listings (20 in each category) from `server/src/db/seeds/demo-catalogue.js`, owned by 15 demo owner accounts (`o1.owner@equipshare.test` … `o15.owner@equipshare.test`, same password) in Kathmandu, Lalitpur, Bhaktapur, Pokhara, Bharatpur, Butwal, Biratnagar, Dharan and Hetauda. Each listing has a price, deposit, condition, rental limits, specifications, a description, a sample pickup point near a public neighbourhood centre and, for 93 of them, a photo (no suitable free photo was found for the other 7; they show the app's "No photo yet" placeholder). Every row is marked `is_demo_data = 1` and labelled "Demo" in the app.

- `npm run db:seed:catalogue -- --replace --yes` first **removes every listing** with all its bookings, payment records, condition reports, reviews and photo files (problem reports about people and the admin audit log are kept). Back up the database first.
- Photos are from [Wikimedia Commons](https://commons.wikimedia.org), **public domain or CC0 only** (no attribution required). `server/src/db/seeds/catalogue-images/credits.json` records the source page, author and licence of each one. `node scripts/fetch-catalogue-images.mjs` downloads missing photos (it identifies itself and waits when Wikimedia asks it to); `--only=key --pick=N` swaps a photo for another candidate.
- Photos go through the same checks as an owner's upload (file type, structure, metadata stripped). `node scripts/check-catalogue-images.mjs` runs those checks on every photo before seeding and confirms each has a credits entry.
- The landing page's category tiles (`client/public/images/categories/`) are copies of six of these photos, metadata stripped; their credits are in `credits.json` beside them.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Status page: *Database unavailable (ECONNREFUSED)* | MySQL is not running. Start the `MySQL80` service, or check `DB_HOST` and `DB_PORT` |
| *ER_ACCESS_DENIED_ERROR* | `DB_USER` or `DB_PASSWORD` in `server/.env` is wrong |
| *ER_BAD_DB_ERROR* | Run `npm run db:migrate` |
| *Unknown collation utf8mb4_0900_ai_ci* | You are on MariaDB or MySQL 5.7. Install MySQL 8 |
| *Migration … was changed after it was applied* | Revert the edit and add a new migration. In development you can instead run `npm run db:reset -- --yes` |
| Port 5173 or 4000 already in use | Stop the other process, or change `PORT` and `VITE_API_PROXY_TARGET` |
