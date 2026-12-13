-- Run through the TypeORM migration. The runner creates the private schema and history table.
CREATE TYPE agripak.farm_role AS ENUM ('owner', 'manager', 'worker', 'viewer');
CREATE TYPE agripak.work_status AS ENUM ('planned', 'in_progress', 'completed', 'cancelled');
CREATE TYPE agripak.activity_kind AS ENUM ('irrigation', 'fertilizer', 'pesticide', 'planting', 'scouting', 'harvest', 'other');
CREATE TYPE agripak.inventory_kind AS ENUM ('seed', 'fertilizer', 'pesticide', 'other');
CREATE TYPE agripak.stock_direction AS ENUM ('in', 'out');
CREATE TYPE agripak.finance_direction AS ENUM ('income', 'expense');
CREATE TYPE agripak.ai_status AS ENUM ('queued', 'completed', 'failed');

CREATE TABLE agripak.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (btrim(display_name) <> '')
);

CREATE TABLE agripak.farms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (btrim(name) <> ''),
  district text NOT NULL,
  province text NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Karachi'
);

CREATE TABLE agripak.farm_memberships (
  farm_id uuid NOT NULL REFERENCES agripak.farms(id),
  user_id uuid NOT NULL REFERENCES agripak.user_profiles(id) ON DELETE CASCADE,
  role agripak.farm_role NOT NULL,
  PRIMARY KEY (farm_id, user_id)
);
CREATE INDEX memberships_user_idx ON agripak.farm_memberships (user_id, farm_id);

CREATE TABLE agripak.fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES agripak.farms(id),
  name text NOT NULL CHECK (btrim(name) <> ''),
  area_ha numeric(12,4) NOT NULL CHECK (area_ha > 0 AND area_ha <> 'NaN'::numeric),
  boundary_geojson jsonb CHECK (jsonb_typeof(boundary_geojson) = 'object' AND COALESCE(boundary_geojson->>'type' IN ('Polygon', 'MultiPolygon'), false)),
  UNIQUE (farm_id, id),
  UNIQUE (farm_id, name)
);

CREATE TABLE agripak.crop_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  name text NOT NULL CHECK (btrim(name) <> '')
);

CREATE TABLE agripak.growing_seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES agripak.farms(id),
  name text NOT NULL CHECK (btrim(name) <> ''),
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  UNIQUE (farm_id, id),
  UNIQUE (farm_id, name, starts_on)
);

CREATE TABLE agripak.crop_cycles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL,
  field_id uuid NOT NULL,
  season_id uuid NOT NULL,
  crop_type_id uuid NOT NULL REFERENCES agripak.crop_types(id),
  variety text,
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  status agripak.work_status NOT NULL DEFAULT 'planned',
  FOREIGN KEY (farm_id, field_id) REFERENCES agripak.fields(farm_id, id),
  FOREIGN KEY (farm_id, season_id) REFERENCES agripak.growing_seasons(farm_id, id),
  UNIQUE (farm_id, id),
  UNIQUE (farm_id, field_id, id)
);
CREATE INDEX cycles_season_idx ON agripak.crop_cycles (farm_id, season_id);
CREATE INDEX cycles_crop_idx ON agripak.crop_cycles (crop_type_id);

CREATE TABLE agripak.activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL,
  field_id uuid NOT NULL,
  cycle_id uuid,
  kind agripak.activity_kind NOT NULL,
  status agripak.work_status NOT NULL DEFAULT 'planned',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  completed_at timestamptz,
  notes text,
  CONSTRAINT activities_completion_check CHECK (
    (status = 'completed' AND completed_at IS NOT NULL AND completed_at >= starts_at)
    OR (status <> 'completed' AND completed_at IS NULL)
  ),
  FOREIGN KEY (farm_id, field_id) REFERENCES agripak.fields(farm_id, id),
  FOREIGN KEY (farm_id, field_id, cycle_id) REFERENCES agripak.crop_cycles(farm_id, field_id, id),
  UNIQUE (farm_id, id)
);
CREATE INDEX activities_schedule_idx ON agripak.activities (farm_id, status, starts_at);
CREATE INDEX activities_field_cycle_idx ON agripak.activities (farm_id, field_id, cycle_id);

