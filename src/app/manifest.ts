import type { MetadataRoute } from 'next';
import { SITE } from '@/config/site';

/** Web App Manifest: корректная иконка, тема и стабильный вид при установке. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE.name} — все нейросети в одной подписке`,
    short_name: SITE.name,
    description:
      'OpenAI-совместимый API-шлюз к топовым нейросетям. Один ключ, один Base URL, оплата без VPN.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#08080a',
    theme_color: '#08080a',
    lang: 'ru',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}
