import { MODELS, modelIdsForPlan, type ModelDefinition } from './models';

export const PLAN_IDS = ['free', 'lite', 'pro', 'ultra', 'dev'] as const;
export type PlanId = (typeof PLAN_IDS)[number];

/** Длительность лимитного окна (часы) — единая константа для всего сервиса. */
export const BUDGET_WINDOW_HOURS = 5;

/** Длительность действия оплаченного тарифа (дни). */
export const PLAN_DURATION_DAYS = 30;

/**
 * ФИНАНСОВАЯ ЗАЩИТА СЕРВИСА.
 * Защитная наценка на стоимость токенов.
 */
export const MARKUP_MULTIPLIER = 1.25;
/** Комиссия платёжного шлюза (СБП/карты), ~10%. */
export const PAYMENT_FEE_COMMISSION = 0.1;

/**
 * Итоговый множитель цены для пользователя:
 *   (базовая_цена * 1.25) / (1 - 0.10)
 * 25% наценки сверху И 10% на комиссию платёжки => сервис всегда в плюсе.
 */
export const PRICE_MULTIPLIER = MARKUP_MULTIPLIER / (1 - PAYMENT_FEE_COMMISSION);

/**
 * МЕСЯЧНЫЙ ПОТОЛОК РАСХОДА (гарантия прибыли при 100% загрузке).
 * Максимальный расход billable-USD за 30 дней = цена_тарифа * MARKUP_MULTIPLIER.
 * Тогда провайдеру уходит billable / PRICE_MULTIPLIER = цена * (1 - 0.10),
 * т.е. ровно «чистый» доход после комиссии платёжки => сервис НЕ в минусе,
 * даже если пользователь выжимает бюджет окна в каждом из 144 окон месяца.
 */
export const MONTHLY_CAP_MULTIPLIER = MARKUP_MULTIPLIER;

/** Rate limit запросов в минуту. */
export const RATE_LIMIT_PER_MINUTE: Record<PlanId, number> = {
  free: 20,
  lite: 20,
  pro: 60,
  ultra: 60,
  dev: 120,
};

/** Лимит количества запросов внутри 5-часового окна. */
export const MAX_REQUESTS_PER_WINDOW: Record<PlanId, number> = {
  free: 25,
  lite: 2_147_483_647,
  pro: 2_147_483_647,
  ultra: 2_147_483_647,
  dev: 2_147_483_647,
};

/** Максимальное число токенов ответа (валидация на входе). */
export const MAX_TOKENS_LIMIT = 4096;

export interface PlanConfig {
  id: PlanId;
  name: string;
  tagline: string;
  priceRub: number;
  priceUsd: number;
  /** Бюджет на 5-часовое окно в USD. */
  budgetLimitUsd: number;
  /** Максимальный расход за 30 дней (billable USD) — гарантия прибыли. */
  monthlyBudgetLimitUsd: number;
  /** Модели, доступные на тарифе. */
  models: ModelDefinition[];
  features: string[];
  highlighted: boolean;
  ctaLabel: string;
}

function modelsFor(plan: PlanId): ModelDefinition[] {
  const ids = new Set(modelIdsForPlan(plan));
  return MODELS.filter((m) => ids.has(m.id));
}

