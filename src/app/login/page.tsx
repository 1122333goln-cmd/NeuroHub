import type { Metadata } from 'next';
import { AuthForm } from '@/components/AuthForm';
import { sanitizeNextPath } from '@/lib/security';

export const metadata: Metadata = {
  title: 'Вход и регистрация',
  description:
    'Войдите в личный кабинет AI-агрегатора или создайте аккаунт — персональный API-ключ сгенерируется автоматически.',
  alternates: { canonical: '/login' },
  // Страница авторизации не несёт поисковой ценности — из индекса исключаем.
  robots: { index: false, follow: true },
};

export default function LoginPage({
  searchParams,
}: {
  searchParams: { mode?: string; next?: string; error?: string };
}) {
  const defaultMode = searchParams.mode === 'signup' ? 'signup' : 'signin';
  // Санируем сразу на сервере: сырое значение `next` не попадает даже в HTML.
  const nextPath = sanitizeNextPath(searchParams.next);

  return (
    <div className="container-page flex flex-1 items-center justify-center py-10 sm:py-16">
      <div className="w-full max-w-md">
        {searchParams.error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            Не удалось подтвердить e-mail. Попробуйте войти или зарегистрироваться снова.
          </div>
        )}
        <AuthForm defaultMode={defaultMode} nextPath={nextPath} />
      </div>
    </div>
  );
}
