import type { NextRequest } from 'next/server';
import type { PlanId } from '@/config/plans';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { extractBearerToken, sha256Hex } from '@/lib/crypto';

export interface SubscriptionRow {
  id: string;
  user_id: string;
  email: string | null;
  plan: PlanId;
  budget_used_usd: number;
  budget_limit_usd: number;
  monthly_budget_used_usd: number;
  monthly_budget_limit_usd: number;
  monthly_reset_at: string;
  requests_used: number;
  window_reset_at: string;
  plan_expires_at: string | null;
  is_blocked: boolean;
}

export interface AuthContext {
  userId: string;
  email: string | null;
  subscription: SubscriptionRow;
  /** Способ аутентификации: персональный ключ или сессия веб-студии. */
  method: 'api_key' | 'session';
}

/**
 * Единая точка авторизации API-шлюза. Поддерживает ДВА способа:
 *   1) `Authorization: Bearer sk-ai-…` (сторонние OpenAI-совместимые клиенты);
 *   2) cookie-сессия Supabase (веб-студия /chat — ключ не светится в браузере).
 *
 * Поиск по api_key_hash исключает использование чужого ключа: клиент присылает
 * «сырой» ключ, сервер считает SHA-256 и ищет совпадение.
 */
export async function authenticateApiRequest(
  request: NextRequest,
): Promise<AuthContext | null> {
  const admin = createSupabaseAdminClient();

  // --- Вариант 1: персональный API-ключ ------------------------------------
  const bearer = extractBearerToken(request.headers.get('authorization'));
  const headerKey = request.headers.get('x-api-key');
  const rawKey = bearer ?? headerKey;

  if (rawKey) {
    const keyHash = sha256Hex(rawKey.trim());
    const { data, error } = await admin
      .from('subscriptions')
      .select(
        'id,user_id,email,plan,budget_used_usd,budget_limit_usd,monthly_budget_used_usd,monthly_budget_limit_usd,monthly_reset_at,requests_used,window_reset_at,plan_expires_at,is_blocked',
      )
      .eq('api_key_hash', keyHash)
      .maybeSingle();

    if (error || !data) return null;

    return {
      userId: data.user_id,
      email: data.email,
      subscription: normalizeSubscription(data),
      method: 'api_key',
    };
  }

  // --- Вариант 2: сессия Supabase (cookie) ---------------------------------
  try {
    const supabase = createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return null;

    const { data, error } = await admin
      .from('subscriptions')
      .select(
        'id,user_id,email,plan,budget_used_usd,budget_limit_usd,monthly_budget_used_usd,monthly_budget_limit_usd,monthly_reset_at,requests_used,window_reset_at,plan_expires_at,is_blocked',
      )
      .eq('user_id', user.id)
      .maybeSingle();

    if (error || !data) return null;

    return {
      userId: data.user_id,
      email: data.email ?? user.email ?? null,
      subscription: normalizeSubscription(data),
      method: 'session',
    };
  } catch {
    return null;
  }
}

function normalizeSubscription(row: Record<string, unknown>): SubscriptionRow {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    email: (row.email as string | null) ?? null,
    plan: row.plan as PlanId,
    budget_used_usd: Number(row.budget_used_usd ?? 0),
    budget_limit_usd: Number(row.budget_limit_usd ?? 0),
    monthly_budget_used_usd: Number(row.monthly_budget_used_usd ?? 0),
    monthly_budget_limit_usd: Number(row.monthly_budget_limit_usd ?? 0),
    monthly_reset_at: String(row.monthly_reset_at ?? ''),
    requests_used: Number(row.requests_used ?? 0),
    window_reset_at: String(row.window_reset_at ?? ''),
    plan_expires_at: (row.plan_expires_at as string | null) ?? null,
    is_blocked: Boolean(row.is_blocked),
  };
}
