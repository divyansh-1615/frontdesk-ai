import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

function getAesKey(): Buffer {
  const raw = env.ENCRYPTION_KEY;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptSecret(plaintext: string): {
  ciphertext: string;
  iv: string;
  authTag: string;
} {
  const key = getAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptSecret(ciphertext: string, iv: string, authTag: string): string {
  const key = getAesKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export interface TelegramInitUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface ValidatedInitData {
  authDate: number;
  user: TelegramInitUser;
  startParam?: string;
}

/**
 * Validates Telegram Mini App initData using HMAC-SHA256 with "WebAppData" key
 * as specified in official Telegram Mini Apps documentation.
 */
export function validateTelegramInitData(
  initDataRaw: string,
  botToken: string,
  maxAgeSeconds = 86400
): ValidatedInitData | null {
  if (!initDataRaw || !botToken) return null;

  const params = new URLSearchParams(initDataRaw);
  const hash = params.get('hash');
  if (!hash) return null;

  params.delete('hash');
  const sortedEntries = Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = sortedEntries.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = crypto
    .createHmac('sha256', 'WebAppData')
    .update(botToken)
    .digest();

  const calculatedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  const hashBuf = Buffer.from(hash, 'hex');
  const calcBuf = Buffer.from(calculatedHash, 'hex');
  if (hashBuf.length !== calcBuf.length || !crypto.timingSafeEqual(hashBuf, calcBuf)) {
    return null;
  }

  const authDate = Number(params.get('auth_date') || '0');
  const nowSec = Math.floor(Date.now() / 1000);
  if (!authDate || nowSec - authDate > maxAgeSeconds) {
    return null;
  }

  const userStr = params.get('user');
  if (!userStr) return null;

  try {
    const user = JSON.parse(userStr) as TelegramInitUser;
    if (!user || typeof user.id !== 'number') return null;
    return {
      authDate,
      user,
      startParam: params.get('start_param') || undefined,
    };
  } catch {
    return null;
  }
}

export interface TelegramWidgetUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

/**
 * Validates Telegram Login Widget payload using SHA256(botToken) as HMAC key.
 */
export function validateTelegramWidgetAuth(
  data: TelegramWidgetUser,
  botToken: string,
  maxAgeSeconds = 86400
): boolean {
  if (!data || !data.hash || !data.id || !botToken) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!data.auth_date || nowSec - data.auth_date > maxAgeSeconds) return false;

  const entries = Object.entries(data)
    .filter(([k, v]) => k !== 'hash' && v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const hashBuf = Buffer.from(data.hash, 'hex');
  const calcBuf = Buffer.from(calculatedHash, 'hex');
  return hashBuf.length === calcBuf.length && crypto.timingSafeEqual(hashBuf, calcBuf);
}

export interface SessionPayload {
  userId: string;
  creatorId: string;
  businessId: string;
  telegramId: number;
  isAdmin: boolean;
}

export function signSessionToken(payload: SessionPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: '7d' });
}

export function verifySessionToken(token: string): SessionPayload | null {
  try {
    return jwt.verify(token, env.JWT_SECRET) as SessionPayload;
  } catch {
    return null;
  }
}

export function generateReferralCode(telegramId: number): string {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `FD${telegramId.toString(36).toUpperCase()}${rand}`;
}
