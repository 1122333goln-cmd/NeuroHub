import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isTrustedMutation } from '@/lib/security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/user/api-key — показать персональный ключ ВЛАДЕЛЬЦУ.
 *
 * Ключ хранится в БД в зашифрованном виде (pgp_sym_encrypt) и расшифровывается
 * внутри RPC reveal_api_key(). Внутри функции стоит проверка auth.uid():
 * чужой пользователь физически не может получить ключ другого (защита от IDOR).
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

    const { data, error } = await supabase.rpc('reveal_api_key');

    if (error) {
      console.error('[user/api-key] reveal failed', error);
      return NextResponse.json(
        { error: { message: 'Не удалось получить ключ.', code: 500 } },
        { status: 500 },
      );
    }

    return NextResponse.json({ apiKey: data as string | null });
  } catch (error) {
    console.error('[user/api-key] unhandled', error);
    return NextResponse.json(
      { error: { message: 'Внутренняя ошибка сервера.', code: 500 } },
      { status: 500 },
    );
  }
}

/**
 * POST /api/user/api-key — перевыпуск ключа.
 * Старый ключ немедленно перестаёт работать (меняется api_key_hash).
 */
export async function POST(request: NextRequest) {
  try {
    // CSRF: перевыпуск ключа принимается только со своего origin.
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

    const { data, error } = await supabase.rpc('rotate_api_key');

    if (error) {
      console.error('[user/api-key] rotate failed', error);
      return NextResponse.json(
        { error: { message: 'Не удалось перевыпустить ключ.', code: 500 } },
        { status: 500 },
      );
    }

    return NextResponse.json({ apiKey: data as string });
  } catch (error) {
    console.error('[user/api-key] unhandled', error);
    return NextResponse.json(
      { error: { message: 'Внутренняя ошибка сервера.', code: 500 } },
      { status: 500 },
    );
  }
}
