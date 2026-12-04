-- Frontdesk AI — Initial PostgreSQL Schema
-- Normalized multi-tenant schema with strict creator isolation, atomic founding entitlements,
-- double-booking prevention, idempotent credit/payment accounting, and audit logging.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Platform Configuration (Admin-controlled singleton/key-value)
CREATE TABLE IF NOT EXISTS platform_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by BIGINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO platform_config (key, value) VALUES
  ('founding_program', '{"enabled": true, "max_slots": 100}'::jsonb),
  ('subscription_pricing', '{"monthly_usd_cents": 150, "monthly_stars": 75, "trial_days": 7, "commission_percent": 0}'::jsonb),
  ('ai_allowances', '{"founding_monthly_credits": 500, "paid_monthly_credits": 1000, "free_trial_credits": 100, "credit_cost_per_1k_tokens": 1}'::jsonb),
  ('credit_packages', '[
    {"id": "pack_500", "name": "Starter 500 Credits", "credits": 500, "stars": 50, "usd_cents": 100},
    {"id": "pack_2000", "name": "Growth 2,000 Credits", "credits": 2000, "stars": 175, "usd_cents": 350},
    {"id": "pack_10000", "name": "Scale 10,000 Credits", "credits": 10000, "stars": 750, "usd_cents": 1500}
  ]'::jsonb),
  ('ai_defaults', '{"provider": "gemini", "model": "gemini-2.5-flash", "max_tokens": 800, "rate_limit_per_min": 30}'::jsonb),
  ('support_settings', '{"support_handle": "@FrontdeskAISupport", "status_message": "All systems operational"}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 2. Users (Any Telegram user: creator or customer)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id BIGINT NOT NULL UNIQUE,
  username TEXT,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT DEFAULT '',
  language_code TEXT DEFAULT 'en',
  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_telegram_id ON users(telegram_id);

-- 3. Creator Accounts
CREATE TABLE IF NOT EXISTS creator_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL UNIQUE,
  referred_by_creator_id UUID REFERENCES creator_accounts(id) ON DELETE SET NULL,
  onboarding_step TEXT NOT NULL DEFAULT 'start',
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_creator_accounts_referral_code ON creator_accounts(referral_code);

-- 4. Founding-User Entitlements (Strictly capped at 100 atomically)
CREATE TABLE IF NOT EXISTS founding_entitlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL UNIQUE REFERENCES creator_accounts(id) ON DELETE CASCADE,
  slot_number INTEGER NOT NULL UNIQUE CHECK (slot_number >= 1 AND slot_number <= 100),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT DEFAULT 'Permanent Founding Creator (First 100)'
);

-- 5. Subscriptions
CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL UNIQUE REFERENCES creator_accounts(id) ON DELETE CASCADE,
  plan_type TEXT NOT NULL CHECK (plan_type IN ('founding_free', 'standard_paid', 'trial', 'expired')),
  status TEXT NOT NULL CHECK (status IN ('active', 'trialing', 'past_due', 'canceled', 'expired')),
  price_usd_cents INTEGER NOT NULL DEFAULT 0,
  price_stars INTEGER NOT NULL DEFAULT 0,
  telegram_subscription_charge_id TEXT,
  current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Businesses (Each creator has a primary business front desk)
CREATE TABLE IF NOT EXISTS businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL UNIQUE REFERENCES creator_accounts(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'creator',
  description TEXT DEFAULT '',
  welcome_message TEXT DEFAULT 'Hi! Welcome to my front desk. How can I help you today?',
  ai_tone TEXT NOT NULL DEFAULT 'professional, warm, concise',
  ai_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  qualification_questions JSONB NOT NULL DEFAULT '["What are you looking to achieve?", "What is your timeline or budget?"]'::jsonb,
  escalation_rules JSONB NOT NULL DEFAULT '{"escalate_on_refund": true, "escalate_on_custom_quote": true, "escalate_on_uncertainty": true}'::jsonb,
  operating_hours JSONB NOT NULL DEFAULT '{"timezone": "UTC", "always_open": true, "schedule": {}}'::jsonb,
  faqs JSONB NOT NULL DEFAULT '[]'::jsonb,
  branding_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  custom_brand_footer TEXT DEFAULT '',
  notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  privacy_hide_customer_handle BOOLEAN NOT NULL DEFAULT FALSE,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_businesses_slug ON businesses(slug);

-- 7. Channels
CREATE TABLE IF NOT EXISTS channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  telegram_chat_id BIGINT NOT NULL,
  title TEXT NOT NULL,
  username TEXT,
  invite_link TEXT,
  bot_is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  welcome_post_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, telegram_chat_id)
);

