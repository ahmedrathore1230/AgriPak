# AgriPak database design

The [initial SQL schema](../backend/database/0001-foundation.sql) and [optional field boundary migration](../backend/database/0002-optional-field-boundary.sql) define the data types, defaults, keys, checks, indexes, and privileges. The [TypeORM entity mappings](../backend/src/database/entities.ts) map all 20 application tables for NestJS. The migration runner creates the private `agripak` schema and its `schema_migrations` history table. Supabase owns `auth.users`; AgriPak references its primary key.

## Entity relationship diagram

All application tables carry `created_at` and `updated_at` timestamps. The migration updates `updated_at` on row changes. The diagram omits those repeated columns. Supabase's Auth table is shown only as an external reference.

```mermaid
erDiagram
    AUTH_USERS ||--o| USER_PROFILES : "has profile"
    USER_PROFILES ||--o{ FARM_MEMBERSHIPS : "holds membership"
    FARMS ||--o{ FARM_MEMBERSHIPS : "assigns roles"
    FARMS ||--o{ FIELDS : contains
    FARMS ||--o{ GROWING_SEASONS : plans
    FIELDS ||--o{ CROP_CYCLES : hosts
    GROWING_SEASONS ||--o{ CROP_CYCLES : groups
    CROP_TYPES ||--o{ CROP_CYCLES : classifies
    FIELDS ||--o{ ACTIVITIES : schedules
    CROP_CYCLES o|--o{ ACTIVITIES : contextualizes
    FARMS ||--o{ EQUIPMENT : manages
    EQUIPMENT ||--o{ EQUIPMENT_ALLOCATIONS : allocates
    ACTIVITIES ||--o{ EQUIPMENT_ALLOCATIONS : uses
    FARMS ||--o{ WORKERS : employs
    WORKERS ||--o{ WORKER_ASSIGNMENTS : assigned
    ACTIVITIES ||--o{ WORKER_ASSIGNMENTS : requires
    FARMS ||--o{ INVENTORY_ITEMS : stocks
    INVENTORY_ITEMS ||--o{ INVENTORY_TRANSACTIONS : tracks
    ACTIVITIES o|--o{ INVENTORY_TRANSACTIONS : relates
    CROP_CYCLES ||--o{ HARVEST_RECORDS : produces
    FARMS ||--o{ FINANCIAL_TRANSACTIONS : records
    ACTIVITIES o|--o{ FINANCIAL_TRANSACTIONS : relates
    FARMS ||--o{ WEATHER_RECORDS : observes
    FARM_MEMBERSHIPS ||--o{ NOTIFICATIONS : receives
    FIELDS ||--o{ AI_DISEASE_ANALYSES : examined
    CROP_CYCLES o|--o{ AI_DISEASE_ANALYSES : contextualizes
    CROP_CYCLES ||--o{ AI_YIELD_PREDICTIONS : estimates

    AUTH_USERS {
        uuid id PK
    }
    USER_PROFILES {
        uuid id PK,FK
        text display_name
    }
    FARMS {
        uuid id PK
        text name
        text district
        text province
        text timezone
    }
    FARM_MEMBERSHIPS {
        uuid farm_id PK,FK
        uuid user_id PK,FK
        enum role
    }
    FIELDS {
        uuid id PK
        uuid farm_id FK
        text name
        numeric area_ha
        jsonb boundary_geojson
    }
    CROP_TYPES {
        uuid id PK
        text code UK
        text name
    }
    GROWING_SEASONS {
        uuid id PK
        uuid farm_id FK
        text name
        date starts_on
        date ends_on
    }
    CROP_CYCLES {
        uuid id PK
        uuid farm_id FK
        uuid field_id FK
        uuid season_id FK
        uuid crop_type_id FK
        text variety
        date starts_on
        date ends_on
        enum status
    }
    ACTIVITIES {
        uuid id PK
        uuid farm_id FK
        uuid field_id FK
        uuid cycle_id FK
        enum kind
        enum status
        timestamptz starts_at
        timestamptz ends_at
        timestamptz completed_at
        text notes
    }
    EQUIPMENT {
        uuid id PK
        uuid farm_id FK
        text asset_code
        text name
        boolean active
    }
    EQUIPMENT_ALLOCATIONS {
        uuid id PK
        uuid farm_id FK
        uuid equipment_id FK
        uuid activity_id FK
        timestamptz starts_at
        timestamptz ends_at
        enum status
    }
    WORKERS {
        uuid id PK
        uuid farm_id FK
        text worker_code
        text display_name
        text contact_phone
        boolean active
    }
    WORKER_ASSIGNMENTS {
        uuid id PK
        uuid farm_id FK
        uuid worker_id FK
        uuid activity_id FK
        timestamptz starts_at
        timestamptz ends_at
        text duty
        enum status
    }
    INVENTORY_ITEMS {
        uuid id PK
        uuid farm_id FK
        text sku
        text name
        enum kind
        text unit
    }
    INVENTORY_TRANSACTIONS {
        uuid id PK
        uuid farm_id FK
        uuid item_id FK
        uuid activity_id FK
        enum direction
        numeric quantity
        timestamptz occurred_at
        text notes
    }
    HARVEST_RECORDS {
        uuid id PK
        uuid farm_id FK
        uuid cycle_id FK
        date harvested_on
        numeric quantity_kg
        text quality_grade
        text notes
    }
    FINANCIAL_TRANSACTIONS {
        uuid id PK
        uuid farm_id FK
        uuid activity_id FK
        enum direction
        text category
        numeric amount
        char currency
        date occurred_on
        text notes
    }
    WEATHER_RECORDS {
        uuid id PK
        uuid farm_id FK
        text provider
        timestamptz observed_at
        numeric temperature_c
        numeric humidity_pct
        numeric precipitation_mm
        numeric wind_kph
    }
    NOTIFICATIONS {
        uuid id PK
        uuid farm_id FK
        uuid recipient_user_id FK
        text kind
        text title
        text body
        timestamptz read_at
    }
    AI_DISEASE_ANALYSES {
        uuid id PK
        uuid farm_id FK
        uuid field_id FK
        uuid cycle_id FK
        text image_object_key
        text provider
        text model
        enum status
        text diagnosis
        numeric confidence
    }
    AI_YIELD_PREDICTIONS {
        uuid id PK
        uuid farm_id FK
        uuid cycle_id FK
        text provider
        text model
        enum status
        jsonb input_snapshot
        numeric estimated_yield_kg
    }
    SCHEMA_MIGRATIONS {
        integer id PK
        bigint timestamp
        varchar name
    }
```

