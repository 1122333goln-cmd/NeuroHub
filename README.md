# NEUROHUB — AI-агрегатор с OpenAI-совместимым API

Полнофункциональный веб-сервис: единый API-шлюз к топовым нейросетям, режим
сравнения моделей, Live Preview кода (Artifacts), бесшовный Auto-Fallback и приём
оплаты по СБП/картам. Все запросы к AI-провайдерам идут **строго с сервера** —
пользователю VPN не нужен.

## Стек

| Слой | Технология |
| --- | --- |
| Фронтенд | Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS, Lucide Icons |
| Бэкенд | Next.js Server API Routes (Node.js runtime) |
| База и Auth | Supabase (PostgreSQL + Row Level Security + Auth) |
| Валидация | Zod |
| AI-апстрим | OpenRouter (`OPENROUTER_API_KEY`) |
| Платежи | Platega / AAIO / CrystalPay через универсальный адаптер |

---

## Пошаговая инструкция запуска

### Шаг 1. Установка зависимостей

```bash
npm install
```

Требуется Node.js **20+**.

### Шаг 2. Создание проекта в Supabase

1. Зарегистрируйтесь на [supabase.com](https://supabase.com) и создайте новый проект.
2. Откройте **Project Settings → API** и скопируйте:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` → `SUPABASE_SERVICE_ROLE_KEY` (секретный, только для сервера)

### Шаг 3. Применение схемы базы данных

1. Откройте **SQL Editor → New query**.
2. Сгенерируйте секрет шифрования ключей:

   ```bash
   openssl rand -hex 32
   ```

3. Первым запросом целиком выполните содержимое файла
   [`supabase/schema.sql`](supabase/schema.sql).

4. Вторым запросом сохраните секрет в базе (подставьте своё значение — оно должно
   **совпадать** с `API_KEY_ENCRYPTION_SECRET` в `.env.local`):

   ```sql
   insert into public.app_config (key, value)
   values ('key_encryption_secret', 'ВАШ_64_СИМВОЛЬНЫЙ_СЕКРЕТ')
   on conflict (key) do update set value = excluded.value;
   ```

   > `ALTER DATABASE postgres SET app.key_encryption_secret = ...` использовать
   > нельзя: в Supabase роль `postgres` не суперюзер, и запрос падает с
   > `ERROR 42501: permission denied to set parameter`. Поэтому секрет хранится
   > в служебной таблице `public.app_config` (RLS включён, политик нет — доступ
   > только у `SECURITY DEFINER` функций).

Будут созданы таблицы `subscriptions`, `payments`, `chats`, `messages`,
включён Row Level Security, созданы RPC `consume_budget`, `reveal_api_key`,
`rotate_api_key`, `apply_payment` и триггер автосоздания подписки при регистрации.

### Шаг 4. Настройка переменных окружения

```bash
cp .env.example .env.local
```

Заполните `.env.local`:

| Переменная | Назначение |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL проекта Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Публичный anon-ключ |
| `SUPABASE_SERVICE_ROLE_KEY` | **Секретный** ключ (только сервер) |
| `OPENROUTER_API_KEY` | Ключ доступа к AI-провайдеру |
| `API_KEY_ENCRYPTION_SECRET` | Тот же секрет, что в `app.key_encryption_secret` |
| `PAYMENT_PROVIDER` | `platega` / `aaio` / `crystalpay` / `universal` |
| `PAYMENT_MERCHANT_ID` | ID мерчанта платёжного шлюза |
| `PAYMENT_SECRET_KEY` | Секрет для подписи вебхуков (HMAC SHA-256) |
| `PAYMENT_API_URL` | URL платёжной формы шлюза |
| `PAYMENT_RETURN_URL` | Возврат пользователя после оплаты |
| `NEXT_PUBLIC_SITE_URL` | Публичный адрес сайта |

### Шаг 5. Настройка Auth в Supabase

В **Authentication → URL Configuration** укажите:

- `Site URL`: `http://localhost:3000`
- `Redirect URLs`: `http://localhost:3000/auth/callback`

### Шаг 6. Настройка вебхука платёжного шлюза

В личном кабинете платёжного шлюза укажите URL уведомлений:

```
https://ВАШ_ДОМЕН/api/payments/webhook
```

Способ подписи: **HMAC-SHA256** по сырому телу запроса, секрет —
`PAYMENT_SECRET_KEY`. Подпись передаётся в заголовке `x-signature`
(также поддерживается `sign` в теле).

### Шаг 7. Запуск

```bash
npm run dev
```

Откройте [http://localhost:3000](http://localhost:3000).

Проверка типов и продакшн-сборка:

```bash
npm run typecheck
npm run build
npm run start
```

---

## Тарифы и лимиты

| Тариф | Цена | Лимит на 5-часовое окно | Месячный потолок | Модели |
| --- | --- | --- | --- | --- |
| Free | 0 ₽ | 25 запросов | — | только бесплатные (openrouter/free, GLM 5.3, Gemma 4, Nemotron 3.5 Super) |
| Lite | 2 490 ₽ ($25) | $0.45 | $31.25 | DeepSeek V4.1 Flash, GPT-6 Luna, Claude Haiku 5.5, Qwen4 35B |
| Pro | 6 490 ₽ ($65) | $1.15 | $81.25 | всё из Lite + Claude Sonnet 5.6, GPT-6.2 Sol, GPT-6.2 Astra, Gemini 4 Hydrogen, DeepSeek V4 Pro |
| Ultra | 9 990 ₽ ($100) | $1.85 | $125.00 | абсолютно все, включая Claude Opus 5.6, GPT-6.2 Astra, Gemini 4 Carbon |
| Developer | 14 990 ₽ ($150) | $2.80 | $187.50 | все модели + максимум лимитов (120 req/min), для разработчиков |

**Финансовая модель.** Цена токенов для пользователя = базовая × `PRICE_MULTIPLIER`
(`1.25 / 0.9 ≈ 1.389`): 25% защитной наценки + 10% на комиссию платёжного шлюза.
Месячный потолок = `цена_тарифа × 1.25`, поэтому даже при 100% загрузке (все 144
окна месяца «в ноль») провайдеру уходит ровно `цена × 0.9` — сервис гарантированно
в плюсе. При исчерпании месячного потолка запросы не отклоняются, а бесшовно
переводятся на бесплатную модель (заголовок `X-Fallback-Active: true`).

## Проверка API-шлюза

Список всех подключённых моделей, доступных на вашем тарифе (OpenAI-совместимый
`GET /v1/models` — его вызывают OpenAI SDK, Cursor, LangChain, n8n):

```bash
curl http://localhost:3000/api/v1/models \
  -H "Authorization: Bearer sk-ai-ВАШ_КЛЮЧ"
```

Чат-комплишены:

```bash
curl http://localhost:3000/api/v1/chat/completions \
  -H "Authorization: Bearer sk-ai-ВАШ_КЛЮЧ" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "openai/gpt-6.2-sol",
    "messages": [{ "role": "user", "content": "Напиши HTML-открытку" }],
    "max_tokens": 4096,
    "stream": true
  }'
```

Веб-студия на `/chat` использует cookie-сессию и не требует ввода ключа —
ключ нужен только для внешних программ (OpenAI SDK, LangChain, Cursor, n8n и т. д.).

## Структура проекта

```
src/
├── app/
│   ├── page.tsx                 лендинг: hero, тарифы, преимущества
│   ├── terms/ privacy/          юридические страницы для модерации
│   ├── login/                   вход и регистрация (Supabase Auth)
│   ├── chat/                    рабочая студия (сравнение + Artifacts)
│   ├── dashboard/               кабинет: ключ, энергия окна, платежи
│   ├── auth/callback/           обмен кода подтверждения e-mail
│   └── api/
│       ├── v1/chat/completions/ OpenAI-совместимый шлюз
│       ├── v1/models/           список доступных моделей по тарифу
│       ├── payments/create/     создание платежа
│       ├── payments/webhook/    приём уведомлений (HMAC-подпись)
│       ├── payments/history/    история платежей пользователя
│       └── user/                подписка и персональный ключ
├── components/                  UI-компоненты
├── config/                      тарифы, каталог моделей, настройки сайта
├── lib/                         Supabase-клиенты, биллинг, крипто, rate limit
└── middleware.ts                обновление сессии + защита приватных маршрутов
supabase/schema.sql              вся схема БД, RLS, RPC и триггеры
```

## Безопасность

- **RLS**: клиент видит только свои строки; `INSERT/UPDATE/DELETE` в
  `subscriptions` и `payments` отозваны на уровне грантов.
- **Атомарное списание**: RPC `consume_budget` с `SELECT … FOR UPDATE`
  исключает обход лимита параллельными запросами.
- **Ключи**: в БД только `SHA-256`-хеш + зашифрованное значение; расшифровка
  доступна лишь владельцу через `reveal_api_key()`.
- **Вебхук**: HMAC-SHA256 с timing-safe сравнением + идемпотентная проверка суммы.
- **Artifacts**: `iframe sandbox="allow-scripts"` без `allow-same-origin` —
  уникальный opaque-origin, нет доступа к cookies и localStorage.
- **Секреты**: `SUPABASE_SERVICE_ROLE_KEY` и `OPENROUTER_API_KEY` используются
  только в Server API Routes и никогда не попадают в клиентский бандл.

Подробный отчёт пентеста — в конце выдачи.