-- 8. Groups
CREATE TABLE IF NOT EXISTS groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  telegram_chat_id BIGINT NOT NULL,
  title TEXT NOT NULL,
  chat_type TEXT NOT NULL DEFAULT 'supergroup',
  username TEXT,
  invite_link TEXT,
  bot_is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  auto_welcome BOOLEAN NOT NULL DEFAULT TRUE,
  lead_capture_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, telegram_chat_id)
);

-- 9. Services
CREATE TABLE IF NOT EXISTS services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'consultation',
  price_stars INTEGER NOT NULL DEFAULT 0 CHECK (price_stars >= 0),
  price_usd_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_usd_cents >= 0),
  duration_minutes INTEGER DEFAULT 30 CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  requires_booking BOOLEAN NOT NULL DEFAULT TRUE,
  availability_note TEXT DEFAULT 'Flexible slots available',
  service_faqs JSONB NOT NULL DEFAULT '[]'::jsonb,
  meeting_link_template TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_services_business_id ON services(business_id);

-- 10. Digital Products
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  service_id UUID REFERENCES services(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  product_type TEXT NOT NULL DEFAULT 'pdf',
  price_stars INTEGER NOT NULL DEFAULT 0 CHECK (price_stars >= 0),
  price_usd_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_usd_cents >= 0),
  file_name TEXT,
  file_mime TEXT,
  file_size_bytes INTEGER,
  storage_path TEXT,
  external_url TEXT,
  telegram_file_id TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  download_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_business_id ON products(business_id);

-- 11. Knowledge Base Entries
CREATE TABLE IF NOT EXISTS knowledge_base (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'manual',
  tags TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kb_business_id ON knowledge_base(business_id);

-- 12. Uploaded Documents
CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  extracted_text TEXT NOT NULL DEFAULT '',
  knowledge_entry_id UUID REFERENCES knowledge_base(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Leads
CREATE TABLE IF NOT EXISTS leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  customer_telegram_id BIGINT,
  customer_name TEXT NOT NULL,
  customer_username TEXT,
  source TEXT NOT NULL DEFAULT 'direct_bot',
  initial_inquiry TEXT NOT NULL DEFAULT '',
  ai_summary TEXT NOT NULL DEFAULT '',
  customer_intent TEXT NOT NULL DEFAULT 'general_inquiry',
  matched_service_id UUID REFERENCES services(id) ON DELETE SET NULL,
  qualification_status TEXT NOT NULL DEFAULT 'new'
    CHECK (qualification_status IN ('new', 'qualifying', 'qualified', 'converted', 'escalated', 'archived')),
  follow_up_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (follow_up_status IN ('pending', 'contacted', 'scheduled', 'completed', 'closed')),
  creator_notes TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leads_business_id ON leads(business_id);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(business_id, qualification_status);
CREATE INDEX IF NOT EXISTS idx_leads_customer_tg ON leads(business_id, customer_telegram_id);

-- 14. Conversations
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  customer_telegram_id BIGINT NOT NULL,
  human_takeover BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'escalated', 'closed')),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, customer_telegram_id)
);

CREATE INDEX IF NOT EXISTS idx_conversations_business_id ON conversations(business_id);

-- 15. Messages
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('customer', 'assistant', 'creator', 'system')),
  content TEXT NOT NULL,
  ai_metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id, created_at);

-- 16. Bookings (Double-booking prevented via partial unique index)
CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  service_id UUID REFERENCES services(id) ON DELETE SET NULL,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  customer_telegram_id BIGINT NOT NULL,
  customer_name TEXT NOT NULL,
  slot_start TIMESTAMPTZ NOT NULL,
  slot_end TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'completed', 'canceled', 'rescheduled')),
  meeting_link TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  reminder_sent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (slot_end > slot_start)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_no_double_book
  ON bookings(business_id, slot_start)
  WHERE status IN ('pending', 'confirmed');

