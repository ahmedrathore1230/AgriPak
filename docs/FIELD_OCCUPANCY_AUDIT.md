# AgriPak field occupancy audit

The read-only audit on 12 December 2026 found **four mapped fields, six overlapping pairs, and zero invalid mapped geometries**. All four fields remain on the map and are flagged for review. The audit query lists both field IDs, farm display names and field names for authorized reviewers.

Owners and managers can review their own flagged claims in Farm Vision. Any corrected outline must pass the live overlap check. These are AgriPak registration claims. Legal ownership requires separate verification.

To rerun the pair check with an authorized database connection:

```sql
SELECT a.id AS first_field_id, fa.name AS first_farm, a.name AS first_field,
       b.id AS second_field_id, fb.name AS second_farm, b.name AS second_field
FROM agripak.fields a
JOIN agripak.fields b ON a.id < b.id
JOIN agripak.farms fa ON fa.id = a.farm_id
JOIN agripak.farms fb ON fb.id = b.farm_id
WHERE a.boundary_geojson IS NOT NULL AND b.boundary_geojson IS NOT NULL
  AND agripak.occupancy_geometry(a.boundary_geojson)
      OPERATOR(extensions.&&) agripak.occupancy_geometry(b.boundary_geojson)
  AND extensions.ST_Relate(
    agripak.occupancy_geometry(a.boundary_geojson),
    agripak.occupancy_geometry(b.boundary_geojson), '2********'
  );
```
