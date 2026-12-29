'use client';

import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BatteryCharging,
  CalendarClock,
  Check,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Terminal,
  Timer,
} from 'lucide-react';
import { PLANS, type PlanId } from '@/config/plans';
import { PUBLIC_API_BASE_URL } from '@/config/site';
import { useToast } from '@/components/Toaster';

interface SubscriptionInfo {
  plan: PlanId;
  email: string | null;
  budgetUsedUsd: number;
  budgetLimitUsd: number;
  monthlyBudgetUsedUsd: number;
  monthlyBudgetLimitUsd: number;
  monthlyResetAt: string;
  requestsUsed: number;
  windowResetAt: string;
  planExpiresAt: string | null;
  isBlocked: boolean;
}

interface PaymentRecord {
  order_id: string;
  plan: string;
  amount_rub: number;
  status: string;
  created_at: string;
  paid_at: string | null;
}

export function DashboardView() {
  const { success, error: showError } = useToast();
  const [sub, setSub] = useState<SubscriptionInfo | null>(null);
  const [guest, setGuest] = useState(false);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [revealKey, setRevealKey] = useState(false);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [subRes, keyRes, payRes] = await Promise.all([
        fetch('/api/user/subscription', { credentials: 'include' }),
        fetch('/api/user/api-key', { credentials: 'include' }),
        fetch('/api/payments/history', { credentials: 'include' }),
      ]);

      const subData = (await subRes.json()) as {
        subscription?: SubscriptionInfo;
        error?: { message?: string };
      };
      const keyData = (await keyRes.json()) as { apiKey?: string | null };
      const payData = (await payRes.json()) as { payments?: PaymentRecord[] };

      // 401 => гость. Показываем заглушку с предложением войти.
      if (subRes.status === 401) {
        setGuest(true);
        return;
      }

      if (!subRes.ok || !subData.subscription) {
        setError(subData.error?.message ?? 'Не удалось загрузить подписку.');
        return;
      }

      setSub(subData.subscription);
      setApiKey(keyData.apiKey ?? null);
      setPayments(payData.payments ?? []);
    } catch {
      setError('Ошибка сети при загрузке данных кабинета.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 1800);
      if (label === 'key') {
        success('API-ключ скопирован', 'Вставьте его в настройки вашего клиента');
      }
    } catch {
      showError('Не удалось скопировать', 'Скопируйте ключ вручную');
    }
  }

  async function rotateKey() {
    if (
      !window.confirm(
        'Перевыпустить API-ключ? Старый ключ немедленно перестанет работать во всех сервисах.',
      )
    ) {
      return;
    }
    setRotating(true);
    try {
      const res = await fetch('/api/user/api-key', {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await res.json()) as { apiKey?: string; error?: { message?: string } };
      if (!res.ok || !data.apiKey) {
        throw new Error(data.error?.message ?? 'Не удалось перевыпустить ключ.');
      }
      setApiKey(data.apiKey);
      setRevealKey(true);
      success('Ключ перевыпущен', 'Старый ключ больше не работает');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка перевыпуска ключа.';
      showError('Не удалось перевыпустить ключ', message);
    } finally {
      setRotating(false);
    }
  }

  const maskedKey = useMemo(() => {
    if (!apiKey) return '—';
    if (revealKey) return apiKey;
    return `${apiKey.slice(0, 12)}${'•'.repeat(20)}${apiKey.slice(-6)}`;
  }, [apiKey, revealKey]);

  if (loading) {
    return (
      <div className="container-page py-6 sm:py-10" aria-busy="true">
        <div className="skeleton h-6 w-48" />
        <div className="skeleton mt-3 h-4 w-40" />

        <div className="mt-8 grid gap-5 lg:grid-cols-3">
          <div className="skeleton h-40 w-full lg:col-span-2" />
          <div className="skeleton h-40 w-full" />
        </div>

        <div className="skeleton mt-5 h-24 w-full" />
      </div>
    );
  }

  if (guest) {
    return (
      <div className="container-page py-20">
        <div className="card animate-pop-in mx-auto max-w-lg p-8 text-center">
          <Lock className="mx-auto text-yellow-400" size={28} />
          <h2 className="mt-4 text-lg font-semibold">Гостевой режим</h2>
          <p className="mt-2 text-sm text-zinc-400">
            Личный кабинет с API-ключом, остатком лимита и историей платежей доступен
            после входа. Зарегистрируйтесь — это бесплатно.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link href="/login?next=/dashboard" className="btn-ghost">
              Войти
            </Link>
            <Link href="/login?mode=signup&next=/dashboard" className="btn-primary">
              Зарегистрироваться
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!sub) {
    return (
      <div className="container-page py-20">
        <div className="card animate-pop-in mx-auto max-w-lg p-8 text-center">
          <AlertTriangle className="mx-auto text-yellow-400" size={28} />
          <h2 className="mt-4 text-lg font-semibold">Данные недоступны</h2>
          <p className="mt-2 text-sm text-zinc-400">{error ?? 'Профиль не найден.'}</p>
        </div>
      </div>
    );
  }

  const plan = PLANS[sub.plan];
  const usedPercent =
    plan.budgetLimitUsd <= 0
      ? 0
      : Math.min(100, (sub.budgetUsedUsd / plan.budgetLimitUsd) * 100);

  const monthlyLimit = sub.monthlyBudgetLimitUsd || plan.monthlyBudgetLimitUsd;
  const monthlyPercent =
    monthlyLimit <= 0 ? 0 : Math.min(100, (sub.monthlyBudgetUsedUsd / monthlyLimit) * 100);

  const requestPercent = sub.plan === 'free' ? Math.min(100, (sub.requestsUsed / 25) * 100) : 0;

  return (
    <div className="container-page py-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4" data-reveal="fade">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Личный кабинет</h1>
          <p className="mt-1 text-sm text-zinc-500">{sub.email ?? '—'}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="badge">
            Тариф: <strong className="text-accent-400">{plan.name}</strong>
          </span>
          {sub.planExpiresAt && (
            <span className="badge">
              До {new Date(sub.planExpiresAt).toLocaleDateString('ru-RU')}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="mt-8 grid gap-5 lg:grid-cols-3">
        {/* API-ключ ------------------------------------------------------- */}
        <div
          data-reveal
          className="card p-5 sm:p-6 lg:col-span-2"
          style={{ '--reveal-delay': '80ms' } as React.CSSProperties}
        >
          <div className="flex items-center gap-2">
            <KeyRound size={17} className="text-accent-400" />
            <h2 className="text-base font-semibold">Персональный API-ключ</h2>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <code className="glass flex-1 break-all px-3 py-3 font-mono text-[12px] text-zinc-200 sm:px-3.5 sm:text-[13px]">
              {maskedKey}
            </code>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setRevealKey((v) => !v)}
              disabled={!apiKey}
            >
              {revealKey ? <EyeOff size={16} /> : <Eye size={16} />}
              {revealKey ? 'Скрыть' : 'Показать'}
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => apiKey && copy(apiKey, 'key')}
              disabled={!apiKey}
            >
              {copied === 'key' ? <Check size={16} /> : <Copy size={16} />}
              {copied === 'key' ? 'Скопировано' : 'Копировать'}
            </button>
            <button type="button" className="btn-ghost" onClick={rotateKey} disabled={rotating}>
              {rotating ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
              Перевыпустить
            </button>
          </div>

          <div className="mt-6">
            <div className="flex items-center gap-2">
              <Terminal size={15} className="text-accent-400" />
              <span className="text-sm text-zinc-300">Base URL для сторонних программ</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="glass flex-1 break-all px-3 py-3 font-mono text-[12px] text-zinc-200 sm:px-3.5 sm:text-[13px]">
                {PUBLIC_API_BASE_URL}
              </code>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => copy(PUBLIC_API_BASE_URL, 'base')}
              >
                {copied === 'base' ? <Check size={16} /> : <Copy size={16} />}
              </button>
            </div>
            <p className="mt-2 text-xs text-zinc-600">
              Совместимо с OpenAI SDK: укажите этот Base URL и ключ sk-ai-… в настройках.
            </p>
          </div>
        </div>

        {/* Энергия 5-часового окна ---------------------------------------- */}
        <div
          data-reveal
          className="card card-hover p-5 sm:p-6"
          style={{ '--reveal-delay': '160ms' } as React.CSSProperties}
        >
          <div className="flex items-center gap-2">
            <BatteryCharging size={17} className="text-accent-400" />
            <h2 className="text-base font-semibold">Энергия окна</h2>
          </div>

          <div className="mt-5">
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-zinc-400">
                {sub.plan === 'free' ? 'Запросы' : 'Бюджет'}
              </span>
              <span className="font-mono text-zinc-200">
                {sub.plan === 'free'
                  ? `${sub.requestsUsed} / 25`
                  : `$${sub.budgetUsedUsd.toFixed(4)} / $${sub.budgetLimitUsd.toFixed(2)}`}
              </span>
            </div>

            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-ink-700">
              <div
                className="h-full rounded-full bg-gradient-to-r from-accent-500 to-accent-400 transition-all"
                style={{ width: `${sub.plan === 'free' ? requestPercent : usedPercent}%` }}
              />
            </div>
          </div>

          <div className="mt-6 flex items-center gap-2">
            <Timer size={15} className="text-accent-400" />
            <span className="text-sm text-zinc-400">Сброс лимита через</span>
          </div>
          <p className="mt-1 font-mono text-2xl tabular-nums text-zinc-100">
            <ResetCountdown resetAt={sub.windowResetAt} />
          </p>
          <p className="mt-1 text-xs text-zinc-600">
            {new Date(sub.windowResetAt).toLocaleString('ru-RU')}
          </p>
        </div>
      </div>

      {/* Месячный потолок расхода ---------------------------------------- */}
      {sub.plan !== 'free' && (
        <div
          data-reveal
          className="card card-hover mt-5 p-5 sm:p-6"
          style={{ '--reveal-delay': '240ms' } as React.CSSProperties}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CalendarClock size={17} className="text-accent-400" />
              <h2 className="text-base font-semibold">Месячный потолок</h2>
            </div>
            <span className="text-sm text-zinc-400">
              Сброс {sub.monthlyResetAt ? new Date(sub.monthlyResetAt).toLocaleDateString('ru-RU') : '—'}
            </span>
          </div>

          <div className="mt-5">
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-zinc-400">Израсходовано за 30 дней</span>
              <span className="font-mono text-zinc-200">
                ${sub.monthlyBudgetUsedUsd.toFixed(4)} / ${monthlyLimit.toFixed(2)}
              </span>
            </div>

            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-ink-700">
              <div
                className="h-full rounded-full bg-gradient-to-r from-accent-500 to-accent-400 transition-all"
                style={{ width: `${monthlyPercent}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-zinc-600">
              При исчерпании месячного потолка запросы продолжают работать на бесплатных моделях —
              сервис не отключается.
            </p>
          </div>
        </div>
      )}

      {/* История платежей -------------------------------------------------- */}
      <div
        data-reveal
        className="card mt-5 overflow-hidden"
        style={{ '--reveal-delay': '320ms' } as React.CSSProperties}
      >
        <div className="flex items-center gap-2 border-b border-ink-700/70 px-5 py-4 sm:px-6">
          <CreditCard size={17} className="text-accent-400" />
          <h2 className="text-base font-semibold">История платежей</h2>
        </div>

        {payments.length === 0 ? (
          <p className="px-5 py-8 text-sm text-zinc-500 sm:px-6">Платежей пока не было.</p>
        ) : (
          <>
            {/* Мобильные экраны: карточки вместо широкой таблицы */}
            <ul className="divide-y divide-ink-700/50 md:hidden">
              {payments.map((payment) => (
                <li key={payment.order_id} className="space-y-2 px-5 py-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate font-mono text-[11px] text-zinc-500">
                      {payment.order_id}
                    </span>
                    <StatusBadge status={payment.status} />
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm capitalize text-zinc-200">{payment.plan}</span>
                    <span className="text-sm text-zinc-200">
                      {Number(payment.amount_rub).toLocaleString('ru-RU')} ₽
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500">
                    {new Date(payment.created_at).toLocaleString('ru-RU')}
                  </p>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-ink-700/70 text-left text-xs uppercase tracking-wide text-zinc-500">
                    <th className="px-6 py-3 font-medium">Заказ</th>
                    <th className="px-6 py-3 font-medium">Тариф</th>
                    <th className="px-6 py-3 font-medium">Сумма</th>
                    <th className="px-6 py-3 font-medium">Статус</th>
                    <th className="px-6 py-3 font-medium">Дата</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((payment) => (
                    <tr key={payment.order_id} className="border-b border-ink-700/40 last:border-0">
                      <td className="px-6 py-3 font-mono text-xs text-zinc-400">
                        {payment.order_id}
                      </td>
                      <td className="px-6 py-3 capitalize text-zinc-200">{payment.plan}</td>
                      <td className="px-6 py-3 text-zinc-200">
                        {Number(payment.amount_rub).toLocaleString('ru-RU')} ₽
                      </td>
                      <td className="px-6 py-3">
                        <StatusBadge status={payment.status} />
                      </td>
                      <td className="px-6 py-3 text-zinc-400">
                        {new Date(payment.created_at).toLocaleString('ru-RU')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/*
 * Живой обратный отсчёт до сброса окна вынесен в отдельный memo-компонент:
 * секундный тик перерисовывает только его, а не всю страницу кабинета
 * (таблицу платежей, карточки ключа и т.д.).
 */
const ResetCountdown = memo(function ResetCountdown({ resetAt }: { resetAt: string }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const diff = new Date(resetAt).getTime() - now;
  if (diff <= 0) return <>Сброс выполняется…</>;

  const hours = Math.floor(diff / 3_600_000);
  const minutes = Math.floor((diff % 3_600_000) / 60_000);
  const seconds = Math.floor((diff % 60_000) / 1000);
  const text = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds,
  ).padStart(2, '0')}`;
  return <>{text}</>;
});

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    paid: 'border-accent-500/40 bg-accent-500/10 text-accent-300',
    pending: 'border-yellow-500/40 bg-yellow-500/10 text-yellow-300',
    failed: 'border-red-500/40 bg-red-500/10 text-red-300',
  };
  const labels: Record<string, string> = {
    paid: 'Оплачен',
    pending: 'Ожидание',
    failed: 'Ошибка',
  };

  return (
    <span className={`badge ${styles[status] ?? 'text-zinc-300'}`}>
      {labels[status] ?? status}
    </span>
  );
}
