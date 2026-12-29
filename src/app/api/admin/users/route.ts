import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { PLAN_IDS, type PlanId } from '@/config/plans';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SELECT_COLUMNS =
  'user_id,email,plan,budget_used_usd,budget_limit_usd,monthly_budget_used_usd,monthly_budget_limit_usd,requests_used,window_reset_at,monthly_reset_at,plan_expires_at,is_blocked,created_at';

/**
 * GET /api/admin/users — список пользователей и сводная статистика.
 * Читает через service_role (обход RLS). Наружу НЕ отдаются api_key_hash и
 * api_key_encrypted — их нет в списке колонок, поэтому утечка исключена.
 */
export async function GET() {
  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: { message: 'Доступ запрещён.', code: 403 } },
      { status: 403 },
    );
  }

  try {
    const db = createSupabaseAdminClient();
    const { data, error } = await db
      .from('subscriptions')
      .select(SELECT_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) {
      console.error('[admin/users] query failed', error);
      return NextResponse.json(
        { error: { message: 'Не удалось загрузить пользователей.', code: 500 } },
        { status: 500 },
      );
    }

    const users = (data ?? []).map((row: Record<string, unknown>) => ({
      userId: String(row.user_id),
      email: (row.email as string | null) ?? null,
      plan: row.plan as PlanId,
      budgetUsedUsd: Number(row.budget_used_usd ?? 0),
      budgetLimitUsd: Number(row.budget_limit_usd ?? 0),
      monthlyBudgetUsedUsd: Number(row.monthly_budget_used_usd ?? 0),
      monthlyBudgetLimitUsd: Number(row.monthly_budget_limit_usd ?? 0),
      requestsUsed: Number(row.requests_used ?? 0),
      windowResetAt: String(row.window_reset_at ?? ''),
      monthlyResetAt: String(row.monthly_reset_at ?? ''),
      planExpiresAt: (row.plan_expires_at as string | null) ?? null,
      isBlocked: Boolean(row.is_blocked),
      createdAt: String(row.created_at ?? ''),
      isSelf: String(row.user_id) === admin.userId,
    }));

    const planCounts = Object.fromEntries(
      PLAN_IDS.map((id) => [id, 0]),
    ) as Record<PlanId, number>;
    let blocked = 0;
    for (const u of users) {
      planCounts[u.plan] = (planCounts[u.plan] ?? 0) + 1;
      if (u.isBlocked) blocked += 1;
    }
    const paid = users.filter((u) => u.plan !== 'free').length;

    return NextResponse.json({
      users,
      stats: {
        total: users.length,
        paid,
        blocked,
        planCounts,
      },
    });
  } catch (error) {
    console.error('[admin/users] unhandled', error);
    return NextResponse.json(
      { error: { message: 'Внутренняя ошибка сервера.', code: 500 } },
      { status: 500 },
    );
  }
}
