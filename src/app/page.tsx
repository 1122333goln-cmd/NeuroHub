import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Braces,
  Check,
  Code2,
  Cpu,
  Layers,
  LineChart,
  ShieldCheck,
  Sparkles,
  Timer,
  Wallet,
  Zap,
} from 'lucide-react';
import { PricingGrid } from '@/components/PricingGrid';
import { SITE } from '@/config/site';

export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

/**
 * Структурированные данные (schema.org). Помогают поисковикам понять, что это
 * за продукт, и формируют расширенные сниппеты: Organization + WebSite + ПО.
 */
const JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${SITE.url}/#organization`,
      name: SITE.name,
      url: SITE.url,
      email: SITE.supportEmail,
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE.url}/#website`,
      url: SITE.url,
      name: SITE.name,
      inLanguage: 'ru-RU',
      publisher: { '@id': `${SITE.url}/#organization` },
    },
    {
      '@type': 'SoftwareApplication',
      name: SITE.name,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Web',
      url: SITE.url,
      inLanguage: 'ru-RU',
      description:
        'OpenAI-совместимый API-шлюз к топовым нейросетям: один ключ, один Base URL, оплата СБП и картой, работа без VPN.',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'RUB',
        description: 'Бесплатный тариф без карты',
      },
      publisher: { '@id': `${SITE.url}/#organization` },
    },
  ],
};

const FEATURES = [
  {
    icon: Braces,
    title: 'OpenAI-совместимый API',
    text: 'Один Base URL и один ключ sk-ai-… для любого клиента: OpenAI SDK, LangChain, Cursor, Cline, n8n.',
  },
  {
    icon: Layers,
    title: 'Режим сравнения моделей',
    text: 'Запускайте две нейросети параллельно на одном экране и сравнивайте ответы в реальном времени.',
  },
  {
    icon: Code2,
    title: 'Live Preview (Artifacts)',
    text: 'Сгенерированный HTML/CSS/JS мгновенно запускается в изолированном iframe-песочнице.',
  },
  {
    icon: Zap,
    title: 'Бесшовный Auto-Fallback',
    text: 'Закончился лимит окна? Запрос не падает — автоматически выполняется на бесплатной модели.',
  },
  {
    icon: ShieldCheck,
    title: 'Без VPN',
    text: 'Все запросы идут через наш сервер. Никаких блокировок, прокси и танцев с бубном.',
  },
  {
    icon: Wallet,
    title: 'Оплата СБП и картой',
    text: 'Оплата в рублях, мгновенная активация тарифа и автоматическая история платежей.',
  },
  {
    icon: Timer,
    title: '5-часовые окна',
    text: 'Прозрачный лимит по бюджету с живым таймером сброса. Никаких скрытых списаний.',
  },
  {
    icon: LineChart,
    title: 'Мониторинг расхода',
    text: 'В кабинете видно остаток бюджета, число запросов и точное время сброса лимита.',
  },
];

const STEPS = [
  {
    title: 'Зарегистрируйтесь',
    text: 'Создайте аккаунт по e-mail — персональный API-ключ сгенерируется автоматически.',
  },
  {
    title: 'Выберите тариф',
    text: 'Начните с Free или подключите Lite/Pro/Ultra. Оплата СБП и картой, без VPN.',
  },
  {
    title: 'Подключите Base URL',
    text: 'Вставьте Base URL и ключ в любимый клиент — и работайте с топовыми моделями.',
  },
];

