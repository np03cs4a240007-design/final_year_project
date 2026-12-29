# EquipShare database design

MySQL 8.0.16 or later, InnoDB, `utf8mb4`. The schema is created only by the versioned migrations in
[`server/src/db/migrations`](../server/src/db/migrations). Demo data is kept separately in
[`server/src/db/seeds/dev-seed.js`](../server/src/db/seeds/dev-seed.js).

## Conventions

| Topic | Rule |
|---|---|
| Names | `snake_case`. Tables are plural nouns. Foreign keys are named `<entity>_id`. Constraints are named `fk_`, `uq_`, `idx_`, `chk_` + table + purpose |
| Primary keys | `id BIGINT UNSIGNED AUTO_INCREMENT`. The exception is `user_profiles`, which uses `user_id` because it is a strict 1:1 extension of `users` |
| Money | `DECIMAL(10,2)` in Nepalese rupees, never `FLOAT`. The API returns these as strings so no rounding happens |
| Timestamps | `DATETIME(3)` in **UTC**. Every connection sets `time_zone = '+00:00'`. The frontend shows them in Asia/Kathmandu time |
| Booking periods | `bookings.start_at` / `end_at` are UTC `DATETIME(3)`, in whole minutes, forming a **half-open** interval `[start_at, end_at)` (migration `012`) |
| Calendar dates | Owner blocks (`equipment_blocked_dates`) use `DATE` and include both days. A block covers Nepal `00:00` on its first day to `24:00` on its last |
| Status fields | `ENUM`, so invalid states are rejected by the database itself. Adding a state requires a new migration, which is deliberate |
| Deletion | Business records (users, equipment, bookings, payments) are **never hard-deleted**. They are deactivated or suspended, and their foreign keys use the default `RESTRICT`. Only dependent detail rows (images, specifications, profile, report photos) cascade |
| Demo data | `users.is_demo_data` and `equipment.is_demo_data` mark seeded rows so the UI can label them |

## Entity-relationship diagram

