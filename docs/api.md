# EquipShare API reference

Base path: `/api`. All request and response bodies are JSON.

## Conventions

### Errors

Every error has the same shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields need attention.",
    "details": [{ "field": "email", "message": "Enter a valid email address, for example name@example.com." }]
  }
}
```

`details` appears only on field-level errors. The frontend shows each `message` next to its `field`.

| Status | Codes |
|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_JSON`, `WRONG_PASSWORD`, `NO_PHOTOS`, `UNSUPPORTED_FILE_TYPE`, `TOO_MANY_PHOTOS`, `AMOUNT_MISMATCH`, `HANDOVER_CODE_INVALID` |
| 401 | `AUTH_REQUIRED` (not signed in or session ended), `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN` (wrong role), `NOT_LISTING_OWNER`, `OWN_LISTING`, `SELF_APPROVAL`, `PAYMENT_ACTION_FORBIDDEN`, `ACCOUNT_SUSPENDED`, `CSRF_INVALID`, `ORIGIN_NOT_ALLOWED`, `HANDOVER_NOT_PARTICIPANT`, `HANDOVER_OWNER_MUST_SCAN`, `HANDOVER_RENTER_SHOWS_CODE`, `HANDOVER_PARTIES_ONLY` |
| 404 | `NOT_FOUND`, `USER_NOT_FOUND`, `LISTING_NOT_FOUND`, `PHOTO_NOT_FOUND`, `BOOKING_NOT_FOUND`, `PAYMENT_NOT_FOUND` |
| 409 | `EMAIL_TAKEN`, `LISTING_INCOMPLETE`, `LISTING_SUSPENDED`, `LISTING_NOT_BOOKABLE`, `LAST_PHOTO`, `BOOKING_CONFLICT`, `BOOKING_EXPIRED`, `BOOKING_CHANGED`, `INVALID_TRANSITION`, `CANCELLATION_WINDOW_CLOSED`, `USE_REJECT`, `RENTAL_STARTED`, `INVALID_PAYMENT_TRANSITION`, `BOOKING_NOT_CONFIRMED`, `RENTAL_NOT_ENDED`, `NOTHING_TO_ACKNOWLEDGE`, `PAYMENT_CHANGED`, `SNAPSHOT_MISMATCH`, `HANDOVER_ALREADY_RECORDED`, `HANDOVER_WRONG_BOOKING`, `RETURN_BEFORE_PICKUP`, `PICKUP_TOO_EARLY`, `PICKUP_WINDOW_CLOSED`, `PREVIOUS_RENTAL_ACTIVE`, `HANDOVER_NOT_ALLOWED`, `HANDOVER_FINISHED`, `HANDOVER_CHANGED` |
| 410 | `HANDOVER_CODE_EXPIRED`, `HANDOVER_CODE_REPLACED`, `HANDOVER_CODE_LOCKED`, `HANDOVER_CODE_USED` |
| Condition reports | 400 `INVALID_IMAGE`, `NO_PHOTOS`; 403 `CONDITION_PARTIES_ONLY`, `CONDITION_REPORT_NOT_YOURS`; 404 `REPORT_NOT_FOUND`, `PHOTO_NOT_FOUND`, `PHOTO_FILE_MISSING`; 409 `CONDITION_STAGE_CLOSED`, `CONDITION_REPORT_EXISTS` |
| 413 | `PAYLOAD_TOO_LARGE`, `FILE_TOO_LARGE` |
| 429 | `TOO_MANY_ATTEMPTS` |
| 500 | `INTERNAL_ERROR` (details are logged on the server, never returned) |

### Authentication

EquipShare uses **server-side sessions**.

- **Login cookie.** A successful login or registration sets the `es_session` cookie. It is HttpOnly, `SameSite=Lax`, `Path=/`, `Secure` in production, and lasts `SESSION_TTL_DAYS`. The cookie holds a random 256-bit token. The database stores only its SHA-256 hash, in `user_sessions`.
- **Every request** looks the session up in the database, so logouts, password changes and suspensions take effect immediately.
- **CSRF protection.** Any `POST`, `PUT`, `PATCH` or `DELETE` made with a session must send the header `X-CSRF-Token: <csrfToken>`. The token comes back from `register`, `login` and `me`. The frontend keeps it in memory only.
- **Origin check.** Change requests whose `Origin` header doesn't equal `CLIENT_ORIGIN` are rejected with `403 ORIGIN_NOT_ALLOWED`.

### Roles

The roles are `renter`, `owner` and `admin`.

- Registration accepts only `renter` or `owner`.
- Administrators are created with `npm run admin:create` (see the README).
- Roles are read from the database on every request; the client can't supply them.
- Route protection uses `requireAuth`, which gives 401 or 403 for suspended accounts, and `requireRole(...roles)`, which gives 403 for the wrong role.

### Rate limits (per client IP)

| Endpoint | Limit |
|---|---|
| `POST /auth/login` | 10 **failed** attempts per 15 minutes |
| `POST /auth/register` | 20 requests per hour |
| `PUT /users/me/password` | 10 failed attempts per 15 minutes |
| `POST /handovers/preview`, `POST /handovers/confirm` | 30 **refused** attempts per 15 minutes (plus 5 wrong manual codes per code) |
| `POST /bookings/:id/handover/code` | 30 requests per 15 minutes |
| `POST /bookings` | 60 requests per hour (pending requests hold dates, so mass requests could block listings) |
| `POST /reports` | 20 requests per hour |

## The account object

Returned only to the account's owner:

```json
{
  "id": 12,
  "email": "sita@example.com",
  "role": "owner",
  "accountStatus": "active",
  "isDemoData": false,
  "createdAt": "2026-10-26T08:15:00.000Z",
  "profile": {
    "fullName": "Sita Sharma",
    "phone": "9841234567",
    "city": "Lalitpur",
    "addressLine": null,
    "bio": null
  },
  "preferences": { "theme": "system" }
}
```

`preferences.theme` is `system` (follow the device), `light` or `dark`. It is returned by login and `GET /auth/me`, so the same choice applies on every device.

Password hashes, session tokens and internal columns are never returned.

---

## Health

### `GET /health`

No authentication. Returns `200` when the database is connected and every migration is applied. Otherwise it returns `503`, with `database.code` and a `hint` that explains the problem.

## Auth

### `POST /auth/register`

No authentication. Creates an account and signs the user in.

| Field | Rules |
|---|---|
| `fullName` | 2–120 characters, trimmed |
| `email` | valid email, at most 255 characters, trimmed and lower-cased |
| `password` | 8–72 characters, at least one letter and one number |
| `role` | `"renter"` or `"owner"` (`"admin"` is rejected) |

Any other field is rejected with `400 VALIDATION_ERROR` ("This field cannot be set."). This prevents mass assignment.

- **201:** `{ "user": <account>, "csrfToken": "..." }` and sets the `es_session` cookie.
- **409** `EMAIL_TAKEN`: the email address already has an account. Duplicate registrations have to be reported, so this does confirm the account exists. The endpoint is rate-limited.

### `POST /auth/login`

No authentication. Body: `{ "email", "password" }`.

- **200:** `{ "user": <account>, "csrfToken": "..." }` and sets the cookie. A session the browser already had is replaced.
- **401** `INVALID_CREDENTIALS`: same response and same timing for an unknown email and for a wrong password.
- **403** `ACCOUNT_SUSPENDED`
- **429** `TOO_MANY_ATTEMPTS`

### `POST /auth/logout`

Sends the CSRF header when signed in. Deletes the session on the server and clears the cookie. Always returns **204**, even if no one was signed in.

### `GET /auth/me`

Requires a session. Returns **200** `{ "user": <account>, "csrfToken": "..." }`, **401** when signed out, or **403** when suspended.

## Users

Every `/users` endpoint requires a signed-in, non-suspended user.

### `PATCH /users/me/profile`

Sends the CSRF header. Updates **the signed-in user's** profile. The request can't name a different user.

| Field | Rules |
|---|---|
| `fullName` | 2–120 characters |
| `phone` | optional; `+`, digits, spaces and hyphens, 7–19 characters |
| `city` | optional; at most 80 characters |
| `addressLine` | optional; at most 255 characters |
| `bio` | optional; at most 1,000 characters |

