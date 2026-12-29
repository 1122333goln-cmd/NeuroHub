import type { Metadata } from 'next';
import { DashboardView } from '@/components/DashboardView';

export const metadata: Metadata = {
  title: 'Личный кабинет',
  description:
    'Персональный API-ключ, Base URL, остаток 5-часового окна, таймер сброса и история платежей.',
  alternates: { canonical: '/dashboard' },
  // Приватный раздел — не индексируем.
  robots: { index: false, follow: false },
};

export default function DashboardPage() {
  return <DashboardView />;
}
