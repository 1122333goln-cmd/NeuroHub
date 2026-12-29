/** Общие публичные настройки сайта (без секретов). */
export const SITE = {
  name: process.env.NEXT_PUBLIC_SITE_NAME ?? 'NEUROHUB',
  url: process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000',
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? 'support@neurohub.ai',
  supportTelegram: process.env.NEXT_PUBLIC_SUPPORT_TELEGRAM ?? 'https://t.me/neurohub_support',
  legalEntity: 'ИП Иванов И. И.',
  inn: '000000000000',
  ogrn: '000000000000000',
} as const;

/** Публичный Base URL для сторонних OpenAI-совместимых программ. */
export const PUBLIC_API_BASE_URL = `${SITE.url}/api/v1`;
