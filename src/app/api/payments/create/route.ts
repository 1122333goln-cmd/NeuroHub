import { NextResponse, type NextRequest } from 'next/server';
import { PLANS, isPaidPlanId } from '@/config/plans';
import { generateOrderId } from '@/lib/crypto';
import { buildPaymentUrl, getPaymentProvider } from '@/lib/payment-adapter';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { isTrustedMutation } from '@/lib/security';
import { createPaymentSchema, formatZodError } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/payments/create
 * Тело: { plan: 'lite' | 'pro' | 'ultra' | 'dev' }
 *
 * Пользователь аутентифицирован cookie-сессией Supabase. Создаём запись платежа
 * со статусом 'pending' и возвращаем платёжную ссылку. Сумма берётся ИСКЛЮЧИТЕЛЬНО
 * из серверного конфига тарифов — клиент не может подменить цену.
 */
export async function POST(request: NextRequest) {
  try {
    // CSRF: мутация по cookie-сессии принимается только со своего origin.
    if (!isTrustedMutation(request)) {
      return NextResponse.json(
        { error: { message: 'Запрос отклонён (недоверенный origin).', code: 403 } },
        { status: 403 },
      );
    }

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

    // Защита от спама заказами (создание «pending»-платежей).
    const rate = await checkRateLimit(`payments:${user.id}`, 10);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: { message: 'Слишком много запросов. Повторите позже.', code: 429 } },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: { message: 'Некорректный JSON.', code: 400 } },
        { status: 400 },
      );
    }

    const parsed = createPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { message: formatZodError(parsed.error), code: 422 } },
        { status: 422 },
      );
    }

    const { plan } = parsed.data;
    if (!isPaidPlanId(plan)) {
      return NextResponse.json(
        { error: { message: 'Недопустимый тариф.', code: 422 } },
        { status: 422 },
      );
    }

    const planConfig = PLANS[plan];
    const orderId = generateOrderId();
    const provider = getPaymentProvider();

    // Запись платежа создаётся ТОЛЬКО сервером (service_role, обход RLS).
    const admin = createSupabaseAdminClient();
    const { error: insertError } = await admin.from('payments').insert({
      order_id: orderId,
      user_id: user.id,
      plan,
      amount_rub: planConfig.priceRub,
      status: 'pending',
      provider,
    });

    if (insertError) {
      console.error('[payments/create] insert failed', insertError);
      return NextResponse.json(
        { error: { message: 'Не удалось создать платёж.', code: 500 } },
        { status: 500 },
      );
    }

    const paymentUrl = buildPaymentUrl({
      orderId,
      amountRub: planConfig.priceRub,
      planName: planConfig.name,
    });

    return NextResponse.json({
      orderId,
      plan,
      amountRub: planConfig.priceRub,
      provider,
      paymentUrl,
    });
  } catch (error) {
    console.error('[payments/create] unhandled', error);
    return NextResponse.json(
      { error: { message: 'Внутренняя ошибка сервера.', code: 500 } },
      { status: 500 },
    );
  }
}
