# MediQueue

MediQueue is a clinic appointment booking and live queue web app for patients, receptionists, and doctors.
It prevents double-booked slots using PostgreSQL locks and partial unique indexes, even when many requests arrive at the same time.
Patients, reception desks, and doctors see queue changes and schedule delays live in the browser without refreshing.

## Links

- **Repository:** https://github.com/SAIFUL-SIFAT/MediQueue
- **Live web app:** https://medi-queue-rho-one.vercel.app/
- **Live API:** https://mediqueue-cg2m.onrender.com
- **Swagger docs (`/api/docs`):** https://mediqueue-cg2m.onrender.com/api/docs (local: `http://localhost:3002/api/docs`)

## Demo accounts

All accounts are created by [api/src/database/seed.ts](api/src/database/seed.ts) using fictional data.
Password for every account: **`DemoPass123!`**

| Role | Name | Branch | Phone | Dashboard |
| --- | --- | --- | --- | --- |
| Patient | Amina Rahman | — | `+8801700000001` | `/book` |
| Patient | Tariq Hasan | — | `+8801700000002` | `/book` |
| Receptionist | Nadia Karim | Central Clinic | `+8801700000003` | `/reception` |
| Receptionist | Rina Akter | Northside Clinic | `+8801700000006` | `/reception` |
| Doctor | Dr. Farhan Chowdhury | Central Clinic (Cardiology) | `+8801700000004` | `/doctor` |
| Doctor | Dr. Samira Ahmed | Northside Clinic (Pediatrics) | `+8801700000005` | `/doctor` |

Note: `/login` has quick-fill buttons for Amina, Nadia, Rina, Dr. Farhan, and Dr. Samira.

##  reviewer walkthrough

Because login uses an `httpOnly` cookie per browser profile, open **separate incognito windows or browser profiles** if you want all three roles open at once on `http://localhost:3000`.

1. **Patient books a slot (`+8801700000001`)**
   - Sign in on `/login` using **Patient (Amina)**.
   - On `/book`, step `1. Choose doctor`: click **Dr. Farhan Chowdhury** for **Today**.
   - Step `2. Choose time`: click a `Free` slot (it becomes `Selected`, it does not book yet).
   - Step `3. Confirm`: click **Confirm booking**.
   - Watch the **Active Booking** card at the top update to **BOOKED** with your serial number, progress bar at **Booked**, and the other slots in that session turn **Locked**.

2. **Reception checks the patient in (`+8801700000003`)**
   - Sign in as **Reception · Central (Nadia)**.
   - In the **Branch Sessions** grid at the top, notice today's card shows **`1 booked`** (not hidden inside a scroll strip).
   - Click **Check in** on Amina's row.
   - Watch the **Live Queue** card on the right of **Reception**, **Patient**, and **Doctor** update immediately to **Waiting: 1** with Amina's serial.

3. **Doctor calls next and completes (`+8801700000004`)**
   - Sign in as **Doctor · Central (Dr. Farhan)**.
   - Beside **Call next**, you will see `Next: #serial — Amina Rahman`.
   - Click **Call next**. Watch **Current Patient** and the **Live Queue** panel on every open window switch to **Now Serving `#serial`**, and Amina's progress strip move to **With doctor**.
   - Click **Complete visit**. The **Current Patient** card resets to `Serial —`, and the **Live Queue** panel clears **Now Serving**.

4. **Optional schedule change check**
   - On `/reception` or `/doctor`, enter a delay in minutes and a reason, click **Delay**, then click **Confirm**.
   - On Amina's `/book` page, a new in-app notification appears and the **Live Queue** panel displays the delay banner.

## Local setup

### Prerequisites

- Node.js 22+ and npm
- PostgreSQL 16 (or Docker)

### 1. Start PostgreSQL

I used Docker locally on host port `5435` (because `5432` was already busy on my machine):

```bash
docker run -d \
  --name mediqueue_postgres \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=mediqueue \
  -p 5435:5432 \
  postgres:16-alpine
```

You can also use the included [docker-compose.yml](docker-compose.yml) (`docker compose up -d db`).

### 2. Configure environment variables

Copy the example files and adjust values if your ports differ:

```bash
cp api/.env.example api/.env
cp web/.env.example web/.env
```

`api/.env` variables:

| Variable | Example | Purpose |
| --- | --- | --- |
| `PORT` | `3002` | Port the NestJS API listens on (`api/.env.example` defaults to `3001`) |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed browser origin for CORS and SSE |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5435/mediqueue` | PostgreSQL connection string |
| `JWT_SECRET` | `replace-with-long-random-secret` | Signing secret for `httpOnly` JWT cookies |

`web/.env` variables:

| Variable | Example | Purpose |
| --- | --- | --- |
| `API_INTERNAL_URL` | `http://localhost:3002` | Destination for Next.js `/api/*` rewrite proxy |
| `NEXT_PUBLIC_API_URL` | `http://localhost:3002` | Direct API base URL for public SSE `EventSource` |

### 3. Install, build, migrate, and seed