Send only the fields being changed; at least one is required. `""` or `null` clears an optional field. `email`, `role`, `accountStatus` and any other field are rejected with **400**.

Returns **200** `{ "user": <account> }`.

### `PATCH /users/me/preferences`

Signed in, with the CSRF header. Body: `{ "theme": "system" | "light" | "dark" }` (strict: no other fields). Saves the interface theme to the account and returns `{ user }` (the account object). Anything else gets **400**.

### `PUT /users/me/password`

Sends the CSRF header. Body: `{ "currentPassword", "newPassword" }`. The new password follows the registration rules and must differ from the current one.

- **200:** `{ "message": "..." }`. Every **other** session of this user is deleted, and the current session stays signed in.
- **400** `WRONG_PASSWORD`: `details` points at `currentPassword`.

### `GET /users/:id`

Returns another member's public profile. It never includes email, phone, address or bio, and administrator accounts are not visible.

```json
{ "user": { "id": 7, "fullName": "Hari Thapa", "city": "Pokhara", "role": "owner", "memberSince": "2026-10-01T04:00:00.000Z" } }
```

Returns **404** `USER_NOT_FOUND` for unknown, malformed or administrator ids.

## Categories

### `GET /categories`

No authentication. Returns `{ "categories": [{ "id", "name", "slug", "description" }] }`, listing active categories only.

## Equipment listings

### Listing statuses

| Status | Visible in search and details | Bookable | Who sets it |
|---|---|---|---|
| `draft` | No (owner and admin only) | No | Every new listing starts here |
| `active` | Yes | Yes | The owner, once at least one photo exists |
| `inactive` | No (owner and admin only) | No | The owner, by deactivating |
| `suspended` | No (owner and admin only) | No | **Admin only**. The owner can't change it |

Listings are never deleted. Changing a status updates only the listing row, never its bookings. A listing whose owner is suspended is also hidden and can't be booked.

`assertBookable(equipmentId, conn)` in `services/equipment.service.js` is the single check the booking module will use. It throws `409 LISTING_NOT_BOOKABLE` for any listing that isn't `active`.

### Listing fields (create and update)

| Field | Rules |
|---|---|
| `title` | 5–150 characters |
| `description` | 20–5,000 characters |
| `categoryId` | id of an **active** category, or `400` on `categoryId` |
| `condition` | `new`, `excellent`, `good` or `fair` |
| `brand`, `model` | optional; at most 80 characters each |
| `rentalRate` | rupees, more than 0 and at most 10,00,000, up to 2 decimals. A number or a string; returned as a string like `"450.00"` |
| `pricingUnit` | `"day"`, the default and currently the only unit |
| `depositAmount` | rupees, 0 to 1,00,00,000, up to 2 decimals |
| `minRentalDays`, `maxRentalDays` | 1–365, and the maximum must be at least the minimum. Defaults are 1 and 30 |
| `locationCity` | 2–80 characters; `locationArea` is optional, at most 120 |
| `pickupInstructions` | optional; at most 1,000 characters. **Never shown publicly** |
| `pickupLocation` | optional `{ "latitude", "longitude" }` in decimal degrees (numbers or numeric strings, stored to 6 decimals). Both are required, and the point must be inside Nepal (latitude 26.3–30.5, longitude 80.0–88.3), which also catches swapped values. `null` removes the point. Error fields: `pickupLocation.latitude` / `pickupLocation.longitude`. **The exact point is never shown publicly** |
| `pickupAddress` | optional; at most 255 characters. **Never shown publicly** |
| `specifications` | optional; up to 15 `{ "name", "value" }` pairs with unique names. Replaced as a whole on update |

Any other field, such as `ownerId`, `status`, `isDemoData` or `approxLatitude`, is rejected with **400** ("This field cannot be set."). The owner is always the signed-in user.

**Pickup point privacy.** Every listing response has `approxLocation`: `{ latitude, longitude, precisionKm: 0.8 }` or `null`. The database derives it from the exact point as the centre of the 0.01° × 0.01° cell containing it (about 1.1 km × 1 km in Nepal, so at most ~0.8 km from the real point). Public responses contain only this point. The owner and administrators also get `pickup: { point, address }` on `GET /equipment/:id`. Renters see the exact details on a confirmed booking (see **Bookings**).

### `GET /equipment`

Public search. It returns only `active` listings whose owners aren't suspended. Each parameter may appear only once; a repeated key gets **400**.

| Query | Meaning and normalisation |
|---|---|
| `q` | Up to 100 characters. Whitespace is collapsed, and the first 6 words are used. **Every word** must appear in the title, description, brand or model (case-insensitive). `%` and `_` are matched literally |
| `category` | Category slug (`a-z`, `0-9`, `-`; lower-cased). An unknown slug returns no results, not an error |
| `city` | Partial match on the city **or** area |
| `condition` | `new`, `excellent`, `good` or `fair`, or a comma-separated list such as `new,excellent` |
| `minRate`, `maxRate` | Daily price in rupees, with up to 2 decimals. `maxRate` must be at least `minRate` |
| `from`, `to` | Rental dates (`YYYY-MM-DD`), both or neither. `from` can't be before today in Nepal, `to` must be on or after `from`, and the period can be at most 365 days |
| `available` | `true` keeps only listings free for `from`–`to` (dates required) |
| `lat`, `lng` | Nearby search: the searcher's point, both or neither. Not stored or logged (error logs drop query strings); the frontend rounds it to about 100 m first |
| `radiusKm` | 1–100, default 10; only with `lat`/`lng`. Only listings **with** a pickup point can match |
| `sort` | `distance` (needs `lat`/`lng`), the default when a point is given. `relevance`, the default when `q` is given: title matches first, then the FULLTEXT score. `newest`, the default otherwise. `price_asc`, or `price_desc`. `relevance` without `q` falls back to `newest` |
| `page`, `pageSize` | Page from 1 to 1000. Page size from 1 to 48, default 12 |

**Response:** `{ items, page, pageSize, total, totalPages, filters }`.
- **`filters`** echoes the filters as the server applied them: trimmed, lower-cased where relevant, with the sort it actually used.
- **Each item** has:
  - listing fields: `id`, `title`, `category`, `condition`, `rentalRate`, `pricingUnit`, `depositAmount`, `minRentalDays`, `maxRentalDays`, `location`
  - photos: `coverImage` and `imageCount`
  - `owner`: **only** `{ id, fullName, city }`
  - `isDemoData` and `availability`
  - `approxLocation` (or `null`) and `distanceKm`: with a point, the great-circle distance (`ST_Distance_Sphere`) to the **approximate** point, rounded to 0.1 km; otherwise `null`

**`availability.status`** is `unknown` when no dates are given. The API never claims a listing is available without checking dates. With dates it is `available` or `unavailable`, and `reason` says why:
- booked or blocked dates, or
- outside the minimum or maximum rental length.

Unavailable items are still listed, after the available ones.

**Query safety:**
- Every value is a bound parameter.
- Column names and `ORDER BY` clauses come from fixed lists in the code.
- Malformed values are rejected with **400** `VALIDATION_ERROR` before any SQL runs, and `details` names the field.

### `GET /equipment/map`

Same query parameters and rules as `GET /equipment` (except `page`/`pageSize`), for the map view. Returns `{ items, total, truncated, limit, withoutLocation, filters }`:
- `items`: at most 200 listings that have a pickup point, in the same order as the list (nearest first around a point). Same item shape as search.
- `withoutLocation`: how many listings match the same filters (without the point) but have no pickup point, so the page can say they are only in the list view.
- An empty result is `200` with `items: []`, never an error.

### `GET /places/search?q=`

Place search for choosing a location (no authentication). `q`: 3–120 characters. Results: `{ results: [{ label, latitude, longitude, kind }], cached, attribution }`, at most 5 places, only inside Nepal.
- The server forwards the text to OpenStreetMap Nominatim (or `GEOCODER_URL`), following its usage policy: an identifying `User-Agent` (`GEOCODER_USER_AGENT`), at most one request per second for the whole server, answers cached for 24 hours, and no autocomplete (the frontend searches only when the person submits).
- **503** `GEOCODING_UNAVAILABLE` when `GEOCODER_USER_AGENT` is not set; **502** `GEOCODING_FAILED` when the provider errors, times out (8 s) or is unreachable; **503** `GEOCODING_BUSY` when 5 searches are already waiting; **429** after 30 searches per 15 minutes from one network. Failures are reported as failures; no places are ever made up.