## Relationships and normalization

- **1NF.** Memberships, assignments, stock movements, and harvests each get their own rows. GeoJSON boundaries and model snapshots are document values. They carry geometry and historical model inputs without embedding operational relationships. Disease records hold a private image object key.
- **2NF.** Farm membership roles depend on both the farm and the user. Profile details, farm details, and resource identities each live in their owning table. Equipment and worker availability are recorded independently of allocations and assignments.
- **3NF.** Crop names, resources, inventory units, and user names are resolved through their owning tables. Stock balance is derived from signed movements and total production is derived from harvest records. The repeated farm and field IDs on scoped relationships are intentional integrity keys. PostgreSQL composite foreign keys force those IDs to agree with the referenced rows, including when a cycle is optional.
- **Precision and checks.** The schema uses exact numerics for hectares, kg, inventory quantities, and money. Positive amounts, date order, probability bounds, completion fields, and status values are checked by PostgreSQL. The API should preserve numeric precision using decimal strings. Future services will enforce rules spanning rows, such as season boundaries, equipment availability, or negative stock, inside the appropriate transactions.

## Access control

The `agripak` schema has no public or Supabase API-role access. All 20 application tables have RLS enabled with no client policies. Keep the Data API disabled and keep `agripak` out of its exposed schemas. The backend connects through the Session Pooler. Database owner or bypass-RLS credentials can read private data, so keep them server-side and use a separate least-privilege runtime role before Phase 3 adds farm data routes.

