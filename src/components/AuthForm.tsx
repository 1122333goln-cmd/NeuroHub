'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, KeyRound, Loader2, LogIn, UserPlus } from 'lucide-react';
import { useToast } from '@/components/Toaster';
import { sanitizeNextPath } from '@/lib/security';

type Mode = 'signin' | 'signup';

export function AuthForm({
  defaultMode = 'signin',
  nextPath = '/dashboard',
}: {
  defaultMode?: Mode;
  nextPath?: string;
}) {
  const router = useRouter();
  const { error: showError, info: showInfo } = useToast();
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const safeNext = sanitizeNextPath(nextPath);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);

    if (password.length < 6) {
      setError('Пароль должен быть не короче 6 символов.');
      return;
    }

    setLoading(true);
    try {
      // Клиент Supabase подгружается только в момент отправки формы: страница
      // входа остаётся лёгкой, а тяжёлый auth-бандл не грузится до действия.
      const { createSupabaseBrowserClient } = await import('@/lib/supabase/client');
      const supabase = createSupabaseBrowserClient();

      if (mode === 'signup') {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(
              safeNext,
            )}`,
          },
        });

        if (signUpError) throw signUpError;

        // Если подтверждение e-mail отключено — сессия уже создана.
        if (data.session) {
          router.push(safeNext);
          router.refresh();
          return;
        }

        setInfo(
          'Аккаунт создан. Подтвердите e-mail по ссылке из письма — и персональный API-ключ будет готов.',
        );
        showInfo('Проверьте почту', 'Мы отправили ссылку для подтверждения адреса');
        setLoading(false);
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) throw signInError;

      router.push(safeNext);
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Не удалось выполнить вход.';
      const detail = translateAuthError(message);
      setError(mode === 'signup' ? 'Не удалось зарегистрироваться.' : 'Не удалось войти.');
      if (mode === 'signup') {
        showError('Не удалось зарегистрироваться', detail);
      } else {
        showError('Не удалось войти', detail);
      }
      setLoading(false);
    }
  }

  return (
    <div className="glass-strong animate-fade-scale w-full max-w-md p-6 sm:p-8">
      <div className="mb-6 flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-500/15 text-accent-400">
          <KeyRound size={18} />
        </span>
        <div>
          <h1 className="text-lg font-semibold">
            {mode === 'signup' ? 'Создать аккаунт' : 'Вход в кабинет'}
          </h1>
          <p className="text-xs text-zinc-500">
            Личный API-ключ создаётся автоматически
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm text-zinc-400">
            E-mail
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input"
            placeholder="you@example.com"
          />
        </div>

        <div>
          <label htmlFor="password" className="mb-1.5 block text-sm text-zinc-400">
            Пароль
          </label>
          <input
            id="password"
            type="password"
            required
            minLength={6}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input"
            placeholder="Минимум 6 символов"
          />
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-sm text-red-300">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div className="rounded-xl border border-accent-500/30 bg-accent-500/10 px-3.5 py-3 text-sm text-accent-200">
            {info}
          </div>
        )}

        <button type="submit" disabled={loading} className="btn-primary w-full">
          {loading ? (
            <Loader2 size={16} className="animate-spin" />
          ) : mode === 'signup' ? (
            <UserPlus size={16} />
          ) : (
            <LogIn size={16} />
          )}
          {mode === 'signup' ? 'Зарегистрироваться' : 'Войти'}
        </button>
      </form>

      <div className="mt-5 animate-fade-in text-center text-sm text-zinc-500">
        {mode === 'signup' ? (
          <>
            Уже есть аккаунт?{' '}
            <button
              type="button"
              className="text-accent-400 hover:underline"
              onClick={() => {
                setMode('signin');
                setError(null);
                setInfo(null);
              }}
            >
              Войти
            </button>
          </>
        ) : (
          <>
            Нет аккаунта?{' '}
            <button
              type="button"
              className="text-accent-400 hover:underline"
              onClick={() => {
                setMode('signup');
                setError(null);
                setInfo(null);
              }}
            >
              Зарегистрироваться
            </button>
          </>
        )}
      </div>

      <p className="mt-6 text-center text-xs leading-relaxed text-zinc-600">
        Продолжая, вы принимаете{' '}
        <Link href="/terms" className="link-muted underline">
          Пользовательское соглашение
        </Link>{' '}
        и{' '}
        <Link href="/privacy" className="link-muted underline">
          Политику конфиденциальности
        </Link>
        .
      </p>
    </div>
  );
}

function translateAuthError(message: string): string {
  const map: Array<[RegExp, string]> = [
    [/invalid login credentials/i, 'Неверный e-mail или пароль.'],
    [/email not confirmed/i, 'E-mail не подтверждён. Проверьте почту.'],
    [/user already registered/i, 'Пользователь с таким e-mail уже зарегистрирован.'],
    [/password should be at least/i, 'Пароль слишком короткий.'],
    [/unable to validate email/i, 'Некорректный формат e-mail.'],
    [/rate limit|too many requests/i, 'Слишком много попыток. Попробуйте позже.'],
  ];
  for (const [pattern, replacement] of map) {
    if (pattern.test(message)) return replacement;
  }
  return message;
}
