'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Cpu, LayoutDashboard, LogOut, MessageSquare, Menu, ShieldCheck, X } from 'lucide-react';
import { SITE } from '@/config/site';

/**
 * Есть ли у посетителя сессионная cookie Supabase.
 * `@supabase/ssr` в браузере хранит сессию именно в cookie (`sb-<ref>-auth-token`
 * с возможной разбивкой на чанки `.0`, `.1`), поэтому проверка `document.cookie`
 * надёжно отличает авторизованного гостя от анонимного.
 */
function hasSupabaseSessionCookie(): boolean {
  return /(?:^|;\s*)sb-[^=;]*-auth-token/.test(document.cookie);
}

export function Navbar() {
  const router = useRouter();
  const pathname = usePathname();
  const [email, setEmail] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let active = true;

    // Анонимный посетитель: сессионной cookie нет — не загружаем вообще
    // тяжёлый клиент Supabase (экономит десятки КБ JS на каждую страницу).
    if (!hasSupabaseSessionCookie()) {
      setReady(true);
      return;
    }

    (async () => {
      try {
        // Клиент Supabase подгружается отдельным чанком только при наличии сессии.
        const { createSupabaseBrowserClient } = await import('@/lib/supabase/client');
        const { data } = await createSupabaseBrowserClient().auth.getSession();
        if (!active) return;
        setEmail(data.session?.user?.email ?? null);
      } catch {
        // нет сессии / ошибка — остаёмся в гостевом виде
      } finally {
        if (active) setReady(true);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  // Мобильное меню: закрытие по Esc.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // Плотность «стекла» зависит от прокрутки: у самого верха шапка почти прозрачная.
  // Слушатель пассивный — не влияет на плавность скролла.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Перешли на другую страницу — меню не должно оставаться открытым.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Ссылка «Админка» — только если email входит в allowlist (проверка на сервере).
  useEffect(() => {
    if (!email) {
      setIsAdmin(false);
      return;
    }
    let active = true;
    fetch('/api/admin/me', { credentials: 'include' })
      .then((res) => res.json())
      .then((data: { isAdmin?: boolean }) => {
        if (active) setIsAdmin(Boolean(data.isAdmin));
      })
      .catch(() => {
        if (active) setIsAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [email]);

  async function handleLogout() {
    try {
      const { createSupabaseBrowserClient } = await import('@/lib/supabase/client');
      await createSupabaseBrowserClient().auth.signOut();
    } catch {
      // ignore
    }
    setEmail(null);
    router.push('/');
    router.refresh();
  }

  const links = [
    { href: '/#pricing', label: 'Тарифы' },
    { href: '/#features', label: 'Возможности' },
    { href: '/chat', label: 'Студия' },
  ];

  return (
    <header
      className={[
        'sticky top-0 z-40 border-b transition-[background-color,border-color,box-shadow] duration-300 ease-smooth',
        // Без backdrop-filter: липкая шапка во всю ширину — самый нагруженный при
        // скролле элемент (размытие пересчитывалось каждый кадр). Плотный фон
        // читается так же, а скролл перестаёт «залипать».
        scrolled
          ? 'border-white/[0.08] bg-ink-950/85 shadow-[0_18px_40px_-32px_rgba(0,0,0,0.95)]'
          : 'border-transparent bg-ink-950/50',
      ].join(' ')}
    >
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <Link
          href="/"
          className="group flex min-w-0 items-center gap-2.5 font-semibold tracking-tight"
          onClick={() => setOpen(false)}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.06] text-accent-300 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.1)] transition-transform duration-300 ease-smooth group-hover:scale-105">
            <Cpu size={18} />
          </span>
          <span className="truncate text-[15px]">{SITE.name}</span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          {links.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={[
                  'group relative rounded-lg px-3 py-2 text-sm transition-colors duration-200',
                  active ? 'text-zinc-100' : 'text-zinc-400 hover:text-zinc-100',
                ].join(' ')}
              >
                {link.label}
                {/* «Блик»-подчёркивание, растёт при наведении и остаётся на активной странице */}
                <span
                  aria-hidden
                  className={[
                    'absolute inset-x-3 -bottom-0.5 h-px origin-left bg-gradient-to-r from-accent-400 to-transparent transition-transform duration-300 ease-smooth',
                    active ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-100',
                  ].join(' ')}
                />
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          {ready && email ? (
            <>
              {isAdmin && (
                <Link href="/admin" className="btn-ghost">
                  <ShieldCheck size={16} />
                  Админка
                </Link>
              )}
              <Link href="/dashboard" className="btn-ghost">
                <LayoutDashboard size={16} />
                Кабинет
              </Link>
              <button type="button" onClick={handleLogout} className="btn-subtle">
                <LogOut size={16} />
                Выйти
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="btn-subtle">
                Войти
              </Link>
              <Link href="/login?mode=signup" className="btn-primary">
                <MessageSquare size={16} />
                Начать бесплатно
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="btn-subtle -mr-2 shrink-0 px-2.5 md:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? 'Закрыть меню' : 'Открыть меню'}
          aria-expanded={open}
          aria-controls="mobile-menu"
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {open && (
        <div
          id="mobile-menu"
          className="animate-fade-in border-t border-white/[0.08] bg-ink-950/95 md:hidden"
        >
          <div className="container-page flex flex-col gap-1 py-3">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-[15px] text-zinc-300 transition-colors duration-200 hover:bg-white/[0.06]"
              >
                {link.label}
              </Link>
            ))}

            <div className="divider-glass my-2" />

            {ready && email ? (
              <>
                <p className="truncate px-3 pb-1 text-xs text-zinc-500">{email}</p>
                {isAdmin && (
                  <Link href="/admin" onClick={() => setOpen(false)} className="btn-ghost w-full">
                    <ShieldCheck size={16} />
                    Админка
                  </Link>
                )}
                <Link
                  href="/dashboard"
                  onClick={() => setOpen(false)}
                  className="btn-ghost w-full"
                >
                  <LayoutDashboard size={16} />
                  Кабинет
                </Link>
                <button type="button" onClick={handleLogout} className="btn-subtle w-full">
                  <LogOut size={16} />
                  Выйти
                </button>
              </>
            ) : (
              <>
                <Link href="/login" onClick={() => setOpen(false)} className="btn-ghost w-full">
                  Войти
                </Link>
                <Link
                  href="/login?mode=signup"
                  onClick={() => setOpen(false)}
                  className="btn-primary w-full"
                >
                  <MessageSquare size={16} />
                  Начать бесплатно
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
