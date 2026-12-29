import type { MetadataRoute } from 'next';
import { SITE } from '@/config/site';

/**
 * /robots.txt
 * Публичные страницы открыты для индексации, служебные разделы (API, админка,
 * кабинет, авторизация) — закрыты: это приватные экраны без полезного контента.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/admin', '/dashboard', '/login', '/auth/'],
    },
    sitemap: `${SITE.url}/sitemap.xml`,
    host: SITE.url,
  };
}
