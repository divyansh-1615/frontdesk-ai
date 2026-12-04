# Frontdesk AI — System Architecture & Technical Specification

## 1. Executive Summary
Frontdesk AI is an AI-powered Telegram Creator Front Desk SaaS enabling creators, educators, freelancers, consultants, and community admins to capture leads, qualify customers with AI, manage bookings, sell digital products, and accept Telegram Stars (`XTR`) payments directly inside Telegram.

## 2. Hosting & Infrastructure Decision
### Investigation of Telegram Serverless (`@tgcloud/cli`)
- **Findings**: Telegram Serverless runs JS/TS inside V8 isolates with a built-in SQLite-backed store. It does **not** natively provide PostgreSQL, lacks arbitrary Node.js/Fastify runtime support, restricts local filesystem access (`fs`), and has query/memory constraints unsuitable for multi-tenant SaaS workloads with ACID transactions, document parsing, and complex relational schemas.
- **Decision**: Deploy on **Railway** (Node.js + TypeScript + Fastify backend, React + Vite Mini App frontend, and managed PostgreSQL) with HTTPS, automated migrations, and environment-isolated secrets.

## 3. Core Architecture
```
Telegram Users / Creators
   │
   ├──► Telegram Bot API (Webhook w/ X-Telegram-Bot-Api-Secret-Token)
   │       └──► Fastify Backend (/api/webhook/telegram)
   │               ├── Conversational Onboarding & Creator Commands
   │               ├── Customer Front Desk & AI Lead Qualification Engine
   │               ├── Channel & Group Permission Verification
   │               └── Telegram Stars (XTR) Pre-Checkout & Fulfillment
   │
   └──► Telegram Mini App (React + Vite + Telegram WebApp SDK)
           └──► Fastify REST API (/api/* w/ HMAC-SHA256 initData + JWT Auth)
                   ├── PostgreSQL (ACID Transactions, RLS-ready isolation)
                   ├── AI Provider Layer (Gemini, OpenAI, OpenAI-compatible, BYOK)
                   └── Digital Product Storage & Delivery
```

## 4. Key Engineering Guarantees
1. **Atomic Founding Creator Entitlement (Max 100)**:
   - Uses a PostgreSQL transaction with `pg_advisory_xact_lock` + `COUNT(*) < 100` check on `founding_entitlements` (plus unique constraint on `creator_id`).
   - Guarantees at most 100 permanent founding entitlements, zero duplicates, zero race conditions, and persistence across restarts/logouts.
2. **Double-Booking Prevention**:
   - Partial unique index on `bookings (business_id, slot_start)` WHERE `status IN ('pending', 'confirmed')` combined with transactional locking.
3. **Telegram Stars (`XTR`) Payment Integrity**:
   - `provider_token: ""` and `currency: "XTR"` per official Bot API spec.
   - `pre_checkout_query` validated and answered within 10 seconds.
   - `successful_payment` deduplicated by `telegram_payment_charge_id` unique constraint.
   - Digital products delivered only after verified payment record creation.
4. **BYOK Security**:
   - Provider API keys encrypted at rest using AES-256-GCM (`ENCRYPTION_KEY`) with random IV and auth tag.
   - Keys are never returned to the browser; only masked previews (`sk-...1234`) are exposed.
5. **AI Credit Accounting**:
   - Credits are deducted inside a transaction with an `idempotency_key` only after a successful AI completion, and skipped when BYOK is active.
6. **Multi-Creator Isolation**:
   - Every tenant query scopes strictly by `business_id` / `creator_id` derived from the verified server session (`initData` HMAC-SHA256 / JWT), never trusting client-supplied IDs without ownership verification.
