import { PLANS, PLAN_DURATION_DAYS, BUDGET_WINDOW_HOURS, type PlanId } from '@/config/plans';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * АДМИН-ДОСТУП. Список администраторов задаётся переменной окружения
 * ADMIN_EMAILS (email через запятую). Это серверный allowlist: клиент его
 * не видит, а модифицирующие операции всё равно идут только через service_role.
 */
export function getAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return getAdminEmails().includes(email.trim().toLowerCase());
}

export interface AdminContext {
  userId: string;
  email: string;
}

/**
 * Проверяет, что текущая cookie-сессия принадлежит администратору.
 * Возвращает null, если пользователь не авторизован или его email не в allowlist.
 */
export async function requireAdmin(): Promise<AdminContext | null> {
  try {
    const supabase = createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email || !isAdminEmail(user.email)) return null;
    return { userId: user.id, email: user.email };
  } catch {
    return null;
  }
}

/** Лимиты тарифа: бюджет 5-часового окна и месячный потолок (0 для free). */
export function planLimits(plan: PlanId): {
  budgetLimitUsd: number;
  monthlyBudgetLimitUsd: number;
} {
  return {
    budgetLimitUsd: PLANS[plan].budgetLimitUsd,
    monthlyBudgetLimitUsd: PLANS[plan].monthlyBudgetLimitUsd,
  };
}

/** Момент истечения тарифа (null для free). */
export function planExpiresAt(plan: PlanId): string | null {
  if (plan === 'free') return null;
  const expires = new Date(Date.now() + PLAN_DURATION_DAYS * 24 * 60 * 60 * 1000);
  return expires.toISOString();
}

/** Момент сброса 5-часового окна. */
export function windowResetAt(): string {
  const reset = new Date(Date.now() + BUDGET_WINDOW_HOURS * 60 * 60 * 1000);
  return reset.toISOString();
}

/** Момент сброса месячного потолка (30 дней). */
export function monthlyResetAt(): string {
  const reset = new Date(Date.now() + PLAN_DURATION_DAYS * 24 * 60 * 60 * 1000);
  return reset.toISOString();
}