CREATE INDEX IF NOT EXISTS idx_bookings_business_id ON bookings(business_id, slot_start);

-- 17. Creator Availability Slots
CREATE TABLE IF NOT EXISTS availability_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK (day_of_week >= 0 AND day_of_week <= 6),
  start_time TEXT NOT NULL, -- HH:MM
  end_time TEXT NOT NULL,   -- HH:MM
  slot_duration_minutes INTEGER NOT NULL DEFAULT 30,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (business_id, day_of_week, start_time)
);

-- 18. Orders
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID REFERENCES businesses(id) ON DELETE SET NULL,
  creator_id UUID REFERENCES creator_accounts(id) ON DELETE SET NULL,
  buyer_telegram_id BIGINT NOT NULL,
  order_type TEXT NOT NULL CHECK (order_type IN ('service', 'product', 'credits', 'subscription')),
  item_id TEXT NOT NULL,
  item_title TEXT NOT NULL,
  amount_stars INTEGER NOT NULL DEFAULT 0,
  amount_usd_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'fulfilled', 'failed', 'refunded')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_business_id ON orders(business_id);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_telegram_id);

-- 19. Payments (Telegram Stars XTR & idempotent charge tracking)
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  business_id UUID REFERENCES businesses(id) ON DELETE SET NULL,
  payer_telegram_id BIGINT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'XTR',
  amount INTEGER NOT NULL,
  provider TEXT NOT NULL DEFAULT 'telegram_stars',
  telegram_payment_charge_id TEXT UNIQUE,
  provider_payment_charge_id TEXT,
  is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),
  failure_reason TEXT,
  raw_payload JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_business_id ON payments(business_id);

-- 20. AI Credit Balances
CREATE TABLE IF NOT EXISTS ai_credit_balances (
  creator_id UUID PRIMARY KEY REFERENCES creator_accounts(id) ON DELETE CASCADE,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  monthly_allowance INTEGER NOT NULL DEFAULT 0,
  lifetime_consumed INTEGER NOT NULL DEFAULT 0,
  last_allowance_reset_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. Credit Transactions (Idempotent ledger)
CREATE TABLE IF NOT EXISTS credit_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES creator_accounts(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL, -- positive for grant/purchase, negative for consumption
  tx_type TEXT NOT NULL CHECK (tx_type IN ('allowance', 'purchase', 'consumption', 'refund', 'admin_adjustment')),
  idempotency_key TEXT UNIQUE,
  description TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_tx_creator ON credit_transactions(creator_id, created_at DESC);

-- 22. BYOK Configurations
CREATE TABLE IF NOT EXISTS byok_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL UNIQUE REFERENCES creator_accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('gemini', 'openai', 'openai_compatible')),
  model TEXT NOT NULL,
  base_url TEXT DEFAULT '',
  encrypted_api_key TEXT NOT NULL,
  key_iv TEXT NOT NULL,
  key_auth_tag TEXT NOT NULL,
  masked_key TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_tested_at TIMESTAMPTZ,
  last_test_status TEXT DEFAULT 'untested',
  usage_requests INTEGER NOT NULL DEFAULT 0,
  usage_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. Referrals
CREATE TABLE IF NOT EXISTS referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_creator_id UUID NOT NULL REFERENCES creator_accounts(id) ON DELETE CASCADE,
  referred_creator_id UUID NOT NULL UNIQUE REFERENCES creator_accounts(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'signed_up' CHECK (status IN ('signed_up', 'active', 'converted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_creator_id);

-- 24. Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES creator_accounts(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  sent_to_telegram BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_creator ON notifications(creator_id, created_at DESC);

-- 25. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_telegram_id BIGINT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  ip_address TEXT,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

-- 26. Processed Webhook Updates (Idempotency)
CREATE TABLE IF NOT EXISTS processed_webhook_updates (
  update_id BIGINT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