### `GET /equipment/:id/availability?startAt=…&endAt=…`

No authentication. Checks one listing for the half-open period `[startAt, endAt)`.

- **Time format:** both times are ISO 8601 with an explicit offset, for example `2026-11-15T09:00:00+05:45`, in whole minutes. A time without an offset is rejected.
- **Validation:** the same period rules as booking requests apply (see **Bookings**).

```json
{ "availability": {
    "startAt": "2026-11-15T03:15:00.000Z", "endAt": "2026-11-17T05:45:00.000Z", "durationMinutes": 3030,
    "available": true, "reasons": [], "conflicts": [],
    "quote": { "pricingUnit": "day", "rentalRate": "700.00", "rentalDays": 3,
               "rentalAmount": "2100.00", "depositAmount": "8000.00", "totalDue": "10100.00" },
    "checkedAt": "2026-10-26T13:10:00.000Z" } }
```

- **What blocks a period:** the blocking policy in **Bookings**.
- **`conflicts`** lists overlapping periods as `{ startAt, endAt }`. It never includes the owner's private reasons or details of other bookings.
- **The quote** is calculated on the server in whole paisa, so it is exact.
- **When checks run:** this check is advisory. `POST /bookings` repeats it under a lock.
- **Errors:** listings that aren't public return **404**, except to their owner or an admin.

### `GET /equipment/:id`

Public details for an active listing:
- the summary fields, plus `description`, `brand`, `model`, `images[]` and `specifications[]`
- `owner` (`id`, `fullName`, `city` and `memberSince` only)
- `unavailableDates[]`: upcoming blocked or booked periods, without reasons
- `bookable`: `{ allowed, reason }`
- `viewerCanManage`

**Owner and admin view.** They also get the listing when it isn't active, plus `status`, `pickupInstructions` and `openBookingCount`.

Everyone else gets **404** `LISTING_NOT_FOUND` for draft, inactive or suspended listings.

### `POST /equipment`

**Owner role**, with the CSRF header. The body has the listing fields. Returns **201** `{ listing }` with `status: "draft"`.

Errors:
- **403** for renters and admins
- **401** when signed out
- **400** for validation errors

### `PATCH /equipment/:id`

The listing's **owner**, or an **admin**, with the CSRF header. The body may include any listing fields, and at least one is required.
- The minimum/maximum day rule is checked against the stored values.
- An admin edit of someone else's listing writes an `equipment.update` row to `admin_audit_logs`.
- Another owner gets **403** `NOT_LISTING_OWNER`.

Returns **200** `{ listing }`.

### `PATCH /equipment/:id/status`

The listing's **owner**, or an **admin**, with the CSRF header. Body: `{ "status": "active" | "inactive" | "suspended", "reason"? }`. The listing row is locked during the change.

| Situation | Result |
|---|---|
| Publishing (`active`) without a photo | **409** `LISTING_INCOMPLETE` |
| An owner sets `suspended` | **403** `FORBIDDEN` |
| An owner changes a suspended listing | **409** `LISTING_SUSPENDED` |
| An admin changes someone else's listing without a `reason` | **400** on `reason` |
| An admin changes someone else's listing | The change, with its `reason`, is written to `admin_audit_logs` as `equipment.status_change` |

Returns **200** `{ listing, openBookingCount }`. `openBookingCount` counts the pending, approved and active bookings that were **kept**.

### `POST /equipment/:id/images`

The listing's **owner**, or an **admin**, with the CSRF header. Send `multipart/form-data` with one or more files in the `photos` field.

- The type is detected from the file bytes. JPEG, PNG and WebP are accepted, and anything else gives **400** `UNSUPPORTED_FILE_TYPE`.
- Each file must be 5 MB or smaller, otherwise **413** `FILE_TOO_LARGE`.
- A listing can have at most 8 photos, otherwise **400** `TOO_MANY_PHOTOS`.
- If any file in the batch fails, nothing is stored.

Returns **201** `{ images: [{ id, url, altText, mimeType, sizeBytes }] }`. Each `url` is `/uploads/equipment/<id>/<random>.<ext>`.

### `DELETE /equipment/:id/images/:imageId`

The listing's **owner**, or an **admin**, with the CSRF header. Removes the database row, then deletes the file.

Errors:
- **409** `LAST_PHOTO` when removing the only photo of an active listing
- **404** `PHOTO_NOT_FOUND`

Returns **200** `{ images }`.

### `GET /owner/bookings`

**Owner role.** Bookings on the caller's listings: `{ items, counts }`, with the same item shape as `GET /bookings/mine`. The optional filter is `?status=`.

### `GET /owner/equipment`

**Owner role.** The optional `?status=draft|active|inactive|suspended` filter applies to `items` only.

Returns `{ counts: { draft, active, inactive, suspended, total }, items: [...] }`. Each item has the summary fields plus `status`, `imageCount`, `openBookingCount`, `hasPickupPoint`, `createdAt` and `updatedAt`.

### `GET /owner/equipment/:id/blocked-dates`, `POST` and `DELETE …/blocked-dates/:blockId`

**Owner role, own listings only** (another owner gets **403** `NOT_LISTING_OWNER`). Availability management: whole Nepal days when the listing cannot be rented. Blocked days make the listing unavailable in search and booking requests for them are refused (**409**).
- `GET` returns `{ listing, blocks: [{ id, startDate, endDate, reason, createdAt, ended }], bookings }`, where `bookings` are the confirmed or active rentals from today on.
- `POST` body `{ startDate, endDate, reason? }` (`YYYY-MM-DD`, not in the past, end ≥ start, at most 365 days, reason ≤ 255). **409** `BLOCK_OVERLAP` over another block, **409** `BOOKED_DURING_BLOCK` over a confirmed or active booking. Pending requests may overlap; the response's `pendingRequestsAffected` says how many can no longer be approved. Returns **201** with the updated list.
- `DELETE` removes a block that has not ended (**409** `BLOCK_ENDED` otherwise: past blocks are history).

### `GET /owner/payments?component=&status=&page=`

**Owner role.** The fee and deposit records of bookings on the caller's listings, newest activity first, 20 per page: `{ items, page, pageSize, total, totalPages }`. Each item: `id`, `component`, `amount`, `status`, `recordingMode`, `renterAcknowledgement`, `retainedAmount`, `updatedAt`, `booking { id, reference, status, startAt, endAt }`, `equipment { id, title, coverImage }`, `renter { fullName }`. Read-only; outcomes are recorded on each booking.

## Bookings

### Rules

**Time model**
- A booking covers the **half-open** interval `[startAt, endAt)`. It is stored in UTC and shown in Nepal time.
- Two bookings overlap when `a.startAt < b.endAt AND a.endAt > b.startAt`, so one rental may start exactly when another ends.
- Owner-blocked days cover whole Nepal calendar days: `00:00` to `24:00` Nepal time.

**Period rules**
- Both times are ISO 8601 with an offset, in whole minutes.
- `startAt` must be in the future and at most 365 days ahead.
- `endAt` must be after `startAt`, and the period can be at most 365 days long.
- The listing's minimum and maximum rental days also apply.

**Price**
- `rentalDays = ceil(duration ÷ 24 h)`, so every started 24-hour period is charged as a full day.
- `rentalAmount = rentalRate × rentalDays`, calculated in whole paisa, so no rounding ever happens.
- The deposit is the listing's `depositAmount`.
- The daily rate, rental amount and deposit are stored on the booking as a **snapshot**. Later listing edits never change an existing booking.
- Database `CHECK` constraints enforce both the day count and the amount.

**What blocks availability**

| Status | Blocks the period? |
|---|---|
| `pending` | **Yes, until `expiresAt`**: 48 hours after the request, or the pickup time if that is sooner |
| `approved`, `active` | **Yes** |
| `rejected`, `cancelled`, `expired`, `returned`, `completed` | No |
| Owner-blocked dates | **Yes** |

