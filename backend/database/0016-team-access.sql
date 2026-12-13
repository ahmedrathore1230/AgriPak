ALTER TYPE agripak.farm_role ADD VALUE IF NOT EXISTS 'accountant';
ALTER TYPE agripak.farm_role ADD VALUE IF NOT EXISTS 'supervisor';

CREATE TABLE agripak.team_config (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  owner_id uuid NOT NULL REFERENCES auth.users(id)
);

CREATE TABLE agripak.team_accounts (
  user_id uuid PRIMARY KEY REFERENCES agripak.user_profiles(id),
  email text NOT NULL,
  registered_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','approved','rejected','suspended')),
  note text
);

CREATE TABLE agripak.team_fields (
  user_id uuid NOT NULL,
  farm_id uuid NOT NULL,
  field_id uuid NOT NULL,
  PRIMARY KEY (user_id,farm_id,field_id),
  FOREIGN KEY (farm_id,user_id) REFERENCES agripak.farm_memberships(farm_id,user_id) ON DELETE CASCADE,
  FOREIGN KEY (farm_id,field_id) REFERENCES agripak.fields(farm_id,id) ON DELETE CASCADE
);

CREATE TABLE agripak.team_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor uuid NOT NULL REFERENCES auth.users(id),
  target uuid NOT NULL REFERENCES agripak.team_accounts(user_id),
  action text NOT NULL,
  previous jsonb NOT NULL,
  updated jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE agripak.team_mail (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target uuid NOT NULL REFERENCES agripak.team_accounts(user_id),
  kind text NOT NULL CHECK (kind IN ('pending','approved','rejected')),
  payload jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed')),
  attempts int NOT NULL DEFAULT 0,
  next_at timestamptz NOT NULL DEFAULT now(),
  provider_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX team_mail_due ON agripak.team_mail(status,next_at);
CREATE UNIQUE INDEX team_pending_mail ON agripak.team_mail(target) WHERE kind='pending';

ALTER TABLE agripak.team_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE agripak.team_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE agripak.team_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE agripak.team_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE agripak.team_mail ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agripak.team_config,agripak.team_accounts,agripak.team_fields,agripak.team_audit,agripak.team_mail
  FROM PUBLIC,anon,authenticated,service_role,authenticator;

CREATE FUNCTION agripak.protect_farm_owner() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.role::text='owner' AND NOT EXISTS(SELECT FROM agripak.team_config WHERE owner_id=NEW.user_id) THEN
    RAISE EXCEPTION 'Only the permanent owner may own farms';
  END IF;
  IF TG_OP='UPDATE' AND OLD.role::text='owner' AND (NEW.role::text<>'owner' OR NEW.user_id<>OLD.user_id) THEN
    RAISE EXCEPTION 'The permanent owner cannot be demoted';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_farm_owner BEFORE INSERT OR UPDATE ON agripak.farm_memberships
  FOR EACH ROW EXECUTE FUNCTION agripak.protect_farm_owner();

CREATE FUNCTION agripak.queue_verified_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.email_confirmed_at IS NULL OR NEW.email IS NULL OR NEW.is_anonymous
    OR EXISTS (SELECT FROM agripak.team_config WHERE owner_id=NEW.id) THEN RETURN NEW;
  END IF;
  INSERT INTO agripak.user_profiles(id,display_name) VALUES
    (NEW.id,coalesce(nullif(left(btrim(NEW.raw_user_meta_data->>'full_name'),100),''),'Farm operator'))
    ON CONFLICT DO NOTHING;
  INSERT INTO agripak.team_accounts(user_id,email,registered_at,status)
    VALUES (NEW.id,NEW.email,NEW.created_at,'pending') ON CONFLICT DO NOTHING;
  IF FOUND THEN INSERT INTO agripak.team_mail(target,kind) VALUES(NEW.id,'pending'); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION agripak.queue_verified_account() FROM PUBLIC;
CREATE TRIGGER agripak_verified_registration AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION agripak.queue_verified_account();
