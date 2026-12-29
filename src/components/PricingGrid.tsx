'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2, Sparkles, Zap } from 'lucide-react';
import { PLAN_LIST, type PlanId } from '@/config/plans';

export function PricingGrid({
  currentPlan,
  isAuthenticated,
}: {
  currentPlan?: PlanId | null;
  isAuthenticated: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<PlanId | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSelect(plan: PlanId) {
    setError(null);

    // Бесплатный тариф — просто регистрация/вход.
    if (plan === 'free') {
      router.push(isAuthenticated ? '/chat' : '/login?mode=signup');
      return;
    }

    if (!isAuthenticated) {
      router.push(`/login?mode=signup&next=/%23pricing&plan=${plan}`);
      return;
    }

    setPending(plan);
    try {
      const response = await fetch('/api/payments/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
        credentials: 'include',
      });

      const data = (await response.json()) as {
        paymentUrl?: string;
        error?: { message?: string };
      };

      if (!response.ok || !data.paymentUrl) {
        throw new Error(data.error?.message ?? 'Не удалось создать платёж.');
      }

      // Редирект на страницу оплаты СБП/картой.
      window.location.href = data.paymentUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка создания платежа.');
      setPending(null);
    }
  }

  return (
    <div>
      {error && (
        <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-5">
        {PLAN_LIST.map((plan, index) => {
          const isCurrent = currentPlan === plan.id;
          return (
            <div
              key={plan.id}
              data-reveal="scale"
              className={[
                'relative flex flex-col p-5 sm:p-6',
                plan.highlighted
                  ? 'glass-strong glass-hover ring-1 ring-accent-400/40 shadow-lift'
                  : 'card card-hover',
              ].join(' ')}
              style={{ '--reveal-delay': `${index * 70}ms` } as React.CSSProperties}
            >
              {plan.highlighted && (
                <span className="animate-float absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-accent-500 px-3 py-1 text-xs font-semibold text-ink-950">
                  <Sparkles size={12} />
                  Популярный
                </span>
              )}

              <div className="flex items-baseline justify-between">
                <h3 className="text-lg font-semibold">{plan.name}</h3>
                {isCurrent && <span className="badge">Текущий</span>}
              </div>
              <p className="mt-1 min-h-[40px] text-sm text-zinc-500">{plan.tagline}</p>

              <div className="mt-5">
                <div className="flex items-end gap-1.5">
                  <span className="text-gradient text-4xl font-semibold tracking-tight">
                    {plan.priceRub === 0 ? '0' : plan.priceRub.toLocaleString('ru-RU')}
                  </span>
                  <span className="pb-1 text-sm text-zinc-500">₽ / мес</span>
                </div>
                <p className="mt-1 text-xs text-zinc-600">≈ ${plan.priceUsd} · оплата за 30 дней</p>
              </div>

              <ul className="mt-6 flex-1 space-y-2.5">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex gap-2.5 text-sm text-zinc-300">
                    <Check size={16} className="mt-0.5 shrink-0 text-accent-400" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => handleSelect(plan.id)}
                disabled={pending !== null || isCurrent}
                className={[
                  'mt-6 w-full',
                  plan.highlighted ? 'btn-primary' : 'btn-ghost',
                ].join(' ')}
              >
                {pending === plan.id ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Создаём платёж…
                  </>
                ) : isCurrent ? (
                  'Ваш тариф'
                ) : (
                  <>
                    <Zap size={16} />
                    {plan.ctaLabel}
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>

      <p className="mt-6 text-center text-xs text-zinc-600">
        Оплата через СБП и банковские карты. Подписка активируется автоматически
        в течение 1–2 минут после подтверждения платежа.
      </p>
    </div>
  );
}
