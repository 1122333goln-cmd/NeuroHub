import { hmacSha256Hex, safeCompareSignature } from '@/lib/crypto';

export type PaymentProvider = 'platega' | 'aaio' | 'crystalpay' | 'universal';

const KNOWN_PROVIDERS: readonly PaymentProvider[] = [
  'platega',
  'aaio',
  'crystalpay',
  'universal',
];

export function getPaymentProvider(): PaymentProvider {
  const raw = (process.env.PAYMENT_PROVIDER ?? 'universal').toLowerCase();
  return (KNOWN_PROVIDERS as readonly string[]).includes(raw)
    ? (raw as PaymentProvider)
    : 'universal';
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Не задана переменная окружения ${name}`);
  }
  return value;
}

export interface BuildPaymentUrlParams {
  orderId: string;
  amountRub: number;
  /** Cтавка тарифа для описания платежа. */
  planName: string;
}

/**
 * УНИВЕРСАЛЬНЫЙ АДАПТЕР платёжного шлюза.
 *
 * Формирует платёжную ссылку для Platega / AAIO / CrystalPay из переменных
 * окружения PAYMENT_MERCHANT_ID, PAYMENT_SECRET_KEY, PAYMENT_API_URL.
 *
 * Схема подписи единая: sign = HMAC-SHA256(secret, "{merchant}:{amount}:{currency}:{secret}:{order}")
 * — совместима с параметрами этих шлюзов (для AAIO sign передаётся в параметре
 * `sign`), а сам секрет НИКОГДА не попадает в браузер: ссылка собирается на сервере.
 */
export function buildPaymentUrl(params: BuildPaymentUrlParams): string {
  const merchantId = requireEnv('PAYMENT_MERCHANT_ID');
  const secretKey = requireEnv('PAYMENT_SECRET_KEY');
  const apiUrl = requireEnv('PAYMENT_API_URL');
  const currency = process.env.PAYMENT_CURRENCY ?? 'RUB';
  const returnUrl = requireEnv('PAYMENT_RETURN_URL');

  const amount = params.amountRub.toFixed(2);

  // Подпись рассчитывается ТОЛЬКО на сервере (секрет не уходит на фронтенд).
  const sign = hmacSha256Hex(
    secretKey,
    `${merchantId}:${amount}:${currency}:${secretKey}:${params.orderId}`,
  );

  const url = new URL(apiUrl);
  url.searchParams.set('merchant_id', merchantId);
  url.searchParams.set('order_id', params.orderId);
  url.searchParams.set('amount', amount);
  url.searchParams.set('currency', currency);
  url.searchParams.set('description', `Подписка ${params.planName}`);
  url.searchParams.set('return_url', returnUrl);
  url.searchParams.set('provider', getPaymentProvider());
  url.searchParams.set('sign', sign);

  return url.toString();
}

/**
 * Проверка криптографической подписи вебхука.
 * Сравнение в постоянном времени (защита от timing-атак).
 * Поддерживает префикс "sha256=" (GitHub-стиль), hex и base64.
 */
export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
  const secretKey = process.env.PAYMENT_SECRET_KEY;
  if (!secretKey) return false;
  if (!signatureHeader) return false;

  const received = signatureHeader.replace(/^sha256=/i, '').trim();
  if (!received) return false;

  const expectedHex = hmacSha256Hex(secretKey, rawBody);
  return safeCompareSignature(expectedHex, received);
}

/** Считаем ли платёж успешным по статусу от шлюза. */
export function isSuccessStatus(status: string): boolean {
  const normalized = status.trim().toLowerCase();
  return ['paid', 'success', 'succeeded', 'completed', 'ok', '1', 'true'].includes(
    normalized,
  );
}
