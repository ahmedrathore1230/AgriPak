ALTER TYPE agripak.inventory_kind ADD VALUE 'fuel';
ALTER TYPE agripak.inventory_kind ADD VALUE 'spare_parts';
ALTER TYPE agripak.inventory_kind ADD VALUE 'irrigation_supply';
ALTER TABLE agripak.workers ADD COLUMN details jsonb NOT NULL DEFAULT '{}';
ALTER TABLE agripak.equipment ADD COLUMN details jsonb NOT NULL DEFAULT '{}';
ALTER TABLE agripak.inventory_transactions ADD COLUMN supplier text, ADD COLUMN purchase_date date, ADD COLUMN value_delta numeric(30,10);

-- Legacy receipts establish an opening average. Subsequent withdrawals carry the current average.
CREATE FUNCTION agripak.stock_value(farm uuid, item uuid) RETURNS numeric LANGUAGE sql STABLE
SET search_path=pg_catalog AS $$
  SELECT coalesce(sum(value_delta),0) + coalesce(
    sum(CASE WHEN direction='in' THEN quantity ELSE -quantity END) FILTER (WHERE value_delta IS NULL)
    * sum(quantity*unit_cost) FILTER (WHERE value_delta IS NULL AND direction='in' AND unit_cost IS NOT NULL)
    / nullif(sum(quantity) FILTER (WHERE value_delta IS NULL AND direction='in' AND unit_cost IS NOT NULL),0),0)
  FROM agripak.inventory_transactions WHERE farm_id=farm AND item_id=item;
$$;

CREATE FUNCTION agripak.value_stock_movement() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE balance numeric; valuation numeric;
BEGIN
  SELECT coalesce(sum(CASE WHEN direction='in' THEN quantity ELSE -quantity END),0)
  INTO balance FROM agripak.inventory_transactions WHERE farm_id=NEW.farm_id AND item_id=NEW.item_id;
  valuation := agripak.stock_value(NEW.farm_id,NEW.item_id);
  IF NEW.direction='in' THEN
    NEW.value_delta := NEW.quantity * coalesce(NEW.unit_cost,valuation/nullif(balance,0),0);
  ELSIF NEW.quantity=balance THEN
    NEW.value_delta := -valuation;
  ELSE
    NEW.value_delta := -NEW.quantity * valuation / nullif(balance,0);
  END IF;
  RETURN NEW;
END;
$$;
-- Runs after stock_movement_guard has locked the inventory item.
CREATE TRIGGER zz_value_stock_movement BEFORE INSERT ON agripak.inventory_transactions
FOR EACH ROW EXECUTE FUNCTION agripak.value_stock_movement();

CREATE TABLE agripak.resource_demo_seeds (
  farm_id uuid PRIMARY KEY REFERENCES agripak.farms(id),
  record_counts jsonb NOT NULL
);
ALTER TABLE agripak.resource_demo_seeds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agripak.resource_demo_seeds FROM PUBLIC;
