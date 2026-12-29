-- =============================================================================
--  NEUROHUB — схема базы данных Supabase (PostgreSQL)
--  ЭТАП 1: таблицы, Row Level Security, атомарная RPC, триггер регистрации.
--
--  КАК ПРИМЕНИТЬ:
--    1) Откройте Supabase Dashboard -> SQL Editor -> New query.
--    2) Вставьте ВЕСЬ этот скрипт и нажмите RUN.
--    3) Затем ОТДЕЛЬНОЙ строкой задайте секрет шифрования (см. ШАГ 0 ниже).
-- =============================================================================

-- ШАГ 0. ХРАНИЛИЩЕ СЕКРЕТОВ.
--        Supabase запрещает `ALTER DATABASE ... SET` для кастомных параметров
--        (ошибка 42501: нужен суперюзер). Поэтому секрет шифрования храним в
--        служебной таблице app_config БЕЗ доступа извне: её видят только
--        SECURITY DEFINER функции и service_role.
--
--        ПОСЛЕ применения этого скрипта выполните ОТДЕЛЬНЫМ запросом
--        (подставьте свой секрет — он должен 1:1 совпадать с
--        API_KEY_ENCRYPTION_SECRET из .env.local):
--
--        insert into public.app_config (key, value)
--        values ('key_encryption_secret', 'ВАШ_64_СИМВОЛЬНЫЙ_HEX_СЕКРЕТ')
--        on conflict (key) do update set value = excluded.value;
-- ---------------------------------------------------------------------------

-- Расширения ------------------------------------------------------------------
create extension if not exists pgcrypto;      -- digest(), gen_random_bytes(), pgp_sym_encrypt()

-- Служебная таблица секретов ---------------------------------------------------
create table if not exists public.app_config (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);

-- RLS включён, но политик НЕТ => строки недоступны anon/authenticated.
-- Владелец таблицы (под которым работают SECURITY DEFINER функции) RLS
-- не подчиняется, т.к. FORCE ROW LEVEL SECURITY не выставлен.
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

-- =============================================================================
--  ТАБЛИЦА 1: subscriptions
-- =============================================================================
create table if not exists public.subscriptions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null unique references auth.users (id) on delete cascade,
  email              text,

  -- Хэш ключа (по нему идёт быстрый поиск при авторизации в API-шлюзе).
  api_key_hash       text unique,
  -- Зашифрованный ключ (pgp_sym_encrypt) — нужен только чтобы показать ключ владельцу.
  api_key_encrypted  text,

  plan               text not null default 'free'
                       check (plan in ('free', 'lite', 'pro', 'ultra', 'dev')),

  budget_used_usd    numeric(10,6) not null default 0,
  budget_limit_usd   numeric(10,6) not null default 0,

  -- Месячный потолок расхода (гарантия прибыли сервиса при 100% загрузке).
  monthly_budget_used_usd  numeric(12,6) not null default 0,
  monthly_budget_limit_usd numeric(12,6) not null default 0,
  monthly_reset_at         timestamptz   not null default (now() + interval '30 days'),

  -- Счётчик запросов внутри 5-часового окна (лимит 25 для тарифа free).
  requests_used      integer not null default 0,

  window_reset_at    timestamptz not null default (now() + interval '5 hours'),
  plan_expires_at    timestamptz,
  is_blocked         boolean not null default false,

  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint subscriptions_budget_non_negative check (budget_used_usd >= 0),
  constraint subscriptions_limit_non_negative  check (budget_limit_usd >= 0)
);

create index if not exists subscriptions_api_key_hash_idx on public.subscriptions (api_key_hash);
create index if not exists subscriptions_user_id_idx      on public.subscriptions (user_id);
create index if not exists subscriptions_window_idx       on public.subscriptions (window_reset_at);

