import { NextResponse, type NextRequest } from 'next/server';
import { MAX_REQUESTS_PER_WINDOW, PLANS, type PlanId } from '@/config/plans';
import { authenticateApiRequest } from '@/lib/auth-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, x-api-key',
  'Access-Control-Max-Age': '86400',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * GET /api/v1/account — снимок аккаунта по личному ключу.
 *
 * Нужен десктопному приложению (и любым сторонним клиентам): кабинет с тарифом,
 * остатком 5-часового окна и счётчиком запросов доступен по тому же ключу, что
 * и чат, — без cookie-сессии Supabase. Наружу не отдаются ни хеш, ни шифр ключа.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateApiRequest(request);
    if (!auth) {
      return NextResponse.json(
        {
          error: {
            message: 'Недействительный или отсутствующий API-ключ.',
            type: 'invalid_request_error',
            code: 401,
          },
        },
        { status: 401, headers: CORS_HEADERS },
      );
    }

    const expiresAt = auth.subscription.plan_expires_at
      ? new Date(auth.subscription.plan_expires_at).getTime()
      : null;
    const planExpired = expiresAt !== null && expiresAt <= Date.now();
    const effectivePlan: PlanId =
      planExpired && auth.subscription.plan !== 'free' ? 'free' : auth.subscription.plan;

    return NextResponse.json(
      {
        account: {
          plan: effectivePlan,
          planName: PLANS[effectivePlan].name,
          email: auth.email ?? auth.subscription.email ?? null,
          budgetUsedUsd: auth.subscription.budget_used_usd,
          budgetLimitUsd: auth.subscription.budget_limit_usd,
          requestsUsed: auth.subscription.requests_used,
          requestsLimit: MAX_REQUESTS_PER_WINDOW[effectivePlan],
          windowResetAt: auth.subscription.window_reset_at || null,
          planExpiresAt: auth.subscription.plan_expires_at,
          isBlocked: auth.subscription.is_blocked,
        },
      },
      { status: 200, headers: { ...CORS_HEADERS, 'X-Plan': effectivePlan } },
    );
  } catch (error) {
    console.error('[api/v1/account] unhandled', error);
    return NextResponse.json(
      { error: { message: 'Внутренняя ошибка сервера.', type: 'server_error', code: 500 } },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
