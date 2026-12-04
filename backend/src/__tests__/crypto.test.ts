import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  encryptSecret,
  decryptSecret,
  maskApiKey,
  validateTelegramInitData,
  signSessionToken,
  verifySessionToken,
} from '../utils/crypto.js';

function buildSignedInitData(userObj: Record<string, unknown>, botToken: string, authDate?: number): string {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate ?? Math.floor(Date.now() / 1000)));
  params.set('user', JSON.stringify(userObj));
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');

  const sorted = Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = sorted.map(([k, v]) => `${k}=${v}`).join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

describe('Crypto & Telegram Auth Security', () => {
  it('encrypts and decrypts BYOK API keys with AES-256-GCM', () => {
    const rawKey = 'AIzaSyD-TestSecretKey-1234567890';
    const { ciphertext, iv, authTag } = encryptSecret(rawKey);
    expect(ciphertext).not.toContain(rawKey);
    const decrypted = decryptSecret(ciphertext, iv, authTag);
    expect(decrypted).toBe(rawKey);
  });

  it('masks API keys safely without exposing middle characters', () => {
    expect(maskApiKey('sk-proj-1234567890abcdef')).toBe('sk-p...cdef');
    expect(maskApiKey('short')).toBe('****');
  });

  it('validates authentic Telegram Mini App initData', () => {
    const token = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
    const initData = buildSignedInitData({ id: 424242, first_name: 'Alice', username: 'alice' }, token);
    const result = validateTelegramInitData(initData, token);
    expect(result).not.toBeNull();
    expect(result?.user.id).toBe(424242);
    expect(result?.user.username).toBe('alice');
  });

  it('rejects tampered initData', () => {
    const token = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
    const initData = buildSignedInitData({ id: 424242, first_name: 'Alice' }, token);
    const tampered = initData.replace('Alice', 'Mallory');
    expect(validateTelegramInitData(tampered, token)).toBeNull();
  });

  it('rejects expired initData', () => {
    const token = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
    const oldDate = Math.floor(Date.now() / 1000) - 200000;
    const initData = buildSignedInitData({ id: 424242, first_name: 'Alice' }, token, oldDate);
    expect(validateTelegramInitData(initData, token, 86400)).toBeNull();
  });

  it('signs and verifies JWT session tokens', () => {
    const token = signSessionToken({
      userId: 'u1',
      creatorId: 'c1',
      businessId: 'b1',
      telegramId: 999,
      isAdmin: false,
    });
    const decoded = verifySessionToken(token);
    expect(decoded?.creatorId).toBe('c1');
    expect(decoded?.isAdmin).toBe(false);
    expect(verifySessionToken(`${token}tamper`)).toBeNull();
  });
});
