ALTER TABLE agripak.fields ADD COLUMN soil_notes text
  CHECK (soil_notes IS NULL OR char_length(btrim(soil_notes)) BETWEEN 1 AND 500);
