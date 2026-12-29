import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { sanitizeNextPath } from '@/lib/security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /auth/callback — обмен кода подтверждения e-mail на сессию.
 * Используется стандартным flow Supabase Auth (email confirmation / magic link).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');

  // Разрешаем только внутренние пути (защита от open-redirect).
  const safeNext = sanitizeNextPath(searchParams.get('next'));

  if (code) {
    const supabase = createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${safeNext}`);
    }
    console.error('[auth/callback] exchange failed', error);
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
