# Blood360 / hemoLink development application

Blood360 is a local development application for demonstrating blood-donation workflows. It is not a production-ready healthcare product, emergency dispatch service, clinical decision tool, or source of verified blood availability. Seeded people, facilities, stock, requests, appointments and camps are fictional.

## Architecture

- `stitch_blood360_healthcare_donation_platform/` contains the existing Google Stitch pages, shared navigation, API client and dashboard integration.
- `backend/server.js` serves the frontend and JSON API from one Express process on port `3001` by default.
- `backend/routes/` contains authentication, directory, request, inventory, donor, appointment, camp, donation, notification, organization, dashboard and administrator APIs.
- `backend/database/sqlite.js` applies versioned schema migrations, enforces SQLite foreign keys and uses WAL for persistent local storage.
- `data/hemolink.sqlite` is the default database. Git ignores SQLite data, environment files and private imports.
- `database/schema.sql` and `backend/config/db.js` preserve the planned MySQL schema/configuration. MySQL is not a supported runtime provider yet; do not set `DB_PROVIDER=mysql`.

## Requirements and quick start (Windows)

Install Node.js 18+ and npm. From the repository root in PowerShell:

```powershell
Copy-Item .env.example .env
npm.cmd install
npm.cmd run db:init
npm.cmd run db:seed
npm.cmd start
```

Open <http://127.0.0.1:3001/>. For development with automatic restarts, use `npm.cmd run dev` instead of `npm.cmd start`. No MySQL service is needed.

SQLite is the default provider. Set `SQLITE_DB_PATH` in `.env` to choose another local file. `HOST` defaults to loopback (`127.0.0.1`); only change it when you intentionally want other devices to access this development server.

## Demonstration data and accounts

`npm.cmd run db:seed` creates fictional records across Maharashtra and is safe to rerun after completion. Expected initial seed counts:

| Entity | Count |
| --- | ---: |
| Donors | 500 |
| Blood banks | 75 |
| Hospitals | 50 |
| Patient accounts | 1 |
| Blood inventory batches | 1,500 |
| Blood requests | 300 |
| Donations | 200 |
| Appointments | 100 |
| Donation camps | 30 |
| Notifications | 300 |

Seeded demo login credentials use the password `DemoPassword123!`:

- Donor: `synthetic.donor1@demo.hemolink.example`
- Patient: `synthetic.patient@demo.hemolink.example`
- Hospital: `synthetic.hospital1@demo.hemolink.example`
- Blood bank: `synthetic.bank1@demo.hemolink.example`

These are shared public demo credentials and must only be used with fictional local data. To initialize an administrator, choose a unique local password and run:

```powershell
$env:INITIAL_ADMIN_EMAIL="admin@demo.hemolink.example"
$env:INITIAL_ADMIN_PASSWORD="Use-A-Unique-Password-At-Least-12-Chars"
npm.cmd run db:admin
Remove-Item Env:\INITIAL_ADMIN_EMAIL
Remove-Item Env:\INITIAL_ADMIN_PASSWORD
```

Administrator accounts cannot be created through public registration. The seed data does not create an administrator automatically.

## Database management and dataset imports

Clean the source blood-bank workbook and hospital directory without changing the
originals:

```powershell
python -m pip install -r .\datasets\requirements.txt
python .\datasets\preprocess_datasets.py
```

The script writes deduplicated CSVs to `datasets/processed`, normalizes blank
and common null markers to empty fields, and clears invalid coordinate pairs.
It does not fill missing values. If the raw blood-bank workbook is unreadable,
the script reports and uses the readable repository copy when available.

Import the prepared Maharashtra directory files separately from account-backed
facilities and inventory. The first command is a read-only dry run; back up the
SQLite database before applying:

```powershell
npm.cmd run import:directory
npm.cmd run import:directory -- --apply
```

Directory rows are stored in the separate `directory_facilities` table with
their source identifiers and encrypted source-row payloads. This import does
not create users, verified organizations, or inventory.

```powershell
npm.cmd run db:init
npm.cmd run db:seed
npm.cmd run db:check
```

`db:check` verifies required tables, foreign-key enforcement and SQLite integrity. A validated inventory import can be previewed, then applied:

```powershell
npm.cmd run import:dataset -- .\path\to\inventory.csv
npm.cmd run import:dataset -- .\path\to\inventory.xlsx --apply
```

CSV/XLSX imports must provide `bloodBankId`, `bloodGroup`, `component`, `batchNumber`, `unitsAvailable`, and `expiryDate` (or snake_case equivalents). The importer reports invalid rows and duplicates. It supports CSV and XLSX; convert legacy XLS workbooks to XLSX first. Review and remove identifying/health data before importing. Imports add inventory only; they do not create or verify facilities.

