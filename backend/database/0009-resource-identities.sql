CREATE UNIQUE INDEX workers_farm_normalized_cnic
ON agripak.workers (farm_id, regexp_replace(details->>'cnic','[^0-9]','','g'))
WHERE regexp_replace(details->>'cnic','[^0-9]','','g') <> '';

CREATE UNIQUE INDEX equipment_farm_serial_identity
ON agripak.equipment (farm_id, lower(btrim(coalesce(details->>'manufacturer',''))), lower(btrim(details->>'serial')))
WHERE btrim(details->>'serial') <> '';
