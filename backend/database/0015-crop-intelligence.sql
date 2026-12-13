
ALTER TABLE agripak.ai_disease_analyses ALTER COLUMN image_object_key DROP NOT NULL, ADD COLUMN result jsonb;
