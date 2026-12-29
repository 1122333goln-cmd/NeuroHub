import { NextResponse, type NextRequest } from 'next/server';
import {
  MAX_REQUESTS_PER_WINDOW,
  MAX_TOKENS_LIMIT,
  RATE_LIMIT_PER_MINUTE,
  type PlanId,
} from '@/config/plans';
import {
  FREE_MODEL_ID,
  isModelAllowedForPlan,
  modelIdsForPlan,
} from '@/config/models';
import { authenticateApiRequest } from '@/lib/auth-api';
import {
  computeCostUsd,
  estimateTokens,
  estimateUsageFromText,
  routeModel,
  type TokenUsage,
} from '@/lib/billing';
import { checkRateLimit } from '@/lib/rate-limit';
import { getClientIp, isTrustedMutation } from '@/lib/security';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  chatCompletionRequestSchema,
  formatZodError,
} from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, x-api-key',
  'Access-Control-Max-Age': '86400',
};

const OPENROUTER_BASE_URL =
  process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1';

/**
 * Запас к pre-flight оценке стоимости токенов: эвристика «4 символа = токен»
 * занижает кириллицу и код, поэтому берём оценку с запасом — так один запрос
 * гарантированно не перепрыгнет остаток бюджета окна/месяца.
 */
const PREFLIGHT_SAFETY_FACTOR = 1.5;

