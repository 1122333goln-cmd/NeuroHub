import type { PlanId } from './plans';

/**
 * Каталог моделей с БАЗОВЫМИ ценами провайдера (USD за 1M токенов).
 * Итоговая цена для списания бюджета считается в billing.ts с защитной
 * наценкой +25% и учётом комиссии платёжного шлюза ~10% (см. plans.ts).
 *
 * Все запросы уходят через шлюз OpenRouter С СЕРВЕРА — пользователю VPN не нужен.
 *
 * Распределение по тарифам:
 *   free  (0 ₽ / $0)       — только бесплатные модели ($0/$0);
 *   lite  (2 490 ₽ / $25)  — дешёвые модели + все бесплатные;
 *   pro   (6 490 ₽ / $65)  — модели Pro-уровня + всё из Lite;
 *   ultra (9 990 ₽ / $100) — ВСЕ модели без ограничений;
 *   dev   (14 990 ₽ / $150)— ВСЕ модели + максимум лимитов (для разработчиков).
 *
 * Fallback-таргет — бесплатный авто-роутер OpenRouter (`openrouter/free`).
 */
export interface ModelDefinition {
  /** ID модели в формате OpenRouter. */
  id: string;
  /** Человекочитаемое название. */
  label: string;
  /** Вендор (для бейджей в UI). */
  vendor: string;
  /** Базовая цена входных токенов, USD за 1M. */
  inputPricePer1M: number;
  /** Базовая цена выходных токенов, USD за 1M. */
  outputPricePer1M: number;
  /** Размер контекстного окна в токенах. */
  contextWindow: number;
  /** Бесплатная модель (стоимость 0, доступна на тарифе free). */
  isFree: boolean;
  /** Тарифы, в которых модель доступна. */
  plans: PlanId[];
}

/** Бесплатный авто-роутер OpenRouter — цель бесшовного Auto-Fallback. */
export const FREE_MODEL_ID = 'openrouter/free';