**Status transitions.** Any other transition gets **409** `INVALID_TRANSITION`.

| From → to | Who | Conditions |
|---|---|---|
| (new) → `pending` | renter | listing is active; not the renter's own listing; no blocking overlap |
| `pending` → `approved` | listing owner | not expired; listing still bookable; no overlap with **approved/active** bookings or owner blocks (checked again under the lock) |
| `pending` → `rejected` | listing owner | not expired; reason optional |
| `pending` → `cancelled` | renter (any time) or admin (reason required, audit-logged) | not expired |
| `pending` → `expired` | system | `expiresAt` has passed. Applied when the booking is next touched or listed |
| `approved` → `cancelled` | renter until **24 hours before pickup**; owner before pickup, or once the rental period has **ended without a verified pickup** (not collected), **reason required**; admin (reason required, audit-logged) | While the period is running the owner gets **409** `RENTAL_STARTED` (the pickup may still happen) |
| `approved` → `active` | listing owner, by scanning the renter's pickup code | see [Handover](#qr-pickup-and-return) |
| `active` → `returned` | listing owner, by scanning the renter's return code | see [Handover](#qr-pickup-and-return) |
| `returned` → `completed` | system | rental fee settled (`paid`, `refunded` or admin-`cancelled`) **and** deposit, if any, settled (`returned`, `retained`, `partially_retained` or admin-`cancelled`). Checked after the return and after every payment action |

Every transition adds a row to `booking_status_history` recording who made it, when, and any note.

**Concurrency control**
- **Lock per item:** creating, approving, rejecting and cancelling all run in a transaction that first locks the equipment row (`SELECT … FOR UPDATE OF e`), then the booking row.
- **Serialised writes:** requests for the same item are handled one at a time.
- **Fresh reads:** the overlap check is itself a locking read, so it always sees the latest committed bookings.
- **No deadlocks:** the lock order is always equipment before booking.
- **Tested:** 8 simultaneous overlapping requests always produce exactly one booking, checked over 5 rounds. Two simultaneous approvals of overlapping requests produce exactly one approval.

**Contact details**
- A booking is visible only to its renter, the listing owner and administrators. Anyone else gets **404**.
- Each party's email and phone, and the pickup instructions, are included only once the status is `approved`, `active`, `returned` or `completed`.

### The booking object

