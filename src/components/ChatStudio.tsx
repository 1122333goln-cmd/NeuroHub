'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  Code2,
  Columns2,
  Copy,
  Cpu,
  Lightbulb,
  Lock,
  PenLine,
  Play,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import { PLANS, type PlanId } from '@/config/plans';
import { MODELS, type ModelDefinition } from '@/config/models';
import { useToast } from '@/components/Toaster';
import { Select, type SelectOption } from '@/components/Select';

interface SubscriptionInfo {
  plan: PlanId;
  email: string | null;
  budgetUsedUsd: number;
  budgetLimitUsd: number;
  requestsUsed: number;
  windowResetAt: string;
  planExpiresAt: string | null;
  isBlocked: boolean;
}

interface Reply {
  content: string;
  model: string;
  fallback: boolean;
  reason?: string | null;
  error?: string | null;
  streaming?: boolean;
}

interface Turn {
  id: string;
  user: string;
  a: Reply | null;
  b: Reply | null;
}

type Column = 'a' | 'b';

const FALLBACK_TEXT: Record<string, string> = {
  free_plan: 'Активен тариф Free — ответ сгенерирован бесплатной моделью.',
  budget_exhausted:
    'Лимит 5-часового окна исчерпан — запрос автоматически выполнен на бесплатной модели.',
  plan_expired:
    'Срок действия тарифа истёк — запрос автоматически выполнен на бесплатной модели.',
};

/** Быстрые подсказки на пустом экране: одна кнопка — готовый осмысленный запрос. */
interface Suggestion {
  icon: typeof Sparkles;
  title: string;
  hint: string;
  prompt: string;
}

const SUGGESTIONS: Suggestion[] = [
  {
    icon: Code2,
    title: 'React-компонент',
    hint: 'TSX + Tailwind',
    prompt:
      'Создай современный React-компонент (TSX + Tailwind): карточка профиля с аватаром, статусом и кнопкой действия. Выведи только код в блоке ```tsx.',
  },
  {
    icon: Wand2,
    title: 'Лендинг-секция',
    hint: 'HTML / CSS',
    prompt:
      'Сделай адаптивную hero-секцию лендинга на чистом HTML и CSS с градиентным фоном и кнопкой. Выведи готовый HTML в блоке ```html для Live Preview.',
  },
  {
    icon: PenLine,
    title: 'Текст и контент',
    hint: 'Копирайтинг',
    prompt:
      'Напиши цепляющее описание продукта в 3 абзаца: заголовок, суть и призыв к действию.',
  },
  {
    icon: Lightbulb,
    title: 'Разбор задачи',
    hint: 'Пошагово',
    prompt:
      'Объясни пошагово, как подойти к решению задачи, и дай практический план действий.',
  },
];

