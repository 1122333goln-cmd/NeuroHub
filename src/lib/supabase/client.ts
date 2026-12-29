import { createBrowserClient } from '@supabase/ssr';

/**
 * Браузерный Supabase-клиент (публичный anon-ключ).
 * RLS строго ограничивает доступ: клиент видит только свои строки
 * и НЕ может изменять тарифы/балансы.
 */
export function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY не заданы в окружении.',
    );
  }

  return createBrowserClient(url, anonKey);
}
