
CREATE SEQUENCE agripak.resource_request_sequence START 100;
CREATE TABLE agripak.resource_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES agripak.farms(id),
  code text NOT NULL UNIQUE DEFAULT ('REQ-' || regexp_replace(nextval('agripak.resource_request_sequence')::text,'^([0-9]{3})$','0\1')),
  created_by uuid NOT NULL REFERENCES agripak.user_profiles(id),
  title text NOT NULL, field_id uuid, activity_id uuid,
  requested_on date NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  priority text NOT NULL CHECK(priority IN ('low','normal','high','urgent')),
  description text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending','approved','rejected','partial','fulfilled','cancelled')),
  history jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(farm_id,id),
  FOREIGN KEY (farm_id,field_id) REFERENCES agripak.fields(farm_id,id),
  FOREIGN KEY (farm_id,activity_id) REFERENCES agripak.activities(farm_id,id)
);
CREATE TABLE agripak.resource_request_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL, request_id uuid NOT NULL, item_id uuid,
  kind text NOT NULL CHECK(kind IN ('equipment','supplies')),
  category text NOT NULL, name text NOT NULL, unit text NOT NULL,
  quantity numeric(16,4) NOT NULL CHECK(quantity > 0),
  rental_days integer CHECK(rental_days > 0),
  unit_estimate numeric(16,4) CHECK(unit_estimate >= 0),
  estimate_source text NOT NULL CHECK(estimate_source IN ('catalog','manual','missing')),
  fulfilled numeric(16,4) NOT NULL DEFAULT 0 CHECK(fulfilled >= 0 AND fulfilled <= quantity),
  actual_cost numeric(30,10) NOT NULL DEFAULT 0 CHECK(actual_cost >= 0),
  fulfillment jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK((kind='supplies')=(item_id IS NOT NULL)),
  FOREIGN KEY(farm_id,request_id) REFERENCES agripak.resource_requests(farm_id,id),
  FOREIGN KEY(farm_id,item_id) REFERENCES agripak.inventory_items(farm_id,id)
);
CREATE INDEX resource_request_farm ON agripak.resource_requests(farm_id,created_at DESC);
CREATE INDEX resource_request_lines ON agripak.resource_request_items(farm_id,request_id);
ALTER TABLE agripak.resource_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE agripak.resource_request_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agripak.resource_requests, agripak.resource_request_items FROM PUBLIC;
