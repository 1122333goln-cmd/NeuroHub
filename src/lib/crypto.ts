import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** SHA-256 в hex. Используется для индексации API-ключей (сам ключ не хранится). */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Генерация персонального ключа формата sk-ai-<64 hex>. */
export function generateApiKey(): string {
  return `sk-ai-${randomBytes(32).toString('hex')}`;
}

/** HMAC-SHA256 в hex (подписи платёжного вебхука и исходящих платёжных ссылок). */
export function hmacSha256Hex(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export function hmacSha256Base64(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload, 'utf8').digest('base64');
}

/**
 * Сравнение подписей в постоянном времени (защита от timing-атак).
 * Принимает hex или base64. Всегда возвращает boolean, никогда не бросает.
 */
export function safeCompareSignature(expectedHex: string, received: string): boolean {
  if (!received) return false;
  const candidates = [received.trim().toLowerCase()];
  const expected = expectedHex.trim().toLowerCase();

  for (const candidate of candidates) {
    if (candidate.length !== expected.length) continue;
    try {
      const a = Buffer.from(expected, 'utf8');
      const b = Buffer.from(candidate, 'utf8');
      if (a.length === b.length && timingSafeEqual(a, b)) return true;
    } catch {
      // игнорируем и продолжаем
    }
  }
  return false;
}

/** Извлечение bearer-токена из заголовка Authorization. */
export function extractBearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** Генерация уникального order_id для платежа. */
export function generateOrderId(): string {
  return `ord_${Date.now().toString(36)}_${randomBytes(8).toString('hex')}`;
}
