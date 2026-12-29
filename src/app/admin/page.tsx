import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AdminView } from '@/components/AdminView';
import { requireAdmin } from '@/lib/admin';

export const metadata: Metadata = {
  title: 'Админка',
  description: 'Управление пользователями, тарифами и лимитами NEUROHUB.',
  // Служебная страница — не должна попадать в поисковые индексы.
  robots: { index: false, follow: false },
};

/**
 * Серверный гейт: страницу видит ТОЛЬКО аккаунт из ADMIN_EMAILS.
 * Всех остальных (гостей и обычных пользователей) сразу уводим на главную —
 * сама админ-панель и её данные им не отдаются вообще.
 */
export default async function AdminPage() {
  const admin = await requireAdmin();
  if (!admin) redirect('/');

  return <AdminView />;
}
