import { NextResponse } from 'next/server';
import { isPlanId } from '@/config/plans';
import {
  monthlyResetAt,
  planExpiresAt,
  planLimits,
  requireAdmin,
  windowResetAt,
} from '@/lib/admin';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isTrustedMutation } from '@/lib/security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ACTIONS = ['grant', 'block', 'unblock', 'reset_usage'] as const;
type AdminAction = (typeof ACTIONS)[number];

function isAction(value: unknown): value is AdminAction {
  return typeof value === 'string' && (ACTIONS as readonly string[]).includes(value);
}

/**
 * POST /api/admin/action — модифицирующие операции админки (service_role).
 * Тело: { action, userId?, email?, plan? }.
 *   - grant:       выдать тариф (plan) — обнуляет расход, ставит лимиты и срок;
 *   - block:       заблокировать пользователя;
 *   - unblock:     разблокировать;
 *   - reset_usage: сбросить расход и счётчики (окно + месяц).
 */
export async function POST(request: Request) {
  // CSRF: админские мутации принимаются только со своего origin.
  if (!isTrustedMutation(request)) {
    return NextResponse.json(
      { error: { message: 'Запрос отклонён (недоверенный origin).', code: 403 } },
      { status: 403 },
    );
  }

  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: { message: 'Доступ запрещён.', code: 403 } },
      { status: 403 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: { message: 'Некорректный JSON в теле запроса.', code: 400 } },
      { status: 400 },
    );
  }

  const action = body.action;
  if (!isAction(action)) {
    return NextResponse.json(
      { error: { message: 'Неизвестное действие.', code: 400 } },
      { status: 400 },
    );
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : undefined;
  const userId = typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim() : undefined;

  if (!userId && !email) {
    return NextResponse.json(
      { error: { message: 'Укажите userId или email пользователя.', code: 400 } },
      { status: 400 },
    );
  }

  const db = createSupabaseAdminClient();

  // Определяем цель: сначала по userId, затем по email (регистронезависимо).
  let targetId = userId ?? null;
  if (!targetId && email) {
    const { data, error } = await db
      .from('subscriptions')
      .select('user_id')
      .ilike('email', email)
      .maybeSingle();
    if (error) {
      console.error('[admin/action] lookup failed', error);
      return NextResponse.json(
        { error: { message: 'Ошибка поиска пользователя.', code: 500 } },
        { status: 500 },
      );
    }
    targetId = (data?.user_id as string | undefined) ?? null;
  }

  if (!targetId) {
    return NextResponse.json(
      { error: { message: 'Пользователь не найден.', code: 404 } },
      { status: 404 },
    );
  }

  const now = new Date().toISOString();

  let update: Record<string, unknown>;
  if (action === 'grant') {
    if (!isPlanId(body.plan)) {
      return NextResponse.json(
        { error: { message: 'Некорректный тариф.', code: 400 } },
        { status: 400 },
      );
    }
    const { budgetLimitUsd, monthlyBudgetLimitUsd } = planLimits(body.plan);
    update = {
      plan: body.plan,
      budget_limit_usd: budgetLimitUsd,
      budget_used_usd: 0,
      monthly_budget_limit_usd: monthlyBudgetLimitUsd,
      monthly_budget_used_usd: 0,
      monthly_reset_at: monthlyResetAt(),
      requests_used: 0,
      window_reset_at: windowResetAt(),
      plan_expires_at: planExpiresAt(body.plan),
      is_blocked: false,
      updated_at: now,
    };
  } else if (action === 'block') {
    update = { is_blocked: true, updated_at: now };
  } else if (action === 'unblock') {
    update = { is_blocked: false, updated_at: now };
  } else {
    // reset_usage: сброс расхода и счётчиков без смены тарифа.
    update = {
      budget_used_usd: 0,
      monthly_budget_used_usd: 0,
      monthly_reset_at: monthlyResetAt(),
      requests_used: 0,
      window_reset_at: windowResetAt(),
      updated_at: now,
    };
  }

  const { error } = await db.from('subscriptions').update(update).eq('user_id', targetId);

  if (error) {
    console.error('[admin/action] update failed', error);
    return NextResponse.json(
      { error: { message: 'Не удалось применить действие.', code: 500 } },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, action, userId: targetId });
}