export const PLANS: Record<PlanId, PlanConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    tagline: 'Попробовать без карты и без VPN',
    priceRub: 0,
    priceUsd: 0,
    budgetLimitUsd: 0,
    monthlyBudgetLimitUsd: 0,
    models: modelsFor('free'),
    features: [
      'Только бесплатные модели: openrouter/free, GLM 5.3, Gemma 4, Nemotron 3.5 Super',
      '25 запросов в 5-часовом окне',
      'Личный API-ключ sk-ai-…',
      'OpenAI-совместимый Base URL',
      'История чатов сохраняется',
    ],
    highlighted: false,
    ctaLabel: 'Начать бесплатно',
  },
  lite: {
    id: 'lite',
    name: 'Lite',
    tagline: 'Для повседневных задач и небольших проектов',
    priceRub: 2490,
    priceUsd: 25,
    budgetLimitUsd: 0.45,
    monthlyBudgetLimitUsd: 25 * MONTHLY_CAP_MULTIPLIER,
    models: modelsFor('lite'),
    features: [
      'DeepSeek V4.1 Flash, GPT-6 Luna, Claude Haiku 5.5, Qwen4 35B A3B',
      'Бюджет $0.45 на 5-часовое окно',
      'Личный API-ключ и Base URL',
      'Режим сравнения моделей',
      'Все бесплатные модели (openrouter/free, GLM 5.3, Gemma 4, Nemotron 3.5 Super)',
    ],
    highlighted: false,
    ctaLabel: 'Подключить Lite',
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'Оптимальный тариф для разработки и контента',
    priceRub: 6490,
    priceUsd: 65,
    budgetLimitUsd: 1.15,
    monthlyBudgetLimitUsd: 65 * MONTHLY_CAP_MULTIPLIER,
    models: modelsFor('pro'),
    features: [
      'Всё из Lite',
      'Claude Sonnet 5.6, GPT-6.2 Sol, GPT-6.2 Astra, Gemini 4 Hydrogen, DeepSeek V4 Pro',
      'Бюджет $1.15 на 5-часовое окно',
      'Повышенный rate limit: 60 req/min',
      'Live Preview (Artifacts)',
    ],
    highlighted: true,
    ctaLabel: 'Подключить Pro',
  },
  ultra: {
    id: 'ultra',
    name: 'Ultra',
    tagline: 'Максимум мощности без компромиссов',
    priceRub: 9990,
    priceUsd: 100,
    budgetLimitUsd: 1.85,
    monthlyBudgetLimitUsd: 100 * MONTHLY_CAP_MULTIPLIER,
    models: modelsFor('ultra'),
    features: [
      'АБСОЛЮТНО ВСЕ модели без ограничений',
      'Топ-уровень: Claude Opus 5.6, GPT-6.3 Astra, Gemini 4 Carbon',
      'Бюджет $1.85 на 5-часовое окно — максимум',
      'Rate limit 60 req/min',
      'Приоритетная поддержка',
    ],
    highlighted: false,
    ctaLabel: 'Подключить Ultra',
  },
  dev: {
    id: 'dev',
    name: 'Developer',
    tagline: 'Для разработчиков: все топовые модели, максимум лимитов и API',
    priceRub: 14990,
    priceUsd: 150,
    budgetLimitUsd: 2.8,
    monthlyBudgetLimitUsd: 150 * MONTHLY_CAP_MULTIPLIER,
    models: modelsFor('dev'),
    features: [
      'АБСОЛЮТНО ВСЕ модели, включая топовые',
      'Топ-уровень: Claude Opus 5.6, GPT-6.3 Astra, Gemini 4 Carbon',
      'Все модели Pro: Claude Sonnet 5.6, GPT-6.2 Sol, Gemini 4 Hydrogen, DeepSeek V4 Pro',
      'Бюджет $2.80 на 5-часовое окно',
      'Повышенный rate limit: 120 req/min',
      'Приоритетная поддержка для разработчиков',
    ],
    highlighted: false,
    ctaLabel: 'Подключить Developer',
  },
};

export const PLAN_LIST: PlanConfig[] = PLAN_IDS.map((id) => PLANS[id]);

/** Тарифы, доступные для покупки. */
export const PAID_PLAN_IDS = ['lite', 'pro', 'ultra', 'dev'] as const;
export type PaidPlanId = (typeof PAID_PLAN_IDS)[number];

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && (PLAN_IDS as readonly string[]).includes(value);
}

export function isPaidPlanId(value: unknown): value is PaidPlanId {
  return typeof value === 'string' && (PAID_PLAN_IDS as readonly string[]).includes(value);
}
