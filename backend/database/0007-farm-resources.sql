CREATE SEQUENCE agripak.resource_code_sequence START WITH 100;
SELECT setval('agripak.resource_code_sequence', greatest(99, max(suffix)), true)
FROM (
  SELECT substring(asset_code FROM '^EQ-([0-9]{1,17})$')::bigint AS suffix FROM agripak.equipment
  UNION ALL SELECT substring(worker_code FROM '^WK-([0-9]{1,17})$')::bigint FROM agripak.workers
  UNION ALL SELECT substring(sku FROM '^INV-([0-9]{1,17})$')::bigint FROM agripak.inventory_items
) legacy_codes;
ALTER TABLE agripak.equipment
  ALTER COLUMN asset_code SET DEFAULT ('EQ-' || nextval('agripak.resource_code_sequence')),
  ADD COLUMN machinery_type text NOT NULL DEFAULT 'Other',
  ADD COLUMN condition text NOT NULL DEFAULT 'serviceable' CHECK (condition IN ('good','serviceable','poor')),
  ADD COLUMN maintenance_status text NOT NULL DEFAULT 'clear' CHECK (maintenance_status IN ('clear','due','in_service'));
ALTER TABLE agripak.workers
  ALTER COLUMN worker_code SET DEFAULT ('WK-' || nextval('agripak.resource_code_sequence')),
  ADD COLUMN specialization text;
ALTER TABLE agripak.inventory_items
  ALTER COLUMN sku SET DEFAULT ('INV-' || nextval('agripak.resource_code_sequence')),
  ADD COLUMN minimum_stock numeric(16,4) NOT NULL DEFAULT 0 CHECK (minimum_stock >= 0 AND minimum_stock <> 'NaN'::numeric);
ALTER TABLE agripak.inventory_transactions
  ADD COLUMN unit_cost numeric(16,4) CHECK (unit_cost >= 0 AND unit_cost <> 'NaN'::numeric),
  ADD COLUMN request_id uuid;
CREATE UNIQUE INDEX resource_stock_request ON agripak.inventory_transactions(farm_id, request_id);
ALTER TABLE agripak.equipment_allocations ALTER COLUMN activity_id DROP NOT NULL, ADD COLUMN field_id uuid,
  ADD FOREIGN KEY (farm_id,field_id) REFERENCES agripak.fields(farm_id,id),
  ADD CHECK (field_id IS NOT NULL OR activity_id IS NOT NULL);
ALTER TABLE agripak.worker_assignments ALTER COLUMN activity_id DROP NOT NULL, ADD COLUMN field_id uuid,
  ADD FOREIGN KEY (farm_id,field_id) REFERENCES agripak.fields(farm_id,id),
  ADD CHECK (field_id IS NOT NULL OR activity_id IS NOT NULL);
CREATE INDEX equipment_allocation_window ON agripak.equipment_allocations(farm_id,equipment_id,starts_at,ends_at);
CREATE INDEX worker_assignment_window ON agripak.worker_assignments(farm_id,worker_id,starts_at,ends_at);

-- Serialize stock writes against the item row before reading the signed ledger.
CREATE FUNCTION agripak.guard_stock_movement() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE balance numeric;
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed','read uncommitted') THEN
    RAISE EXCEPTION 'Stock changes require READ COMMITTED' USING ERRCODE='40001';
  END IF;
  PERFORM 1 FROM agripak.inventory_items WHERE farm_id=NEW.farm_id AND id=NEW.item_id FOR UPDATE;
  IF NEW.activity_id IS NOT NULL AND NEW.request_id IS NOT NULL THEN
    IF NEW.direction <> 'out' OR NOT EXISTS (SELECT FROM agripak.activities a
      WHERE (a.farm_id,a.id)=(NEW.farm_id,NEW.activity_id) AND a.status='completed' FOR SHARE) THEN
      RAISE EXCEPTION 'Select a completed activity for consumption' USING ERRCODE='23514',CONSTRAINT='stock_completed_activity';
    END IF;
    IF EXISTS (SELECT FROM agripak.inventory_transactions t WHERE (t.farm_id,t.item_id,t.activity_id)=(NEW.farm_id,NEW.item_id,NEW.activity_id)
      AND t.direction='out') THEN
      RAISE EXCEPTION 'Consumption already recorded for this activity and item' USING ERRCODE='23505',CONSTRAINT='stock_activity_consumption';
    END IF;
  END IF;
  IF NEW.direction = 'out' THEN
    SELECT coalesce(sum(CASE WHEN direction='in' THEN quantity ELSE -quantity END),0) INTO balance
    FROM agripak.inventory_transactions WHERE farm_id=NEW.farm_id AND item_id=NEW.item_id;
    IF balance < NEW.quantity THEN
      RAISE EXCEPTION 'Insufficient stock' USING ERRCODE='23514',CONSTRAINT='stock_nonnegative';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER stock_movement_guard BEFORE INSERT ON agripak.inventory_transactions
FOR EACH ROW EXECUTE FUNCTION agripak.guard_stock_movement();
