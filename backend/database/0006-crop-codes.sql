CREATE SEQUENCE agripak.crop_code_sequence START WITH 100;

CREATE FUNCTION agripak.next_crop_code() RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT 'A1-' || lpad(n, greatest(4, length(n)), '0')
  FROM (SELECT nextval('agripak.crop_code_sequence'::regclass)::text AS n) code
$$;

ALTER TABLE agripak.crop_types
  DROP CONSTRAINT crop_types_code_check,
  ADD CHECK (code ~ '^([a-z][a-z0-9_]*|A1-[0-9]{4,})$'),
  ALTER COLUMN code SET DEFAULT agripak.next_crop_code();

CREATE UNIQUE INDEX crop_generated_code_unique ON agripak.crop_types(code) WHERE code LIKE 'A1-%';
CREATE INDEX crop_catalog_name_lookup ON agripak.crop_types(farm_id, lower(btrim(name)));

CREATE FUNCTION agripak.guard_crop_catalog() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.code IS DISTINCT FROM OLD.code OR NEW.farm_id IS DISTINCT FROM OLD.farm_id THEN
      RAISE EXCEPTION 'Crop code and catalog are immutable' USING ERRCODE = '23514';
    END IF;
    IF lower(btrim(NEW.name)) = lower(btrim(OLD.name)) THEN RETURN NEW; END IF;
  END IF;
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'Crop catalog writes require READ COMMITTED' USING ERRCODE = '40001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('agripak.crop_catalog:' || coalesce(NEW.farm_id::text, 'shared'), 0));
  IF EXISTS (SELECT FROM agripak.crop_types c WHERE c.farm_id IS NOT DISTINCT FROM NEW.farm_id
      AND c.id <> NEW.id AND lower(btrim(c.name)) = lower(btrim(NEW.name))) THEN
    RAISE EXCEPTION 'Duplicate crop name' USING ERRCODE = '23505', CONSTRAINT = 'crop_catalog_name_unique';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER crop_catalog_guard BEFORE INSERT OR UPDATE OF name, code, farm_id ON agripak.crop_types
FOR EACH ROW EXECUTE FUNCTION agripak.guard_crop_catalog();