## API overview

The API is served from the same origin at `/api`. Private endpoints use an HttpOnly JWT cookie; login can optionally persist a session for seven days. Public inventory and donor-search results are explicitly demonstration data.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health`, `GET /api/health/db` | Server and SQLite connectivity |
| `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/profile` | Account lifecycle and profile |
| `GET /api/dashboard` | Role-specific database statistics |
| `POST /api/inventory/search`, `GET /api/inventory/:bloodBankId` | Verified-bank demonstration inventory search |
| `POST /api/inventory`, `PATCH /api/inventory/:id` | Authorized blood-bank stock management |
| `POST /api/requests`, `GET /api/requests`, `PATCH /api/requests/:id/status` | Create, list, transition and fulfill requests; reservations are transactional |
| `POST /api/donors/search`, `GET /api/donors`, `POST /api/donors`, `PATCH /api/donors/profile` | Privacy-protected search and donor profile |
| `GET /api/donors/invitations`, `POST /api/donors/:id/invitations`, `PATCH /api/donors/invitations/:id` | Invitation and donor response flow |
| `GET /api/directory/hospitals`, `GET /api/directory/blood-banks` | Search imported directory records with state, district, city, PIN, name/address and pagination filters |
| `GET /api/blood-banks/nearby`, `PATCH /api/blood-banks/profile` | Verified blood-bank directory and owned profile |
| `GET /api/hospitals/nearby`, `PATCH /api/hospitals/profile` | Verified hospital directory and owned profile |
| `POST /api/appointments`, `GET /api/appointments` | Appointment booking and authorized listing |
| `GET /api/camps`, `POST /api/camps`, `POST /api/camps/:id/register`, `GET /api/camps/registrations` | Camp proposal, discovery and capacity-checked donor registration |
| `POST /api/donations`, `GET /api/donations` | Donation recording and role-scoped history |
| `GET /api/notifications`, `PATCH /api/notifications/:id/read` | User notifications |
| `GET /api/admin/statistics`, `/api/admin/users`, `/api/admin/verifications`, `/api/admin/inventory-alerts`, `/api/admin/audit` | Administrator reporting |
| `PATCH /api/admin/verify`, `PATCH /api/admin/users/:id/status` | Organization verification and account status |

Exact request validation and role permissions are enforced server-side. Successful inventory searches include a warning that availability must be confirmed by qualified blood-bank staff.
Directory search results are separate from account-backed organizations and are not independently verified. Blood-bank directory records do not indicate current stock or availability.

## Tests and verification

```powershell
npm.cmd test
npm.cmd run check
npm.cmd run db:check
```

The automated tests exercise real temporary SQLite databases, five-role registration/login, duplicate registration, admin organization verification, protected access, donor privacy, request notifications, stock reservation/dispatch, invitation response, appointment and camp registration, status changes, and persistence after reopening SQLite. Test data is removed after each test process.

## Security and privacy

- Passwords use bcrypt; email lookup uses a keyed HMAC and direct identifiers are encrypted at rest by the application.
- Sensitive secrets in `.env` must be replaced with randomly generated values before any deployment. Production mode requires a JWT secret and 32-byte base64 encryption key.
- Public donor search returns no contact details and requires donor consent and availability. Donor map coordinates are rounded when saved.
- Only verified organizations are returned in public directories/inventory search. Admin verification and account state changes are recorded.
- Inventory reservation, dispatch and release are performed in database transactions. A request cannot be dispatched before stock is reserved.
- Eligibility screening and blood compatibility are not clinical determinations. Qualified healthcare professionals must independently confirm donor eligibility, compatibility and inventory.

## Future MySQL migration

The MySQL schema is preserved in `database/schema.sql`, with connection-pool settings in `.env.example` and `backend/config/db.js`. The current route/database contract is SQLite-oriented, so switching `DB_PROVIDER` to MySQL is not supported or tested. A future migration must add matching schema migrations and a compatible async repository/transaction layer before enabling the MySQL provider.

## Known limitations

- This is a local demo, not a medical, emergency-response or production deployment.
- Verification currently records an administrator decision; document upload/storage and external license validation are not implemented.
- Password recovery/email delivery, refresh-token revocation, appointment cancellation/rescheduling, donor contact relay, camp approval management and full donation-screening-to-inventory workflows are not implemented.
- Dashboard APIs and primary forms are connected, but not every Stitch page or control has a complete interactive workflow; visual browser/mobile regression testing is still needed.
- The database uses application-level encryption for selected fields; filesystem encryption, backups, retention policy, operational monitoring and a formal privacy/security review remain deployment responsibilities.
- Synthetic data can resemble real inventory and must never be treated as actual supply or emergency availability.
