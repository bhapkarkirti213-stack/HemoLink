# Dataset analysis

Generated 2026-12-20. This report describes the cleaned directory CSVs and their
Maharashtra subsets. At report creation the SQLite database was inspected
read-only. A later directory import is recorded below.

Analyzed outputs: [cleaned blood banks](../processed/blood_banks_cleaned.csv),
[cleaned hospitals](../processed/hospitals_cleaned.csv),
[Maharashtra blood banks](../processed/maharashtra_blood_banks.csv), and
[Maharashtra hospitals](../processed/maharashtra_hospitals.csv).

## Scope, dates, and record counts

| Dataset | Source records (header excluded) | Cleaned records | Maharashtra records | Source date |
| --- | ---: | ---: | ---: | --- |
| Blood-bank directory | 2,947 | 2,947 | 311 | September 2015, as indicated by the workbook filename; historical |
| Hospital directory | 30,273 | 30,273 | 4,807 | Not stated in the CSV or its filename |

Blood-bank counts and cleaning were based on the readable repository-level
`Blood_bank_updated-sep_2015.xls`. The copy at
[`datasets/raw/Blood_bank_updated-sep_2015.xls`](../raw/Blood_bank_updated-sep_2015.xls)
is unreadable as an Excel workbook, so it was not used or modified. The
readable copy's filename identifies September 2015, but no exact publication
day was established. Treat these records as a historical directory, not as
current facility verification, operating status, or available inventory.

The hospital source is
[`datasets/raw/hospital_directory.csv`](../raw/hospital_directory.csv). No
source/publication date was found in the CSV or filename; its local file
timestamp is not treated as a source date. The PDF in `datasets/raw` was not
parsed for these outputs.

The cleaned and filtered datasets have **zero exact duplicate rows**. The
cleaner trims and normalizes whitespace and common null markers before checking
for duplicates. The original, cleaned, and Maharashtra row counts therefore
match within each dataset as shown above.

## Subsequent SQLite directory import

On 2026-12-20, a pre-import backup was created at
[`data/hemolink_before_directory_import_20261220_133756.sqlite`](../../data/hemolink_before_directory_import_20261220_133756.sqlite);
its SQLite `integrity_check` returned `ok`. A dry run validated all 5,118
records with no duplicate source IDs or pre-existing directory rows. The
records were then inserted into the separate `directory_facilities` table:

| Source dataset | Inserted | Duplicates skipped |
| --- | ---: | ---: |
| `blood_bank_directory_2015` | 311 | 0 |
| `hospital_directory` | 4,807 | 0 |
| **Total** | **5,118** | **0** |

The table has no user-account, verification, operating-status, or inventory
columns. Existing synthetic table counts were unchanged: 626 users, 50
account-backed hospitals, 75 account-backed blood banks, and 1,500 inventory
rows. A repeat dry run found all 5,118 source identifiers and would insert
zero rows. The post-import `db:check` passed; `integrity_check` returned `ok`
and `foreign_key_check` reported zero errors.

The complete source rows are stored in the directory table's encrypted payload
using the application encryption helper. This local run had no `.env` file
configured, so the application's development fallback key was used; configure
a unique `FIELD_ENCRYPTION_KEY` before using this data outside local
development.

## Missing values

Missing-value counts treat blank cells and `NA`, `N/A`, `NaN`, `none`, and
`null` (case-insensitive) as missing. The string `"0"` is retained and is not
counted as missing. Missing values were not filled. Invalid coordinates were
cleared rather than inferred: one blood-bank coordinate pair and 108 hospital
coordinate values/pairs were invalid and cleared.

| Dataset | Source missing cells | Cleaned missing cells | Maharashtra missing cells |
| --- | ---: | ---: | ---: |
| Blood-bank directory | 30,226 | 30,228 | 2,958 |
| Hospital directory | 34,563 | 34,671 | 2,670 |

The increase after cleaning is from invalid coordinates set to blank (two
coordinate columns for the blood-bank row; one coordinate field per hospital
row). Counts below are missing cells in the full cleaned CSVs:

**Blood banks:** `city` 298; `district` 191; `address` 443; `pincode` 1,533;
`contact` 716; `helpline` 2,925; `fax` 2,828; `category` 2,882; `website`
2,779; `email` 2,909; `blood_component` 2,876; `blood_group` 2,878;
`service_time` 2,872; `latitude` 2,049; `longitude` 2,049.

