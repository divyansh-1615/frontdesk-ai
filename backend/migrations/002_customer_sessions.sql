-- Persist customer active front-desk session across serverless invocations
CREATE TABLE IF NOT EXISTS customer_sessions (
  customer_telegram_id BIGINT PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
