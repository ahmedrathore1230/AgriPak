
CREATE TABLE agripak.ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES agripak.user_profiles(id) ON DELETE CASCADE,
  farm_id uuid REFERENCES agripak.farms(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New conversation' CHECK(length(title) BETWEEN 1 AND 100),
  page text NOT NULL DEFAULT 'ai',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_conversations_owner_recent ON agripak.ai_conversations(owner_id,updated_at DESC);
CREATE TABLE agripak.ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES agripak.ai_conversations(id) ON DELETE CASCADE,
  position bigint GENERATED ALWAYS AS IDENTITY,
  role text NOT NULL CHECK(role IN ('user','assistant')),
  content text NOT NULL CHECK(length(content) BETWEEN 1 AND 12000),
  reply_to uuid REFERENCES agripak.ai_messages(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(conversation_id,reply_to)
);
CREATE INDEX ai_messages_conversation_position ON agripak.ai_messages(conversation_id,position DESC);
ALTER TABLE agripak.ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE agripak.ai_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agripak.ai_conversations,agripak.ai_messages FROM PUBLIC;
