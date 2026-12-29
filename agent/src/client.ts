/**
 * Клиент к OpenAI-совместимому шлюзу NEUROHUB.
 *
 * Агент ходит на `POST /api/v1/chat/completions` (и `GET /api/v1/models`)
 * с личным ключом `sk-ai-…`. Сервер сам применяет тариф, rate limit и
 * Auto-Fallback на бесплатную модель — агент лишь читает служебные заголовки,
 * чтобы показать пользователю, какая модель реально ответила.
 */

export interface ChatConfig {
  /** Базовый URL сервиса, напр. http://localhost:3000 */
  baseUrl: string;
  /** Личный API-ключ sk-ai-… */
  apiKey: string;
  /** ID модели (см. src/config/models.ts в сервисе). */
  model: string;
  temperature?: number;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOutcome {
  content: string;
  modelUsed: string | null;
  modelRequested: string | null;
  fallbackActive: boolean;
  fallbackReason: string | null;
  plan: string | null;
}

export interface ModelInfo {
  id: string;
  label: string;
  vendor: string;
  isFree: boolean;
  contextWindow: number;
}

/** Снимок аккаунта: тариф, остаток 5-часового окна, использованные запросы. */
export interface AccountInfo {
  plan: string;
  planName: string;
  email: string | null;
  budgetUsedUsd: number;
  budgetLimitUsd: number;
  requestsUsed: number;
  requestsLimit: number;
  windowResetAt: string | null;
  planExpiresAt: string | null;
  isBlocked: boolean;
}

const MAX_OUTPUT_TOKENS = 4096;

async function readError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: { message?: string } };
    if (data?.error?.message) return data.error.message;
  } catch {
    /* не JSON */
  }
  try {
    const text = (await response.text()).slice(0, 500);
    if (text) return text;
  } catch {
    /* ignore */
  }
  return `HTTP ${response.status}`;
}

/** Читает SSE-поток и возвращает полный текст ответа модели. */
async function readStream(response: Response, onDelta?: (text: string) => void): Promise<string> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';

  // Страховка от «зависания»: если провайдер молчит дольше STREAM_IDLE_MS,
  // прекращаем ожидание — пользователь увидит то, что успело прийти, вместо
  // бесконечного спиннера.
  const STREAM_IDLE_MS = 120_000;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let idleReject: (reason: Error) => void = () => undefined;
  const idlePromise = new Promise<never>((_, reject) => {
    idleReject = reject;
  });
  const bumpIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(
      () => idleReject(new Error('Провайдер не отвечает: превышен таймаут ожидания.')),
      STREAM_IDLE_MS,
    );
  };
  bumpIdle();

  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), idlePromise]);
      if (done) break;
      bumpIdle();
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
            choices?: Array<{ delta?: { content?: string; reasoning?: string } }>;
          };
          const delta = json.choices?.[0]?.delta;
          if (!delta) continue;
          if (typeof delta.content === 'string' && delta.content) {
            content += delta.content;
            onDelta?.(delta.content);
          } else if (typeof delta.reasoning === 'string' && delta.reasoning) {
            // Модели-«мыслители» сначала стримят reasoning, а не content: показываем
            // его как активность, чтобы интерфейс не выглядел зависшим.
            onDelta?.(delta.reasoning);
          }
        } catch {
          /* частичный чанк — пропускаем */
        }
      }
    }
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    try {
      await reader.cancel();
    } catch {
      /* поток уже закрыт */
    }
  }
  return content;
}

export async function chatCompletion(
  cfg: ChatConfig,
  messages: ChatMessage[],
  onDelta?: (text: string) => void,
  signal?: AbortSignal,
): Promise<ChatOutcome> {
  let response: Response;
  try {
    response = await fetch(`${cfg.baseUrl}/api/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      signal,
      body: JSON.stringify({
        model: cfg.model,
        messages,
        stream: true,
        temperature: cfg.temperature ?? 0.2,
        max_tokens: MAX_OUTPUT_TOKENS,
      }),
    });
  } catch (error) {
    // Отмена пользователем — пробрасываем как есть, чтобы интерфейс отличил её от сбоя сети.
    if (error instanceof Error && error.name === 'AbortError') throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Не удалось подключиться к сервису ${cfg.baseUrl}: ${reason}`);
  }

  const outcome: ChatOutcome = {
    content: '',
    modelUsed: response.headers.get('X-Model-Used'),
    modelRequested: response.headers.get('X-Model-Requested'),
    fallbackActive: response.headers.get('X-Fallback-Active') === 'true',
    fallbackReason: response.headers.get('X-Fallback-Reason'),
    plan: response.headers.get('X-Plan'),
  };

  if (!response.ok || !response.body) {
    throw new Error(await readError(response));
  }

  const contentType = response.headers.get('Content-Type') ?? '';
  if (contentType.includes('text/event-stream')) {
    outcome.content = await readStream(response, onDelta);
  } else {
    // Апстрим не отдал поток — разбираем обычный JSON-ответ.
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    outcome.content = data.choices?.[0]?.message?.content ?? '';
  }

  return outcome;
}

export async function listModels(cfg: ChatConfig): Promise<ModelInfo[]> {
  let response: Response;
  try {
    response = await fetch(`${cfg.baseUrl}/api/v1/models`, {
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Не удалось подключиться к сервису ${cfg.baseUrl}: ${reason}`);
  }
  if (!response.ok) throw new Error(await readError(response));

  const data = (await response.json()) as {
    data?: Array<{
      id: string;
      label?: string;
      owned_by?: string;
      is_free?: boolean;
      context_window?: number;
    }>;
  };

  return (data.data ?? []).map((model) => ({
    id: model.id,
    label: model.label ?? model.id,
    vendor: model.owned_by ?? '',
    isFree: model.is_free === true,
    contextWindow: model.context_window ?? 0,
  }));
}

/** Данные аккаунта по личному ключу (для кабинета в приложении). */
export async function fetchAccount(cfg: ChatConfig): Promise<AccountInfo> {
  let response: Response;
  try {
    response = await fetch(`${cfg.baseUrl}/api/v1/account`, {
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Не удалось подключиться к сервису ${cfg.baseUrl}: ${reason}`);
  }
  if (!response.ok) throw new Error(await readError(response));

  const data = (await response.json()) as { account?: Partial<AccountInfo> };
  const account = data.account ?? {};
  return {
    plan: account.plan ?? 'free',
    planName: account.planName ?? String(account.plan ?? 'free'),
    email: account.email ?? null,
    budgetUsedUsd: Number(account.budgetUsedUsd ?? 0),
    budgetLimitUsd: Number(account.budgetLimitUsd ?? 0),
    requestsUsed: Number(account.requestsUsed ?? 0),
    requestsLimit: Number(account.requestsLimit ?? 0),
    windowResetAt: account.windowResetAt ?? null,
    planExpiresAt: account.planExpiresAt ?? null,
    isBlocked: Boolean(account.isBlocked),
  };
}
