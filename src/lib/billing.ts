import { PRICE_MULTIPLIER, type PlanId } from '@/config/plans';
import { FREE_MODEL_ID, getModel, type ModelDefinition } from '@/config/models';

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
}

/**
 * Расчёт стоимости запроса в USD для списания из бюджета пользователя.
 * Формула: (вход * цена_вход + выход * цена_выход) / 1M * PRICE_MULTIPLIER,
 * где PRICE_MULTIPLIER = 1.25 / 0.9 (наценка 25% + комиссия платёжки 10%).
 * Раздельный учёт входных и выходных токенов учтён явно.
 */
export function computeCostUsd(
  modelId: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const model = getModel(modelId);
  if (!model || model.isFree) return 0;

  const input = Math.max(0, promptTokens);
  const output = Math.max(0, completionTokens);

  const baseUsd =
    (input / 1_000_000) * model.inputPricePer1M +
    (output / 1_000_000) * model.outputPricePer1M;

  const billable = baseUsd * PRICE_MULTIPLIER;

  // Округляем вверх до 6 знаков, чтобы никогда не списывать меньше себестоимости.
  return Math.ceil(billable * 1_000_000) / 1_000_000;
}

/** Грубая оценка токенов, если провайдер не вернул usage. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateUsageFromText(
  promptText: string,
  completionText: string,
): TokenUsage {
  return {
    promptTokens: estimateTokens(promptText),
    completionTokens: estimateTokens(completionText),
  };
}

export interface SubscriptionSnapshot {
  plan: PlanId;
  budget_used_usd: number;
  budget_limit_usd: number;
  is_blocked: boolean;
}

export type FallbackReason =
  | 'free_plan'
  | 'budget_exhausted'
  | 'monthly_exhausted'
  | 'plan_expired'
  | 'upstream_unavailable';

export interface ModelRoutingDecision {
  /** Итоговая модель, которая полетит в апстрим. */
  model: string;
  /** Включён ли бесшовный Auto-Fallback на бесплатную модель. */
  fallbackActive: boolean;
  reason: FallbackReason | null;
}

/**
 * Бесшовный Auto-Fallback.
 * Если тариф free, ЛИШЬ ИСЧЕРПАН месячный потолок ИЛИ лимит 5-часового окна —
 * молча подменяем модель на бесплатную, СОХРАНЯЯ весь массив messages
 * (память диалога).
 */
export function routeModel(
  requestedModel: string,
  plan: PlanId,
  windowUsedUsd: number,
  windowLimitUsd: number,
  monthlyUsedUsd: number,
  monthlyLimitUsd: number,
): ModelRoutingDecision {
  if (plan === 'free') {
    return { model: FREE_MODEL_ID, fallbackActive: true, reason: 'free_plan' };
  }

  if (monthlyLimitUsd > 0 && monthlyUsedUsd >= monthlyLimitUsd) {
    return {
      model: FREE_MODEL_ID,
      fallbackActive: true,
      reason: 'monthly_exhausted',
    };
  }

  if (windowUsedUsd >= windowLimitUsd) {
    return { model: FREE_MODEL_ID, fallbackActive: true, reason: 'budget_exhausted' };
  }

  return { model: requestedModel, fallbackActive: false, reason: null };
}

/** Человекочитаемое описание причины фолбэка для UI. */
export function describeFallback(reason: FallbackReason | null): string {
  switch (reason) {
    case 'free_plan':
      return 'Активен тариф Free — запрос выполнен на бесплатной модели.';
    case 'budget_exhausted':
      return 'Лимит 5-часового окна исчерпан — запрос автоматически выполнен на бесплатной модели.';
    case 'monthly_exhausted':
      return 'Месячный лимит тарифа исчерпан — запрос автоматически выполнен на бесплатной модели.';
    case 'plan_expired':
      return 'Срок действия тарифа истёк — запрос выполнен на бесплатной модели.';
    case 'upstream_unavailable':
      return 'Выбранная модель была перегружена у провайдера — ответ дал бесплатный авто-роутер.';
    default:
      return '';
  }
}

/** Информация о модели для отображения в интерфейсе. */
export function describeModel(modelId: string): ModelDefinition | undefined {
  return getModel(modelId);
}