export default function HomePage() {
  return (
    <div>
      <script
        type="application/ld+json"
        // Структурированные данные: статический JSON, пользовательских данных тут нет.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
      />
      {/* HERO ------------------------------------------------------------- */}
      <section className="relative isolate overflow-hidden">
        {/*
          Атмосферные пятна собраны в ОДИН статичный слой-градиент. Раньше это
          были три сильно размытых «орба» с бесконечной анимацией — самое дорогое
          для GPU сочетание: фильтр размытия плюс постоянная перерисовка. Теперь
          тот же мягкий цветной свет рисуется один раз как фоновая картинка:
          ни фильтров, ни анимации, ни нагрузки на каждый кадр.
        */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            backgroundImage: [
              'radial-gradient(42rem 32rem at 6% -4%, rgba(16,185,129,0.20), transparent 60%)',
              'radial-gradient(38rem 30rem at 98% 4%, rgba(56,189,248,0.15), transparent 62%)',
              'radial-gradient(34rem 28rem at 52% 42%, rgba(139,92,246,0.10), transparent 64%)',
              'radial-gradient(60% 100% at 50% 0%, rgba(16,185,129,0.12), transparent 70%)',
            ].join(', '),
          }}
        />

        <div className="container-page relative py-14 sm:py-24">
          <div className="mx-auto max-w-3xl text-center">
            <span className="badge glass animate-fade-in mx-auto">
              <Sparkles size={13} className="text-accent-400" />
              Claude Opus 5.6 · GPT-6.3 Astra · Gemini 4 · DeepSeek V4.1 · Qwen4
            </span>

            <h1 className="mt-5 text-[2.125rem] font-semibold leading-[1.12] tracking-tight sm:mt-6 sm:text-5xl lg:text-6xl">
              Все топовые нейросети
              <span className="text-gradient block">
                в одной подписке и по единому API
              </span>
            </h1>

            <p
              className="animate-fade-up mx-auto mt-5 max-w-2xl text-pretty text-[15px] leading-relaxed text-zinc-400 sm:mt-6 sm:text-lg"
              style={{ animationDelay: '120ms' }}
            >
              Один ключ, один Base URL, оплата СБП и картой. Работает без VPN —
              все запросы идут через наш сервер. Режим сравнения моделей,
              Live Preview кода и бесшовный Auto-Fallback уже внутри.
            </p>

            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:mt-9 sm:flex-row sm:items-center">
              <Link
                href="/login?mode=signup"
                className="btn-primary animate-fade-up px-6 py-3 text-base"
                style={{ animationDelay: '200ms' }}
              >
                <Zap size={18} />
                Начать бесплатно
              </Link>
              <Link
                href="#pricing"
                className="btn-ghost animate-fade-up px-6 py-3 text-base"
                style={{ animationDelay: '260ms' }}
              >
                Смотреть тарифы
              </Link>
            </div>

            <p className="mt-4 text-xs text-zinc-600">
              Регистрация за 30 секунд · карта не нужна на тарифе Free
            </p>
          </div>

          {/* Мини-демо кода запроса */}
          <div className="mx-auto mt-10 max-w-3xl sm:mt-14">
            <div className="glass-strong animate-fade-up overflow-hidden">
              <div className="flex items-center gap-2 border-b border-ink-600/70 px-4 py-3">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-yellow-500/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-accent-500/70" />
                <span className="ml-3 text-xs text-zinc-500">request.sh</span>
              </div>
              <pre className="scroll-area overflow-x-auto p-4 text-left font-mono text-[11.5px] leading-relaxed text-zinc-300 sm:p-5 sm:text-[13px]">
{`curl ${SITE.url}/api/v1/chat/completions \\
  -H "Authorization: Bearer sk-ai-ВАШ_КЛЮЧ" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "openai/gpt-6.2-sol",
    "messages": [
      { "role": "user", "content": "Привет!" }
    ],
    "max_tokens": 4096,
    "stream": true
  }'`}
              </pre>
            </div>
          </div>
        </div>
      </section>

      {/* FEATURES --------------------------------------------------------- */}
      <section id="features" className="border-t border-ink-700/70 py-14 sm:py-20">
        <div className="container-page">
          <div className="mx-auto max-w-2xl text-center" data-reveal>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl lg:text-4xl">
              Всё для работы с нейросетями — в одном месте
            </h2>
            <p className="mt-3 text-pretty text-[15px] text-zinc-400 sm:mt-4">
              От чатов с топовыми моделями до продакшн-интеграции по
              OpenAI-совместимому протоколу.
            </p>
          </div>

          <div className="mt-10 grid gap-4 sm:mt-12 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
            {FEATURES.map((feature, index) => (
              <div
                key={feature.title}
                data-reveal="scale"
                className="card card-hover group p-5 sm:p-6"
                style={{ '--reveal-delay': `${index * 70}ms` } as React.CSSProperties}
              >
                <span className="icon-bubble">
                  <feature.icon size={20} />
                </span>
                <h3 className="mt-4 text-base font-semibold">{feature.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">{feature.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PRICING ---------------------------------------------------------- */}
      <section id="pricing" className="border-t border-ink-700/70 py-14 sm:py-20">
        <div className="container-page">
          <div className="mx-auto max-w-2xl text-center" data-reveal>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl lg:text-4xl">
              Прозрачные тарифы
            </h2>
            <p className="mt-3 text-pretty text-[15px] text-zinc-400 sm:mt-4">
              Оплата за 30 дней в рублях. Бюджет обновляется каждые 5 часов —
              без скрытых списаний и переплат.
            </p>
          </div>

          <div className="mt-10 sm:mt-12">
            <PricingGrid isAuthenticated={false} currentPlan={null} />
          </div>
        </div>
      </section>

      {/* HOW IT WORKS ----------------------------------------------------- */}
      <section className="border-t border-ink-700/70 py-14 sm:py-20">
        <div className="container-page">
          <div className="mx-auto max-w-2xl text-center" data-reveal>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl lg:text-4xl">
              Три шага до первой генерации
            </h2>
          </div>

          <div className="mt-10 grid gap-4 sm:mt-12 sm:gap-5 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <div
                key={step.title}
                data-reveal
                className="card card-hover relative p-5 sm:p-6"
                style={{ '--reveal-delay': `${index * 80}ms` } as React.CSSProperties}
              >
                <span className="icon-bubble text-sm font-semibold">
                  {index + 1}
                </span>
                <h3 className="mt-4 text-base font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">{step.text}</p>
              </div>
            ))}
          </div>

          <div
            data-reveal="scale"
            className="glass-strong mt-8 flex flex-col items-center gap-3 p-6 text-center sm:mt-10 sm:p-8"
          >
            <Cpu className="animate-float text-accent-400" size={26} />
            <h3 className="text-lg font-semibold">Готовы попробовать?</h3>
            <p className="max-w-xl text-sm text-zinc-400">
              Бесплатный тариф не требует карты. Персональный API-ключ создаётся
              автоматически при регистрации.
            </p>
            <ul className="mt-2 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-zinc-300">
              {['Без VPN', 'Оплата СБП и картой', 'Отмена в один клик'].map((item) => (
                <li key={item} className="inline-flex items-center gap-2">
                  <Check size={15} className="text-accent-400" />
                  {item}
                </li>
              ))}
            </ul>
            <Link href="/login?mode=signup" className="btn-primary mt-3 px-6 py-3">
              Создать аккаунт
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