-- =============================================================================
--  ТАБЛИЦА 2: payments
-- =============================================================================
create table if not exists public.payments (
  id               uuid primary key default gen_random_uuid(),
  order_id         text unique not null,
  user_id          uuid not null references auth.users (id) on delete cascade,
  plan             text not null check (plan in ('lite', 'pro', 'ultra', 'dev')),
  amount_rub       numeric(10,2) not null check (amount_rub > 0),
  status           text not null default 'pending'
                     check (status in ('pending', 'paid', 'failed')),
  provider         text,
  provider_payload jsonb,
  created_at       timestamptz not null default now(),
  paid_at          timestamptz
);

create index if not exists payments_user_id_idx  on public.payments (user_id);
create index if not exists payments_order_id_idx on public.payments (order_id);
create index if not exists payments_status_idx   on public.payments (status);

-- =============================================================================
--  ТАБЛИЦА 3: chats
-- =============================================================================
create table if not exists public.chats (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  title      text not null default 'Новый чат',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists chats_user_id_idx on public.chats (user_id);

-- =============================================================================
--  ТАБЛИЦА 4: messages
-- =============================================================================
create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  chat_id         uuid not null references public.chats (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  role            text not null check (role in ('system', 'user', 'assistant')),
  content         text not null,
  model           text,
  fallback_active boolean not null default false,
  created_at      timestamptz not null default now()
);

create index if not exists messages_chat_id_idx on public.messages (chat_id);
create index if not exists messages_user_id_idx on public.messages (user_id);

-- =============================================================================
--  ROW LEVEL SECURITY
--  Принцип: клиент (anon/authenticated) может ТОЛЬКО читать свои строки.
--  Любые изменения балансов/тарифов делает исключительно service_role с сервера.
-- =============================================================================
alter table public.subscriptions enable row level security;
alter table public.payments      enable row level security;
alter table public.chats         enable row level security;
alter table public.messages      enable row level security;

-- Принудительный RLS даже для владельца таблицы (защита от обхода).
alter table public.subscriptions force row level security;
alter table public.payments      force row level security;

-- --- subscriptions -----------------------------------------------------------
drop policy if exists "subscriptions_select_own" on public.subscriptions;
create policy "subscriptions_select_own"
  on public.subscriptions
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Политик INSERT/UPDATE/DELETE НЕТ => операции запрещены всем клиентам.
-- Дополнительно отзываем права на уровне грантов (двойная защита).
revoke insert, update, delete, truncate, references, trigger
  on public.subscriptions from anon, authenticated;

-- --- payments ----------------------------------------------------------------
drop policy if exists "payments_select_own" on public.payments;
create policy "payments_select_own"
  on public.payments
  for select
  to authenticated
  using (auth.uid() = user_id);

revoke insert, update, delete, truncate, references, trigger
  on public.payments from anon, authenticated;

-- --- chats -------------------------------------------------------------------
drop policy if exists "chats_select_own" on public.chats;
create policy "chats_select_own"
  on public.chats for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "chats_insert_own" on public.chats;
create policy "chats_insert_own"
  on public.chats for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "chats_update_own" on public.chats;
create policy "chats_update_own"
  on public.chats for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "chats_delete_own" on public.chats;
create policy "chats_delete_own"
  on public.chats for delete to authenticated
  using (auth.uid() = user_id);

-- --- messages ----------------------------------------------------------------
drop policy if exists "messages_select_own" on public.messages;
create policy "messages_select_own"
  on public.messages for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "messages_insert_own" on public.messages;
create policy "messages_insert_own"
  on public.messages for insert to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.chats c
      where c.id = messages.chat_id and c.user_id = auth.uid()
    )
  );

drop policy if exists "messages_update_own" on public.messages;
create policy "messages_update_own"
  on public.messages for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_delete_own"
  on public.messages for delete to authenticated
  using (auth.uid() = user_id);

-- =============================================================================
--  ТРИГГЕР РЕГИСТРАЦИИ: создаём запись в subscriptions с планом 'free'
--  и уникальным персональным ключом sk-ai-...
-- =============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_secret   text;
  v_raw_key  text;
  v_key_hash text;
  v_enc      text;