**Pickup location.** Every booking response for its parties has `approxLocation` (the listing's public point or `null`) and `pickup`. `pickup` is `null` until the booking is confirmed; from `approved` on (also `active`, `returned`, `completed`) it is `{ point: { latitude, longitude } | null, address | null }`. These are the pickup point and address **copied when the owner approved the booking** (migration `021`), so later changes to the listing do not change what was agreed. Only the renter, the owner and administrators can open a booking at all.

```json
{
  "id": 141, "reference": "ES-TX56N6X", "status": "pending",
  "startAt": "2026-12-25T03:15:00.000Z", "endAt": "2026-12-27T05:45:00.000Z", "rentalDays": 3,
  "pricing": { "pricingUnit": "day", "dailyRate": "700.00", "rentalDays": 3,
               "rentalAmount": "2100.00", "depositAmount": "8000.00", "totalDue": "10100.00" },
  "equipment": { "id": 7, "title": "Zoom H5 handheld field recorder", "coverImage": null, "location": { "city": "Pokhara", "area": "Lakeside" } },
  "renter": { "id": 3, "fullName": "Demo Renter" }, "owner": { "id": 2, "fullName": "Demo Owner B" },
  "expiresAt": "2026-10-28T13:00:00.000Z", "createdAt": "2026-10-26T13:00:00.000Z",
  "viewerRole": "renter", "allowedActions": ["cancel"]
}
```

`allowedActions` lists exactly the actions the **viewer** may take now: `approve`, `reject` or `cancel`. The UI shows only these buttons, and the API enforces the same rules on every action.

`GET /bookings/:id` also returns:
- the full `renter` and `owner` objects, with `city`, plus `email` and `phone` once confirmed
- `renterNote`, `ownerNote` and `pickupInstructions`
- `cancellationDeadline`
- `history`: one timeline in time order.
  - Status changes: `{ kind: "status", fromStatus, toStatus, by: "renter" | "owner" | "administrator" | "system", note, at }`
  - Condition reports and corrections: `{ kind: "condition_report" | "condition_amendment", stage, by: "renter" | "owner", note, at }`
- `handover`: see [The handover summary](#the-handover-summary)

### `POST /bookings`

**Renter role**, with the CSRF header. Body: `{ "equipmentId", "startAt", "endAt", "renterNote"? }`. Any other field, such as a price, status or renter id, gets **400**.

Returns **201** `{ booking }` with `status: "pending"`.

Errors:
- **400** for period or length rules
- **403** `OWN_LISTING`, or the wrong role
- **404** `LISTING_NOT_FOUND`
- **409** `LISTING_NOT_BOOKABLE`
- **409** `BOOKING_CONFLICT`, with `error.conflicts: [{ startAt, endAt }]`

### `GET /bookings/mine`

**Renter role.** Returns `{ items, counts }`. The optional filter is `?status=`.

### `GET /bookings/:id`

Signed in. Only the renter, the listing owner or an admin can see it; anyone else gets **404**.

### `POST /bookings/:id/approve`

**The listing's owner**, with the CSRF header. Body: `{ "note"? }`.

Errors:
- **403** `SELF_APPROVAL` or `NOT_LISTING_OWNER`
- **404** for owners of other listings
- **409** `BOOKING_CONFLICT`, `BOOKING_EXPIRED`, `INVALID_TRANSITION` or `LISTING_NOT_BOOKABLE`

### `POST /bookings/:id/reject`

**The listing's owner.** Body: `{ "reason"? }`. Errors are the same as for approve, apart from conflicts.

### `POST /bookings/:id/cancel`

The renter, the listing owner or an admin. Body: `{ "reason"? }`.

Errors:
- **400** on `reason` when the owner or an admin leaves it out
- **409** `CANCELLATION_WINDOW_CLOSED`, `USE_REJECT`, `RENTAL_STARTED`, `BOOKING_EXPIRED` or `INVALID_TRANSITION`

## Payments and deposits

**EquipShare does not process payments or transfer money.**
- These endpoints keep **records** of payments made outside the platform: cash at pickup, a bank transfer or a wallet payment.
- Each entry is labelled either as a **manual record** (the money really changed hands) or as **simulated** (a demonstration).
- Simulated records can be switched off with `PAYMENT_SIMULATION_ENABLED=false`, which is the default in production.
- No card numbers, CVVs, PINs or bank passwords are accepted or stored. References, wallet names and notes that look like a card number get **400**.

### Records

Each booking gets **one rental-fee record**, plus **one deposit record** if the listing takes a deposit.
- **When:** the records are created when the owner **approves** the booking, in the same transaction. Pending requests have none.
- **Amount:** copied from the booking's snapshot (`rental_amount`, `deposit_amount`) and never changes.
- **Matching amounts:** every action that reports money moving must report **exactly** that amount, otherwise **400** `AMOUNT_MISMATCH`. For a partly kept deposit, kept + returned must equal the deposit. Partial payments aren't supported.

### Who may change each status

**Administrators never record that money moved.** `mark_paid`, `mark_failed`, `mark_refunded`, `mark_held` and `complete_refund` are for the owner who handled the money; an administrator gets **403** `PAYMENT_ACTION_FORBIDDEN`. EquipShare has no payment provider, so a refund only shows as succeeded once the owner records it (or, for simulated records, the simulated result), and the interface says so.

| Action | Rental fee | Deposit | Owner | Admin | Renter | Extra rules |
|---|---|---|---|---|---|---|
| `mark_paid` | `pending`/`failed` → `paid` | | yes | **no** | **no** | Booking approved or later. Needs amount, method and mode |
| `mark_failed` | `pending` → `failed` | | yes | **no** | **no** | Note required |
| `mark_refunded` | `paid` → `refunded` | | yes | **no** | **no** | Needs amount, method, mode and note. The renter is then asked to confirm |
| `mark_held` | | `pending` → `held` | yes | **no** | **no** | Booking approved or later. Needs amount, method and mode |
| `release_deposit` | | `held`/`refund_failed` → `refund_pending` | yes | yes | **no** | Only after a **QR-verified return and the owner's after-return condition report** (the inspection), or when the booking is **cancelled**. Starts a refund of the deposit minus any authorised deduction. See [Deposit workflow](#deposit-workflow) |
| `complete_refund` | | `refund_pending` → `returned` / `partially_retained` / `refund_failed` | yes | **no** | **no** | `outcome`: `succeeded` (manual: `method` required) or `failed` (`note` = reason). The renter is then asked to confirm a successful refund |
| `open_claim` | | `held` → `under_review` | yes | yes | **no** | `claimReason` (`damage`, `missing_item`, `other`) and `note`. Also opened automatically by a `damaged`/`unusable` after-return condition report |
| `propose_deduction` | | (stays `under_review`) | yes | **no** | **no** | `deductionAmount` (> 0, ≤ deposit) and `note`. Nothing is kept until the renter accepts or an admin decides |
| `accept_deduction` | | `under_review` → `held` (or `retained` if the whole deposit) | **no** | **no** | **yes** | `deductionAmount` must equal the current proposal, else **409** `PROPOSAL_CHANGED` |
| `decide_claim` | | `under_review` → `held` (or `retained`) | **no** | yes | **no** | `deductionAmount` (0 to the deposit) and `note`; audit-logged |
| `withdraw_claim` | | `under_review` → `held` | yes | yes | **no** | `note`; nothing is deducted |
| `cancel` | `pending`/`failed` → `cancelled` | `pending` → `cancelled` | **no** | yes | **no** | Note required |
| `confirm_receipt` | (outcome unchanged) | (outcome unchanged) | no | no | **yes** | Only while awaiting the renter's confirmation |
| `dispute` | (outcome unchanged) | (outcome unchanged) | no | no | **yes** | Note required. Flags the record for an administrator; there is no automated resolution |
| `resolve_dispute` | (outcome unchanged) | (outcome unchanged) | **no** | yes | **no** | Only on a `disputed` record. `disputeOutcome` (`record_stands` or `renter_upheld`) and `note`. Sets the acknowledgement to `dispute_resolved` and adds one history entry; amount, status and earlier history never change. Repeating it gets **409** `NO_DISPUTE`. Audit-logged as `payment.resolve_dispute` |
| (system) | `pending`/`failed` → `cancelled` | `pending` → `cancelled` | | | | When a confirmed booking is cancelled |

**Why the renter records nothing.** A renter can never mark their own fee as paid, or their own deposit as held or returned. Instead, every outcome that says money went back to the renter (`refunded`, `returned`), or was kept from them (`retained`, `partially_retained`), waits for the renter to confirm or dispute it. This way an owner can't quietly record a refund that never happened.

**Admin actions:**
- Every administrator action needs a note.
- It is written to `payment_events` with `by: "admin"` and to `admin_audit_logs` as `payment.<action>`.
- Renters and owners never see which administrator acted.

**Booking cancellation.** When a confirmed booking is cancelled, unpaid records are cancelled. A fee already paid, or a deposit already held, stays as it is, so the owner can record the refund or return. Payment records never affect availability.

**Concurrency.** Each action locks the booking row, then the record row, and changes the status only if it is still the one that was read. Two people recording the same payment at the same moment get one **200** and one **409** `PAYMENT_CHANGED`/`INVALID_PAYMENT_TRANSITION`.

### Deposit workflow

```
pending ──mark_held──> held ──release_deposit──> refund_pending ──complete_refund(succeeded)──> returned / partially_retained
                        │  ^                          │
             open_claim │  │ accept / decide /        └──complete_refund(failed)──> refund_failed ──release_deposit──> (retry)
     or damaged report  v  │ withdraw
                    under_review ──(authorised deduction = whole deposit)──> retained
```

**Releasing.** A deposit is never released because a renter asks or says it was returned.
- **Return verified by QR (`returned`/`completed`):** release also needs the owner's after-return condition report. Without it: **409** `INSPECTION_REQUIRED`.
- **Item still out (`active`):** **409** `RETURN_NOT_VERIFIED`.
- **Approved booking whose period ended without a pickup:** close (cancel) the booking first. Before that: **409** `BOOKING_STILL_OPEN`.
- **Cancelled booking:** release is allowed straight away, since the equipment never left the owner.

**Damage or a missing item.** The deposit goes `under_review`, and **nothing is deducted automatically**. A deduction needs one of:
- the renter accepting the owner's proposed amount, confirming that exact amount
- an administrator's decision (0 to the whole deposit), with a note, audit-logged

The owner may instead withdraw the claim. A decision states the total amount kept. If that is the whole deposit, it becomes `retained` and nothing is refunded.

**Refund transactions** (`deposit_refunds`) store the amount, deduction, mode, status, method, reference, failure reason and start/finish times.
- **One at a time:** only one refund can be pending or succeeded per deposit. A database unique key backs the status checks, so a repeated or simultaneous release gets **409** `REFUND_ALREADY_STARTED`. A failed refund can be released again.
- **Mode follows the hold:**
  - *manual*: the owner returns the money outside EquipShare and records the result.
  - *simulated*: a test transaction whose result is chosen explicitly; references start with `SIM-`, and the UI labels it "test data, no money moved".
- **No real money:** EquipShare never claims real funds were held or refunded.

The ledger's deposit object adds `inspection`, `releaseBlocker` (`{ code, message }` or `null`), `agreedDeduction`, `refundableAmount`, `claims` and `refunds`.

### `GET /bookings/:id/payments`

Visible only to the renter, the listing owner or an admin; anyone else gets **404**.

```json
{ "payments": {
    "bookingId": 186, "reference": "ES-…", "bookingStatus": "approved", "viewerRole": "owner",
    "simulationEnabled": true,
    "notice": "EquipShare records payments made outside the platform. It does not process or transfer money.",
    "totals": { "rentalFee": "1800.00", "deposit": "6000.00", "totalDue": "7800.00" },
    "rentalFee": { "id": 41, "component": "rental_fee", "amount": "1800.00", "status": "paid",
                   "method": "digital_wallet", "methodDetail": "eSewa", "reference": "ESW-77812",
                   "recordingMode": "simulated", "renterAcknowledgement": "not_required",
                   "settledAt": "…", "closedAt": null, "allowedActions": ["mark_refunded"] },
    "deposit": { "id": 42, "component": "security_deposit", "amount": "6000.00", "status": "held",
                 "retainedAmount": null, "returnedAmount": null, "allowedActions": [] },
    "history": [{ "component": "rental_fee", "action": "mark_paid", "fromStatus": "pending", "toStatus": "paid",
                  "amount": "1800.00", "method": "digital_wallet", "recordingMode": "simulated",
                  "note": null, "by": "owner", "at": "…" }] } }
```

`allowedActions` lists exactly what the **viewer** may do now. The booking details and booking lists also carry a short `paymentSummary`.

### `POST /payments/:recordId/actions`

Signed in, with the CSRF header. The body accepts these fields:

| Field | Meaning |
|---|---|
| `action` | Required |
| `amount` | Rupees (fee and deposit received; ignored by deposit refunds, whose amount comes from the deposit and decisions) |
| `deductionAmount` | Rupees kept from a deposit (`propose_deduction`, `accept_deduction`, `decide_claim`) |
| `outcome` | `succeeded` or `failed` (`complete_refund`) |
| `claimReason` | `damage`, `missing_item` or `other` (`open_claim`) |
| `disputeOutcome` | `record_stands` or `renter_upheld` (`resolve_dispute`) |
| `method` | `cash`, `bank_transfer`, `digital_wallet` or `other` |
| `methodDetail` | Optional, at most 60 characters, e.g. "eSewa" |
| `reference` | Optional, 3–64 letters, numbers and `. _ / -` |
| `mode` | `manual` or `simulated` |
| `note` | Optional, at most 500 characters |

Any other field, such as `status`, `cardNumber` or `cvv`, gets **400**.

Returns **200** with the updated ledger.

Errors:
- **400** `VALIDATION_ERROR` or `AMOUNT_MISMATCH`
- **403** `PAYMENT_ACTION_FORBIDDEN`
- **404** `PAYMENT_NOT_FOUND` for non-parties
- **409** `INVALID_PAYMENT_TRANSITION`, `BOOKING_NOT_CONFIRMED`, `NOTHING_TO_ACKNOWLEDGE`, `PAYMENT_CHANGED` or `SNAPSHOT_MISMATCH`
- **409**, deposit workflow: `INSPECTION_REQUIRED`, `RETURN_NOT_VERIFIED`, `BOOKING_STILL_OPEN`, `RENTAL_NOT_ENDED`, `REFUND_ALREADY_STARTED`, `NO_PENDING_REFUND`, `NOTHING_TO_REFUND`, `NO_OPEN_CLAIM`, `NO_PROPOSAL`, `PROPOSAL_CHANGED`, `SIMULATION_DISABLED` or `NO_DISPUTE`

## QR pickup and return

The renter **shows** a code; the listing owner **scans** it. Both must be signed in. The server records the event with its own clock.

### How it works

1. **The renter opens a code** (`POST /bookings/:id/handover/code`). The **server** chooses the stage from the booking status: `approved` gives `pickup`, `active` gives `return`. The browser never sends a stage, a status or a time.
2. **The code** is a random 256-bit token, shown as a QR code holding `CLIENT_ORIGIN/scan#t=<token>`, plus an 8-character manual code such as `K7QM-2PXW`.
   - The token sits in the URL **fragment**, which browsers never send to servers, so it cannot end up in request logs.
   - The QR code contains no ids, names, payment data or permanent secrets.
   - It is valid for `HANDOVER_TOKEN_TTL_MINUTES` (default 10) and works **once**.
   - Opening a new code revokes the previous unused one.
   - Only hashes are stored: SHA-256 of the token, and an HMAC (keyed with `SESSION_SECRET`) of the manual code.
3. **The owner scans it** (`POST /handovers/preview` to see which booking and step it is for, then `POST /handovers/confirm`). On confirmation the server checks, in this order:
   - signed in (**401**)
   - the scanner is **the listing owner of the code's booking**: the renter, other users and administrators get **403**, so holding the code is not enough
   - `expectedBookingId`, if sent, matches (**409** `HANDOVER_WRONG_BOOKING`)
   - the token is unused, not replaced or disabled, and not expired (**410**)
   - the booking status allows the stage (**409** `RETURN_BEFORE_PICKUP`, `HANDOVER_NOT_ALLOWED`, `HANDOVER_ALREADY_RECORDED`)
   - pickup only: inside the window from `HANDOVER_PICKUP_EARLY_MINUTES` (default 60) before `startAt` until `endAt` (**409** `PICKUP_TOO_EARLY`, `PICKUP_WINDOW_CLOSED`)
   - pickup only: no other booking for the same item is still `active` (**409** `PREVIOUS_RENTAL_ACTIVE`), so a second rental cannot start while the previous one is out
4. **Recording**, all in one transaction:
   - inserts a `handover_events` row with the booking, equipment, stage, token, presenting renter, verifying owner, method (`qr_scan` or `manual_code`), scheduled time, and `verified_at` taken from `UTC_TIMESTAMP(3)`
   - marks the token as used
   - moves the booking `approved → active` or `active → returned`
   - adds a history row with the same timestamp
   - after a return, completes the booking if the payment records are already settled

**Refusals change nothing.** Each one is logged in `handover_rejections` with the reason code, booking, token id and user. The token itself is never logged. Five wrong manual codes for a booking disable its live code (`HANDOVER_CODE_LOCKED`).

**Concurrency and retries.**
- Confirmation locks the equipment row, then the booking, then the token, and uses only locking reads.
- Simultaneous scans of one code produce one `201`. The others get `409 HANDOVER_ALREADY_RECORDED` with `error.event` (the recorded event and its timestamp), so a retry after a lost response is safe and informative.
- `UNIQUE (booking_id, stage)` and `UNIQUE (token_id)` on `handover_events` back this up.

### The handover summary

`GET /bookings/:id` includes:

```json
"handover": {
  "pickup": { "stage": "pickup", "method": "qr_scan", "scheduledAt": "…", "verifiedAt": "2026-10-26T14:21:08.898Z",
              "minutesFromSchedule": 10, "late": false, "verifiedBy": "owner" },
  "return": null,
  "pickupWindow": { "opensAt": "…", "closesAt": "…" },
  "nextStage": "return", "ready": true, "blocker": null,
  "yourPart": "show_code",
  "outstandingForCompletion": [],
  "rejectedAttempts": null
}
```

- `yourPart`: `show_code` for the renter, `scan` for the owner, `null` for administrators or when nothing is next.
- `blocker`: `{ code, message }` explaining why the next step can't happen yet.
- `outstandingForCompletion`: while `returned`, which records (`rental_fee`, `security_deposit`) still need settling.
- `rejectedAttempts`: a count for owners and administrators; `null` for renters.

### `POST /bookings/:id/handover/code`

Signed in, with the CSRF header, **as this booking's renter**. Body: `{}`. Responds with `Cache-Control: no-store`.

Returns **201**:

```json
{ "handoverCode": { "bookingId": 1159, "reference": "ES-RSUWNPY", "stage": "pickup",
    "qrPayload": "http://localhost:5173/scan#t=<43 characters>", "manualCode": "A2B5-D933",
    "issuedAt": "…", "expiresAt": "…", "validForSeconds": 600 } }
```

Errors:
- **403** `HANDOVER_RENTER_SHOWS_CODE` (owner) or `HANDOVER_PARTIES_ONLY` (admin)
- **404** for anyone else
- **409** `PICKUP_TOO_EARLY` (with `error.opensAt`), `PICKUP_WINDOW_CLOSED`, `PREVIOUS_RENTAL_ACTIVE`, `HANDOVER_NOT_ALLOWED` or `HANDOVER_FINISHED`

### `POST /handovers/preview` and `POST /handovers/confirm`

Signed in, with the CSRF header. The body (strict) is one of:
- `{ "token": "<scanned text or token>", "expectedBookingId"?: 1159 }`
- `{ "bookingId": 1159, "code": "A2B5-D933" }`

Any other field, such as `stage`, `verifiedAt`, `status` or `userId`, gets **400**.

- **Preview** returns **200** `{ preview: { stage, method, expiresAt, booking: { id, reference, status, startAt, endAt, equipment, renter: { fullName } } } }` and records nothing.
- **Confirm** returns **201** `{ handover, completed, booking }`.

Errors for both: as listed in [How it works](#how-it-works). Manual codes from a non-party give **404**.

## Condition reports

Structured before-and-after evidence: written notes, an overall grade and photos, recorded by the renter and the listing owner around the QR handover.

**Condition reports are records of what someone observed.** They are not, by themselves, proof of who caused any damage. There is no automated damage detection and no third-party verification.

### Rules

**Who**
- The booking's renter and the listing owner may each submit **one** report per stage: `pickup` (before pickup) and `return` (after return).
- Both parties and administrators can read all reports. Administrators cannot submit.
- Anyone else gets **404** for the reports and for every photo.

**When** the stage must be open. The server checks this against the booking status and the QR handover records:

| Stage | Open |
|---|---|
| `pickup` | While the booking is `approved` and its pickup window is open (from `HANDOVER_PICKUP_EARLY_MINUTES` before the start until the agreed end), and for `CONDITION_PICKUP_GRACE_MINUTES` (default 30) after the QR pickup |
| `return` | While the item is out (`active`; early returns happen), and for `CONDITION_RETURN_GRACE_HOURS` (default 24) after the QR return |

The client states the stage. A report for a stage that isn't open gets **409** `CONDITION_STAGE_CLOSED`; it is never filed under another stage.

**Immutable records.**
- There are no update or delete endpoints.
- A second report for the same stage gets **409** `CONDITION_REPORT_EXISTS` (with `error.reportId`); nothing is replaced.
- The only permitted correction is an **amendment** appended by the same person while the stage is open: a note, plus optional photos. The original is unchanged.
- Reports and amendments carry the server time and appear in the booking `history` (`kind: "condition_report"` and `"condition_amendment"`).

**Photos.**
- 1 to 8 per report (0 to 8 per amendment), in the `photos` field.
- JPEG, PNG or WebP, up to 5 MB each.
- **Type from content:** the type is detected from the bytes, never from the file name or the browser's content type.
- **Structure checked:**
  - JPEG: the markers, the frame header and the end-of-image marker
  - PNG: every chunk CRC, plus `IHDR`, `IDAT` and `IEND`
  - WebP: the RIFF sizes
  - Dimensions: 1 to 12,000 px per side, at most 50 megapixels.
- **One bad file refuses the whole submission;** nothing is stored.
- **Metadata removed:** EXIF (including GPS location), XMP, IPTC and comments are stripped before storage; the pixel data is untouched. The web client also re-encodes photos to upright JPEGs of at most 2560 px.
- **Limitation:** there is no image codec on the server, so the compressed pixels themselves are not decoded.
- **Storage:** files go under `PRIVATE_UPLOAD_DIR` (default `server/private-uploads`), which is never served statically and must not be inside `UPLOAD_DIR`. The database keeps the path, which is never sent to clients, plus type, size, dimensions and the **SHA-256** of the stored bytes.
- **Files and rows succeed or fail together.** Files are written before the database transaction and deleted if it fails.

### `GET /bookings/:id/condition-reports`

Renter, listing owner or admin. Returns:

```json
{ "conditionReports": {
  "bookingId": 1691, "reference": "ES-VAKQES7", "bookingStatus": "returned", "viewerRole": "owner",
  "disclaimer": "Condition reports record what the renter and the owner observed ...",
  "stages": {
    "pickup": {
      "window": { "open": false, "opensAt": null, "closesAt": "…", "reason": "…" },
      "handoverVerifiedAt": "…",
      "reports": { "owner": { "…report…" }, "renter": null },
      "canSubmit": false, "canAmend": false },
    "return": { "…": "…" } } } }
```

A `null` report means **missing**: nothing was recorded by that person.

A report looks like this:

```json
{ "id": 70, "stage": "return", "submittedBy": { "role": "owner", "fullName": "…" }, "conditionGrade": "damaged",
  "notes": "…", "bookingStatusAtSubmission": "returned", "submittedAt": "…",
  "minutesFromHandover": 0, "recordedBeforeHandover": false,
  "photos": [{ "id": 91, "url": "/api/bookings/1691/condition-photos/91", "mimeType": "image/jpeg",
               "width": 1200, "height": 900, "sizeBytes": 40034, "sha256": "…", "addedAt": "…" }],
  "amendments": [{ "id": 12, "note": "…", "addedAt": "…", "photos": [] }] }
```

### `POST /bookings/:id/condition-reports`

Renter or listing owner, with the CSRF header, as `multipart/form-data`:
- `stage`: `pickup` or `return`
- `conditionGrade`: `excellent`, `good`, `fair`, `damaged` or `unusable`
- `notes`: 10 to 2000 characters
- `photos`: 1 to 8 files

Any other field, such as `bookingId`, `submittedBy` or `createdAt`, gets **400**. Returns **201** `{ report }`.

Errors:
- **400** `VALIDATION_ERROR`, `NO_PHOTOS`, `UNSUPPORTED_FILE_TYPE`, `INVALID_IMAGE`, `TOO_MANY_PHOTOS` or `UNEXPECTED_FILE_FIELD`
- **413** `FILE_TOO_LARGE`
- **403** `CONDITION_PARTIES_ONLY` (admin)
- **404** for non-parties
- **409** `CONDITION_STAGE_CLOSED` or `CONDITION_REPORT_EXISTS`

### `POST /bookings/:id/condition-reports/:reportId/amendments`

The report's submitter, as `multipart/form-data`: `note` (5 to 1000 characters) and optional `photos`. Returns **201** `{ report }` with the amendment appended.

Errors:
- **403** `CONDITION_REPORT_NOT_YOURS`
- **404** `REPORT_NOT_FOUND`, including a report that belongs to a different booking
- **409** `CONDITION_STAGE_CLOSED`
- the same file errors as above

### `GET /bookings/:id/condition-photos/:photoId`

Renter, listing owner or admin. Streams the stored file with:
- `Cache-Control: private, no-store`
- `X-Content-SHA256`, which matches the report's `sha256`

The photo must belong to a report of **this** booking; otherwise **404** `PHOTO_NOT_FOUND`. Non-parties get **404** and signed-out requests get **401**.

## Reviews

Ratings and reviews tied to **genuine completed rentals**. No review is ever created by the system or the seed data, and no rating is shown unless stored reviews back it.

### Model

| Review type (`subject`) | Rates | Averaged over | Shown on |
|---|---|---|---|
| `equipment` | The item that was rented | That listing's published equipment reviews | The listing page and marketplace cards |
| `owner` | The owner, as someone to rent from | Published owner reviews across all of the owner's listings | The listing's owner section and the owner's public profile |

- **Who:** only the **renter** of a booking whose status is **`completed`** (returned by QR handover, with the payment records settled).
- **When:** within `REVIEW_WINDOW_DAYS` (default 90) of completion.
- **How many:** each type at most once per booking (`UNIQUE (booking_id, reviewer_id, subject)`). Each review has a whole-number `rating` from 1 to 5 and an optional `comment` (up to 2000 characters).
- **Self-review:** owners can never review their own listing, and the database also refuses a review whose reviewer is the owner.
- **No edits:** reviews are **never edited or deleted** and there are no such endpoints. A second review of the same type gets **409** `REVIEW_EXISTS`.
- **No side effects:** creating a review only inserts into `reviews`. Booking status, status history and payment records are untouched.
- **Averages:** computed from stored, **published** reviews. With none, `average` is `null` and the UI says "No reviews yet".
- **Privacy:** public lists show the reviewer as "First L.", never an email, full name or user id.

### Moderation

- Administrators may **hide** a published review, or **restore** a hidden one, and must give a reason.
- **Content kept:** the rating and comment are kept unchanged.
- **Effect:** hidden reviews leave public lists and averages. The listing shows how many were hidden.
- **Transparency:** the author and the listing owner see the status and the reason on the booking.
- **Audit:** every action is written to `review_moderation_events` and to `admin_audit_logs` (`review.hide` / `review.restore`).

### `GET /bookings/:id/reviews`

Renter, listing owner or admin; anyone else gets **404**. Returns:

```json
{ "reviews": { "bookingId": 3637, "bookingStatus": "completed", "viewerRole": "renter", "reviewWindowClosesAt": "…",
  "eligibility": { "equipment": { "canReview": false, "code": "REVIEW_EXISTS", "reason": "…" },
                   "owner": { "canReview": true, "code": null, "reason": null } },
  "reviews": [{ "id": 189, "subject": "equipment", "rating": 4, "comment": "…", "status": "published",
                "createdAt": "…", "reviewer": { "publicName": "Anita G." }, "moderation": null }] } }
```

`moderation` is `{ hiddenAt, reason }` while a review is hidden.

### `POST /bookings/:id/reviews`

Signed in, with the CSRF header. Body (strict): `{ "subject": "equipment" | "owner", "rating": 1-5, "comment"? }`. `rating` must be a JSON whole number; `"4"`, `3.5`, `0` and `6` get **400**. Sending `reviewerId`, `bookingId`, `status`, `equipmentId` or `createdAt` gets **400**.

Returns **201** `{ review }`.

Errors:
- **400** `VALIDATION_ERROR`
- **401** when signed out
- **403** `OWN_LISTING` (the listing owner) or `REVIEW_RENTER_ONLY` (admin)
- **404** for non-parties
- **409** `BOOKING_NOT_COMPLETED`, `REVIEW_WINDOW_CLOSED` or `REVIEW_EXISTS`

### `GET /equipment/:id/reviews?page=&pageSize=`

Public, for listings the viewer may see. Returns published reviews, newest first:

```json
{ "reviews": { "equipmentRating": { "average": "4.0", "count": 1, "distribution": { "1": 0, "2": 0, "3": 0, "4": 1, "5": 0 } },
  "ownerRating": { "average": "3.5", "count": 2, "distribution": { "…": 0 } },
  "items": [{ "id": 189, "subject": "equipment", "rating": 4, "comment": "…", "createdAt": "…",
              "reviewer": { "publicName": "Anita G." }, "rentalStartedAt": "…" }],
  "page": 1, "pageSize": 10, "total": 3, "totalPages": 1, "hiddenCount": 1 } }
```

Listing details (`GET /equipment/:id`) also carry `rating: { average, count }` and `owner.rating`. Marketplace results carry `rating`, and owners' public profiles carry `ownerRating`.

### `GET /admin/reviews?status=published|hidden&page=` and `POST /admin/reviews/:id/moderation`

**Admin role** only; everyone else gets **403**.
- The list includes the reviewer's full name, the listing, the booking reference and the moderation history.
- Moderation body: `{ "action": "hide" | "restore", "reason": "5-500 characters" }`.
- Errors: **404** `REVIEW_NOT_FOUND`; **409** `REVIEW_ALREADY_IN_STATE`.

## Problem reports

Renters and owners report problems to EquipShare administrators. Reports are **never decided automatically**: an administrator reviews each one, acts through the normal tools (suspend a listing or account, cancel a booking, record a payment outcome), and records what was done.

### `POST /reports`

Signed in as a **renter or owner**, with the CSRF header. Body (strict):

```json
{ "targetType": "booking" | "equipment" | "user", "targetId": 123,
  "category": "damage" | "no_show" | "late_return" | "misleading_listing" | "payment_issue" | "conduct" | "other",
  "description": "20-4000 characters" }
```

| Target | Allowed when | Stored as related user |
|---|---|---|
| `booking` | the reporter is its renter or the listing owner (else **404**) | the other party |
| `equipment` | the listing is public, or the reporter has booked it; not their own (**403** `OWN_LISTING`) | the listing owner |
| `user` | the two share a booking (else **403** `REPORT_NO_RELATIONSHIP`); not yourself (**400** `CANNOT_REPORT_SELF`) | that person |

A second report about the same target while one is still open or under review gets **409** `REPORT_ALREADY_OPEN` (with `error.reportId`). Administrators get **403** `REPORT_ADMIN`. Returns **201** `{ report }` with `status: "open"`.

### `GET /reports/mine`

The signed-in user's own reports: target, category, description, `status`, `resolutionNote` (the outcome note, once resolved or dismissed) and timestamps. Internal administrator notes are not included.

## Administration

Every `/admin/*` endpoint requires the **admin role on the server**. Signed-out requests get **401**; renters and owners get **403** `FORBIDDEN`. Hiding pages in the frontend is only a convenience.

Lists accept `page` (20 per page; 30 for the audit log) and return `{ items, page, pageSize, total, totalPages }`. Unknown filters get **400**. Searches use escaped `LIKE`, so `%` and `_` match literally.

| Endpoint | Filters | Notes |
|---|---|---|
| `GET /admin/dashboard` | | Counts from the database at request time:<br>• users by role and status<br>• listings by status<br>• bookings by effective status (stale pending requests count as expired)<br>• active and overdue rentals<br>• reports by status, and how many need attention<br>• disputed payment outcomes and deposits held<br>• reviews and hidden reviews<br>• `pendingIssues`: `{ total, items }`, the oldest unresolved open/under-review reports, open deposit claims, disputed records, failed refunds and overdue rentals, each `{ type, id, since, link, title, detail }` |
| `GET /admin/users` | `q` (name, email, city), `role`, `status` | Includes listing count, rental count and open reports against each user. Never the password hash |
| `GET /admin/users/:id` | | Account and profile, signed-in session count, listings, bookings split into `current` (pending/approved/active) and `history`, reports filed and about the user, audit entries, `canSuspend` / `suspendBlocker` / `canReactivate` |
| `POST /admin/users/:id/suspend` | body `{ reason }` (5–500) | See [Account suspension](#account-suspension) |
| `POST /admin/users/:id/reactivate` | body `{ reason }` | Login and listings work again |
| `GET /admin/listings` | `q` (title, owner, email, city), `status` | Open reports first |
| `GET /admin/listings/:id` | | The listing, photos, rating, owner, bookings split into `current` and `history`, reports about it, `moderationHistory` (audit entries) and `allowedDecisions` |
| `POST /admin/listings/:id/moderation` | body `{ decision, reason }` (reason 5–500) | `approve`: recorded, status unchanged. `reject`: removed from the marketplace (`suspended`); the owner can't republish it. `restore`: `suspended` → `inactive`. Nothing is deleted and open bookings are not cancelled (they are counted in the audit entry). Not allowed from the current status: **409** `MODERATION_NOT_ALLOWED`. Audit-logged as `equipment.<decision>` with `{ from, to, openBookings }` |
| `GET /admin/bookings` | `q` (reference, equipment, renter, owner), `status`, `period=current\|history` | Read-only; each booking's page shows its full record and the admin cancel action |
| `GET /admin/payments` | `q`, `component`, `status`, `acknowledgement`, `issue` (`claim_open`, `disputed`, `refund_failed`, `refund_pending`) | Read-only payment **records**, each with the latest refund attempt (`refund: { status, mode, attempts }`), any open claim (`openClaim: { reason, proposedDeduction }`) and `retainedAmount`. Decisions are taken on the booking page |
| `GET /admin/reports` | `q`, `status` (or `active` = open + under review), `targetType`, `category` | Open reports first |
| `GET /admin/reports/:id` | | The report, its target (with statuses), the reporter, event history, and counts of other reports about the same person or listing |
| `POST /admin/reports/:id/status` | body `{ status, note }` (note 5–1000) | Transitions are listed below. The same status adds a note only (not allowed on closed reports: **409** `REPORT_CLOSED`) |
| `GET /admin/reviews`, `POST /admin/reviews/:id/moderation` | | See [Reviews](#reviews) |
| `GET /admin/audit-logs` | `targetType`, `targetId`, `action` (prefix, e.g. `user.`), `adminId` | Newest first |

### Report status transitions

| From | To |
|---|---|
| `open` | `under_review`, `resolved`, `dismissed` |
| `under_review` | `resolved`, `dismissed` |
| `resolved`, `dismissed` | `under_review` (reopen) |

Any other change gets **409** `INVALID_REPORT_TRANSITION`.
- **Closing:** resolving or dismissing stores the note as `resolutionNote`, which the reporter sees, plus `resolvedBy` and `resolvedAt`. Reopening clears them.
- **History:** every change or note is a `report_events` row and an audit entry (`report.status_change` or `report.note`).

### Account suspension

- **Reason required.** The change is audit-logged as `user.suspend` / `user.reactivate`, with `{ from, to, role, sessionsEnded, openBookings }`.
- **Signed out at once.** The account's sessions are deleted, so existing cookies get **401**. Logging in gets **403** `ACCOUNT_SUSPENDED`, and so does any request from a session that still exists.
- **Listings hidden.** A suspended owner's listings leave the marketplace, return **404** on their public page, and can't be booked.
- **Nothing deleted or cancelled.** Bookings, payment records, condition reports, reviews and reports stay as they are, and the other party can still open shared bookings. Open bookings are counted in the audit entry and shown to the administrator, who decides separately whether to cancel any.
- **Guards:** **409** `CANNOT_SUSPEND_SELF`, and **409** `LAST_ADMIN` (the last active administrator can't be suspended).
- **Simultaneous suspensions:** the active administrators' rows are locked and the acting admin must still be active, so two admins suspending each other at the same moment can't both succeed.
- **Already done:** **409** `ACCOUNT_ALREADY_IN_STATE` when the account already has that status.

### Audit log entries

Each entry records the acting administrator, the `action`, the affected record (`targetType` + `targetId`), the `reason`, and `details` (before/after values: never passwords, tokens or payment credentials), with a server timestamp.

Actions:
- `user.suspend`, `user.reactivate`
- `equipment.status_change`, `equipment.update`, `equipment.approve`, `equipment.reject`, `equipment.restore`
- `booking.cancel`
- `payment.<action>` (administrators: `cancel`, `release_deposit`, `open_claim`, `decide_claim`, `withdraw_claim`, `resolve_dispute`)
- `report.status_change`, `report.note`
- `review.hide`, `review.restore`