**Hospitals:** `Location_Coordinates` 19,430; `Location` 3;
`Address_Original_First_Line` 455; `District` 1; `Pincode` 1; `Telephone` 1;
`Mobile_Number` 3; `Emergency_Num` 80; `Hospital_Fax` 10;
`Hospital_Primary_Email_Id` 173; `Hospital_Secondary_Email_Id` 38; `Website`
40; `Specialties` 223; `Facilities` 189; `Accreditation` 739;
`Hospital_Regis_Number` 739; `Registeration_Number_Scan` 738;
`Nodal_Person_Info` 739; `Nodal_Person_Tele` 739; `Nodal_Person_Email_Id` 739;
`Town` 739; `Subtown` 739; `Village` 740; `Establised_Year` 739; `Ayush` 719;
`Miscellaneous_Facilities` 739; `Number_Doctor` 739;
`Num_Mediconsultant_or_Expert` 739; `Total_Num_Beds` 3;
`Number_Private_Wards` 739; `Num_Bed_for_Eco_Weaker_Sec` 739;
`Empanelment_or_Collaboration_with` 739; `Emergency_Services` 739;
`Tariff_Range` 739.

In the Maharashtra subsets, the directory fields most relevant to a possible
facility mapping have these missing counts:

| Dataset | Field | Missing |
| --- | --- | ---: |
| Blood banks | `city` / `district` / `pincode` / `address` | 4 / 4 / 25 / 0 |
| Blood banks | `latitude` / `longitude` | 227 / 227 |
| Hospitals | `Town` (candidate city) / `District` / `State` / `Pincode` | 42 / 0 / 0 / 0 |
| Hospitals | `Address_Original_First_Line` / `Hospital_Regis_Number` | 42 / 42 |
| Hospitals | `Location_Coordinates` | 1,817 |

## Candidate mappings to the active SQLite schema

The active schema is defined in
[`backend/database/sqlite.js`](../../backend/database/sqlite.js). The mappings
below identify plausible source fields; they are not an import instruction.
Source IDs should be retained separately for traceability, not used as
SQLite-generated primary keys.

### Blood banks → `blood_banks`

| Source column | SQLite column | Notes |
| --- | --- | --- |
| `h_name` | `name` | Facility name |
| `address` | `address` | Missing in 443 cleaned rows |
| `city` | `city` | Missing in 298 cleaned rows |
| `district` | `district` | |
| `state` | `state` | |
| `pincode` | `postal_code` | |
| `latitude` | `latitude` | Validated; missing in 2,049 cleaned rows |
| `longitude` | `longitude` | Validated; missing in 2,049 cleaned rows |
| `contact` | `phone_encrypted` (candidate) | Must be encrypted using application logic; do not load plaintext |
| `helpline` | `emergency_phone_encrypted` (candidate) | Must be encrypted; confirm semantics before using |

`id` is a source identifier, not the SQLite primary key. There is no source
mapping for `owner_user_id`, `license_number`, verification, or current
operating status. `fax`, `category`, `website`, `email`, `blood_component`,
`blood_group`, and `service_time` have no direct `blood_banks` column.
`blood_group` and `blood_component` in this directory do not establish stock
and must not be treated as `blood_inventory` records.

### Hospitals → `hospitals`

| Source column | SQLite column | Notes |
| --- | --- | --- |
| `Hospital_Name` | `name` | |
| `Hospital_Regis_Number` | `registration_number` | Missing in 739 cleaned rows |
| `Address_Original_First_Line` | `address` | Missing in 455 cleaned rows |
| `Town` | `city` (candidate) | Missing in 739 cleaned rows; do not fill from another field implicitly |
| `District` | `district` | |
| `State` | `state` | |
| `Pincode` | `postal_code` | |
| `Location_Coordinates` | `latitude`, `longitude` | Split the validated pair; missing in 19,430 cleaned rows |
| `Telephone` or `Mobile_Number` | `phone_encrypted` (candidate) | Choose a source preference and encrypt before storing |
| `Emergency_Num` | `emergency_contact_encrypted` (candidate) | Encrypt before storing |

`Sr_No` is a source identifier, not the SQLite primary key. `Location`,
`Subdistrict`, `Subtown`, and `Village` have no dedicated table columns;
combining them into `address` would require an explicit policy. Other fields,
including hospital category/care type, specialties, facilities, bed counts,
ambulance phone, and scanned-registration reference, have no direct
`hospitals` column.

### Import constraints to resolve first

Both tables require an `owner_user_id` referencing an existing `users` row;
neither source provides this relationship. `hospitals.city` and
`hospitals.address`, as well as both tables' `name` and `state`, are required
by the schema. Several corresponding source values are missing. Phone columns
are encrypted in the application, not suitable for direct plaintext imports.
The schema's default `verification_status` of `pending` and the blood-bank
default `operating_status` of `open` are not evidence that historical directory
records are verified or currently operating. These constraints and the 2015
blood-bank source date must be addressed before any import is designed.
