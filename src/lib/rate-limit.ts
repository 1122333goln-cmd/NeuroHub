/**
 * Rate limiting с двумя бэкендами:
 *
 *  1. РАСПРЕДЕЛЁННЫЙ (прод) — Upstash Redis через HTTP REST. Активируется
 *     автоматически при наличии переменных окружения
 *     `UPSTASH_REDIS_REST_URL` и `UPSTASH_REDIS_REST_TOKEN`. Работает в
 *     serverless/edge: все инстансы видят общий счётчик, поэтому лимит нельзя
 *     обойти запуском параллельных функций. Счётчик обновляется атомарно
 *     Lua-скриптом (INCR + EXPIRE) — гонок нет.
 *
 *  2. ЛОКАЛЬНЫЙ (dev / бэкенд не настроен) — скользящее окно в памяти процесса.
 *     Интерфейс checkRateLimit() остаётся единственной точкой входа.
 *
 * Если заданы креды Upstash, но запрос к нему падает — осознанно откатываемся
 * на локальный лимитер (fail-open), чтобы временный сбой Redis не ронял API.
 */

interface Bucket {
  timestamps: number[];
}

const DEFAULT_WINDOW_SECONDS = 60;
const WINDOW_MS = DEFAULT_WINDOW_SECONDS * 1_000;
const MAX_KEYS = 50_000;

const buckets = new Map<string, Bucket>();

function sweep(now: number): void {
  if (buckets.size < MAX_KEYS) return;
  for (const [key, bucket] of buckets) {
    bucket.timestamps = bucket.timestamps.filter((t) => now - t < WINDOW_MS);
    if (bucket.timestamps.length === 0) buckets.delete(key);
  }
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Секунд до освобождения слота. */
  retryAfterSeconds: number;
}

/**
 * Атомарный фиксированный счётчик: INCR, при первом запросе — EXPIRE окна.
 * Возвращает { allowedFlag, current, ttl }.
 */
const LUA_FIXED_WINDOW = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
end
local ttl = redis.call('TTL', KEYS[1])
if current > tonumber(ARGV[1]) then
  return {0, current, ttl}
end
return {1, current, ttl}
`;

function memoryCheck(
  key: string,
  limit: number,
  windowSeconds: number,
): RateLimitResult {
  const now = Date.now();
  const windowMs = windowSeconds * 1_000;
  sweep(now);

  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    buckets.set(key, bucket);
  }

  bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0];
    const retryAfterMs = windowMs - (now - oldest);
    return {
      allowed: false,
      limit,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
    };
  }

  bucket.timestamps.push(now);

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

async function redisCheck(
  url: string,
  token: string,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult | null> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    // Upstash REST: тело — массив команды Redis. EVAL <script> 1 <key> <limit> <window>
    body: JSON.stringify([
      'EVAL',
      LUA_FIXED_WINDOW,
      '1',
      `rl:${key}`,
      String(limit),
      String(windowSeconds),
    ]),
    cache: 'no-store',
  });

  if (!response.ok) return null;

  const data = (await response.json()) as { result?: unknown };
  const result = data.result;
  if (!Array.isArray(result) || result.length < 3) return null;

  const allowed = Number(result[0]) === 1;
  const current = Number(result[1]);
  const ttl = Number(result[2]);

  return {
    allowed,
    limit,
    remaining: allowed ? Math.max(0, limit - current) : 0,
    retryAfterSeconds: allowed ? 0 : Math.max(1, ttl),
  };
}

/**
 * Регистрирует попытку запроса.
 * @param key            идентификатор (например `user:<id>`)
 * @param limit          максимум запросов в окне
 * @param windowSeconds  длина окна в секундах (по умолчанию 60)
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number = DEFAULT_WINDOW_SECONDS,
): Promise<RateLimitResult> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) {
    try {
      const result = await redisCheck(url, token, key, limit, windowSeconds);
      if (result) return result;
      console.error('[rate-limit] Upstash вернул некорректный ответ, откат на in-memory');
    } catch (error) {
      console.error('[rate-limit] Сбой Upstash, откат на in-memory:', error);
    }
  }

  return memoryCheck(key, limit, windowSeconds);
}
