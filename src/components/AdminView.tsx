'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Ban,
  CheckCircle2,
  Crown,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { PLANS, PLAN_IDS, type PlanId } from '@/config/plans';
import { Select } from '@/components/Select';
import { useToast } from '@/components/Toaster';

interface AdminUser {
  userId: string;
  email: string | null;
  plan: PlanId;
  budgetUsedUsd: number;
  budgetLimitUsd: number;
  monthlyBudgetUsedUsd: number;
  monthlyBudgetLimitUsd: number;
  requestsUsed: number;
  windowResetAt: string;
  monthlyResetAt: string;
  planExpiresAt: string | null;
  isBlocked: boolean;
  createdAt: string;
  isSelf: boolean;
}

interface AdminStats {
  total: number;
  paid: number;
  blocked: number;
  planCounts: Record<PlanId, number>;
}

interface MeInfo {
  isAdmin: boolean;
  userId: string | null;
  email: string | null;
}

const PLAN_OPTIONS = PLAN_IDS.map((id) => ({
  value: id,
  label: PLANS[id].name,
}));

function fmtDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function usd(value: number): string {
  return `$${value.toFixed(2)}`;
}

export function AdminView() {
  const { success, error: showError, info } = useToast();
  const [me, setMe] = useState<MeInfo | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'denied' | 'guest'>('loading');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const loadUsers = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/admin/users', { credentials: 'include' });
      if (res.status === 403) {
        setStatus('denied');
        return;
      }
      const data = (await res.json()) as {
        users?: AdminUser[];
        stats?: AdminStats;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(data.error?.message ?? 'Не удалось загрузить пользователей.');
      }
      setUsers(data.users ?? []);
      setStats(data.stats ?? null);
      setStatus('ready');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка сети.';
      showError('Не удалось загрузить данные', message);
    } finally {
      setRefreshing(false);
    }
  }, [showError]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/me', { credentials: 'include' });
        const data = (await res.json()) as MeInfo;
        if (!active) return;
        setMe(data);
        if (!data.isAdmin) {
          // Различаем гостя (не вошёл) и вошедшего без прав.
          setStatus(data.email ? 'denied' : 'guest');
          return;
        }
        await loadUsers();
      } catch {
        if (active) setStatus('guest');
      }
    })();
    return () => {
      active = false;
    };
  }, [loadUsers]);

  const runAction = useCallback(
    async (payload: Record<string, unknown>, label: string) => {
      const key = String(payload.userId ?? payload.email ?? '');
      setBusy(key);
      try {
        const res = await fetch('/api/admin/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as { error?: { message?: string } };
        if (!res.ok) {
          throw new Error(data.error?.message ?? 'Действие не выполнено.');
        }
        success('Готово', label);
        await loadUsers();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Ошибка действия.';
        showError('Не удалось применить', message);
      } finally {
        setBusy(null);
      }
    },
    [loadUsers, success, showError],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => (u.email ?? '').toLowerCase().includes(q));
  }, [users, query]);

  // --- Служебные экраны -----------------------------------------------------

  if (status === 'loading') {
    return (
      <div className="container-page py-10" aria-busy="true">
        <div className="skeleton h-7 w-52" />
        <div className="skeleton mt-3 h-4 w-72" />
        <div className="mt-8 grid gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-24 w-full" />
          ))}
        </div>
        <div className="skeleton mt-6 h-64 w-full" />
      </div>
    );
  }

  if (status === 'guest' || status === 'denied') {
    const isGuest = status === 'guest';
    return (
      <div className="container-page flex min-h-[60vh] items-center justify-center py-10">
        <div className="card max-w-md p-8 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-500/10 text-rose-300">
            <Lock size={20} />
          </span>
          <h1 className="mt-4 text-lg font-semibold text-zinc-100">Доступ ограничен</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            {isGuest
              ? 'Войдите под аккаунтом администратора, чтобы открыть админ-панель.'
              : 'Ваш аккаунт не входит в список администраторов. Добавьте свой email в переменную ADMIN_EMAILS в .env.local и перезапустите сервер.'}
          </p>
          <div className="mt-6">
            <Link href={isGuest ? '/login' : '/'} className="btn-primary w-full justify-center">
              {isGuest ? 'Войти' : 'На главную'}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // --- Основной экран -------------------------------------------------------

  return (
    <div className="container-page py-8 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-accent-300">
            <ShieldCheck size={18} />
            <span className="text-xs font-medium uppercase tracking-wider">Панель управления</span>
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100">Админка</h1>
          <p className="mt-1 text-sm text-zinc-400">
            {me?.email ? (
              <>
                Вы вошли как <span className="text-zinc-200">{me.email}</span>
              </>
            ) : (
              'Управление пользователями и тарифами'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {me?.userId && (
            <button
              type="button"
              disabled={busy === me.userId}
              onClick={() =>
                runAction(
                  { action: 'grant', userId: me.userId, plan: 'dev' },
                  'Вам выдан тариф Developer',
                )
              }
              className="btn-primary"
            >
              {busy === me.userId ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Crown size={16} />
              )}
              Выдать себе Developer
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={refreshing}
            className="btn-ghost"
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            Обновить
          </button>
        </div>
      </div>

      {/* Статистика */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Всего пользователей" value={String(stats?.total ?? 0)} icon={Users} />
        <StatCard label="На платных тарифах" value={String(stats?.paid ?? 0)} icon={Crown} />
        <StatCard label="Заблокировано" value={String(stats?.blocked ?? 0)} icon={Ban} />
        <StatCard
          label="Разбивка по тарифам"
          value={
            stats
              ? PLAN_IDS.filter((id) => (stats.planCounts[id] ?? 0) > 0)
                  .map((id) => `${id}:${stats.planCounts[id]}`)
                  .join('  ')
              : '—'
          }
          icon={ShieldCheck}
        />
      </div>

      {/* Поиск */}
      <div className="mt-6 flex items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search
            size={16}
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по email…"
            aria-label="Поиск пользователя по email"
            className="input pl-9"
          />
        </div>
        <span className="text-sm text-zinc-500">
          {filtered.length} из {users.length}
        </span>
      </div>

      {/* Список пользователей */}
      <div className="mt-4 space-y-3">
        {filtered.length === 0 && (
          <div className="card p-8 text-center text-sm text-zinc-400">
            {users.length === 0 ? 'Пользователей пока нет.' : 'Ничего не найдено по запросу.'}
          </div>
        )}

        {filtered.map((u) => {
          const isBusy = busy === u.userId;
          const usagePct =
            u.budgetLimitUsd > 0
              ? Math.min(100, Math.round((u.budgetUsedUsd / u.budgetLimitUsd) * 100))
              : 0;

          return (
            <div key={u.userId} className="card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-zinc-100">
                      {u.email ?? 'без email'}
                    </span>
                    {u.isSelf && (
                      <span className="rounded-full border border-accent-400/30 bg-accent-500/10 px-2 py-0.5 text-[11px] font-medium text-accent-300">
                        вы
                      </span>
                    )}
                    {u.isBlocked && (
                      <span className="rounded-full border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-300">
                        заблокирован
                      </span>
                    )}
                  </div>

                  <div className="mt-2 grid gap-x-6 gap-y-1 text-xs text-zinc-400 sm:grid-cols-2 lg:grid-cols-4">
                    <span>
                      Расход окна:{' '}
                      <span className="text-zinc-300">
                        {usd(u.budgetUsedUsd)} / {usd(u.budgetLimitUsd)}
                      </span>
                      {u.budgetLimitUsd > 0 && <span className="text-zinc-600"> ({usagePct}%)</span>}
                    </span>
                    <span>
                      Месяц:{' '}
                      <span className="text-zinc-300">
                        {usd(u.monthlyBudgetUsedUsd)} / {usd(u.monthlyBudgetLimitUsd)}
                      </span>
                    </span>
                    <span>
                      Запросов: <span className="text-zinc-300">{u.requestsUsed}</span>
                    </span>
                    <span>
                      Тариф до: <span className="text-zinc-300">{fmtDate(u.planExpiresAt)}</span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={u.plan}
                    disabled={isBusy}
                    ariaLabel={`Тариф для ${u.email ?? u.userId}`}
                    options={PLAN_OPTIONS}
                    onChange={(value) => {
                      if (value === u.plan) return;
                      void runAction(
                        { action: 'grant', userId: u.userId, plan: value },
                        `Выдан тариф ${PLANS[value as PlanId].name}`,
                      );
                    }}
                    className="w-40"
                  />

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void runAction(
                        { action: 'reset_usage', userId: u.userId },
                        'Расход и счётчики сброшены',
                      )
                    }
                    title="Сбросить расход и счётчики"
                    className="btn-subtle"
                  >
                    <RotateCcw size={15} />
                  </button>

                  {u.isBlocked ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void runAction(
                          { action: 'unblock', userId: u.userId },
                          'Пользователь разблокирован',
                        )
                      }
                      className="btn-subtle"
                    >
                      <CheckCircle2 size={15} />
                      Разблокировать
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy || u.isSelf}
                      onClick={() => {
                        if (!window.confirm(`Заблокировать ${u.email ?? u.userId}?`)) return;
                        void runAction(
                          { action: 'block', userId: u.userId },
                          'Пользователь заблокирован',
                        );
                      }}
                      title={u.isSelf ? 'Нельзя заблокировать себя' : 'Заблокировать'}
                      className="btn-subtle"
                    >
                      <Ban size={15} />
                      Блок
                    </button>
                  )}

                  {isBusy && <Loader2 size={16} className="animate-spin text-zinc-500" />}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-6 text-xs text-zinc-500">
        Данные: {fmtDate(new Date().toISOString())}. Изменения применяются сразу и сохраняются в
        базе. Список ограничен последними 500 пользователями.
      </p>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: typeof Users;
}) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-2 text-zinc-400">
        <Icon size={15} />
        <span className="text-xs">{label}</span>
      </div>
      <p className="mt-2 truncate text-xl font-semibold tracking-tight text-zinc-100" title={value}>
        {value}
      </p>
    </div>
  );
}