Phase 3 should verify the Supabase JWT before using its `sub` as the profile UUID, resolve the caller's membership for the requested farm, and enforce a role matrix per action. NestJS queries must scope all reads and writes to that authorized farm, including lookups of individual records and joined resources. Clients must never assign themselves roles or choose a different tenant via request bodies. Restrict notification reads and updates to the authenticated recipient. Perform write authorization and the operation in the same transaction when the membership can change concurrently.

## Migration and TLS

1. In Supabase, open **Connect → Session pooler**. Save the port-5432 PostgreSQL URI in ignored `backend/.env` as `DATABASE_URL`. Use the URI for the existing project and percent-encode reserved password characters. Git can verify the exclusion with `git check-ignore -- backend/.env`.
2. The driver requires TLS, validates the CA chain and checks the URI hostname against the certificate. The npm scripts include the operating system trust store with Node's `--use-system-ca`. If the reported code is `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, or `SELF_SIGNED_CERT_IN_CHAIN`, go to **Database → Settings → SSL Configuration → Download Certificate** and use the PEM trust chain applicable to the Session Pooler endpoint as `DB_SSL_CA_FILE` in the ignored environment file. Relative paths resolve from `backend/`. If the downloaded CA does not validate the pooler chain, confirm the endpoint and applicable CA with Supabase before trusting it. `ERR_TLS_CERT_ALTNAME_INVALID` indicates a hostname mismatch and requires the correct pooler hostname, while expiry errors require a valid certificate. [Supabase SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement)
3. Run from the repository root:

   ```powershell
   npm run db:status -w backend
   npm run db:migrate -w backend
   npm run db:verify -w backend
   ```

The explicit migration runs transactionally, including its history entry, and locks concurrent migration commands. Synchronization and startup migrations are disabled. The initial migration refuses automatic rollback. Deployments that run database commands must include the `backend/database/` SQL files alongside the compiled backend.

`db:verify` checks the client-to-pooler TLS socket, migration history, table mappings, private access, and constraints. It also reports pooler-to-database TLS separately using `pg_stat_ssl` from the same connection. The Supabase session tested during Phase 2 reported that second leg as unencrypted. To encrypt it, schedule a maintenance window and switch on **Database → Settings → SSL Configuration → Enforce SSL on incoming connections**, then rerun `db:verify`. Supabase restarts the database and closes active connections when this setting changes. [Supabase pooler TLS details](https://supabase.com/kb/troubleshooting/pg_stat_ssl-shows-ssl-false-when-connecting-via-the-connection-pooler-59edc3)

## Verify in the Supabase dashboard

In the project's **SQL Editor**, run these read-only queries. Expect 20 application rows with `rls_enabled = true`, one private history table, two migration entries, and `has_access = false` for each listed API role.

```sql
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'agripak' AND c.relkind = 'r'
ORDER BY c.relname;

SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'agripak'::regnamespace
ORDER BY 1, 2;

SELECT name FROM agripak.schema_migrations ORDER BY id;

SELECT rolname, has_schema_privilege(oid, 'agripak', 'USAGE') AS has_access
FROM pg_roles
WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator')
ORDER BY rolname;
```

With the backend running, `GET /api/ready` returns HTTP 200 when the database is reachable and all required migrations are applied, or HTTP 503 with a generic status otherwise. `GET /api/health` remains the independent liveness probe.

## Demonstration data

Seed execution on Supabase is deferred until designated Auth users are available in Phase 3. An operator can then supply their IDs as `DEMO_USER_IDS` in the ignored environment and run `npm run db:seed:demo -w backend`. The seed verifies all users exist before writing, uses repeatable IDs and preserves existing profile and crop entries. The Faisalabad demo farm contains wheat, rice, cotton, maize, and sugarcane cycles across Rabi, Kharif, and an annual season. The script does not create Auth users.
