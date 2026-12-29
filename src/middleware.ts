import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

interface CookieToSet {
  name: string;
  value: string;
  options: CookieOptions;
}

/**
 * Middleware: обновляет cookie-сессию Supabase.
 * Гостевой режим: разделы /chat и /dashboard доступны без входа для просмотра
 * интерфейса. Реальная защита — на API-роутах (401) и в RLS-политиках БД,
 * поэтому гостю недоступны ни данные, ни запросы к ИИ.
 */
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request: { headers: request.headers } });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Без конфигурации Supabase не ломаем приложение — просто пропускаем.
  if (!url || !anonKey) return response;

  // Быстрый путь: у анонимного посетителя нет сессионной cookie Supabase —
  // обновлять нечего, поэтому не ходим в сеть и не создаём клиент.
  // Это убирает лишний round-trip на всех публичных страницах (главная,
  // тарифы, оферта), где сидит основная доля трафика.
  const hasAuthCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith('sb-') && cookie.name.includes('auth-token'));
  if (!hasAuthCookie) return response;

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // Обновляем сессию (важно вызывать getUser, чтобы cookie не протухли).
  await supabase.auth.getUser();

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