```bash
cd api
npm install
npm run build
npm run migration:run
npm run seed
```

`npm run seed` uses `Asia/Dhaka` time and seeds sessions for today plus the next 6 days (7 days total). It is safe to re-run because it skips records that already exist.

### 4. Run both apps

Terminal 1 (API):

```bash
cd api
npm run start:dev
```

Terminal 2 (Web):

```bash
cd web
npm install
npm run dev
```

Open `http://localhost:3000`.

## Running tests and what they prove

Run all backend unit and PostgreSQL integration tests (requires PostgreSQL running and migrated with `api/.env` configured):

```bash
cd api
npx tsc --noEmit
npm run lint
npm run build
npm test
```

Latest real run: **5 test files, 14 tests passed** (`vitest run`).

| Test file | Type | What it proves |
| --- | --- | --- |
| `src/app.controller.spec.ts` | Unit | Root and `GET /health` endpoints respond properly |
| `src/auth/auth.spec.ts` | Unit | Patient registration hashes passwords with `bcrypt` and rejects duplicate phones; login rejects bad passwords; `JwtAuthGuard` rejects missing/invalid cookies and accepts valid ones; `RolesGuard` enforces `@Roles()` |
| `src/appointments/booking.spec.ts` | Real PostgreSQL | Computes 12 slots for a 3-hour 15-minute session; out of **20 parallel requests** for one slot, exactly 1 succeeds and 19 get `409 Conflict`; retrying the same `Idempotency-Key` returns the original booking; booking a second slot in the same session fails; another patient cannot cancel someone else's booking (`403`); owner cancel frees the slot |
| `src/queue/queue.spec.ts` | Real PostgreSQL | Cross-branch receptionist check-in is blocked (`403`); late arrival with a lower serial still goes before a higher serial; **2 simultaneous `call-next` requests** produce 1 success and 1 `409 Conflict`; `completeCurrent` finishes the visit; SSE emits non-PII `PublicQueueState` (`sessionId`, `status`, `delayMinutes`, `currentSerial`, `checkedInSerials`) |
| `src/sessions/schedule.spec.ts` | Real PostgreSQL | Delay updates `status`, `delayMinutes`, increments `version`, writes `AuditLog`, and notifies only booked patients; stale `version` returns `409`; cross-branch delay is blocked (`403`); cancelling a session writes `AuditLog`, notifies booked patients, and rejects new bookings (`409`) |

Frontend checks:

```bash
cd web
npm run lint
npx tsc --noEmit
```

Latest real run: **0 errors, 0 warnings**.

## Entity-relationship diagram

Generated directly from the TypeORM entities in `api/src/database/entities/` and `api/src/database/migrations/1735380000000-InitialSchema.ts`:

```mermaid
erDiagram
  branches ||--o{ users : "employs (nullable)"
  branches ||--o{ doctor_sessions : hosts
  users ||--o| doctors : "is"
  doctors ||--o{ doctor_sessions : runs
  doctor_sessions ||--o{ appointments : contains
  users ||--o{ appointments : books
  users ||--o{ notifications : receives
  users ||--o{ audit_logs : performs

  branches {
    uuid id PK
    varchar name
    varchar address
  }

  users {
    uuid id PK
    varchar name
    varchar phone UK
    varchar password_hash
    user_role_enum role
    uuid branch_id FK "nullable"
  }

  doctors {
    uuid id PK
    uuid user_id FK "unique"
    varchar specialty
  }

  doctor_sessions {
    uuid id PK
    uuid doctor_id FK
    uuid branch_id FK
    date session_date
    time start_time
    time end_time
    int slot_minutes
    session_status_enum status
    int delay_minutes
    int version
  }

  appointments {
    uuid id PK
    uuid session_id FK
    uuid patient_id FK
    time slot_time
    int serial
    appointment_status_enum status
    varchar idempotency_key "nullable"
    timestamptz created_at
  }

  notifications {
    uuid id PK
    uuid user_id FK
    text message
    timestamptz read_at "nullable"
    timestamptz created_at
  }

  audit_logs {
    uuid id PK
    uuid actor_id FK
    varchar action
    varchar entity
    uuid entity_id
    jsonb changes
    text reason "nullable"
    timestamptz created_at
  }
```

Partial unique indexes on `appointments`:
- `UQ_appointments_session_slot_active`: `(session_id, slot_time) WHERE status <> 'CANCELLED'`
- `UQ_appointments_session_patient_active`: `(session_id, patient_id) WHERE status <> 'CANCELLED'`
- `UQ_appointments_session_in_consultation`: `(session_id) WHERE status = 'IN_CONSULTATION'`
- `UQ_appointments_patient_idempotency`: `(patient_id, idempotency_key) WHERE idempotency_key IS NOT NULL`

## Known limitations

- **Single-instance SSE:** Live events use an in-memory RxJS `Subject`, so running multiple API replicas would need Redis pub/sub.
- **In-app notifications only:** There is no real SMS or email delivery.
- **Seeded sessions only:** There is no admin UI to create branches, staff, or doctor sessions.


