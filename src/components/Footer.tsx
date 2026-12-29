import Link from 'next/link';
import { Cpu, Mail, Send } from 'lucide-react';
import { SITE } from '@/config/site';

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto border-t border-ink-700/70 bg-ink-950/80">
      <div className="container-page grid gap-8 py-10 sm:grid-cols-2 md:grid-cols-4 md:gap-10 md:py-14">
        <div className="sm:col-span-2 md:col-span-1" data-reveal="fade">
          <div className="flex items-center gap-2.5 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-500/15 text-accent-400">
              <Cpu size={18} />
            </span>
            <span>{SITE.name}</span>
          </div>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-zinc-500">
            Единая подписка и OpenAI-совместимый API к топовым нейросетям. Без VPN,
            с оплатой СБП и картой.
          </p>
        </div>

        <div data-reveal="fade" style={{ '--reveal-delay': '80ms' } as React.CSSProperties}>
          <h3 className="text-sm font-semibold text-zinc-200">Продукт</h3>
          <ul className="mt-3 space-y-1 text-sm">
            <li><Link href="/#pricing" className="link-muted inline-flex min-h-[36px] items-center">Тарифы</Link></li>
            <li><Link href="/#features" className="link-muted inline-flex min-h-[36px] items-center">Возможности</Link></li>
            <li><Link href="/chat" className="link-muted inline-flex min-h-[36px] items-center">Рабочая студия</Link></li>
            <li><Link href="/dashboard" className="link-muted inline-flex min-h-[36px] items-center">Личный кабинет</Link></li>
          </ul>
        </div>

        <div data-reveal="fade" style={{ '--reveal-delay': '160ms' } as React.CSSProperties}>
          <h3 className="text-sm font-semibold text-zinc-200">Юридическая информация</h3>
          <ul className="mt-3 space-y-1 text-sm">
            <li><Link href="/terms" className="link-muted inline-flex min-h-[36px] items-center">Пользовательское соглашение</Link></li>
            <li><Link href="/privacy" className="link-muted inline-flex min-h-[36px] items-center">Политика конфиденциальности</Link></li>
            <li><Link href="/terms#refund" className="link-muted inline-flex min-h-[36px] items-center">Возврат средств</Link></li>
            <li><Link href="/terms#offer" className="link-muted inline-flex min-h-[36px] items-center">Публичная оферта</Link></li>
          </ul>
        </div>

        <div data-reveal="fade" style={{ '--reveal-delay': '240ms' } as React.CSSProperties}>
          <h3 className="text-sm font-semibold text-zinc-200">Поддержка</h3>
          <ul className="mt-3 space-y-1 text-sm">
            <li>
              <a
                href={`mailto:${SITE.supportEmail}`}
                className="link-muted inline-flex min-h-[36px] items-center gap-2 break-all"
              >
                <Mail size={15} />
                {SITE.supportEmail}
              </a>
            </li>
            <li>
              <a
                href={SITE.supportTelegram}
                target="_blank"
                rel="noopener noreferrer"
                className="link-muted inline-flex min-h-[36px] items-center gap-2"
              >
                <Send size={15} />
                Telegram-поддержка
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-ink-700/70">
        <div className="container-page flex flex-col gap-2 py-6 text-xs text-zinc-500 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {year} {SITE.name}. {SITE.legalEntity}, ИНН {SITE.inn}, ОГРНИП {SITE.ogrn}.
          </p>
          <p>Все права защищены. Сервис не является платёжной организацией.</p>
        </div>
      </div>
    </footer>
  );
}
