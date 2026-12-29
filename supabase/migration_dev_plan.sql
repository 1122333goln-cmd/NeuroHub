-- =============================================================================
--  МИГРАЦИЯ: добавление тарифа Developer ('dev')
--
--  Применить в Supabase SQL Editor ОДИН РАЗ на уже созданной базе
--  (для чистой установки это уже учтено в supabase/schema.sql).
--
--  Что делает:
--    1) разрешает значение 'dev' в ограничениях таблиц subscriptions и payments;
--    2) обновляет apply_payment(): задаёт лимиты бюджета для тарифа 'dev'.
-- =============================================================================

-- 1) Разрешаем 'dev' в существующих CHECK-ограничениях ------------------------
alter table public.subscriptions
  drop constraint if exists subscriptions_plan_check;
alter table public.subscriptions
  add constraint subscriptions_plan_check
  check (plan in ('free', 'lite', 'pro', 'ultra', 'dev'));

alter table public.payments
  drop constraint if exists payments_plan_check;
alter table public.payments
  add constraint payments_plan_check
  check (plan in ('lite', 'pro', 'ultra', 'dev'));

-- 2) Обновляем apply_payment (лимиты для 'dev') ------------------------------
create or replace function public.apply_payment(
  p_order_id   text,
  p_amount_rub numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment       public.payments%rowtype;
  v_limit         numeric(10,6);
  v_monthly_limit numeric(12,6);
  v_plan          text;
begin
  -- Блокируем платеж: повторный вебхук не оформит тариф дважды.
  select * into v_payment
  from public.payments
  where order_id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'order_not_found');
  end if;

  if v_payment.status = 'paid' then
    return jsonb_build_object('ok', true, 'reason', 'already_paid', 'plan', v_payment.plan);
  end if;

  -- Проверка суммы (защита от подмены на 1 рубль).
  if round(v_payment.amount_rub, 2) <> round(p_amount_rub, 2) then
    update public.payments set status = 'failed' where order_id = p_order_id;
    return jsonb_build_object('ok', false, 'reason', 'amount_mismatch');
  end if;

  v_plan := v_payment.plan;

  -- Лимиты бюджета для платных тарифов (5-часовое окно).
  v_limit := case v_plan
               when 'lite'  then 0.45
               when 'pro'   then 1.15
               when 'ultra' then 1.85
               when 'dev'   then 2.80
               else 0
             end;

  -- Месячный потолок расхода (гарантия прибыли) = цена_тарифа * 1.25.
  --   lite $25 -> 31.25 ; pro $65 -> 81.25 ; ultra $100 -> 125.00 ; dev $150 -> 187.50
  v_monthly_limit := case v_plan
                       when 'lite'  then 31.25
                       when 'pro'   then 81.25
                       when 'ultra' then 125.00
                       when 'dev'   then 187.50
                       else 0
                     end;

  update public.payments
     set status = 'paid', paid_at = now()
   where order_id = p_order_id;

  update public.subscriptions
     set plan                     = v_plan,
         budget_limit_usd         = v_limit,
         budget_used_usd          = 0,
         monthly_budget_limit_usd = v_monthly_limit,
         monthly_budget_used_usd  = 0,
         monthly_reset_at         = now() + interval '30 days',
         requests_used            = 0,
         window_reset_at          = now() + interval '5 hours',
         plan_expires_at          = now() + interval '30 days',
         is_blocked               = false,
         updated_at               = now()
   where user_id = v_payment.user_id;

  return jsonb_build_object('ok', true, 'reason', 'activated', 'plan', v_plan);
end;
$$;

revoke all on function public.apply_payment(text, numeric) from public, anon, authenticated;
grant execute on function public.apply_payment(text, numeric) to service_role;