function jsonError(
  message: string,
  status: number,
  extraHeaders: Record<string, string> = {},
) {
  return NextResponse.json(
    { error: { message, type: 'invalid_request_error', code: status } },
    { status, headers: { ...CORS_HEADERS, ...extraHeaders } },
  );
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: NextRequest) {
  try {
    // -----------------------------------------------------------------------
    // 0. ГРУБАЯ ЗАЩИТА ДО АУТЕНТИФИКАЦИИ (DoS / перебор ключей)
    // -----------------------------------------------------------------------
    // Лимит по IP стоит ДО поиска ключа в БД: иначе анонимный клиент мог бы
    // бесконечно долбить шлюз недействительными ключами и грузить базу.
    const ip = getClientIp(request);
    const ipLimit = await checkRateLimit(`ip:${ip}`, 120);
    if (!ipLimit.allowed) {
      return jsonError('Слишком много запросов с вашего адреса.', 429, {
        'Retry-After': String(ipLimit.retryAfterSeconds),
      });
    }

    // Тело чат-запроса ограничено (zod лимитирует 400k символов промпта);
    // 1 МБ отсекает «мега-тела» ещё до парсинга JSON в память.
    const declaredLength = Number(request.headers.get('content-length') ?? '0');
    if (Number.isFinite(declaredLength) && declaredLength > 1_000_000) {
      return jsonError('Тело запроса слишком большое.', 413);
    }

    // -----------------------------------------------------------------------
    // 1. АУТЕНТИФИКАЦИЯ (ключ sk-ai-… ИЛИ cookie-сессия студии)
    // -----------------------------------------------------------------------
    const auth = await authenticateApiRequest(request);
    if (!auth) {
      return jsonError('Недействительный или отсутствующий API-ключ.', 401);
    }

    // CSRF: запрос по cookie-сессии тратит бюджет пользователя, поэтому
    // принимаем его только со своего origin. Запросы по Bearer-ключу (сторонние
    // OpenAI-совместимые клиенты) Origin не шлют и CSRF не подвержены.
    if (auth.method === 'session' && !isTrustedMutation(request)) {
      return jsonError('Запрос отклонён (недоверенный origin).', 403);
    }

    const { userId, subscription } = auth;

    if (subscription.is_blocked) {
      return jsonError('Аккаунт заблокирован. Обратитесь в поддержку.', 403);
    }

    // -----------------------------------------------------------------------
    // 2. ОПРЕДЕЛЕНИЕ ЭФФЕКТИВНОГО ТАРИФА (истёк срок действия -> fallback)
    // -----------------------------------------------------------------------
    const expiresAt = subscription.plan_expires_at
      ? new Date(subscription.plan_expires_at).getTime()
      : null;
    const planExpired = expiresAt !== null && expiresAt <= Date.now();
    const effectivePlan: PlanId =
      planExpired && subscription.plan !== 'free' ? 'free' : subscription.plan;

    // -----------------------------------------------------------------------
    // 3. RATE LIMITING (20 req/min для free/lite, 60 для pro/ultra)
    // -----------------------------------------------------------------------
    const rateLimit = await checkRateLimit(
      `user:${userId}`,
      RATE_LIMIT_PER_MINUTE[effectivePlan],
    );
    if (!rateLimit.allowed) {
      return jsonError(
        `Слишком много запросов. Повторите через ${rateLimit.retryAfterSeconds} с.`,
        429,
        {
          'Retry-After': String(rateLimit.retryAfterSeconds),
          'X-RateLimit-Limit': String(rateLimit.limit),
          'X-RateLimit-Remaining': '0',
        },
      );
    }

    // -----------------------------------------------------------------------
    // 4. ВАЛИДАЦИЯ ВХОДНОГО JSON (Zod, max_tokens <= 4096)
    // -----------------------------------------------------------------------
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return jsonError('Тело запроса должно быть корректным JSON.', 400);
    }

    const parsed = chatCompletionRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonError(formatZodError(parsed.error), 422);
    }
    const input = parsed.data;

    // -----------------------------------------------------------------------
    // 5. ПРОВЕРКА ДОСТУПНОСТИ МОДЕЛИ ДЛЯ ТАРИФА
    //    (тариф free сюда не доходит — его перекрывает Auto-Fallback ниже)
    // -----------------------------------------------------------------------
    if (
      effectivePlan !== 'free' &&
      !isModelAllowedForPlan(input.model, effectivePlan)
    ) {
      return jsonError(
        `Модель "${input.model}" недоступна на тарифе ${effectivePlan}. Доступные модели: ${modelIdsForPlan(
          effectivePlan,
        ).join(', ')}.`,
        403,
      );
    }

    // -----------------------------------------------------------------------
    // 6. БЕСШОВНЫЙ AUTO-FALLBACK
    //    free ИЛИ исчерпан лимит окна -> молча меняем модель на бесплатную,
    //    СОХРАНЯЯ весь массив messages (память диалога не теряется).
    // -----------------------------------------------------------------------
    const decision = routeModel(
      input.model,
      effectivePlan,
      subscription.budget_used_usd,
      subscription.budget_limit_usd,
      subscription.monthly_budget_used_usd,
      subscription.monthly_budget_limit_usd,
    );

    if (planExpired && decision.reason === null) {
      decision.reason = 'plan_expired';
    }

    // Предварительная проверка лимита запросов окна (UX-уровень; финальная
    // защита — атомарная RPC consume_budget с блокировкой строки).
    const maxRequests = MAX_REQUESTS_PER_WINDOW[effectivePlan];
    if (subscription.requests_used >= maxRequests) {
      return jsonError(
        `Лимит ${maxRequests} запросов на 5-часовое окно исчерпан.`,
        429,
        { 'X-Window-Reset-At': subscription.window_reset_at },
      );
    }

    // -----------------------------------------------------------------------
    // 6.1 PRE-FLIGHT ПРОВЕРКА СТОИМОСТИ ЗАПРОСА
    //     Списание бюджета идёт ПОСЛЕ ответа апстрима, поэтому один «мега-
    //     промпт» мог бы перепрыгнуть лимит окна/месяца и нанести сервису
    //     убыток. Оцениваем верхнюю границу заранее и, если она не влезает,
    //     переводим запрос на бесплатную модель.
    // -----------------------------------------------------------------------
    const promptText = input.messages.map((m) => m.content).join('\n');
    if (!decision.fallbackActive) {
      const maxOutputTokens =
        typeof input.max_tokens === 'number' ? input.max_tokens : MAX_TOKENS_LIMIT;
      const estimatedCost =
        computeCostUsd(
          decision.model,
          estimateTokens(promptText),
          maxOutputTokens,
        ) * PREFLIGHT_SAFETY_FACTOR;
      if (estimatedCost > 0) {
        const remainingWindow =
          subscription.budget_limit_usd - subscription.budget_used_usd;
        const monthlyLimited = subscription.monthly_budget_limit_usd > 0;
        const remainingMonthly =
          subscription.monthly_budget_limit_usd - subscription.monthly_budget_used_usd;
        if (
          estimatedCost > remainingWindow ||
          (monthlyLimited && estimatedCost > remainingMonthly)
        ) {
          decision.model = FREE_MODEL_ID;
          decision.fallbackActive = true;
          decision.reason =
            monthlyLimited && estimatedCost > remainingMonthly
              ? 'monthly_exhausted'
              : 'budget_exhausted';
        }
      }
    }

    // -----------------------------------------------------------------------
    // 7. СБОРКА ЗАПРОСА К АПСТРИМУ (OpenRouter, строго с сервера)
    // -----------------------------------------------------------------------
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return jsonError('AI-провайдер не сконфигурирован на сервере.', 500);
    }

    const stream = input.stream === true;

    const upstreamPayload: Record<string, unknown> = {
      model: decision.model,
      messages: input.messages,
      stream,
      usage: { include: true },
    };
    // Всегда ограничиваем объём ответа, даже если клиент не прислал max_tokens:
    // иначе апстрим мог бы сгенерировать сильно больше, чем оценил pre-flight,
    // и «перепрыгнуть» бюджет одним запросом.
    upstreamPayload.max_tokens =
      typeof input.max_tokens === 'number' ? input.max_tokens : MAX_TOKENS_LIMIT;
    if (typeof input.temperature === 'number') upstreamPayload.temperature = input.temperature;
    if (typeof input.top_p === 'number') upstreamPayload.top_p = input.top_p;
    if (typeof input.presence_penalty === 'number')
      upstreamPayload.presence_penalty = input.presence_penalty;
    if (typeof input.frequency_penalty === 'number')
      upstreamPayload.frequency_penalty = input.frequency_penalty;
    if (input.stop !== undefined) upstreamPayload.stop = input.stop;
    if (stream) upstreamPayload.stream_options = { include_usage: true };

    // Бесплатные модели OpenRouter часто отвечают 429 (общий пул провайдера),
    // 503/502 — делаем несколько попыток с нарастающей паузой. Отклонённый
    // запрос не тарифицируется, поэтому повтор безопасен.
    const upstreamUrl = `${OPENROUTER_BASE_URL}/chat/completions`;
    const baseHeaders: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000',
      'X-Title': process.env.NEXT_PUBLIC_SITE_NAME ?? 'NEUROHUB',
    };

    // Транзиентные ответы провайдера: имеет смысл и повторить, и подменить модель.
    const RETRYABLE_STATUS = new Set([408, 409, 429, 500, 502, 503, 520, 522, 524]);
    // Таймаут подключения/первого байта: «зависшая» модель не должна держать
    // запрос бесконечно.
    const CONNECT_TIMEOUT_MS = 60_000;
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    /** Один вызов апстрима с повторами при транзиентных статусах. */
    async function callUpstream(model: string, attempts: number): Promise<Response> {
      const body = JSON.stringify({ ...upstreamPayload, model });
      let response: Response | null = null;
      for (let attempt = 1; attempt <= attempts; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), CONNECT_TIMEOUT_MS);
        try {
          response = await fetch(upstreamUrl, {
            method: 'POST',
            headers: baseHeaders,
            body,
            cache: 'no-store',
            signal: controller.signal,
          });
        } catch (caught) {
          clearTimeout(timer);
          if (attempt >= attempts) throw caught;
          await sleep(attempt * 800);
          continue;
        }
        clearTimeout(timer);
        if (!RETRYABLE_STATUS.has(response.status) || attempt >= attempts) return response;
        await sleep(attempt * 800);
      }
      return response!;
    }

    let usedModel = decision.model;
    let upstream = await callUpstream(usedModel, 3);

    // Главная страховка от «Ошибка апстрим-провайдера»: если выбранная модель
    // перегружена у провайдера (особенно дешёвые/бесплатные с общим пулом),
    // молча переключаемся на Free Models Router — он сам подберёт доступную
    // бесплатную модель, и пользователь получит ответ вместо ошибки.
    if (!upstream.ok && RETRYABLE_STATUS.has(upstream.status) && usedModel !== FREE_MODEL_ID) {
      const fallback = await callUpstream(FREE_MODEL_ID, 2);
      if (fallback.ok && fallback.body) {
        upstream = fallback;
        usedModel = FREE_MODEL_ID;
        decision.fallbackActive = true;
        decision.reason = 'upstream_unavailable';
      }
    }

    const responseHeaders: Record<string, string> = {
      ...CORS_HEADERS,
      'X-Model-Requested': input.model,
      'X-Model-Used': usedModel,
      'X-Fallback-Active': decision.fallbackActive ? 'true' : 'false',
      'X-Plan': effectivePlan,
      'X-RateLimit-Limit': String(rateLimit.limit),
      'X-RateLimit-Remaining': String(rateLimit.remaining),
    };
    if (decision.reason) responseHeaders['X-Fallback-Reason'] = decision.reason;

    if (!upstream.ok || !upstream.body) {
      const detail = await safeReadText(upstream);
      return NextResponse.json(
        {
          error: {
            message: 'Модель провайдера сейчас недоступна. Попробуйте ещё раз или смените модель.',
            type: 'upstream_error',
            code: upstream.status,
            detail,
          },
        },
        { status: 502, headers: responseHeaders },
      );
    }

    // -----------------------------------------------------------------------
    // 8A. СТРИМИНГ: проксируем поток и списываем бюджет ПОСЛЕ завершения.
    // -----------------------------------------------------------------------
    if (stream) {
      const readable = new ReadableStream<Uint8Array>({
        async start(controller) {
          const reader = upstream.body!.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let usage: TokenUsage | null = null;
          let completionText = '';

          // Idle-таймаут потока: если апстрим молчит дольше STREAM_IDLE_MS,
          // обрываем — иначе интерфейс «зависает» в вечном ожидании ответа.
          const STREAM_IDLE_MS = 90_000;
          const idleAbort = new AbortController();
          let idleTimer: ReturnType<typeof setTimeout> = setTimeout(
            () => idleAbort.abort(),
            STREAM_IDLE_MS,
          );
          const idleReject = new Promise<never>((_, reject) => {
            idleAbort.signal.addEventListener('abort', () =>
              reject(new Error('upstream_stream_idle_timeout')),
            );
          });
          const bumpIdle = () => {
            clearTimeout(idleTimer);
            idleTimer = setTimeout(() => idleAbort.abort(), STREAM_IDLE_MS);
          };

          try {
            for (;;) {
              const { done, value } = await Promise.race([reader.read(), idleReject]);
              if (done) break;
              bumpIdle();
              controller.enqueue(value);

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
                    usage?: { prompt_tokens?: number; completion_tokens?: number };
                    choices?: Array<{ delta?: { content?: string } }>;
                  };
                  if (json.usage) {
                    usage = {
                      promptTokens: json.usage.prompt_tokens ?? 0,
                      completionTokens: json.usage.completion_tokens ?? 0,
                    };
                  }
                  const delta = json.choices?.[0]?.delta?.content;
                  if (typeof delta === 'string') completionText += delta;
                } catch {
                  // частичный/битый чанк — игнорируем
                }
              }
            }
          } catch {
            // клиент разорвал соединение или сработал idle-таймаут —
            // списание всё равно доводим.
          } finally {
            clearTimeout(idleTimer);
            const finalUsage =
              usage ?? estimateUsageFromText(promptText, completionText);
            // Сначала закрываем поток для клиента, чтобы интерфейс не ждал
            // списание в БД, и только затем фиксируем расход.
            try {
              await reader.cancel();
            } catch {
              /* поток уже закрыт */
            }
            try {
              controller.close();
            } catch {
              /* уже закрыт */
            }
            try {
              await settleBudget(userId, usedModel, finalUsage, maxRequests);
            } catch {
              /* сбой списания не должен ломать ответ */
            }
          }
        },
      });

      // Обязательно отдаём корректный Content-Type потока: иначе клиент
      // считает ответ обычным JSON и падает на первой строке `data: {...}`.
      return new NextResponse(readable, {
        status: 200,
        headers: {
          ...responseHeaders,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    // -----------------------------------------------------------------------
    // 8B. ОБЫЧНЫЙ (не-стриминговый) ОТВЕТ
    // -----------------------------------------------------------------------
    const data = (await upstream.json()) as {
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      choices?: Array<{ message?: { content?: string } }>;
      [key: string]: unknown;
    };

    const usage: TokenUsage = data.usage
      ? {
          promptTokens: data.usage.prompt_tokens ?? 0,
          completionTokens: data.usage.completion_tokens ?? 0,
        }
      : estimateUsageFromText(
          promptText,
          data.choices?.[0]?.message?.content ?? '',
        );

    const settle = await settleBudget(userId, usedModel, usage, maxRequests);

    return NextResponse.json(data, {
      status: 200,
      headers: {
        ...responseHeaders,
        'X-Budget-Used-Usd': settle.budgetUsed.toFixed(6),
        'X-Budget-Limit-Usd': settle.budgetLimit.toFixed(6),
        'X-Window-Reset-At': settle.windowResetAt,
        'X-Monthly-Budget-Used-Usd': settle.monthlyBudgetUsed.toFixed(6),
        'X-Monthly-Budget-Limit-Usd': settle.monthlyBudgetLimit.toFixed(6),
        'X-Monthly-Reset-At': settle.monthlyResetAt,
      },
    });
  } catch (error) {
    console.error('[api/v1/chat/completions] unhandled', error);
    return jsonError('Внутренняя ошибка сервера.', 500);
  }
}

interface SettleResult {
  allowed: boolean;
  budgetUsed: number;
  budgetLimit: number;
  windowResetAt: string;
  monthlyBudgetUsed: number;
  monthlyBudgetLimit: number;
  monthlyResetAt: string;
}

/**
 * Атомарное списание бюджета через RPC consume_budget (SELECT … FOR UPDATE).
 * Именно этот вызов защищает от Race Condition при параллельных запросах.
 */
async function settleBudget(
  userId: string,
  modelId: string,
  usage: TokenUsage,
  maxRequests: number,
): Promise<SettleResult> {
  const cost = computeCostUsd(modelId, usage.promptTokens, usage.completionTokens);
  const admin = createSupabaseAdminClient();

  const { data, error } = await admin.rpc('consume_budget', {
    p_user_id: userId,
    p_cost: cost,
    p_max_requests: maxRequests,
  });

  if (error || !data) {
    console.error('[consume_budget] failed', error);
    return {
      allowed: false,
      budgetUsed: 0,
      budgetLimit: 0,
      windowResetAt: '',
      monthlyBudgetUsed: 0,
      monthlyBudgetLimit: 0,
      monthlyResetAt: '',
    };
  }

  const result = data as {
    allowed: boolean;
    budget_used_usd?: number;
    budget_limit_usd?: number;
    window_reset_at?: string;
    monthly_budget_used_usd?: number;
    monthly_budget_limit_usd?: number;
    monthly_reset_at?: string;
  };

  return {
    allowed: result.allowed,
    budgetUsed: Number(result.budget_used_usd ?? 0),
    budgetLimit: Number(result.budget_limit_usd ?? 0),
    windowResetAt: result.window_reset_at ?? '',
    monthlyBudgetUsed: Number(result.monthly_budget_used_usd ?? 0),
    monthlyBudgetLimit: Number(result.monthly_budget_limit_usd ?? 0),
    monthlyResetAt: result.monthly_reset_at ?? '',
  };
}

async function safeReadText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 2000);
  } catch {
    return '';
  }
}
