
ALTER TABLE agripak.weather_records ADD COLUMN location_key text, ADD COLUMN snapshot jsonb, ADD COLUMN resolved_location jsonb;
CREATE UNIQUE INDEX weather_farm_location ON agripak.weather_records(farm_id,location_key) WHERE location_key IS NOT NULL;
-- Keep the historical uniqueness rule for legacy observations and allow separate points at the same hour.
ALTER TABLE agripak.weather_records DROP CONSTRAINT weather_records_farm_id_observed_at_provider_key;
CREATE UNIQUE INDEX weather_legacy_observation ON agripak.weather_records(farm_id,observed_at,provider) WHERE location_key IS NULL;
ALTER TABLE agripak.notifications ADD COLUMN activity_id uuid, ADD COLUMN event_key text;
CREATE UNIQUE INDEX notification_weather_event ON agripak.notifications(farm_id,recipient_user_id,event_key) WHERE event_key IS NOT NULL;