CREATE TABLE agripak.equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES agripak.farms(id),
  asset_code text NOT NULL,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (farm_id, id),
  UNIQUE (farm_id, asset_code)
);

CREATE TABLE agripak.equipment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL,
  equipment_id uuid NOT NULL,
  activity_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  status agripak.work_status NOT NULL DEFAULT 'planned',
  FOREIGN KEY (farm_id, equipment_id) REFERENCES agripak.equipment(farm_id, id),
  FOREIGN KEY (farm_id, activity_id) REFERENCES agripak.activities(farm_id, id),
  UNIQUE (farm_id, equipment_id, activity_id, starts_at)
);
CREATE INDEX equipment_allocations_activity_idx ON agripak.equipment_allocations (farm_id, activity_id);

CREATE TABLE agripak.workers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES agripak.farms(id),
  worker_code text NOT NULL,
  display_name text NOT NULL CHECK (btrim(display_name) <> ''),
  contact_phone text,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (farm_id, id),
  UNIQUE (farm_id, worker_code)
);

CREATE TABLE agripak.worker_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL,
  worker_id uuid NOT NULL,
  activity_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  duty text NOT NULL,
  status agripak.work_status NOT NULL DEFAULT 'planned',
  FOREIGN KEY (farm_id, worker_id) REFERENCES agripak.workers(farm_id, id),
  FOREIGN KEY (farm_id, activity_id) REFERENCES agripak.activities(farm_id, id),
  UNIQUE (farm_id, worker_id, activity_id, starts_at)
);
CREATE INDEX worker_assignments_activity_idx ON agripak.worker_assignments (farm_id, activity_id);

CREATE TABLE agripak.inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES agripak.farms(id),
  sku text NOT NULL,
  name text NOT NULL,
  kind agripak.inventory_kind NOT NULL,
  unit text NOT NULL CHECK (unit IN ('kg', 'l', 'count')),
  UNIQUE (farm_id, id),
  UNIQUE (farm_id, sku)
);

CREATE TABLE agripak.inventory_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL,
  item_id uuid NOT NULL,
  activity_id uuid,
  direction agripak.stock_direction NOT NULL,
  quantity numeric(16,4) NOT NULL CHECK (quantity > 0 AND quantity <> 'NaN'::numeric),
  occurred_at timestamptz NOT NULL,
  notes text,
  FOREIGN KEY (farm_id, item_id) REFERENCES agripak.inventory_items(farm_id, id),
  FOREIGN KEY (farm_id, activity_id) REFERENCES agripak.activities(farm_id, id)
);
CREATE INDEX inventory_transactions_item_idx ON agripak.inventory_transactions (farm_id, item_id, occurred_at);
CREATE INDEX inventory_transactions_activity_idx ON agripak.inventory_transactions (farm_id, activity_id) WHERE activity_id IS NOT NULL;

CREATE TABLE agripak.harvest_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  harvested_on date NOT NULL,
  quantity_kg numeric(16,4) NOT NULL CHECK (quantity_kg > 0 AND quantity_kg <> 'NaN'::numeric),
  quality_grade text,
  notes text,
  FOREIGN KEY (farm_id, cycle_id) REFERENCES agripak.crop_cycles(farm_id, id)
);
CREATE INDEX harvest_cycle_idx ON agripak.harvest_records (farm_id, cycle_id, harvested_on);

CREATE TABLE agripak.financial_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES agripak.farms(id),
  activity_id uuid,
  direction agripak.finance_direction NOT NULL,
  category text NOT NULL CHECK (btrim(category) <> ''),
  amount numeric(18,2) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'::numeric),
  currency char(3) NOT NULL DEFAULT 'PKR' CHECK (currency ~ '^[A-Z]{3}$'),
  occurred_on date NOT NULL,
  notes text,
  FOREIGN KEY (farm_id, activity_id) REFERENCES agripak.activities(farm_id, id)
);
CREATE INDEX finance_farm_date_idx ON agripak.financial_transactions (farm_id, occurred_on);
CREATE INDEX finance_activity_idx ON agripak.financial_transactions (farm_id, activity_id) WHERE activity_id IS NOT NULL;

