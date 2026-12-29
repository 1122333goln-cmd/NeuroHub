import { NextResponse } from 'next/server';
import { isAdminEmail } from '@/lib/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/me — лёгкая проверка для клиента: показывать ли ссылку «Админка».
 * Наружу отдаём только булев флаг, никаких данных о других пользователях.
 */
export async function GET() {
  try {
    const supabase = createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const isAdmin = isAdminEmail(user?.email ?? null);
    return NextResponse.json({
      isAdmin,
      userId: isAdmin ? (user?.id ?? null) : null,
      email: isAdmin ? (user?.email ?? null) : null,
    });
  } catch {
    return NextResponse.json({ isAdmin: false, userId: null, email: null });
  }
}
