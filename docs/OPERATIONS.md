# Frontdesk AI — Operations, Launch & BotFather Guide

## 1. BotFather Setup (Required Manual Step)
1. Open **@BotFather** in Telegram and send `/newbot`.
2. Choose a display name (e.g., `Frontdesk AI`) and username (e.g., `MyFrontdeskAIBot`).
3. Copy the **Bot Token** and set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME` in Railway environment variables.
4. Set Bot Commands in @BotFather using `/setcommands`:
   ```
   start - Register & open your Front Desk
   help - Show available commands
   setup - Guided business setup
   dashboard - Open Mini App Dashboard
   services - View & manage services
   book - Booking & availability link
   credits - Check AI credit balance & BYOK
   upgrade - Subscription & Founding status
   settings - Channel, group & AI settings
   support - Contact support
   ```
5. Set the Mini App / Menu Button in @BotFather using `/setmenubutton` → select your bot → send your live HTTPS URL (`https://<your-railway-domain>`) and button title `Open Frontdesk`.
6. Register your Telegram Webhook (replace `<TOKEN>`, `<DOMAIN>`, `<WEBHOOK_SECRET>`):
   ```bash
   curl -X POST "https://api.telegram.org/bot<TOKEN>/setWebhook" \
     -H "Content-Type: application/json" \
     -d '{"url":"https://<DOMAIN>/api/webhook/telegram","secret_token":"<WEBHOOK_SECRET>"}'
   ```

## 2. Production Checklist
- [x] `JWT_SECRET` and `ENCRYPTION_KEY` generated with cryptographically random 64-char hex values.
- [x] `TELEGRAM_WEBHOOK_SECRET` set and verified on `/api/webhook/telegram`.
- [x] PostgreSQL migrations run automatically on boot (`runMigrations()`).
- [x] Founding Creator cap (`100`) enforced atomically via `pg_advisory_xact_lock` + `CHECK (slot_number <= 100)`.
- [x] Double-booking prevention via partial unique index `idx_bookings_no_double_book`.
- [ ] `TELEGRAM_BOT_TOKEN` & `ADMIN_TELEGRAM_IDS` set in Railway variables.
- [ ] Webhook registered with `setWebhook`.

## 3. Backups, Monitoring & Scaling
- **Health Check**: `GET /api/health` returns database connectivity, uptime, and remaining founding slots.
- **Database Backups**: Enable automated daily backups in Railway PostgreSQL settings.
- **Cost Tracking**: Monitor `ai_credit_balances.lifetime_consumed` and `Admin Console -> Estimated AI Infra Cost`.
- **Scaling**: Stateless Fastify instances can scale horizontally behind Railway's proxy; PostgreSQL advisory locks and unique constraints preserve strict consistency across replicas.
