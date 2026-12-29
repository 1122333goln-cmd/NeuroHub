/**
 * Небольшие серверные защитные утилиты (CSRF, определение IP).
 */

/**
 * CSRF-защита для роутов, которые меняют состояние по cookie-сессии.
 *
 * Браузер всегда отправляет заголовок Origin на не-GET запросы. Если Origin
 * присутствует и его хост не совпадает с хостом запроса — это межсайтовый
 * запрос (CSRF). Не-браузерные клиенты Origin не шлют и cookie-сессию не
 * используют, поэтому их отсутствие безопасно пропускаем.
 */
export function isTrustedMutation(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin || origin === 'null') {
    // Нет Origin (curl/серверные вызовы) — cookie не прикладывается, риска нет.
    // Значение "null" (sandbox/idn) считаем недоверенным — см. ниже.
    return origin === null;
  }

  const host = request.headers.get('host');
  if (!host) return false;

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Приводит произвольную строку `next` к БЕЗОПАСНОМУ внутреннему пути.
 *
 * Защита от open-redirect: наивная проверка `startsWith('/') && !startsWith('//')`
 * обходится значениями вида `/\evil.com` или `\evil.com` — браузер трактует
 * обратный слэш как прямой и уводит на чужой домен. Здесь мы жёстко требуем,
 * чтобы значение было внутренним путём (после нормализации WHATWG-парсером его
 * origin совпадает с нашим), иначе возвращаем fallback.
 */
export function sanitizeNextPath(
  value: string | null | undefined,
  fallback = '/dashboard',
): string {
  if (!value) return fallback;
  const raw = value.trim();
  if (raw.length === 0 || raw.length > 512) return fallback;
  // Только абсолютный внутренний путь, без протокол-относительных форм (//),
  // обратных слэшей и управляющих символов.
  if (!raw.startsWith('/')) return fallback;
  if (raw.startsWith('//') || raw.startsWith('/\\')) return fallback;
  if (raw.includes('\\')) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback;

  // Финальная нормализация: парсим как путь на «якорном» origin. Любой ввод,
  // который уводит на другой origin (включая `/\evil.com`), отсекается.
  try {
    const url = new URL(raw, 'https://internal.invalid');
    if (url.origin !== 'https://internal.invalid') return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_PATTERN = /^[0-9a-fA-F:]{2,45}$/;

function isIpCandidate(value: string): boolean {
  const v4 = IPV4_PATTERN.exec(value);
  if (v4) {
    return v4.slice(1).every((octet) => Number(octet) <= 255);
  }
  return value.includes(':') && IPV6_PATTERN.test(value);
}

/**
 * IP клиента для предавторизационного rate-limit.
 *
 * ВАЖНО: значения `x-forwarded-for` и подобных заголовков клиент может подделать,
 * поэтому берём ПЕРВЫЙ валидный IP из списка и предпочитаем заголовки,
 * которые проставляет доверенный edge-прокси (`cf-connecting-ip`, `x-real-ip`).
 * Невалидные значения отбрасываются, чтобы атакующий не мог задать
 * произвольный ключ лимита. Для полной защиты за прокси настройте на нём
 * перезапись `x-forwarded-for` входящим адресом клиента.
 */
export function getClientIp(request: Request): string {
  const candidates = [
    request.headers.get('cf-connecting-ip'),
    request.headers.get('x-real-ip'),
    request.headers.get('x-forwarded-for'),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    for (const part of candidate.split(',')) {
      const ip = part.trim();
      if (isIpCandidate(ip)) return ip;
    }
  }

  return 'unknown';
}
