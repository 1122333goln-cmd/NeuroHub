'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';

type Phase = 'checking' | 'linking' | 'done' | 'error';

/**
 * Связывание CLI-агента с аккаунтом.
 *
 * Страница открывается агентом (`neurohub login`) в браузере. Если cookie-сессия
 * уже есть — персональный API-ключ забирается с /api/user/api-key и передаётся
 * на локальный порт агента (127.0.0.1). Если сессии нет — отправляем на вход,
 * вернувшись с которого пользователь снова попадёт сюда.
 */
export function CliAuthView({ port, state }: { port: number; state: string }) {
  const router = useRouter();
  const nextPath = `/cli-auth?port=${port}&state=${state}`;
  const [phase, setPhase] = useState<Phase>('checking');
  const [detail, setDetail] = useState('');
  // Защита от повторного запуска (React StrictMode в dev вызывает эффект дважды).
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    void (async () => {
      try {
        const { createSupabaseBrowserClient } = await import('@/lib/supabase/client');
        const supabase = createSupabaseBrowserClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          router.replace(`/login?next=${encodeURIComponent(nextPath)}`);
          return;
        }

        setPhase('linking');

        const res = await fetch('/api/user/api-key', { credentials: 'include' });
        const payload = (await res.json()) as {
          apiKey?: string | null;
          error?: { message?: string };
        };
        const apiKey = payload.apiKey ?? '';
        if (!res.ok || !apiKey) {
          throw new Error(payload.error?.message ?? 'В аккаунте не найден API-ключ.');
        }

        const callback = new URL(`http://127.0.0.1:${port}/callback`);
        callback.searchParams.set('state', state);
        callback.searchParams.set('key', apiKey);
        if (user.email) callback.searchParams.set('email', user.email);

        setPhase('done');
        // Переход на локальный порт агента: ключ уходит только на loopback.
        window.location.replace(callback.toString());
      } catch (error) {
        setPhase('error');
        setDetail(
          error instanceof Error ? error.message : 'Не удалось связать агент с аккаунтом.',
        );
      }
    })();
  }, [nextPath, port, router, state]);

  const icon =
    phase === 'error' ? (
      <AlertCircle size={18} />
    ) : phase === 'done' ? (
      <CheckCircle2 size={18} />
    ) : phase === 'linking' ? (
      <Loader2 size={18} className="animate-spin" />
    ) : (
      <ShieldCheck size={18} />
    );

  const tone =
    phase === 'error' ? 'bg-red-500/15 text-red-400' : 'bg-accent-500/15 text-accent-400';

  const title = {
    checking: 'Проверяю сессию…',
    linking: 'Передаю ключ агенту…',
    done: 'Агент подключён',
    error: 'Не удалось подключить',
  }[phase];

  const text = {
    checking: 'Убеждаюсь, что вы вошли в аккаунт.',
    linking: 'Забираю персональный API-ключ и отправляю его агенту.',
    done: 'Вернитесь в терминал — авторизация завершена.',
    error: detail || 'Не удалось связать агент с аккаунтом.',
  }[phase];

  return (
    <div className="glass-strong w-full max-w-md p-6 sm:p-8">
      <div className="flex items-center gap-2.5">
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tone}`}>
          {icon}
        </span>
        <div>
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-xs text-zinc-500">NEUROHUB Code · подключение CLI</p>
        </div>
      </div>

      <p className="mt-4 text-sm text-zinc-400">{text}</p>

      {phase === 'error' && (
        <p className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          Запустите <span className="text-red-200">neurohub login</span> заново или укажите ключ
          вручную через <span className="text-red-200">--key</span>.
        </p>
      )}

      <p className="mt-4 text-xs text-zinc-600">
        Ключ передаётся напрямую на локальный порт вашего компьютера и сохраняется только у вас.
      </p>
    </div>
  );
}
