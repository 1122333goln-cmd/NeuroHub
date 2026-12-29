import { z } from 'zod';
import { MAX_TOKENS_LIMIT, PLAN_IDS } from '@/config/plans';

/** Максимальная суммарная длина всех сообщений (защита от «мега-промптов»). */
export const MAX_TOTAL_PROMPT_CHARS = 400_000;

/**
 * Валидация входного JSON OpenAI-совместимого шлюза.
 * Жёсткие границы защищают от переполнения бюджета и «мега-промптов».
 */
export const chatRoleSchema = z.enum(['system', 'user', 'assistant', 'tool']);

export const chatMessageSchema = z.object({
  role: chatRoleSchema,
  content: z.string().max(120_000, 'Сообщение слишком длинное (макс. 120 000 символов)'),
  name: z.string().max(64).optional(),
});

export const chatCompletionRequestSchema = z
  .object({
    model: z.string().min(1, 'Поле model обязательно').max(120),
    messages: z
      .array(chatMessageSchema)
      .min(1, 'Нужен хотя бы один элемент в messages')
      .max(100, 'Слишком много сообщений (макс. 100)'),
    max_tokens: z
      .number()
      .int('max_tokens должен быть целым')
      .positive()
      .max(MAX_TOKENS_LIMIT, `max_tokens не может превышать ${MAX_TOKENS_LIMIT}`)
      .optional(),
    temperature: z.number().min(0).max(2).optional(),
    top_p: z.number().min(0).max(1).optional(),
    stream: z.boolean().optional(),
    stop: z.union([z.string().max(64), z.array(z.string().max(64)).max(4)]).optional(),
    presence_penalty: z.number().min(-2).max(2).optional(),
    frequency_penalty: z.number().min(-2).max(2).optional(),
    user: z.string().max(64).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Суммарный размер промпта ограничен: иначе один запрос мог бы уйти
    // в апстрим на миллионы токенов и пробить бюджет окна/месяца.
    const totalChars = value.messages.reduce(
      (sum, message) => sum + message.content.length,
      0,
    );
    if (totalChars > MAX_TOTAL_PROMPT_CHARS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Суммарный размер messages слишком велик (макс. ${MAX_TOTAL_PROMPT_CHARS} символов).`,
        path: ['messages'],
      });
    }
  });

export type ChatCompletionRequest = z.infer<typeof chatCompletionRequestSchema>;

/** Создание платежа. */
export const createPaymentSchema = z
  .object({
    plan: z.enum(['lite', 'pro', 'ultra', 'dev']),
  })
  .strict();

/** Внутренняя схема, приходящая от платёжного шлюза (webhook). */
export const paymentWebhookSchema = z
  .object({
    order_id: z.string().min(1).max(128),
    amount: z.union([z.number(), z.string()]),
    status: z.string().min(1).max(32),
    signature: z.string().optional(),
    merchant_id: z.string().optional(),
  })
  .passthrough();

export const planIdSchema = z.enum(PLAN_IDS);

/** Форматирование ошибок Zod в единый ответ API. */
export function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
    .join('; ');
}
