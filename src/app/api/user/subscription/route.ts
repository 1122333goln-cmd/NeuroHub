import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/user/subscription — снимок подписки ТЕКУЩЕГО пользователя.
 *
 * Чтение идёт через пользовательский клиент (RLS: SELECT только своей строки).
 * Наружу НИКОГДА не отдаются api_key_hash и api_key_encrypted — их здесь нет
 * в списке колонок, поэтому утечка исключена на уровне запроса.
 */
export async function GET() {
  try {
    const supabase = createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: { message: 'Требуется авторизация.', code: 401 } },
        { status: 401 },
      );
    }

    // Явный whitelist колонок (никаких select('*')).
    const { data, error } = await supabase
      .from('subscriptions')
      .select(
        'plan,email,budget_used_usd,budget_limit_usd,monthly_budget_used_usd,monthly_budget_limit_usd,monthly_reset_at,requests_used,window_reset_at,plan_expires_at,is_blocked',
      )
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      console.error('[user/subscription] query failed', error);
      return NextResponse.json(
        { error: { message: 'Не удалось загрузить подписку.', code: 500 } },
        { status: 500 },
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: { message: 'Подписка не найдена.', code: 404 } },
        { status: 404 },
      );
    }

    return NextResponse.json({
      subscription: {
        plan: data.plan,
        email: data.email ?? user.email ?? null,
        budgetUsedUsd: Number(data.budget_used_usd ?? 0),
        budgetLimitUsd: Number(data.budget_limit_usd ?? 0),
        monthlyBudgetUsedUsd: Number(data.monthly_budget_used_usd ?? 0),
        monthlyBudgetLimitUsd: Number(data.monthly_budget_limit_usd ?? 0),
        monthlyResetAt: data.monthly_reset_at,
        requestsUsed: Number(data.requests_used ?? 0),
        windowResetAt: data.window_reset_at,
        planExpiresAt: data.plan_expires_at,
        isBlocked: Boolean(data.is_blocked),
      },
    });
  } catch (error) {
    console.error('[user/subscription] unhandled', error);
    return NextResponse.json(
      { error: { message: 'Внутренняя ошибка сервера.', code: 500 } },
      { status: 500 },
    );
  }
}
