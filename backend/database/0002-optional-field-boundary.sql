ALTER TABLE agripak.fields
  DROP CONSTRAINT fields_boundary_geojson_check,
  ADD CONSTRAINT fields_boundary_geojson_check CHECK (
    boundary_geojson IS NULL
    OR (
      jsonb_typeof(boundary_geojson) = 'object'
      AND COALESCE(boundary_geojson->>'type' IN ('Polygon', 'MultiPolygon'), false)
    )
  );