```mermaid
erDiagram
    users ||--|| user_profiles : "has"
    users ||--o{ user_sessions : "signed in as"
    users ||--o{ equipment : "owns"
    categories ||--o{ equipment : "classifies"
    equipment ||--o{ equipment_images : "has"
    equipment ||--o{ equipment_specifications : "has"
    equipment ||--o{ equipment_blocked_dates : "blocked for"
    equipment ||--o{ bookings : "is booked in"
    users ||--o{ bookings : "rents (renter)"
    bookings ||--o{ booking_status_history : "records"
    bookings ||--o{ payment_records : "fee + deposit (max 1 each)"
    payment_records ||--o{ payment_events : "audit trail"
    payment_records ||--o{ deposit_claims : "damage / missing-item claims"
    payment_records ||--o{ deposit_refunds : "refund attempts"
    bookings ||--o{ handover_tokens : "issues"
    bookings ||--o{ handover_events : "pickup/return (max 1 each)"
    handover_tokens |o--o| handover_events : "used by"
    bookings ||--o{ handover_rejections : "refused attempts"
    bookings ||--o{ condition_reports : "max 1 per stage per party"
    condition_reports ||--o{ condition_report_photos : "has"
    condition_reports ||--o{ condition_report_amendments : "corrections (append-only)"
    condition_report_amendments |o--o{ condition_report_photos : "adds"
    bookings ||--o{ reviews : "max 1 per subject (renter only)"
    users ||--o{ reviews : "writes"
    reviews ||--o{ review_moderation_events : "hide / restore"
    users ||--o{ user_reports : "files"
    bookings |o--o{ user_reports : "about"
    equipment |o--o{ user_reports : "about"
    user_reports ||--o{ report_events : "admin review history"
    users ||--o{ admin_audit_logs : "performs (admin)"

    users {
        bigint id PK
        varchar email UK
        varchar password_hash
        enum role "renter | owner | admin"
        enum account_status "active | suspended"
        tinyint is_demo_data
    }
    user_profiles {
        bigint user_id PK, FK
        varchar full_name
        varchar phone
        varchar city
        enum theme_preference
    }
    user_sessions {
        bigint id PK
        bigint user_id FK
        char token_hash UK
        datetime expires_at
    }
    categories {
        bigint id PK
        varchar name UK
        varchar slug UK
    }
    equipment {
        bigint id PK
        bigint owner_id FK
        bigint category_id FK
        varchar title
        enum condition_grade
        decimal rental_rate
        enum pricing_unit "day"
        decimal deposit_amount
        varchar location_city
        enum status "draft | active | inactive | suspended"
    }
    equipment_images {
        bigint id PK
        bigint equipment_id FK
        varchar file_path UK
        enum mime_type
        int file_size_bytes
    }
    equipment_specifications {
        bigint id PK
        bigint equipment_id FK
        varchar spec_name
        varchar spec_value
    }
    equipment_blocked_dates {
        bigint id PK
        bigint equipment_id FK
        date start_date
        date end_date
    }
    bookings {
        bigint id PK
        char booking_reference UK
        bigint equipment_id FK
        bigint renter_id FK
        datetime start_at "UTC, inclusive"
        datetime end_at "UTC, exclusive"
        smallint rental_days
        decimal daily_rate "snapshot"
        decimal rental_amount "snapshot"
        decimal deposit_amount "snapshot"
        enum status
        datetime expires_at "pending only"
    }
    booking_status_history {
        bigint id PK
        bigint booking_id FK
        enum from_status
        enum to_status
        bigint changed_by FK
    }
    payment_records {
        bigint id PK
        bigint booking_id FK
        enum component "rental_fee | security_deposit"
        decimal amount "booking snapshot"
        enum status
        enum recording_mode "manual | simulated"
        decimal retained_amount
        enum renter_acknowledgement
    }
    payment_events {
        bigint id PK
        bigint payment_record_id FK
        varchar action
        enum from_status
        enum to_status
        bigint actor_id FK
        enum actor_role
    }
    handover_tokens {
        bigint id PK
        bigint booking_id FK
        enum stage "pickup | return"
        bigint issued_to FK
        char token_hash UK
        char manual_code_hash
        datetime expires_at
        tinyint failed_attempts
        datetime used_at
        datetime revoked_at
    }
    handover_events {
        bigint id PK
        bigint booking_id FK
        bigint equipment_id FK
        enum stage
        bigint token_id FK
        bigint presented_by FK
        bigint verified_by FK
        enum method
        datetime scheduled_at
        datetime verified_at
    }
    handover_rejections {
        bigint id PK
        bigint booking_id FK
        bigint token_id FK
        bigint attempted_by FK
        varchar reason_code
    }
    condition_reports {
        bigint id PK
        bigint booking_id FK
        enum stage
        bigint equipment_id FK
        bigint submitted_by FK
        enum submitter_role
        enum condition_grade
        text notes
        enum booking_status
        datetime created_at
    }
    condition_report_amendments {
        bigint id PK
        bigint report_id FK
        bigint author_id FK
        varchar note
        datetime created_at
    }
    condition_report_photos {
        bigint id PK
        bigint report_id FK
        bigint amendment_id FK
        varchar storage_key UK
        char sha256
        smallint width
        smallint height
    }
    reviews {
        bigint id PK
        bigint booking_id FK
        bigint equipment_id FK
        bigint owner_id FK
        bigint reviewer_id FK
        enum subject "equipment | owner"
        tinyint rating "1-5"
        varchar comment
        enum status "published | hidden"
    }
    review_moderation_events {
        bigint id PK
        bigint review_id FK
        bigint admin_id FK
        enum action "hide | restore"
        varchar reason
    }
    user_reports {
        bigint id PK
        bigint reporter_id FK
        enum target_type "booking | equipment | user"
        bigint booking_id FK
        bigint equipment_id FK
        bigint reported_user_id FK
        enum category
        enum status
        varchar resolution_note
    }
    report_events {
        bigint id PK
        bigint report_id FK
        bigint admin_id FK
        enum from_status
        enum to_status
        varchar note
    }
    admin_audit_logs {
        bigint id PK
        bigint admin_id FK
        varchar action
        enum target_type
        bigint target_id
    }
```

`user_reports.reported_user_id` and `resolved_by`, as well as the `changed_by`, `recorded_by` and `created_by` columns, also reference `users`. They are left out of the diagram to keep it readable.