begin
  select value into v_secret
  from public.app_config
  where key = 'key_encryption_secret';

  if v_secret is null or length(v_secret) < 16 then
    raise exception 'key_encryption_secret is not configured in public.app_config';
  end if;

  v_raw_key  := 'sk-ai-' || encode(gen_random_bytes(32), 'hex');
  v_key_hash := encode(digest(v_raw_key, 'sha256'), 'hex');
  v_enc      := encode(pgp_sym_encrypt(v_raw_key, v_secret), 'base64');

  insert into public.subscriptions (
    user_id, email, api_key_hash, api_key_encrypted,
    plan, budget_used_usd, budget_limit_usd, requests_used, window_reset_at
  )
  values (
    new.id, new.email, v_key_hash, v_enc,
    'free', 0, 0, 0, now() + interval '5 hours'
  )
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =============================================================================
--  АТОМАРНАЯ RPC: consume_budget(p_user_id uuid, p_cost numeric, p_max_requests int)
--  Блокирует строку (FOR UPDATE) => защита от Race Condition при параллельных
--  запросах. В одной транзакции:
--    * проверяет таймер окна (5 часов истекло -> обнуляет расход и счётчик),
--    * проверяет месячный таймер (30 дней истекло -> обнуляет месячный расход),
--    * проверяет срок действия тарифа,
--    * проверяет лимит запросов окна,
--    * проверяет остаток денежного лимита окна и МЕСЯЧНЫЙ потолок,
--    * списывает стоимость.
--  Возвращает jsonb: { allowed, reason, budget_used_usd, budget_limit_usd,
--                      monthly_budget_used_usd, monthly_budget_limit_usd,
--                      requests_used, window_reset_at, monthly_reset_at }.
-- =============================================================================
create or replace function public.consume_budget(
  p_user_id      uuid,
  p_cost         numeric,
  p_max_requests integer default 2147483647
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row          public.subscriptions%rowtype;
  v_new_used     numeric(10,6);
  v_new_monthly  numeric(12,6);
  v_new_reqs     integer;
begin
  -- Защита: обычный пользователь не может списывать чужой бюджет.
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'forbidden: cannot consume budget of another user';
  end if;

  if p_cost is null or p_cost < 0 then
    return jsonb_build_object('allowed', false, 'reason', 'invalid_cost');
  end if;

  -- Блокировка строки: конкурирующие транзакции встают в очередь.
  select * into v_row
  from public.subscriptions
  where user_id = p_user_id
  for update;

  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'no_subscription');
  end if;

  if v_row.is_blocked then
    return jsonb_build_object('allowed', false, 'reason', 'blocked');
  end if;

  -- 1) Сброс 5-часового окна.
  if v_row.window_reset_at <= now() then
    v_row.budget_used_usd := 0;
    v_row.requests_used   := 0;
    v_row.window_reset_at := now() + interval '5 hours';
  end if;

  -- 1.1) Сброс месячного потолка (30 дней).
  if v_row.monthly_reset_at <= now() then
    v_row.monthly_budget_used_usd := 0;
    v_row.monthly_reset_at        := now() + interval '30 days';
  end if;

  -- 2) Истечение срока тарифа -> понижаем до free.
  if v_row.plan <> 'free'
     and v_row.plan_expires_at is not null
     and v_row.plan_expires_at <= now() then
    v_row.plan                     := 'free';
    v_row.budget_limit_usd         := 0;
    v_row.budget_used_usd          := 0;
    v_row.monthly_budget_limit_usd := 0;
    v_row.monthly_budget_used_usd  := 0;
    v_row.requests_used            := 0;
    v_row.window_reset_at          := now() + interval '5 hours';
    v_row.monthly_reset_at         := now() + interval '30 days';
  end if;

  -- 3) Лимит количества запросов в окне (актуально для free: 25/5ч).
  if v_row.requests_used >= p_max_requests then
    update public.subscriptions
       set budget_used_usd          = v_row.budget_used_usd,
           budget_limit_usd         = v_row.budget_limit_usd,
           monthly_budget_used_usd  = v_row.monthly_budget_used_usd,
           monthly_budget_limit_usd = v_row.monthly_budget_limit_usd,
           monthly_reset_at         = v_row.monthly_reset_at,
           requests_used            = v_row.requests_used,
           window_reset_at          = v_row.window_reset_at,
           plan                     = v_row.plan,
           updated_at               = now()
     where user_id = p_user_id;

    return jsonb_build_object(
      'allowed', false,
      'reason', 'request_limit',
      'budget_used_usd', v_row.budget_used_usd,
      'budget_limit_usd', v_row.budget_limit_usd,
      'monthly_budget_used_usd', v_row.monthly_budget_used_usd,
      'monthly_budget_limit_usd', v_row.monthly_budget_limit_usd,
      'monthly_reset_at', v_row.monthly_reset_at,
      'requests_used', v_row.requests_used,
      'window_reset_at', v_row.window_reset_at
    );
  end if;

  -- 4) Денежный лимит 5-часового окна.
  v_new_used := v_row.budget_used_usd + p_cost;
  if v_new_used > v_row.budget_limit_usd then
    update public.subscriptions
       set budget_used_usd          = v_row.budget_used_usd,
           budget_limit_usd         = v_row.budget_limit_usd,
           monthly_budget_used_usd  = v_row.monthly_budget_used_usd,
           monthly_budget_limit_usd = v_row.monthly_budget_limit_usd,
           monthly_reset_at         = v_row.monthly_reset_at,
           requests_used            = v_row.requests_used,
           window_reset_at          = v_row.window_reset_at,
           plan                     = v_row.plan,
           updated_at               = now()
     where user_id = p_user_id;

    return jsonb_build_object(
      'allowed', false,
      'reason', 'budget_exceeded',
      'budget_used_usd', v_row.budget_used_usd,
      'budget_limit_usd', v_row.budget_limit_usd,
      'monthly_budget_used_usd', v_row.monthly_budget_used_usd,
      'monthly_budget_limit_usd', v_row.monthly_budget_limit_usd,
      'monthly_reset_at', v_row.monthly_reset_at,
      'requests_used', v_row.requests_used,
      'window_reset_at', v_row.window_reset_at
    );
  end if;

  -- 4.1) МЕСЯЧНЫЙ ПОТОЛОК (гарантия прибыли при 100% загрузке).
  --      0 => потолок отключён (тариф free).
  v_new_monthly := v_row.monthly_budget_used_usd + p_cost;
  if v_row.monthly_budget_limit_usd > 0
     and v_new_monthly > v_row.monthly_budget_limit_usd then
    update public.subscriptions
       set budget_used_usd          = v_row.budget_used_usd,
           budget_limit_usd         = v_row.budget_limit_usd,
           monthly_budget_used_usd  = v_row.monthly_budget_used_usd,
           monthly_budget_limit_usd = v_row.monthly_budget_limit_usd,
           monthly_reset_at         = v_row.monthly_reset_at,
           requests_used            = v_row.requests_used,
           window_reset_at          = v_row.window_reset_at,
           plan                     = v_row.plan,
           updated_at               = now()
     where user_id = p_user_id;

    return jsonb_build_object(
      'allowed', false,
      'reason', 'monthly_budget_exceeded',
      'budget_used_usd', v_row.budget_used_usd,
      'budget_limit_usd', v_row.budget_limit_usd,
      'monthly_budget_used_usd', v_row.monthly_budget_used_usd,
      'monthly_budget_limit_usd', v_row.monthly_budget_limit_usd,
      'monthly_reset_at', v_row.monthly_reset_at,
      'requests_used', v_row.requests_used,
      'window_reset_at', v_row.window_reset_at
    );
  end if;

  -- 5) Списываем.
  v_new_reqs := v_row.requests_used + 1;

  update public.subscriptions
     set budget_used_usd          = v_new_used,
         monthly_budget_used_usd  = v_new_monthly,
         budget_limit_usd         = v_row.budget_limit_usd,
         monthly_budget_limit_usd = v_row.monthly_budget_limit_usd,
         monthly_reset_at         = v_row.monthly_reset_at,
         requests_used            = v_new_reqs,
         window_reset_at          = v_row.window_reset_at,
         plan                     = v_row.plan,
         updated_at               = now()
   where user_id = p_user_id;

  return jsonb_build_object(
    'allowed', true,
    'reason', 'ok',
    'budget_used_usd', v_new_used,
    'budget_limit_usd', v_row.budget_limit_usd,
    'monthly_budget_used_usd', v_new_monthly,
    'monthly_budget_limit_usd', v_row.monthly_budget_limit_usd,
    'monthly_reset_at', v_row.monthly_reset_at,
    'requests_used', v_new_reqs,
    'window_reset_at', v_row.window_reset_at
  );
