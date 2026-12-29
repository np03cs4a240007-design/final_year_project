# EquipShare integration audit

Date: 27 October 2026. Scope: the whole repository (client, server, database, scripts) against the approved project requirements. Method: run every available check, trace the code paths, drive the real application in a browser as every role, fix the highest-impact defects, and re-run.

**Every result below was produced by a command that was actually run.** Nothing is reported as passing that was not executed.

## 1. What was run

| Check | Command | Result |
|---|---|---|
| Clean-database migration | `npm run test:isolated` step 1 (drop, create, migrate `equipshare_test`) | **17/17 migrations applied** to an empty database, on every run |
| Backend tests (dedicated test database) | `npm run test:isolated` | **196 tests, 196 passed, 0 failed**, on 3 consecutive runs (the last after all fixes and documentation changes). Baseline before fixes: 192/192 |
| Frontend unit tests | `npm run test:client` (Vitest, new) | **10 passed** |
| Lint | `npm run lint` (ESLint, new) | **0 errors, 0 warnings**. The first run found 7 errors and 6 warnings, all fixed |
| Production build | `npm run build` | **Succeeded** (Vite; single 545 kB JavaScript bundle, 169 kB gzipped, with Vite's chunk-size advisory) |
| Browser integration crawl, development | Headless Edge, 34 pages as anonymous visitor, renter, owner and admin. Records exceptions, console errors and API errors | 1 crash found (D5) and fixed. Rerun: no exceptions; only the expected responses listed below |
| Browser crawl, production mode | Same, 15 pages against `NODE_ENV=production`, with the server delivering `client/dist` | No exceptions, **0 CSP violations**, web font loaded |
| Production HTTP smoke test | `curl` against the production server | Page, client routes, assets and API served. Session cookie `HttpOnly; Secure; SameSite=Lax`; cross-site POST refused (403); CSP and HSTS headers present |

**Expected responses seen during the crawls:**
- `GET /api/auth/me` returns **401** for anonymous visitors. This is the "who am I?" check when no one is signed in.
- `POST /bookings/:id/handover/code` returns **409** `PICKUP_TOO_EARLY` for a booking 20 days ahead. The page explains this correctly.

**Not available:** there are no end-to-end browser tests in CI. The browser crawls and walkthroughs were run as scripts during the audit and module work; their screenshots are listed in section 9.

## 2. Requirements traceability matrix

Key to the "Evidence" column:
- **T**: automated test file in `server/tests` (or `client/src/utils/utils.test.js`)
- **B**: exercised in a real browser (walkthrough or audit crawl)
- **S**: screenshots in `docs/screenshots`

| # | Requirement | Implementation | Evidence | Status |
|---|---|---|---|---|
| A1 | Registration, login, logout, profile | `services/auth.service.js`, `session.service.js`, `user.service.js`; `LoginPage`, `RegisterPage`, `ProfilePage` | T `auth.test.js`, `authorization.test.js`; B crawl | Met |
| A2 | Owner listing create, edit, deactivate | `equipment.service.js`, `equipmentImage.service.js`; `ListingFormPage`, `OwnerDashboardPage` | T `equipment.test.js`, `audit-fixes.test.js` (D1); B crawl (edit page crash D5 fixed) | Met after D5 |
| A3 | Marketplace search; category, location and price filters | `marketplace.service.js`; `MarketplacePage` | T `marketplace.test.js`; B crawl (`/?category=power-tools&city=Lalitpur&maxRate=1000`) | Met |
| A4 | Booking creation, approval, rejection, cancellation | `booking.service.js`; `BookingPanel`, `BookingActions`, `BookingDetailPage` | T `bookings.test.js`, `audit-fixes.test.js` (D3) | Met after D3 |
| A5 | No overlapping or concurrent double bookings | Equipment row lock + locking overlap read (`availability.service.js`) | T `bookings.test.js`: 8 simultaneous overlapping requests give exactly 1 booking (5 rounds); simultaneous approvals give 1 | Met |
| A6 | Payment and security-deposit records | `payment.service.js`, `completion.service.js`; `PaymentPanel` | T `payments.test.js`, `handover.test.js` (completion); S module-6 #12 | Met (records only; no money moves) |
| A7 | QR pickup and return verification | `handover.service.js`; `HandoverCodePage`, `ScanPage`, `QrScanner` | T `handover.test.js` (18 tests); B real camera path via Chromium fake camera; S module-6 | Met |
| A8 | Server-generated pickup and return timestamps | `handover_events.verified_at` from `UTC_TIMESTAMP(3)`; the browser cannot send a time (strict schema) | T `handover.test.js` (timestamps checked against request time; extra fields refused); S module-6 log | Met |
| A9 | Before/after condition reports and photo retrieval | `condition.service.js`, `imageInspect.js`, `privateFiles.js`; `ConditionReportPage`, `ConditionReportsPanel` | T `condition.test.js` (10 tests: access, invalid files, wrong booking, SHA-256-checked downloads); S module-7 | Met |
| A10 | Ratings and reviews; no duplicates | `review.service.js`, `utils/ratings.js`; `BookingReviewPanel`, `ListingReviews` | T `reviews.test.js` (10 tests, including simultaneous duplicates); S module-8 | Met |
| A11 | Admin user management, listing moderation, issue reports | `admin.service.js`, `report.service.js`; `pages/admin/*`, `ReportProblemButton`, `MyReportsPage` | T `admin.test.js` (11 tests); B crawl; S module-9 | Met |
| A12 | Rental history and consistent booking status | Status history table; admin current/history split; completion rule; effective "expired" | T `bookings.test.js`, `handover.test.js`, `admin.test.js`, `audit-fixes.test.js` (D3) | Met after D3 (see limitation L3) |
| B1 | Authentication and role-based authorisation | `requireAuth` / `requireRole` on every route; `/api/admin/*` admin-only | T `authorization.test.js`, `admin.test.js` (every admin GET as anon, renter and owner) | Met |
| B2 | Object-level access control (bookings, listings, reports, payments, photos) | Each service checks the relationship against the database; non-parties get 404 | T `bookings`, `payments`, `condition` (cross-booking photo and report refused), `reviews`, `admin` (reports) | Met |
| B3 | Password hashing and secret management | bcrypt (cost 12); sessions store SHA-256 of the token; secrets only in `server/.env` (git-ignored); `SESSION_SECRET` checked in production | T `auth.test.js`; code review | Met |
| B4 | SQL injection protection | All values are `?` parameters. Every interpolated SQL fragment was reviewed: only constants, fixed column maps and placeholder lists | T `marketplace.test.js` (injection-like input); audit review (section 3) | Met |
| B5 | Input and file-upload validation | Strict Zod schemas (unknown fields refused); images validated from content, structure and dimensions, with metadata removed | T `condition.test.js`, `equipment.test.js`, `audit-fixes.test.js` (D1) | Met after D1 |
| B6 | QR token verification and replay protection | 256-bit token, hashed, 10-minute TTL, single use, replaced on reissue, 5-try manual lockout, unique constraints | T `handover.test.js` (expired, replaced, used, locked, concurrent) | Met |
| B7 | Rate limiting on sensitive endpoints | Login, register, password change, handover verify and code, **booking requests and reports (added, D4)** | T `auth.test.js` (login), `audit-fixes.test.js` (D4) | Met after D4 |
| B8 | CORS and cookie/CSRF configuration | CORS limited to `CLIENT_ORIGIN`; Origin check; HMAC CSRF header; `HttpOnly`, `SameSite=Lax`, `Secure` in production | T `auth.test.js` (CSRF and origin); production smoke test (cookie flags, cross-site POST refused) | Met |
| B9 | Exposure of personal information | Contact details only between parties of a confirmed booking; reviewers shown as "First L."; no password hashes or tokens in any response; private photos `no-store`; EXIF removed | T `auth.test.js` (public profile keys), `admin.test.js`, `reviews.test.js`, `condition.test.js`, `audit-fixes.test.js` | Met after D1 |
| B10 | No trust in client prices, timestamps, roles or statuses | Prices from the listing snapshot; server clock for handovers, reports and reviews; roles from the database; strict schemas refuse `status`, `ownerId`, `verifiedAt` and similar | T in `bookings`, `payments`, `handover`, `condition`, `reviews`, `auth` | Met |
| C1 | Frontend calls the real API; no mock data | All data through `client/src/api/*`; no fixtures in the client. Demo seed data is labelled "Demo data" | B crawl (34 pages, live API); code search | Met |
| C2 | Response shapes match the frontend | Exercised by the crawls and walkthroughs | B: one mismatch-type crash (D5) found and fixed | Met after D5 |
| C3 | Loading, empty and error states | Each page handles loading, error with retry, and empty states | B crawl and screenshots (empty review list, empty report list, error cards) | Met |
| C4 | Migrations apply from a clean database | `npm run test:isolated` drops and recreates the database every run | Run output: 17/17 applied | Met |
| C5 | Foreign keys and constraints valid | FKs throughout, `CHECK`s on amounts, periods, ratings, report and handover states | Migration run (MySQL validates every FK and `CHECK`); tests that try invalid inserts directly (`reviews.test.js`) | Met |
| C6 | Booking, payment, QR and condition transitions consistent | Shared lock order (equipment, booking, child rows); completion only when returned and settled; condition windows tied to handover events | T `handover.test.js` (end to end), `condition.test.js` (lifecycle), `reviews.test.js` (completed only) | Met |

## 3. Defects discovered

| ID | Severity | Area | Defect | How found |
|---|---|---|---|---|
| **D5** | **High** | Listing editing (A2) | `/owner/listings/:id/edit` crashed with `Cannot read properties of null (reading 'viewerCanManage')` whenever the category list loaded before the listing. Owners could not edit listings. The failure depended on timing, so earlier checks missed it | Browser crawl, as the owner |
| **D1** | **High** (privacy) | Listing photos (B5, B9) | Public listing photos were only checked by their first bytes and stored as uploaded. EXIF metadata (GPS location of the owner's home, device serial) was published, and truncated or corrupt files were accepted | Code trace of `equipmentImage.service.js` against the condition-photo pipeline |
| **D3** | Medium | Booking status consistency (A4, A12) | An approved booking that was never picked up stayed `approved` forever. The owner could not cancel after the start, the renter could not within 24 hours, and nothing closed it. It counted as a "current" booking indefinitely | Status-transition review |
| **D2** | Medium | Deployment | No production delivery path: Express did not serve the built client. Behind a reverse proxy every visitor would share one IP for rate limiting (no `trust proxy`). Helmet's default CSP would block `blob:` photo previews if the server delivered the page | Deployment walkthrough of `app.js` |
| **D4** | Low–medium | Rate limiting (B7) | `POST /bookings` had no rate limit. Pending requests hold dates for up to 48 hours, so mass requests could block listings. `POST /reports` had none either | Endpoint review |
| D6 | Low | Code quality | Lint (newly added): unused imports and variables (`MODE_LABELS`, `pool`, `reload`), unescaped apostrophes in JSX text, stale `eslint-disable` comments | `npm run lint` |
| D7 | Low (tooling) | Verification | No dedicated test-database runner (tests ran against the development database), no frontend tests, no linter | Repository inspection |

No SQL injection, broken authorisation, CSRF, session, QR-replay or price-trust defects were found.

## 4. Fixes applied

| ID | Fix | Files | Regression test |
|---|---|---|---|
| D5 | The edit page waits until both the categories and the listing have arrived (or failed) before rendering | `client/src/pages/owner/ListingFormPage.jsx` | Browser crawl rerun: page renders, no exceptions |
| D1 | Listing photos go through the same inspector as condition photos: type from content, structure (JPEG markers, PNG CRCs, WebP RIFF), dimensions, metadata removed; `INVALID_IMAGE` for broken files. The stored size is the cleaned size | `server/src/services/equipmentImage.service.js` | `audit-fixes.test.js` D1 |
| D3 | The owner may close an `approved` booking once its rental period has ended without a verified pickup (reason required; payment records follow the normal cancellation rule). Still refused while the period is running | `booking.service.js` (`cancelBooking`, `allowedActions`), `BookingActions.jsx`, `docs/api.md` | `audit-fixes.test.js` D3 |
| D2 | New `TRUST_PROXY` and `CLIENT_DIST_DIR`. The server can deliver `client/dist` with client-side route fallback; CSP allows `data:` and `blob:` images, Google Fonts, `blob:` media and nothing else; `Permissions-Policy` allows only the camera | `server/src/app.js`, `config/env.js`, `.env.example` | `audit-fixes.test.js` D2; production smoke test and production browser crawl |
| D4 | Booking requests: 60 per hour per network. Reports: 20 per hour | `middleware/rateLimits.js`, `routes/bookings.routes.js`, `routes/reports.routes.js` | `audit-fixes.test.js` D4 |
| D6 | All lint findings fixed. One useful comment removed by autofix was restored | several client files, `payment.service.js`, `errorHandler.js` | `npm run lint`: 0 problems |
| D7 | `npm run test:isolated` (refuses names not ending in `_test`), `npm run test:client` (Vitest, 10 tests), `npm run lint` (ESLint with React and Hooks rules) | `scripts/test-isolated.mjs`, `eslint.config.js`, `client/src/utils/utils.test.js`, `package.json` files | Ran as shown in section 1 |

## 5. Test results and remaining issues

**Backend:** 196/196 on the dedicated test database. The new audit regressions are in `audit-fixes.test.js`; the other files cover each module.
- **Authentication and authorisation:** `auth`, `authorization`, `admin`.
- **CRUD:** `equipment`, `bookings`, `payments`, `condition`, `reviews`, `admin`.
- **Booking overlap and concurrent attempts:** `bookings`.
- **Payment and deposit transitions:** `payments`, `handover`.
- **QR pickup and return:** `handover`.
- **Condition-report uploads and access:** `condition`.
- **Reviews and administration:** `reviews`, `admin`.

**Frontend:** 10/10. **Lint:** clean. **Build:** succeeded.

**Remaining failures:** none in the runs above. One earlier full run (during Module 8) had a burst of failures that has not recurred in more than 20 later runs. Its output was not captured, so its cause is unknown.

**Known limitations (not fixed; outside the approved scope or by design):**

| # | Limitation |
|---|---|
| L1 | Images are validated structurally, not decoded (there is no image codec on the server). A well-formed but undecodable file could pass |
| L2 | Listing photos uploaded *before* this audit were stored without metadata removal. The development database currently has none |
| L3 | An item that is never returned stays `active` (counted as overdue on the dashboard). There is no overdue or lost-item workflow, and administrators cannot cancel an active rental |
| L4 | Payment disputes are flags reviewed by administrators; there is no dispute workflow (out of scope by requirement) |
| L5 | Phones need HTTPS for the camera; the manual code works without it |
| L6 | Rate limits are kept in memory per server process. A multi-instance deployment would need a shared store |
| L7 | The seeded demo listings are `active` without photos (the seed has no real photos and creates no fake ones). The app normally requires a photo before publishing |
| L8 | The anonymous `GET /api/auth/me` returns 401 by design, which browsers log in the console |

## 6. Database setup and migrations

Requirements: **MySQL 8.0.16+**. MariaDB is not supported: the schema uses MySQL 8 collations and `CHECK`s.

```sql
-- As the MySQL root user (once)
CREATE DATABASE equipshare_dev  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE equipshare_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'equipshare'@'localhost' IDENTIFIED BY '<strong password>';
GRANT ALL PRIVILEGES ON equipshare_dev.*  TO 'equipshare'@'localhost';
GRANT ALL PRIVILEGES ON equipshare_test.* TO 'equipshare'@'localhost';
```

| Command | Effect |
|---|---|
| `npm run db:migrate` | Creates the database if missing and applies pending migrations in order. Each file's checksum is recorded in `schema_migrations`, and an edited applied migration is refused |
| `npm run db:status` | Lists each migration as applied or pending |
| `npm run db:reset -- --yes` | Development only: drop and re-apply everything (refused when `NODE_ENV=production`) |
| `npm run db:seed` | Development only: demo users and listings, all flagged `is_demo_data` |
| `npm run admin:create -- --email … --name "…"` | First administrator, with the password from `ADMIN_PASSWORD` |
| `npm run test:isolated` | Tests on `equipshare_test`, freshly migrated |

Migrations are forward-only files `001`–`017`. Several later files replace earlier placeholder tables that no code had written to (`013`, `014`, `015`, `016`, `017`); each explains why in its header.

## 7. Environment variables

All of them are documented in the README ("Environment variables") and in `server/.env.example`. In summary:

- **Required:** `DB_NAME`, `DB_USER`, `SESSION_SECRET` (random, at least 32 characters in production).
- **Usually set:** `DB_HOST`, `DB_PORT`, `DB_PASSWORD`, `PORT`, `CLIENT_ORIGIN`, `NODE_ENV`.
- **Production:**
  - `CLIENT_ORIGIN=https://<public host>`: used for CORS, the Origin check and QR links
  - `TRUST_PROXY=1` behind a proxy
  - `CLIENT_DIST_DIR=../client/dist` if the Node server delivers the frontend
  - `PAYMENT_SIMULATION_ENABLED` defaults to `false`
- **Tunable rules:**
  - Sessions and hashing: `SESSION_TTL_DAYS`, `BCRYPT_ROUNDS`
  - QR handover: `HANDOVER_TOKEN_TTL_MINUTES`, `HANDOVER_PICKUP_EARLY_MINUTES`
  - Condition reports: `CONDITION_PICKUP_GRACE_MINUTES`, `CONDITION_RETURN_GRACE_HOURS`
  - Reviews: `REVIEW_WINDOW_DAYS`
- **Storage:** `UPLOAD_DIR` (public listing photos) and `PRIVATE_UPLOAD_DIR` (condition evidence; never public, must not be inside `UPLOAD_DIR`). Both must be on persistent disk.
- **Tests:** `TEST_DB_NAME` (default `equipshare_test`, must end in `_test`).

## 8. Local startup

```powershell
npm install
copy server\.env.example server\.env   # then set DB_*, SESSION_SECRET
npm run db:start                        # only on this machine's no-admin MySQL setup
npm run db:migrate
npm run db:seed                         # optional demo data (clearly labelled)
npm run dev                             # API on :4000, web on :5173 (proxies /api and /uploads)
npm run check                           # optional: end-to-end connectivity check
```

Open http://localhost:5173. Demo accounts (development only): `renter@equipshare.test`, `owner.a@equipshare.test`, `owner.b@equipshare.test`, `admin@equipshare.test`, all with the password `DemoPass123!`.

## 9. Deployment

The application is a Node.js server plus MySQL, so any Linux or Windows host with Node 20.11+ and MySQL 8 works. The instructions below are for a single Linux VM, the simplest setup that keeps evidence files on persistent disk.

1. **Server software:** Node.js 22 LTS, MySQL 8.0/8.4, and nginx for TLS (Let's Encrypt).
2. **Code and build:**
   ```bash
   git clone <repo> /srv/equipshare && cd /srv/equipshare
   npm ci && npm run build
   ```
3. **Database:** create the database and user as in section 6 (without the `_dev`/`_test` databases), then run `NODE_ENV=production npm run db:migrate`. Do **not** run the seed script.
4. **`server/.env`:**
   ```env
   NODE_ENV=production
   PORT=4000
   CLIENT_ORIGIN=https://equipshare.example.edu
   TRUST_PROXY=1
   CLIENT_DIST_DIR=../client/dist
   DB_HOST=127.0.0.1
   DB_NAME=equipshare
   DB_USER=equipshare
   DB_PASSWORD=<secret>
   SESSION_SECRET=<48+ random bytes, base64url>
   UPLOAD_DIR=/var/lib/equipshare/uploads
   PRIVATE_UPLOAD_DIR=/var/lib/equipshare/private-uploads
   ```
   Keep the file readable only by the service user (`chmod 600`).
5. **First administrator:** `ADMIN_PASSWORD=… npm run admin:create -- --email admin@… --name "…"`.
6. **Process manager:** systemd unit running `node src/server.js` with `WorkingDirectory=/srv/equipshare/server`, `Restart=always`, as a non-root user.
7. **nginx:** TLS on 443, redirect 80 to 443, `client_max_body_size 45m` (8 photos × 5 MB plus form fields), and proxy everything to `http://127.0.0.1:4000` with `X-Forwarded-For` and `X-Forwarded-Proto`. The Node server delivers the page, `/api` and `/uploads`, and sets the security headers.
8. **HTTPS is required:** session cookies are `Secure` in production, and phone cameras need a secure page.
9. **Backups:** a nightly `mysqldump` of the database plus both upload folders. Condition-report evidence lives only in `PRIVATE_UPLOAD_DIR`, and each photo row stores the file's SHA-256 for later verification.
10. **Verify:** `curl https://<host>/api/health` should show `"migrations":{"pending":0}`. Then sign in as the administrator and open `/admin`.

## 10. Evidence for the academic evaluation

**Already captured** (in `docs/screenshots`, each folder with a `walkthrough-log.txt` of database rows and server timestamps):

| Folder | Shows |
|---|---|
| `module-6` (13 screens) | QR pickup and return end to end, real camera decoding, duplicate scan refused, wrong manual code, camera permission denied, server timestamps, completed booking |
| `module-7` (12 screens) | Condition report form, validation, invalid-file rejection with retry, upload progress, before/after side by side, correction trail, booking history |
| `module-8` (9 screens) | Empty review state, review form validation, published reviews, listing average and distribution, moderation hide with reason, author's view, marketplace rating |
| `module-9` (15 screens) | Report a problem, My reports, admin dashboard (desktop and mobile), report queue and resolution, listing and account suspension (history kept), bookings inspection, audit log, renter refused from the admin area |

**Still to capture** (not yet recorded as files; take them from the running app):

1. Registration with validation errors; login; logout; profile edit and password change.
2. Owner: create a listing with photos (preview, then publish); edit; deactivate.
3. Marketplace: keyword search, category, city and price filters, date availability, an empty-results state.
4. Booking request with the server-calculated price; owner approval; rejection; renter cancellation; the double-booking refusal message.
5. Payment records: fee paid, deposit held, deposit returned, renter confirmation, a dispute; the "simulated" label.
6. Terminal output of `npm run test:isolated` (backend tests, with the 17 migrations applied), `npm run test:client`, `npm run lint` and `npm run build`.
7. The production smoke test (`curl -I https://<host>/`) showing the security headers, and `/api/health` on the deployed host.
8. A database view (e.g. MySQL Workbench) of the `handover_events`, `condition_report_photos` (SHA-256), `admin_audit_logs` and `booking_status_history` rows for one completed rental.
