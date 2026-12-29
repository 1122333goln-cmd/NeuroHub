// Content-Security-Policy применяется ТОЛЬКО в production: в dev её отсутствие
// избегает конфликтов с HMR-WebSocket и eval, которые использует Next.js.
const isProd = process.env.NODE_ENV === 'production';

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  // 'unsafe-inline' требуется встроенным bootstrap-скриптам Next.js и
  // sandbox-превью (srcdoc с генерированным inline-HTML/CSS/JS).
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:",
  "frame-src 'self' blob: data: about:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  productionBrowserSourceMaps: false,
  // Вырезаем console.* из клиентского бандла в проде (кроме console.error):
  // меньше кода, быстрее парсинг и гидратация.
  compiler: {
    removeConsole:
      process.env.NODE_ENV === 'production' ? { exclude: ['error'] } : false,
  },
  experimental: {
    // Импортируем только реально используемые иконки/модули — меньше JS-бандл,
    // быстрее загрузка и гидратация.
    optimizePackageImports: ['lucide-react', '@supabase/supabase-js', '@supabase/ssr'],
    // Оптимизация рендеринга Server Components (меньше лишних перерисовок).
    optimizeServerReact: true,
  },
  eslint: {
    ignoreDuringBuilds: false,
  },
  async headers() {
    const securityHeaders = [
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-DNS-Prefetch-Control', value: 'off' },
      // Изоляция browsing-context: посторонние окна не получают ссылку на наше
      // (защита от cross-window XSS/таб-наббинга). OAuth-поповеров у нас нет.
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
      { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=(), payment=()',
      },
      {
        key: 'Strict-Transport-Security',
        value: 'max-age=63072000; includeSubDomains; preload',
      },
    ];

    if (isProd) {
      securityHeaders.push({ key: 'Content-Security-Policy', value: contentSecurityPolicy });
    }

    return [
      {
        // Заголовки безопасности для всего приложения.
        source: '/(.*)',
        headers: securityHeaders,
      },
      {
        // API-шлюз не должен кэшироваться ни браузером, ни прокси.
        source: '/api/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate' },
        ],
      },
      {
        // Статичные иконки/манифест: имя не хешируется, поэтому кэшируем на неделю
        // со stale-while-revalidate — повторные визиты грузятся быстрее.
        source: '/:path(icon.svg|favicon.ico|apple-icon.png)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=604800, stale-while-revalidate=86400',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
