ALTER TABLE agripak.crop_types
  ADD COLUMN farm_id uuid REFERENCES agripak.farms(id),
  DROP CONSTRAINT crop_types_code_key;
CREATE UNIQUE INDEX crop_types_shared_code ON agripak.crop_types(code) WHERE farm_id IS NULL;
CREATE UNIQUE INDEX crop_types_farm_code ON agripak.crop_types(farm_id,code) WHERE farm_id IS NOT NULL;

ALTER TABLE agripak.growing_seasons ADD COLUMN season_kind text
  CHECK (season_kind IN ('rabi','kharif','other'));

ALTER TABLE agripak.crop_cycles ADD COLUMN lifecycle_stage text CHECK (
  (lifecycle_stage = 'planned' AND status = 'planned')
  OR (lifecycle_stage IN ('planted','growing','ready_to_harvest') AND status = 'in_progress')
  OR (lifecycle_stage = 'harvested' AND status = 'completed')
  OR (lifecycle_stage = 'cancelled' AND status = 'cancelled')
);
CREATE INDEX cycles_field_period_idx ON agripak.crop_cycles(farm_id,field_id,starts_on,ends_on) WHERE status <> 'cancelled';

ALTER TABLE agripak.activities
  ADD COLUMN quantity numeric(16,4),
  ADD COLUMN unit text,
  ADD CONSTRAINT activity_quantity_unit_check CHECK (
    (quantity IS NULL AND unit IS NULL)
    OR (quantity IS NOT NULL AND quantity > 0 AND quantity <> 'NaN'::numeric AND unit IS NOT NULL AND (
      (kind = 'irrigation' AND unit IN ('L','m³','mm'))
      OR (kind IN ('fertilizer','pesticide') AND unit IN ('L','mL','kg','g'))
    ))
  );

CREATE FUNCTION agripak.check_crop_cycle() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  season_start date;
  season_end date;
BEGIN
  SELECT starts_on, ends_on INTO season_start, season_end FROM agripak.growing_seasons
    WHERE farm_id = NEW.farm_id AND id = NEW.season_id FOR SHARE;
  IF NOT FOUND OR NEW.ends_on < NEW.starts_on OR NEW.starts_on < season_start OR NEW.ends_on > season_end THEN
    RAISE EXCEPTION 'Crop dates must be within the growing season'
      USING ERRCODE = '23514', CONSTRAINT = 'crop_cycle_season_dates';
  END IF;
  IF NOT EXISTS (SELECT FROM agripak.crop_types c WHERE c.id = NEW.crop_type_id AND (c.farm_id IS NULL OR c.farm_id = NEW.farm_id)) THEN
    RAISE EXCEPTION 'Crop type is unavailable' USING ERRCODE = '23503', CONSTRAINT = 'crop_cycle_crop_scope';
  END IF;
  IF NEW.status = 'cancelled' THEN RETURN NEW; END IF;
  IF current_setting('transaction_isolation') NOT IN ('read committed','read uncommitted') THEN
    RAISE EXCEPTION 'Crop cycle scheduling requires READ COMMITTED' USING ERRCODE = '40001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('agripak.crop_cycle:' || NEW.field_id::text, 0));
  IF EXISTS (SELECT FROM agripak.crop_cycles c WHERE c.farm_id = NEW.farm_id
      AND c.field_id = NEW.field_id AND c.id <> NEW.id AND c.status <> 'cancelled'
      AND c.starts_on <= NEW.ends_on AND c.ends_on >= NEW.starts_on) THEN
    RAISE EXCEPTION 'Crop dates overlap another cycle on this field'
      USING ERRCODE = '23P01', CONSTRAINT = 'crop_cycle_field_overlap';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER crop_cycle_schedule_guard BEFORE INSERT OR UPDATE OF farm_id,field_id,season_id,crop_type_id,starts_on,ends_on,status
ON agripak.crop_cycles FOR EACH ROW EXECUTE FUNCTION agripak.check_crop_cycle();

CREATE FUNCTION agripak.check_season_window() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.starts_on = OLD.starts_on AND NEW.ends_on = OLD.ends_on THEN RETURN NEW; END IF;
  IF EXISTS (SELECT FROM agripak.crop_cycles c WHERE c.farm_id = OLD.farm_id AND c.season_id = OLD.id
      AND (c.starts_on < NEW.starts_on OR c.ends_on > NEW.ends_on)) THEN
    RAISE EXCEPTION 'Season dates would exclude an existing crop cycle'
      USING ERRCODE = '23514', CONSTRAINT = 'season_existing_crop_dates';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER season_schedule_guard BEFORE UPDATE OF starts_on,ends_on
ON agripak.growing_seasons FOR EACH ROW EXECUTE FUNCTION agripak.check_season_window();
