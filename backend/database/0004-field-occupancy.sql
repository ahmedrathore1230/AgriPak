CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;

-- Keep GeoJSON as the source of truth. Invalid legacy geometry is reported by the audit.
CREATE FUNCTION agripak.occupancy_geometry(boundary jsonb) RETURNS extensions.geometry
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog, extensions AS $$
DECLARE shape extensions.geometry;
BEGIN
  shape := extensions.ST_GeomFromGeoJSON(boundary);
  IF extensions.ST_SRID(shape) = 4326 AND extensions.ST_GeometryType(shape) IN ('ST_Polygon', 'ST_MultiPolygon')
    AND NOT extensions.ST_IsEmpty(shape) AND extensions.ST_IsValid(shape, 0)
    AND extensions.ST_Area(shape) > 0 THEN
    RETURN shape;
  END IF;
  RETURN NULL;
EXCEPTION WHEN data_exception OR internal_error OR raise_exception THEN
  RETURN NULL;
END;
$$;

CREATE INDEX fields_occupancy_gist ON agripak.fields USING gist (agripak.occupancy_geometry(boundary_geojson))
WHERE boundary_geojson IS NOT NULL;

CREATE FUNCTION agripak.guard_field_occupancy() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, extensions AS $$
DECLARE
  proposed extensions.geometry;
  conflict_farm text;
BEGIN
  IF NEW.boundary_geojson IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.boundary_geojson IS NOT DISTINCT FROM OLD.boundary_geojson THEN RETURN NEW; END IF;
  proposed := agripak.occupancy_geometry(NEW.boundary_geojson);
  IF proposed IS NULL THEN
    RAISE EXCEPTION 'Invalid field boundary' USING ERRCODE = '23514', CONSTRAINT = 'field_boundary_geometry';
  END IF;

  -- Each volatile PL/pgSQL statement gets a fresh snapshot at READ COMMITTED after the lock wait.
  IF current_setting('transaction_isolation') NOT IN ('read committed','read uncommitted') THEN
    RAISE EXCEPTION 'Boundary registration requires READ COMMITTED' USING ERRCODE = '40001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('agripak.field_occupancy', 0));
  SELECT f.name INTO conflict_farm
  FROM agripak.fields AS claim JOIN agripak.farms AS f ON f.id = claim.farm_id
  WHERE claim.boundary_geojson IS NOT NULL AND claim.id <> NEW.id
    AND agripak.occupancy_geometry(claim.boundary_geojson) OPERATOR(extensions.&&) proposed
    AND extensions.ST_Relate(agripak.occupancy_geometry(claim.boundary_geojson), proposed, '2********')
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Field boundary overlaps a registered claim'
      USING ERRCODE = '23P01', CONSTRAINT = 'field_boundary_occupancy', DETAIL = conflict_farm;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER field_boundary_occupancy
BEFORE INSERT OR UPDATE OF boundary_geojson ON agripak.fields
FOR EACH ROW EXECUTE FUNCTION agripak.guard_field_occupancy();

CREATE FUNCTION agripak.nearby_occupancy(west float8, south float8, east float8, north float8, selected uuid)
RETURNS TABLE ("farmName" text, "selectedFarm" boolean, status text, boundary jsonb, label jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, extensions AS $$
  SELECT farm.name, COALESCE(f.farm_id = selected, false),
    CASE WHEN EXISTS (
      SELECT 1 FROM agripak.fields AS other
      WHERE other.id <> f.id AND other.boundary_geojson IS NOT NULL
        AND agripak.occupancy_geometry(other.boundary_geojson) OPERATOR(extensions.&&) shape.geom
        AND extensions.ST_Relate(agripak.occupancy_geometry(other.boundary_geojson), shape.geom, '2********')
    ) THEN 'review' ELSE 'registered' END,
    f.boundary_geojson,
    (extensions.ST_AsGeoJSON(extensions.ST_PointOnSurface(shape.geom), 9)::jsonb)->'coordinates'
  FROM agripak.fields AS f
  JOIN agripak.farms AS farm ON farm.id = f.farm_id
  CROSS JOIN LATERAL (SELECT agripak.occupancy_geometry(f.boundary_geojson) AS geom) AS shape
  WHERE f.boundary_geojson IS NOT NULL
    AND extensions.ST_Intersects(shape.geom, extensions.ST_MakeEnvelope(west, south, east, north, 4326))
  ORDER BY f.id
  LIMIT 501
$$;

CREATE FUNCTION agripak.preview_occupancy(boundary jsonb, excluded uuid)
RETURNS TABLE ("farmName" text, boundary_overlap jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, extensions AS $$
  WITH draft AS (SELECT agripak.occupancy_geometry(boundary) AS geom)
  SELECT farm.name, extensions.ST_AsGeoJSON(
    extensions.ST_CollectionExtract(extensions.ST_Intersection(agripak.occupancy_geometry(f.boundary_geojson), draft.geom), 3), 12)::jsonb
  FROM agripak.fields AS f JOIN agripak.farms AS farm ON farm.id = f.farm_id CROSS JOIN draft
  WHERE f.boundary_geojson IS NOT NULL AND f.id IS DISTINCT FROM excluded
    AND agripak.occupancy_geometry(f.boundary_geojson) OPERATOR(extensions.&&) draft.geom
    AND extensions.ST_Relate(agripak.occupancy_geometry(f.boundary_geojson), draft.geom, '2********')
  LIMIT 25
$$;

REVOKE ALL ON FUNCTION agripak.guard_field_occupancy() FROM PUBLIC;
REVOKE ALL ON FUNCTION agripak.nearby_occupancy(float8,float8,float8,float8,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION agripak.preview_occupancy(jsonb,uuid) FROM PUBLIC;