export const MODELS: ModelDefinition[] = [
  // --- Free: только бесплатные модели ($0 / $0) ---------------------------
  {
    id: FREE_MODEL_ID,
    label: 'OpenRouter Auto (Free)',
    vendor: 'OpenRouter',
    inputPricePer1M: 0,
    outputPricePer1M: 0,
    contextWindow: 128_000,
    isFree: true,
    plans: ['free', 'lite', 'pro', 'ultra', 'dev'],
  },
  {
    id: 'z-ai/glm-5.3:free',
    label: 'GLM 5.3 (Free)',
    vendor: 'Z.AI',
    inputPricePer1M: 0,
    outputPricePer1M: 0,
    contextWindow: 128_000,
    isFree: true,
    plans: ['free', 'lite', 'pro', 'ultra', 'dev'],
  },
  {
    id: 'google/gemma-4-26b-a4b-it:free',
    label: 'Gemma 4 26B (Free)',
    vendor: 'Google',
    inputPricePer1M: 0,
    outputPricePer1M: 0,
    contextWindow: 128_000,
    isFree: true,
    plans: ['free', 'lite', 'pro', 'ultra', 'dev'],
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    label: 'Nemotron 3.5 Super (Free)',
    vendor: 'NVIDIA',
    inputPricePer1M: 0,
    outputPricePer1M: 0,
    contextWindow: 1_000_000,
    isFree: true,
    plans: ['free', 'lite', 'pro', 'ultra', 'dev'],
  },

  // --- Lite и выше ---------------------------------------------------------
  {
    id: 'deepseek/deepseek-v4.1-flash',
    label: 'DeepSeek V4.1 Flash',
    vendor: 'DeepSeek',
    inputPricePer1M: 0.05,
    outputPricePer1M: 0.24,
    contextWindow: 128_000,
    isFree: false,
    plans: ['lite', 'pro', 'ultra', 'dev'],
  },
  {
    id: 'openai/gpt-6-luna',
    label: 'GPT-6 Luna',
    vendor: 'OpenAI',
    inputPricePer1M: 0.1,
    outputPricePer1M: 0.5,
    contextWindow: 128_000,
    isFree: false,
    plans: ['lite', 'pro', 'ultra', 'dev'],
  },
  {
    id: 'anthropic/claude-haiku-5.5',
    label: 'Claude Haiku 5.5',
    vendor: 'Anthropic',
    inputPricePer1M: 0.1,
    outputPricePer1M: 0.5,
    contextWindow: 200_000,
    isFree: false,
    plans: ['lite', 'pro', 'ultra', 'dev'],
  },
  {
    id: 'qwen/qwen4-35b-a3b',
    label: 'Qwen4 35B A3B',
    vendor: 'Alibaba',
    inputPricePer1M: 0.024,
    outputPricePer1M: 0.144,
    contextWindow: 128_000,
    isFree: false,
    plans: ['lite', 'pro', 'ultra', 'dev'],
  },

  // --- Pro и выше ----------------------------------------------------------
  {
    id: 'anthropic/claude-sonnet-5.6',
    label: 'Claude Sonnet 5.6',
    vendor: 'Anthropic',
    inputPricePer1M: 2.0,
    outputPricePer1M: 10.0,
    contextWindow: 200_000,
    isFree: false,
    plans: ['pro', 'ultra', 'dev'],
  },
  {
    id: 'openai/gpt-6.2-sol',
    label: 'GPT-6.2 Sol',
    vendor: 'OpenAI',
    inputPricePer1M: 2.0,
    outputPricePer1M: 10.0,
    contextWindow: 272_000,
    isFree: false,
    plans: ['pro', 'ultra', 'dev'],
  },
  {
    id: 'google/gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    vendor: 'Google',
    inputPricePer1M: 1.5,
    outputPricePer1M: 7.5,
    contextWindow: 1_000_000,
    isFree: false,
    plans: ['pro', 'ultra', 'dev'],
  },
  {
    id: 'deepseek/deepseek-v4-pro',
    label: 'DeepSeek V4 Pro',
    vendor: 'DeepSeek',
    inputPricePer1M: 0.9,
    outputPricePer1M: 1.5,
    contextWindow: 128_000,
    isFree: false,
    plans: ['pro', 'ultra', 'dev'],
  },

  // --- Только Ultra: топ-модели без ограничений ---------------------------
  {
    id: 'anthropic/claude-opus-5.6',
    label: 'Claude Opus 5.6',
    vendor: 'Anthropic',
    inputPricePer1M: 4.0,
    outputPricePer1M: 20.0,
    contextWindow: 200_000,
    isFree: false,
    plans: ['ultra', 'dev'],
  },
  {
    id: 'openai/gpt-6.2-astra',
    label: 'GPT-6.2 Astra',
    vendor: 'OpenAI',
    inputPricePer1M: 8.0,
    outputPricePer1M: 40.0,
    contextWindow: 272_000,
    isFree: false,
    plans: ['pro', 'ultra', 'dev'],
  },
  {
    id: 'openai/gpt-6.3-astra',
    label: 'GPT-6.3 Astra',
    vendor: 'OpenAI',
    inputPricePer1M: 10.0,
    outputPricePer1M: 50.0,
    contextWindow: 272_000,
    isFree: false,
    plans: ['pro', 'ultra', 'dev'],
  },
  {
    id: 'google/gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    vendor: 'Google',
    inputPricePer1M: 4.0,
    outputPricePer1M: 20.0,
    contextWindow: 1_000_000,
    isFree: false,
    plans: ['ultra', 'dev'],
  },
];

const MODEL_MAP = new Map<string, ModelDefinition>(MODELS.map((m) => [m.id, m]));

export function getModel(id: string): ModelDefinition | undefined {
  return MODEL_MAP.get(id);
}

export const FREE_MODEL: ModelDefinition = MODEL_MAP.get(FREE_MODEL_ID)!;

/** Есть ли у модели Extended-тариф (платный) доступ. */
export function isModelAllowedForPlan(modelId: string, plan: PlanId): boolean {
  const model = getModel(modelId);
  if (!model) return false;
  return model.plans.includes(plan);
}

/** Список ID моделей, доступных на тарифе. */
export function modelIdsForPlan(plan: PlanId): string[] {
  return MODELS.filter((m) => m.plans.includes(plan)).map((m) => m.id);
}
