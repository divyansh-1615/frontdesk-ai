import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().default(process.env.POSTGRES_URL || 'postgresql://postgres:postgres@localhost:5432/frontdesk_ai'),
  JWT_SECRET: z.string().min(16).default('dev-jwt-secret-change-in-production-32chars'),
  ENCRYPTION_KEY: z.string().min(32).default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  TELEGRAM_BOT_USERNAME: z.string().default('FrontdeskAIBot'),
  TELEGRAM_WEBHOOK_SECRET: z.string().default('dev-webhook-secret-token'),
  MINI_APP_URL: z.string().default('http://localhost:5173'),
  PUBLIC_URL: z.string().default('http://localhost:3000'),
  ADMIN_TELEGRAM_IDS: z.string().default(''),
  ADMIN_TELEGRAM_USERNAMES: z.string().default('shadow25252'),
  ADMIN_API_KEY: z.string().default(''),
  PLATFORM_GEMINI_API_KEY: z.string().default(''),
  PLATFORM_OPENAI_API_KEY: z.string().default(''),
  UPLOAD_DIR: z.string().default(process.env.VERCEL ? '/tmp/uploads' : './uploads'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  adminTelegramIdSet: new Set(
    parsed.data.ADMIN_TELEGRAM_IDS.split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => Number(s))
      .filter((n) => Number.isFinite(n))
  ),
  adminUsernameSet: new Set(
    parsed.data.ADMIN_TELEGRAM_USERNAMES.split(',')
      .map((s) => s.trim().replace(/^@/, '').toLowerCase())
      .filter(Boolean)
  ),
};
