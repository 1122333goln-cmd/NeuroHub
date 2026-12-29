import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * АДМИН-клиент (service_role). ОБХОДИТ RLS — применять исключительно на сервере.
 *
 * ЗАПРЕЩЕНО:
 *   - импортировать этот модуль в клиентские компоненты ('use client');
 *   - отдавать результат его работы на фронтенд целиком (только выборочные поля).
 *
 * Разрешённое применение: API-шлюз (списание бюджета), вебхук платежей,
 * выдача персонального ключа владельцу.
 */
let cached: SupabaseClient | null = null;

export function createSupabaseAdminClient(): SupabaseClient {
  if (cached) return cached;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY не заданы в окружении сервера.',
    );
  }

  cached = createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { 'X-Client-Info': 'neurohub-admin' },
    },
  });

  return cached;
}