export function ChatStudio() {
  const { error: toastError, info: toastInfo } = useToast();

  const [sub, setSub] = useState<SubscriptionInfo | null>(null);
  const [guest, setGuest] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState(false);
  const [modelA, setModelA] = useState('');
  const [modelB, setModelB] = useState('');
  // На мобильных диалог и превью показываются по очереди (переключатель).
  const [mobileView, setMobileView] = useState<'chat' | 'preview'>('chat');

  const chatIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  // Буфер «живого» текста стриминга + запланированный кадр перерисовки.
  const streamBufRef = useRef<Map<string, Partial<Reply>>>(new Map());
  const rafRef = useRef<number | null>(null);

  // --- Загрузка подписки и доступных моделей -------------------------------
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/user/subscription', { credentials: 'include' });

        // 401 => гость. Не ошибка: показываем интерфейс для просмотра,
        // но запросы к ИИ требуют регистрации.
        if (res.status === 401) {
          if (!active) return;
          setGuest(true);
          setModelA(MODELS[MODELS.length - 1].id);
          setModelB(MODELS[0].id);
          return;
        }

        const data = (await res.json()) as {
          subscription?: SubscriptionInfo;
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !data.subscription) {
          setLoadError(data.error?.message ?? 'Не удалось загрузить подписку.');
          return;
        }
        setSub(data.subscription);
        const models = PLANS[data.subscription.plan].models;
        const paid = models.filter((m) => !m.isFree);
        setModelA((paid[paid.length - 1] ?? models[models.length - 1]).id);
        setModelB((paid[0] ?? models[0]).id);
      } catch {
        if (active) setLoadError('Ошибка сети при загрузке подписки.');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // --- Автопрокрутка --------------------------------------------------------
  // Во время стриминга (busy) скроллим мгновенно: плавная анимация на каждый
  // токен создаёт очередь анимаций и «дёргает» длинные диалоги.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: busy ? 'auto' : 'smooth' });
  }, [turns, busy]);

  // Авто-высота поля ввода: растёт под набранный текст и упирается в максимум.
  useEffect(() => {
    const ta = composerRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 176)}px`;
  }, [input]);

  // Гостю показываем весь каталог моделей (только для просмотра).
  const availableModels: ModelDefinition[] = useMemo(
    () => (sub ? PLANS[sub.plan].models : MODELS),
    [sub],
  );

  // Опции для выпадающего списка моделей (бесплатные помечаем бейджем).
  const modelOptions: SelectOption[] = useMemo(
    () =>
      availableModels.map((model) => ({
        value: model.id,
        label: model.label,
        badge: model.isFree ? 'free' : undefined,
      })),
    [availableModels],
  );

  // --- Извлечение Artifact (HTML/CSS/JS) из последнего ответа ---------------
  const artifact = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i -= 1) {
      const turn = turns[i];
      const reply = turn.a ?? turn.b;
      if (reply?.content) {
        const found = extractArtifact(reply.content);
        if (found) return found;
      }
    }
    return null;
  }, [turns]);

  function patch(turnId: string, column: Column, partial: Partial<Reply>) {
    setTurns((prev) =>
      prev.map((turn) => {
        if (turn.id !== turnId) return turn;
        const current = turn[column];
        if (!current) return turn;
        return { ...turn, [column]: { ...current, ...partial } };
      }),
    );
  }

  /*
   * Патч «живого» ответа во время стриминга. Сетевой поток приходит быстрее
   * кадров, и если обновлять состояние на КАЖДЫЙ токен, React пересобирает всю
   * студию десятки-сотни раз в секунду — на длинном диалоге интерфейс «залипает».
   * Поэтому правки копятся в буфере и применяются не чаще одного раза за кадр
   * (rAF): итоговый текст тот же, а лишних ререндеров нет.
   */
  function patchStream(turnId: string, column: Column, partial: Partial<Reply>) {
    streamBufRef.current.set(`${turnId}:${column}`, partial);
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const batch = streamBufRef.current;
      streamBufRef.current = new Map();
      setTurns((prev) =>
        prev.map((turn) => {
          const nextA = batch.get(`${turn.id}:a`);
          const nextB = batch.get(`${turn.id}:b`);
          if (!nextA && !nextB) return turn;
          return {
            ...turn,
            a: nextA && turn.a ? { ...turn.a, ...nextA } : turn.a,
            b: nextB && turn.b ? { ...turn.b, ...nextB } : turn.b,
          };
        }),
      );
    });
  }

  async function send() {
    const text = input.trim();
    if (guest || !text || busy || !sub) return;

    setInput('');
    setBusy(true);

    const turnId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `turn_${Date.now()}`;

    // Полная память диалога: все предыдущие пары user/assistant + новый запрос.
    const history: Array<{ role: string; content: string }> = [];
    for (const turn of turns) {
      history.push({ role: 'user', content: turn.user });
      const reply = turn.a ?? turn.b;
      if (reply?.content) history.push({ role: 'assistant', content: reply.content });
    }
    history.push({ role: 'user', content: text });

    const columns: Array<{ key: Column; model: string }> = compare
      ? [
          { key: 'a', model: modelA },
          { key: 'b', model: modelB },
        ]
      : [{ key: 'a', model: modelA }];

    const emptyReply = (model: string): Reply => ({
      content: '',
      model,
      fallback: false,
      reason: null,
      error: null,
      streaming: true,
    });

    setTurns((prev) => [
      ...prev,
      {
        id: turnId,
        user: text,
        a: columns.some((c) => c.key === 'a') ? emptyReply(modelA) : null,
        b: columns.some((c) => c.key === 'b') ? emptyReply(modelB) : null,
      },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    const results: Array<{ column: Column; reply: Reply }> = [];

    // Режим сравнения запускает ДВЕ модели одновременно.
    // Каждый запрос проходит полный цикл авторизации и списания на сервере,
    // поэтому «двойной» запуск списывает лимит корректно за каждую модель.
    await Promise.all(
      columns.map(async ({ key, model }) => {
        const reply: Reply = emptyReply(model);
        try {
          await streamCompletion(model, history, controller.signal, {
            onMeta: (meta) => {
              reply.model = meta.modelUsed;
              reply.fallback = meta.fallback;
              reply.reason = meta.reason;
              patch(turnId, key, {
                model: meta.modelUsed,
                fallback: meta.fallback,
                reason: meta.reason,
              });
            },
            onDelta: (fullText) => {
              reply.content = fullText;
              // Батчинг по кадру: не перерисовываем студию на каждый токен.
              patchStream(turnId, key, { content: fullText });
            },
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : 'Ошибка выполнения запроса.';
          reply.error = message;
          reply.streaming = false;
          patch(turnId, key, { error: message, streaming: false });
          toastError('Не удалось получить ответ', message);
        } finally {
          reply.streaming = false;
          if (!reply.error) patch(turnId, key, { streaming: false });
        }
        results.push({ column: key, reply });
      }),
    );

    abortRef.current = null;
    setBusy(false);

    // Сохранение истории в БД (RLS: только свои чаты/сообщения).
    await persistTurn(text, results.map((r) => r.reply));

    // Обновляем снимок лимитов после генерации.
    void refreshSubscription();
  }

  async function refreshSubscription() {
    try {
      const res = await fetch('/api/user/subscription', { credentials: 'include' });
      const data = (await res.json()) as { subscription?: SubscriptionInfo };
      if (res.ok && data.subscription) setSub(data.subscription);
    } catch {
      // не критично
    }
  }

  async function persistTurn(userText: string, replies: Reply[]) {
    try {
      // Клиент Supabase нужен только для сохранения истории — грузим его
      // отдельным чанком, чтобы не утяжелять первый кадр студии.
      const { createSupabaseBrowserClient } = await import('@/lib/supabase/client');
      const supabase = createSupabaseBrowserClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      let chatId = chatIdRef.current;
      if (!chatId) {
        const { data, error } = await supabase
          .from('chats')
          .insert({ user_id: user.id, title: userText.slice(0, 60) })
          .select('id')
          .single();
        if (error || !data) return;
        chatId = data.id as string;
        chatIdRef.current = chatId;
      }

      const rows = [
        { chat_id: chatId, user_id: user.id, role: 'user', content: userText },
        ...replies
          .filter((r) => r.content)
          .map((r) => ({
            chat_id: chatId,
            user_id: user.id,
            role: 'assistant',
            content: r.content,
            model: r.model,
            fallback_active: r.fallback,
          })),
      ];

      await supabase.from('messages').insert(rows);
    } catch {
      // История не критична для работы студии.
    }
  }

  function stop() {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    toastInfo('Генерация остановлена');
  }

  // Подсказка заполняет поле и ставит курсор — пользователь может дописать своё.
  function applySuggestion(prompt: string) {
    setInput(prompt);
    requestAnimationFrame(() => composerRef.current?.focus());
  }

  if (loadError && !guest) {
    return (
      <div className="container-page py-20">
        <div className="card animate-pop-in mx-auto max-w-lg p-8 text-center">
          <span className="icon-bubble mx-auto border-yellow-400/30 bg-yellow-500/10 text-yellow-300">
            <AlertTriangle size={20} />
          </span>
          <h2 className="mt-4 text-lg font-semibold">Не удалось открыть студию</h2>
          <p className="mt-2 text-sm text-zinc-400">{loadError}</p>
        </div>
      </div>
    );
  }

  // Скелетон повторяет силуэт студии — при загрузке нет «прыжка» макета.
  if (!sub && !guest) {
    return (
      <div className="flex flex-1 flex-col">
        <div className="sticky top-16 z-30 border-b border-white/[0.06] bg-ink-950/90">
          <div className="container-page flex flex-col gap-3 py-3 lg:flex-row lg:items-center">
            <div className="skeleton h-11 w-full lg:max-w-xs" />
            <div className="skeleton h-11 w-36" />
            <div className="skeleton h-5 w-40 lg:ml-auto" />
          </div>
        </div>
        <div className="container-page grid flex-1 gap-4 py-4 lg:grid-cols-2 lg:gap-5 lg:py-5">
          <div className="space-y-5">
            <div className="skeleton ml-auto h-16 w-2/3" />
            <div className="skeleton h-32 w-full rounded-2xl" />
            <div className="skeleton h-40 w-full rounded-2xl" />
          </div>
          <div className="skeleton hidden h-[64vh] w-full rounded-2xl lg:block" />
        </div>
      </div>
    );
  }

  const plan = sub ? PLANS[sub.plan] : PLANS.free;
  const budgetLeft = sub ? Math.max(0, sub.budgetLimitUsd - sub.budgetUsedUsd) : 0;

  return (
    <div className="flex flex-1 flex-col">
      {/* Панель управления --------------------------------------------------- */}
      <div className="sticky top-16 z-30 animate-fade-in border-b border-white/[0.06] bg-ink-950/90">
        <div className="container-page flex flex-col gap-3 py-3 lg:flex-row lg:items-center">
          <div className="flex min-w-0 items-center gap-2">
            <Cpu size={16} className="hidden shrink-0 text-accent-400 sm:block" />
            <Select
              value={modelA}
              onChange={setModelA}
              options={modelOptions}
              ariaLabel="Модель"
              disabled={busy || guest}
              className="min-w-0 flex-1 lg:max-w-xs"
            />

            <button
              type="button"
              onClick={() => setCompare((v) => !v)}
              className={`${compare ? 'btn-primary' : 'btn-ghost'} shrink-0 px-3 sm:px-4`}
              disabled={busy || guest}
            >
              <Columns2 size={16} />
              <span className="hidden sm:inline">Режим сравнения</span>
              <span className="sm:hidden">Сравнить</span>
            </button>
          </div>

          {compare && (
            <Select
              value={modelB}
              onChange={setModelB}
              options={modelOptions}
              ariaLabel="Вторая модель для сравнения"
              disabled={busy || guest}
              className="animate-fade-in min-w-0 lg:max-w-xs"
            />
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-zinc-500 lg:ml-auto">
            {guest ? (
              <span className="badge border-yellow-500/40 bg-yellow-500/10 text-yellow-300">
                Гостевой режим
              </span>
            ) : (
              <>
                <span className="badge">{plan.name}</span>
                {sub!.plan === 'free' ? (
                  <span>{sub!.requestsUsed} / 25 запросов в окне</span>
                ) : (
                  <span>
                    Остаток окна: ${budgetLeft.toFixed(4)} из ${sub!.budgetLimitUsd.toFixed(2)}
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Гостевая плашка ----------------------------------------------------- */}
      {guest && (
        <div className="animate-fade-in border-b border-yellow-500/20 bg-yellow-500/[0.08]">
          <div className="container-page flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
            <p className="flex items-start gap-2 text-[13px] leading-relaxed text-yellow-100/90 sm:text-sm">
              <Lock size={16} className="mt-0.5 shrink-0 text-yellow-300" />
              <span>
                Гостевой режим: интерфейс открыт для просмотра. Чтобы отправлять запросы к
                ИИ и сохранять историю — войдите или создайте аккаунт.
              </span>
            </p>
            <div className="flex items-center gap-2 sm:ml-auto sm:shrink-0">
              <Link href="/login?next=/chat" className="btn-ghost flex-1 sm:flex-none">
                Войти
              </Link>
              <Link
                href="/login?mode=signup&next=/chat"
                className="btn-primary flex-1 sm:flex-none"
              >
                Зарегистрироваться
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Переключатель колонок на мобильных --------------------------------- */}
      <div className="container-page animate-fade-in pt-4 lg:hidden">
        <div className="flex gap-1 rounded-xl border border-white/[0.08] bg-ink-900/70 p-1">
          <button
            type="button"
            onClick={() => setMobileView('chat')}
            aria-pressed={mobileView === 'chat'}
            className={`btn min-h-[38px] flex-1 border border-transparent py-2 ${
              mobileView === 'chat'
                ? 'bg-gradient-to-b from-white/[0.12] to-white/[0.05] text-zinc-100 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.12)]'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Диалог
          </button>
          <button
            type="button"
            onClick={() => setMobileView('preview')}
            aria-pressed={mobileView === 'preview'}
            className={`btn min-h-[38px] flex-1 border border-transparent py-2 ${
              mobileView === 'preview'
                ? 'bg-gradient-to-b from-white/[0.12] to-white/[0.05] text-zinc-100 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.12)]'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Превью
            {artifact && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent-400" />
            )}
          </button>
        </div>
      </div>

      {/* Рабочая область ----------------------------------------------------- */}
      <div className="container-page grid flex-1 gap-4 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-5 lg:py-5">
        {/* Колонка 1: диалог */}
        <div
          className={`min-w-0 flex-col ${mobileView === 'chat' ? 'flex' : 'hidden lg:flex'} animate-fade-up`}
        >
          <div
            ref={scrollRef}
            className="scroll-area h-[54vh] min-h-[300px] space-y-5 overflow-y-auto pr-1 lg:h-[64vh]"
          >
            {turns.length === 0 && (
              <div className="animate-fade-up space-y-4">
                <div className="card p-6 text-center sm:p-8">
                  <span className="icon-bubble mx-auto mb-3">
                    <Sparkles size={18} />
                  </span>
                  {guest ? (
                    <>
                      <h2 className="text-base font-semibold text-zinc-100">
                        Войдите, чтобы начать диалог
                      </h2>
                      <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-zinc-500">
                        Гостевой режим открыт для просмотра. Создайте аккаунт, чтобы
                        общаться с моделями и видеть результат в Live Preview.
                      </p>
                    </>
                  ) : (
                    <>
                      <h2 className="text-base font-semibold text-zinc-100">
                        Чем помочь сегодня?
                      </h2>
                      <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-zinc-500">
                        Задайте вопрос или попросите код — ответ моделей появится здесь, а
                        готовый HTML откроется справа в изолированном окне.
                      </p>
                    </>
                  )}
                </div>

                {!guest && (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {SUGGESTIONS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.title}
                          type="button"
                          onClick={() => applySuggestion(item.prompt)}
                          className="card card-hover flex items-start gap-3 p-3.5 text-left"
                        >
                          <span className="icon-bubble h-9 w-9 rounded-lg">
                            <Icon size={16} />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-zinc-200">
                              {item.title}
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-zinc-500">
                              {item.hint}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {turns.map((turn) => (
              <div key={turn.id} className="animate-fade-up space-y-4">
                <div className="flex items-start justify-end gap-2.5">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md border border-accent-400/25 bg-accent-500/[0.16] px-4 py-2.5 text-sm leading-relaxed text-zinc-100 shadow-glass">
                    {turn.user}
                  </div>
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.05] text-[11px] font-semibold text-zinc-300">
                    Я
                  </span>
                </div>

                <div className={turn.a && turn.b ? 'grid gap-4 sm:grid-cols-2' : ''}>
                  {(['a', 'b'] as const).map((key) =>
                    turn[key] ? (
                      <ReplyBlock
                        key={key}
                        reply={turn[key]!}
                        caption={key === 'b' && turn.a ? 'Модель B' : undefined}
                      />
                    ) : null,
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Поле ввода */}
          <div className="safe-bottom mt-3">
            <div className="composer flex items-end gap-2 p-2">
              <textarea
                ref={composerRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                disabled={busy || guest}
                placeholder={
                  guest
                    ? 'Гостевой режим — войдите, чтобы отправлять сообщения…'
                    : 'Спросите что угодно или опишите задачу…'
                }
                className="max-h-44 min-w-0 flex-1 resize-none bg-transparent px-3 py-2.5 text-base leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none sm:text-sm"
              />
              {guest ? (
                <Link
                  href="/login?mode=signup&next=/chat"
                  className="btn-primary shrink-0 px-3 sm:px-4"
                >
                  <Lock size={16} />
                  <span className="hidden sm:inline">Войти, чтобы использовать ИИ</span>
                  <span className="sm:hidden">Войти</span>
                </Link>
              ) : busy ? (
                <button
                  type="button"
                  onClick={stop}
                  aria-label="Остановить генерацию"
                  className="btn-ghost shrink-0 px-3 sm:px-4"
                >
                  <Square size={16} />
                  <span className="hidden sm:inline">Стоп</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void send()}
                  disabled={!input.trim()}
                  aria-label="Отправить"
                  className="btn-primary h-11 w-11 shrink-0 rounded-full p-0"
                >
                  <ArrowUp size={18} />
                </button>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3 text-xs text-zinc-600">
              <span className="hidden sm:inline">
                Enter — отправить, Shift + Enter — новая строка
              </span>
              <span className="sm:hidden">Enter — отправить</span>
              {compare && <span className="shrink-0">Сравнение: 2 модели, лимит ×2</span>}
            </div>
          </div>
        </div>

        {/* Колонка 2: Live Preview / Artifacts */}
        <div
          className={`min-w-0 flex-col ${mobileView === 'preview' ? 'flex' : 'hidden lg:flex'} animate-fade-up`}
          style={{ animationDelay: '90ms' }}
        >
          <div className="card flex h-[54vh] min-h-[300px] flex-col overflow-hidden lg:h-[64vh]">
            <div className="flex items-center gap-2 border-b border-white/[0.07] px-3 py-2.5 sm:px-4">
              <span className="flex h-6 w-6 items-center justify-center rounded-md border border-accent-400/30 bg-accent-500/10 text-accent-300">
                <Play size={12} />
              </span>
              <span className="text-sm font-medium">Live Preview</span>
              <span className="ml-auto hidden text-xs text-zinc-600 sm:inline">
                sandbox: allow-scripts
              </span>
            </div>

            {artifact ? (
              <iframe
                // Строго изолированная песочница: allow-scripts БЕЗ allow-same-origin.
                // Документ получает уникальный opaque-origin => нет доступа к cookies,
                // localStorage и DOM родительской страницы (защита от XSS).
                sandbox="allow-scripts allow-modals allow-forms allow-popups"
                referrerPolicy="no-referrer"
                title="Предпросмотр сгенерированного кода"
                srcDoc={buildPreviewDocument(artifact.html)}
                className="h-full w-full flex-1 animate-fade-in bg-white"
              />
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-zinc-600">
                Здесь автоматически запустится HTML/CSS/JS-код, сгенерированный моделью.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Блок ответа модели с плашкой Auto-Fallback                                 */
/* -------------------------------------------------------------------------- */
// memo: во время стриминга перерисовывается только «живой» блок ответа —
// завершённые ответы в длинном диалоге не пересчитываются на каждый токен.
const ReplyBlock = memo(function ReplyBlock({ reply, caption }: { reply: Reply; caption?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(reply.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Буфер обмена может быть недоступен — молча пропускаем.
    }
  }

  return (
    <div className="group animate-pop-in space-y-2">
      {reply.fallback && (
        <div className="flex items-start gap-2 rounded-xl border border-yellow-500/30 bg-yellow-500/[0.12] px-3 py-2 text-xs text-yellow-200">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>
            {FALLBACK_TEXT[reply.reason ?? ''] ??
              'Сработал Auto-Fallback на бесплатную модель.'}
          </span>
        </div>
      )}

      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-accent-400/30 bg-gradient-to-b from-accent-500/25 to-accent-500/[0.06] text-accent-300">
          <Sparkles size={14} />
        </span>

        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex items-center gap-2">
            {caption && <span className="text-xs font-medium text-zinc-500">{caption}</span>}
            <span className="badge">{reply.model}</span>
            {reply.content && !reply.error && (
              <button
                type="button"
                onClick={() => void copy()}
                aria-label="Скопировать ответ"
                className="ml-auto rounded-lg p-1.5 text-zinc-500 transition-all duration-200 hover:bg-white/[0.08] hover:text-zinc-200 sm:opacity-0 sm:group-hover:opacity-100"
              >
                {copied ? (
                  <Check size={14} className="text-accent-300" />
                ) : (
                  <Copy size={14} />
                )}
              </button>
            )}
          </div>

          <div className="card rounded-2xl rounded-tl-md p-3.5 transition-colors duration-300 hover:border-white/[0.12] sm:p-4">
            {reply.error ? (
              <p className="text-sm text-rose-300">{reply.error}</p>
            ) : reply.content ? (
              <div
                className={`whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-200 ${
                  reply.streaming ? 'caret' : ''
                }`}
              >
                {reply.content}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-sm text-zinc-500">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/20 border-t-accent-400" />
                Думаю…
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*  Стриминг ответа шлюза                                                      */
/* -------------------------------------------------------------------------- */
interface StreamMeta {
  fallback: boolean;
  modelUsed: string;
  reason: string | null;
}

async function streamCompletion(
  model: string,
  messages: Array<{ role: string; content: string }>,
  signal: AbortSignal,
  handlers: {
    onMeta: (meta: StreamMeta) => void;
    onDelta: (fullText: string) => void;
  },
): Promise<void> {
  const response = await fetch('/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    signal,
    body: JSON.stringify({ model, messages, stream: true }),
  });

  handlers.onMeta({
    fallback: response.headers.get('X-Fallback-Active') === 'true',
    modelUsed: response.headers.get('X-Model-Used') ?? model,
    reason: response.headers.get('X-Fallback-Reason'),
  });

  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(data?.error?.message ?? `Ошибка запроса (HTTP ${response.status})`);
  }

  if (!response.body) throw new Error('Пустой ответ от сервера.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    let index: number;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line.startsWith('data:')) continue;

      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;

      try {
        const json = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = json.choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          text += delta;
          handlers.onDelta(text);
        }
      } catch {
        // Частичный/служебный чанк — пропускаем.
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Artifacts                                                                  */
/* -------------------------------------------------------------------------- */
function extractArtifact(content: string): { html: string; language: string } | null {
  const fence = /```([a-zA-Z0-9]*)\r?\n([\s\S]*?)```/g;
  const blocks: Array<{ language: string; code: string }> = [];

  let match: RegExpExecArray | null;
  while ((match = fence.exec(content)) !== null) {
    blocks.push({ language: (match[1] || '').toLowerCase(), code: match[2] });
  }

  for (const block of blocks) {
    if (['html', 'htm'].includes(block.language)) return { html: block.code, language: 'html' };
  }
  for (const block of blocks) {
    if (['svg'].includes(block.language)) {
      return { html: `<html><body style="margin:0">${block.code}</body></html>`, language: 'svg' };
    }
  }
  for (const block of blocks) {
    if (/<!DOCTYPE html|<html|<body|<style|<script|<div|<canvas/i.test(block.code)) {
      return { html: block.code, language: block.language || 'html' };
    }
  }

  return null;
}

function buildPreviewDocument(html: string): string {
  if (/<html[\s>]/i.test(html)) return html;

  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>body{font-family:ui-sans-serif,system-ui,sans-serif;margin:16px;color:#111}</style>
</head>
<body>
${html}
</body>
</html>`;
}