CREATE TABLE agripak.weather_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES agripak.farms(id),
  provider text NOT NULL CHECK (btrim(provider) <> ''),
  observed_at timestamptz NOT NULL,
  temperature_c numeric(5,2) CHECK (temperature_c BETWEEN -100 AND 80),
  humidity_pct numeric(5,2) CHECK (humidity_pct BETWEEN 0 AND 100),
  precipitation_mm numeric(10,2) CHECK (precipitation_mm >= 0 AND precipitation_mm <> 'NaN'::numeric),
  wind_kph numeric(7,2) CHECK (wind_kph >= 0 AND wind_kph <> 'NaN'::numeric),
  UNIQUE (farm_id, observed_at, provider)
);

CREATE TABLE agripak.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL,
  recipient_user_id uuid NOT NULL,
  kind text NOT NULL CHECK (btrim(kind) <> ''),
  title text NOT NULL CHECK (btrim(title) <> ''),
  body text NOT NULL,
  read_at timestamptz,
  FOREIGN KEY (farm_id, recipient_user_id) REFERENCES agripak.farm_memberships(farm_id, user_id) ON DELETE CASCADE
);
CREATE INDEX notifications_recipient_idx ON agripak.notifications (farm_id, recipient_user_id, read_at);

CREATE TABLE agripak.ai_disease_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL,
  field_id uuid NOT NULL,
  cycle_id uuid,
  image_object_key text NOT NULL CHECK (btrim(image_object_key) <> ''),
  provider text NOT NULL,
  model text NOT NULL,
  status agripak.ai_status NOT NULL DEFAULT 'queued',
  diagnosis text,
  confidence numeric(5,4) CHECK (confidence BETWEEN 0 AND 1),
  CHECK ((status = 'completed') = (diagnosis IS NOT NULL)),
  CHECK (status = 'completed' OR confidence IS NULL),
  FOREIGN KEY (farm_id, field_id) REFERENCES agripak.fields(farm_id, id),
  FOREIGN KEY (farm_id, field_id, cycle_id) REFERENCES agripak.crop_cycles(farm_id, field_id, id)
);
CREATE INDEX disease_field_cycle_idx ON agripak.ai_disease_analyses (farm_id, field_id, cycle_id);

CREATE TABLE agripak.ai_yield_predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  status agripak.ai_status NOT NULL DEFAULT 'queued',
  input_snapshot jsonb NOT NULL CHECK (jsonb_typeof(input_snapshot) = 'object'),
  estimated_yield_kg numeric(16,4) CHECK (estimated_yield_kg >= 0 AND estimated_yield_kg <> 'NaN'::numeric),
  CHECK ((status = 'completed') = (estimated_yield_kg IS NOT NULL)),
  FOREIGN KEY (farm_id, cycle_id) REFERENCES agripak.crop_cycles(farm_id, id)
);
CREATE INDEX yield_cycle_idx ON agripak.ai_yield_predictions (farm_id, cycle_id);

CREATE FUNCTION agripak.set_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.updated_at := statement_timestamp();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  table_name text;
  api_role text;
BEGIN
  FOR table_name IN
    SELECT tablename FROM pg_catalog.pg_tables
    WHERE schemaname = 'agripak' AND tablename <> 'schema_migrations'
  LOOP
    EXECUTE format('ALTER TABLE agripak.%I ADD created_at timestamptz NOT NULL DEFAULT now(), ADD updated_at timestamptz NOT NULL DEFAULT now()', table_name);
    EXECUTE format('ALTER TABLE agripak.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE TRIGGER set_updated_at BEFORE UPDATE ON agripak.%I FOR EACH ROW EXECUTE FUNCTION agripak.set_updated_at()', table_name);
  END LOOP;
  FOR api_role IN SELECT rolname FROM pg_catalog.pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator')
  LOOP
    EXECUTE format('REVOKE ALL ON SCHEMA agripak FROM %I', api_role);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA agripak FROM %I', api_role);
    EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA agripak FROM %I', api_role);
  END LOOP;
END;
$$;

ALTER TABLE agripak.notifications ADD CONSTRAINT notification_read_check CHECK (read_at >= created_at);
REVOKE ALL ON ALL TABLES IN SCHEMA agripak FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA agripak FROM PUBLIC;
