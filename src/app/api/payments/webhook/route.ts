import { NextResponse, type NextRequest } from 'next/server';
import { isSuccessStatus, verifyWebhookSignature } from '@/lib/payment-adapter';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { paymentWebhookSchema } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/payments/webhook — уведомление от платёжного шлюза.
 *
 * ЗАЩИТА ОТ ПОДДЕЛКИ ОПЛАТЫ (Webhook Spoofing):
 *   1) читаем СЫРОЕ тело запроса (request.text()) — подпись считается именно по нему;
 *   2) проверяем HMAC-SHA256 из заголовка x-signature (или body.signature)
 *      через timing-safe сравнение с PAYMENT_SECRET_KEY;
 *   3) только ПОСЛЕ проверки подписи парсим JSON;
 *   4) вызываем ИДЕМПОТЕНТНУЮ RPC apply_payment, которая ещё раз сверяет сумму
 *      и не даёт активировать один и тот же заказ дважды.
 *
 * Без действительного PAYMENT_SECRET_KEY подделать подпись невозможно, поэтому
 * ха्कер не может получить Ultra, отправив фейковый запрос.
 */
export async function POST(request: NextRequest) {
  try {
    // Защита от гигантских тел запроса (DoS): вебхук по определению маленький.
    const declaredLength = Number(request.headers.get('content-length') ?? '0');
    if (Number.isFinite(declaredLength) && declaredLength > 64_000) {
      return NextResponse.json(
        { error: { message: 'Payload too large', code: 413 } },
        { status: 413 },
      );
    }

    const signatureHeader =
      request.headers.get('x-signature') ??
      request.headers.get('x-webhook-signature') ??
      request.headers.get('sign');

    // 1) Сырое тело — ДО любого JSON.parse.
    const rawBody = await request.text();

    // Реальная длина (клиент мог не прислать content-length) — защита от DoS.
    if (rawBody.length > 64_000) {
      return NextResponse.json(
        { error: { message: 'Payload too large', code: 413 } },
        { status: 413 },
      );
    }

    // 2) Криптографическая проверка подписи.
    if (!verifyWebhookSignature(rawBody, signatureHeader)) {
      console.warn('[payments/webhook] invalid signature — rejected');
      return NextResponse.json(
        { error: { message: 'Invalid signature', code: 401 } },
        { status: 401 },
      );
    }

    // 3) Теперь безопасно парсим тело.
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: { message: 'Invalid JSON body', code: 400 } },
        { status: 400 },
      );
    }

    const parsed = paymentWebhookSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { message: 'Malformed payload', code: 422 } },
        { status: 422 },
      );
    }

    const payload = parsed.data;
    const amount = Number(payload.amount);

    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { error: { message: 'Invalid amount', code: 422 } },
        { status: 422 },
      );
    }

    const admin = createSupabaseAdminClient();

    // Платёж не найден — не подтверждаем (защита от «придуманных» заказов).
    const { data: payment, error: paymentError } = await admin
      .from('payments')
      .select('order_id, user_id, plan, amount_rub, status')
      .eq('order_id', payload.order_id)
      .maybeSingle();

    if (paymentError || !payment) {
      return NextResponse.json(
        { error: { message: 'Order not found', code: 404 } },
        { status: 404 },
      );
    }

    // Неуспешный статус — фиксируем failed и выходим.
    if (!isSuccessStatus(payload.status)) {
      await admin
        .from('payments')
        .update({ status: 'failed', provider_payload: payload })
        .eq('order_id', payload.order_id)
        .neq('status', 'paid');

      return NextResponse.json({ ok: true, status: 'ignored' });
    }

    // 4) Идемпотентная активация тарифа (проверка суммы внутри RPC).
    const { data: applied, error: rpcError } = await admin.rpc('apply_payment', {
      p_order_id: payload.order_id,
      p_amount_rub: amount,
    });

    if (rpcError) {
      console.error('[payments/webhook] apply_payment failed', rpcError);
      return NextResponse.json(
        { error: { message: 'Activation failed', code: 500 } },
        { status: 500 },
      );
    }

    const result = applied as { ok: boolean; reason: string; plan?: string };

    if (!result.ok) {
      console.warn('[payments/webhook] rejected by apply_payment', result.reason);
      return NextResponse.json(
        { error: { message: `Rejected: ${result.reason}`, code: 409 } },
        { status: 409 },
      );
    }

    // Сохраняем сырой payload провайдера (аудит).
    await admin
      .from('payments')
      .update({ provider_payload: payload })
      .eq('order_id', payload.order_id);

    return NextResponse.json({ ok: true, status: result.reason });
  } catch (error) {
    console.error('[payments/webhook] unhandled', error);
    return NextResponse.json(
      { error: { message: 'Internal error', code: 500 } },
      { status: 500 },
    );
  }
}