end;
$$;

-- RPC доступна ТОЛЬКО серверу (service_role).
revoke all on function public.consume_budget(uuid, numeric, integer) from public, anon, authenticated;
grant execute on function public.consume_budget(uuid, numeric, integer) to service_role;

-- =============================================================================
--  RPC: reveal_api_key() — вернуть расшифрованный ключ ТОЛЬКО его владельцу.
--  Дешифрование происходит внутри БД; ключ никогда не хранится в открытом виде.
-- =============================================================================
create or replace function public.reveal_api_key()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_secret text;
  v_enc    text;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated';
  end if;

  v_secret := (select value from public.app_config where key = 'key_encryption_secret');

  select api_key_encrypted into v_enc
  from public.subscriptions
  where user_id = auth.uid();

  if v_enc is null then
    return null;
  end if;

  return pgp_sym_decrypt(decode(v_enc, 'base64'), v_secret);
end;
$$;

revoke all on function public.reveal_api_key() from public, anon;
grant execute on function public.reveal_api_key() to authenticated, service_role;

-- =============================================================================
--  RPC: rotate_api_key() — перевыпуск персонального ключа владельцем.
-- =============================================================================
create or replace function public.rotate_api_key()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_secret   text;
  v_raw_key  text;
  v_key_hash text;
  v_enc      text;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated';
  end if;

  v_secret := (select value from public.app_config where key = 'key_encryption_secret');
  if v_secret is null or length(v_secret) < 16 then
    raise exception 'key_encryption_secret is not configured in public.app_config';
  end if;

  v_raw_key  := 'sk-ai-' || encode(gen_random_bytes(32), 'hex');
  v_key_hash := encode(digest(v_raw_key, 'sha256'), 'hex');
  v_enc      := encode(pgp_sym_encrypt(v_raw_key, v_secret), 'base64');

  update public.subscriptions
     set api_key_hash      = v_key_hash,
         api_key_encrypted = v_enc,
         updated_at        = now()
   where user_id = auth.uid();

  return v_raw_key;
end;
$$;

revoke all on function public.rotate_api_key() from public, anon;
grant execute on function public.rotate_api_key() to authenticated, service_role;

-- =============================================================================
--  RPC: apply_payment(p_order_id text, p_amount_rub numeric) — СЕРВЕРНАЯ
--  идемпотентная функция активации тарифа после успешной оплаты.
--  Вызывается ТОЛЬКО через service_role из /api/payments/webhook.
--  Возвращает jsonb: { ok, reason, plan }.
-- =============================================================================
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

-- =============================================================================
--  ROLLBACK-СПРАВКА (если нужно удалить всё):
--    drop trigger if exists on_auth_user_created on auth.users;
--    drop function if exists public.handle_new_user() cascade;
--    drop function if exists public.consume_budget(uuid, numeric, integer) cascade;
--    drop function if exists public.reveal_api_key() cascade;
--    drop function if exists public.rotate_api_key() cascade;
--    drop function if exists public.apply_payment(text, numeric) cascade;
--    drop table if exists public.messages cascade;
--    drop table if exists public.chats cascade;
--    drop table if exists public.payments cascade;
--    drop table if exists public.subscriptions cascade;
--    drop table if exists public.app_config cascade;
-- =============================================================================