## Booking lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending : renter requests
    pending --> approved : owner approves
    pending --> rejected : owner rejects
    pending --> cancelled : renter cancels (or admin, with reason)
    pending --> expired : no decision within 48 h or before pickup
    approved --> cancelled : renter until 24 h before pickup / owner before pickup, with reason / admin, with reason
    approved --> active : pickup verified by QR
    active --> returned : return verified by QR
    returned --> completed : fee and deposit records settled (system)
    rejected --> [*]
    cancelled --> [*]
    expired --> [*]
    completed --> [*]
```

"Overdue" is not a stored status. It is worked out when needed as `status = 'active' AND end_at < now`, so it can never fall out of sync with the times.

**What blocks availability** (one definition, in `services/availability.service.js`):
- `approved` and `active` bookings
- `pending` requests until their `expires_at`
- owner blocks

Rejected, cancelled, expired, returned and completed bookings never block. The full transition table and policy are in [api.md](api.md#bookings).

## Why each table exists, and what is kept separate

| Table | Purpose and reasoning |
|---|---|
| `users` | Login and authorisation only: email, password hash, role, suspension. |
| `user_profiles` | Personal and public details (1:1). Kept apart so authentication never touches profile data, and profile edits never touch credentials. Migration `022` adds `theme_preference` (`system`, `light`, `dark`; default `system`): the interface theme, stored with the profile so it follows the user across devices. |
| `user_sessions` | Server-side login sessions (migration `009`). Stores the SHA-256 hash of the random cookie token, never the token itself. Logging out deletes the row. A password change deletes the user's other rows. Deleting a user cascades. |
| `categories` | Lookup table. The five initial categories are reference data the app needs, so migration `002` inserts them. They are not demo data. |
| `equipment` | One row per listing. Location is the city and area, plus an optional exact pickup point (`pickup_latitude`, `pickup_longitude`, `pickup_address`, migration `020`; private) and the public `approx_latitude` / `approx_longitude`, which are **stored generated columns** (the centre of the 0.01° cell holding the exact point) so the application cannot write or get them wrong. A `CHECK` requires both coordinates or neither, in range. `idx_equipment_status_approx` serves the nearby-search bounding box. `suspended` is set by an admin and differs from `inactive`, which the owner sets. The price is `rental_rate` plus an explicit `pricing_unit`, so the unit isn't implied by a column name (migration `010`). Only `day` exists for now, because bookings are charged per day. |
| `equipment_images` | 1:N photos. Files live on disk, and the row stores the unique relative path, the MIME type detected from the bytes, and the size. The first row by `sort_order` is the cover. |
| `equipment_specifications` | Name/value pairs. Specifications differ per category, so fixed columns would mostly sit empty. |
| `equipment_blocked_dates` | Periods the **owner** blocks. Booked periods are *not* copied here. Availability = blocked dates + approved/active bookings, so the same fact is never stored twice. |
| `bookings` | One rental request and the agreement that follows. **The owner is not stored**: it is always `equipment.owner_id`. `daily_rate`, `rental_amount` and `deposit_amount` are **deliberate snapshots**, so a later price change never changes an existing agreement. `CHECK`s enforce three rules: `end_at > start_at`; `rental_days = CEIL(seconds ÷ 86400)`, so started days count; and `rental_amount = daily_rate × rental_days`. `expires_at` (required while `pending`) is when an unanswered request stops holding the dates. |
| `booking_status_history` | Every status change with who made it and when, which gives a traceable timeline. Rows are only ever added. |
| `bookings` pickup snapshot | Migration `021`: `pickup_latitude`, `pickup_longitude`, `pickup_address` on `bookings`, copied from the listing when the owner approves, so a confirmed booking keeps the agreed pickup point. Same both-or-neither `CHECK`. Shown only to the booking's parties and administrators. |
| `payment_records` | Migration `013`, replacing the unused placeholder from `005`. **Records only: EquipShare does not transfer money.**<br>• One row per booking per component (`rental_fee`, `security_deposit`), enforced by `UNIQUE (booking_id, component)`.<br>• Created when a booking is approved, with `amount` copied from the booking snapshot and never changed.<br>• Separate status sets per component, enforced by a `CHECK`.<br>• `CHECK`s also require a recording mode once money has moved, and make kept + returned add up for retained deposits.<br>• `renter_acknowledgement` tracks whether the renter has confirmed or disputed a refund or deposit outcome; migration `019` adds `dispute_resolved`, set when an administrator records a decision on a dispute (the amount and status are not changed). |
| `payment_events` | Append-only audit trail for `payment_records`: action, status change, amount, method, reference, `recording_mode`, note, and who acted. A `CHECK` ensures `actor_role = 'system'` exactly when there is no `actor_id`. Administrator actions are also written to `admin_audit_logs`. |
| `deposit_claims` | Migration `018`. A damage, missing-item or other claim against a held deposit: who opened it (or the condition report that did), the owner's proposed deduction, and the **authorised** outcome. Possible outcomes: `agreed` (renter accepted that exact amount), `decided` (administrator) or `withdrawn`. A generated unique key allows one open claim per deposit. `CHECK`s tie the resolution fields to the status. |
| `deposit_refunds` | Migration `018`. One row per refund attempt: amount, deduction, mode (`manual`/`simulated`), status (`pending`, `succeeded`, `failed`), method, reference (`SIM-` for simulations), failure reason, and start/finish times. A generated unique key (`payment_record_id` while `pending` or `succeeded`) makes a duplicate or concurrent second refund impossible in the database itself. |
| `handover_tokens` | Migration `014`, replacing the unused placeholder from `006`. One short-lived, single-use code requested by the renter (`issued_to`) for one stage, which the server picks.<br>• Only hashes are stored: SHA-256 of the 256-bit QR token, and an HMAC of the 8-character manual code.<br>• `expires_at` (default 10 minutes), `used_at`, and `revoked_at` with `revoke_reason` (`replaced`, `too_many_attempts`, `stage_completed`).<br>• `failed_attempts` counts wrong manual codes; 5 revoke the code.<br>• `CHECK`s: a token is never both used and revoked, and the revoke reason is set exactly when it is revoked. |
| `handover_events` | The pickup or return verified by the server. Rows are only ever inserted.<br>• Stores the booking, equipment, stage, token, the renter who presented it, the owner who verified it, the method (`qr_scan` / `manual_code`), the agreed time (`scheduled_at`), and `verified_at` from the database clock.<br>• `UNIQUE (booking_id, stage)` and `UNIQUE (token_id)` make a second pickup, a second return, or a second use of a token impossible.<br>• A `CHECK` makes presenter ≠ verifier. |
| `handover_rejections` | Append-only log of refused handover attempts: who, which booking and token (when known), method and reason code. Never the token itself. |
| `condition_reports` | Migration `015`, replacing the unused placeholder from `006`. One inspection per party per stage: `UNIQUE (booking_id, stage, submitted_by)`, so before and after can be compared.<br>• Records the booking, equipment, submitter and their role, grade, notes (a `CHECK` limits them to 10–2000 characters), the booking status at the time, and `created_at` from the database clock.<br>• Never updated or deleted by the application. A record of what was observed, not proof of who caused damage. |
| `condition_report_amendments` | Append-only corrections by the report's submitter while the stage is open. The original report is never changed. |
| `condition_report_photos` | Evidence photos of a report or an amendment.<br>• `storage_key` is a path inside the private upload folder, which is never served statically or sent to clients.<br>• Also stores the detected type, size, dimensions and the SHA-256 of the stored (metadata-stripped) bytes, so a viewer can check a photo is unchanged. |
| `reviews` | Migration `016`, replacing the unused placeholder from `007`. Written only by the renter of a **completed** booking, which proves the rental took place.<br>• `subject` says what is rated: `equipment` (the item) or `owner` (the person renting it out). `UNIQUE (booking_id, reviewer_id, subject)` allows one of each per booking.<br>• `equipment_id` and `owner_id` are copied from the booking for indexed averages; a listing's owner never changes.<br>• `CHECK`s: rating 1–5, comment length, and reviewer ≠ owner.<br>• `status` (`published` / `hidden`) is the only column that ever changes, and only through moderation. Rating and comment are never edited. |
| `review_moderation_events` | Append-only record of each hide or restore: the administrator, from and to status, the reason (required) and the time. Also mirrored to `admin_audit_logs`. |
| `user_reports` | Migration `017`, replacing the unused placeholder from `008`. One problem report by a renter or owner about one target: `target_type` is `booking`, `equipment` or `user`.<br>• For a booking, the listing and the other party are stored too; for a listing, its owner.<br>• `CHECK`s: the target column matches `target_type`; the reporter is not the related user; the description is 20–4000 characters; `resolution_note`, `resolved_by` and `resolved_at` are set exactly while the report is `resolved` or `dismissed`. |
| `report_events` | Append-only record of every administrator status change or note on a report: who, from, to, note and time. Also mirrored to `admin_audit_logs`. |
| `admin_audit_logs` | Rows are only ever added: a record of consequential admin actions, with the reason and before/after details. |
| `schema_migrations` | Created by the migration runner. Records each applied file and its checksum. |

## Integrity rules enforced where

| Rule | Where |
|---|---|
| Unique email, booking reference and QR token hash | `UNIQUE` constraints |
| Positive prices, valid date ranges, ratings from 1 to 5, rental amount = rate × days | `CHECK` constraints |
| One pickup and one return per booking; a token used once | `UNIQUE (booking_id, stage)` and `UNIQUE (token_id)` on `handover_events` |
| Handover authorisation, windows, single active rental per item | `handover.service.js`. Confirmation locks equipment, then booking, then token rows, and uses locking reads. `tests/handover.test.js` proves duplicate and concurrent scans create one event |
| One condition report per party per stage; no silent replacement | `UNIQUE (booking_id, stage, submitted_by)` plus `condition.service.js`, which has no update or delete path. Corrections are separate amendment rows |
| Condition reports only in their window, only by the two parties | `condition.service.js`. It checks against the booking status and the `handover_events` times, holding shared locks in the global equipment-then-booking order |
| Reviews only by the renter of a completed booking, once per subject, never edited | `review.service.js` (status, relationship and window checked under a shared booking lock) plus `UNIQUE` and `CHECK` constraints on `reviews`. There are no update or delete routes |
| A deposit is refunded once, only after a verified return and the owner's inspection (or a cancelled booking), and nothing is deducted without the renter's agreement or an admin decision | `deposit.service.js`, under the booking and record row locks, plus `uq_deposit_refunds_active` and `uq_deposit_claims_open` |
| Averages only from real published reviews | `utils/ratings.js`. No reviews gives `average: null`, never a default |
| Completion only when returned and settled | `completion.service.js`, called after the return and after every payment action |
| No overlapping blocking bookings for one item | `booking.service.js`. Every create, approve, reject and cancel locks the equipment row (`SELECT … FOR UPDATE OF e`) in a transaction, then runs a locking overlap read. MySQL has no exclusion constraints, so locking is the guarantee. `tests/bookings.test.js` proves it with concurrent requests and approvals |
| Price arithmetic and period integrity | `CHECK` constraints on `bookings` (migration `012`) |
| Deadlock victims | Under concurrent load InnoDB may roll back one transaction as a deadlock victim. `db/transaction.js` (`withTransaction`) retries the whole transaction up to 3 times on `ER_LOCK_DEADLOCK` and on nothing else. This is safe because InnoDB has already undone it. Tested in `tests/transaction.test.js` |
| Only the owner approves, only admins suspend, and so on | `requireAuth` / `requireRole` middleware on every route (`/api/admin/*` requires the admin role), plus relationship checks against the database in each service |
| No admin can suspend themselves; the last active admin stays active | `admin.service.js` locks the active admin rows while checking. Tested with two admins suspending each other at once |
| Suspension ends sessions but keeps history | `admin.service.js` deletes `user_sessions` rows only. Bookings, payments, condition reports, reviews and reports are never deleted |

## Indexes (beyond primary and foreign keys)

- `equipment (status, category_id, rental_rate)` and `(status, location_city)`: marketplace filters and sorting.
- `FULLTEXT equipment (title, description)`: the relevance score for keyword search. Matching itself uses escaped `LIKE` on each word, which gives predictable substring matches at this project's scale.
- `equipment (status, created_at)`, `(status, rental_rate)` and `(status, condition_grade)` (migration `011`): sorting by newest or price, and filtering by condition, across all categories.
- `bookings (equipment_id, status, start_at, end_at)`: availability and overlap checks.
- `bookings (renter_id, status, start_at)`: the renter's workspace.
- `bookings (status, expires_at)`: finding expired pending requests.
- `payment_records (component, status)`, `payment_records (renter_acknowledgement)` and `user_reports (status, created_at)`: admin queues, for example disputed deposits.
- `admin_audit_logs (target_type, target_id)`: the history of one user or listing.
