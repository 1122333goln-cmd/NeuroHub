import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { ToastProvider } from '@/components/Toaster';
import { ScrollReveal } from '@/components/ScrollReveal';
import { SITE } from '@/config/site';

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  applicationName: SITE.name,
  title: {
    default: `${SITE.name} — все нейросети в одной подписке и по единому API`,
    template: `%s · ${SITE.name}`,
  },
  description:
    'OpenAI-совместимый API-шлюз к топовым нейросетям — GPT-6.2, Claude Sonnet 5.6, Gemini 4, DeepSeek V4.1, Qwen4. Один ключ, один Base URL, оплата СБП и картой, работа без VPN.',
  keywords: [
    'AI агрегатор',
    'агрегатор нейросетей',
    'OpenAI-совместимый API',
    'OpenAI API',
    'API нейросетей',
    'единый API ключ',
    'GPT-6.2',
    'Claude Sonnet',
    'Claude Opus',
    'Gemini 4',
    'DeepSeek V4.1',
    'Qwen4',
    'GLM 5.3',
    'нейросети онлайн',
    'нейросети без VPN',
    'оплата СБП',
  ],
  authors: [{ name: SITE.name, url: SITE.url }],
  creator: SITE.name,
  publisher: SITE.name,
  category: 'technology',
  formatDetection: { telephone: false, email: false, address: false },
  alternates: { canonical: '/' },
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    shortcut: ['/icon.svg'],
    apple: [{ url: '/icon.svg', type: 'image/svg+xml' }],
  },
  openGraph: {
    type: 'website',
    locale: 'ru_RU',
    url: SITE.url,
    siteName: SITE.name,
    title: `${SITE.name} — все нейросети в одной подписке`,
    description:
      'Единый API-ключ и Base URL к топовым нейросетям. Оплата СБП/картой, работа без VPN.',
  },
  twitter: {
    // Большая карточка: показывается сгенерированный og-превью (см. opengraph-image.tsx).
    card: 'summary_large_image',
    title: `${SITE.name} — все нейросети в одной подписке`,
    description:
      'Единый API-ключ и Base URL к топовым нейросетям. Оплата СБП/картой, работа без VPN.',
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: '#08080a',
  width: 'device-width',
  initialScale: 1,
  // Контент под «челкой» и закруглениями экрана
  viewportFit: 'cover',
  // Мобильная клавиатура не перекрывает поле ввода в чате
  interactiveWidget: 'resizes-content',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Хост Supabase: заранее прогреваем DNS/TLS, чтобы вход, выход и запросы
  // кабинета не ждали установки нового соединения (ускоряет авторизованные сценарии).
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  return (
    <html lang="ru" className="dark">
      <head>
        {supabaseUrl && (
          <>
            <link rel="preconnect" href={supabaseUrl} crossOrigin="anonymous" />
            <link rel="dns-prefetch" href={supabaseUrl} />
          </>
        )}
      </head>
      <body className="flex min-h-[100dvh] flex-col font-sans">
        <ToastProvider>
          <Navbar />
          <main className="flex min-w-0 flex-1 flex-col">{children}</main>
          <Footer />
          <ScrollReveal />
        </ToastProvider>
      </body>
    </html>
  );
}
