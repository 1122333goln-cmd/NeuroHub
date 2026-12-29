import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/payments/history — история платежей ТЕКУЩЕГО пользователя.
 * user_id берётся из cookie-сессии; параметры из URL игнорируются,
 * поэтому IDOR (чтение чужих платежей) невозможен.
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

    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from('payments')
      .select('order_id, plan, amount_rub, status, created_at, paid_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      console.error('[payments/history] query failed', error);
      return NextResponse.json(
        { error: { message: 'Не удалось загрузить историю платежей.', code: 500 } },
        { status: 500 },
      );
    }

    return NextResponse.json({ payments: data ?? [] });
  } catch (error) {
    console.error('[payments/history] unhandled', error);
    return NextResponse.json(
      { error: { message: 'Внутренняя ошибка сервера.', code: 500 } },
      { status: 500 },
    );
  }
}
