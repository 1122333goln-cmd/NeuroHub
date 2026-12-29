import { NextResponse, type NextRequest } from 'next/server';
import { PLANS, type PlanId } from '@/config/plans';
import { MODELS } from '@/config/models';
import { authenticateApiRequest } from '@/lib/auth-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, x-api-key',
  'Access-Control-Max-Age': '86400',
};

/** Стабильная метка создания объекта модели (не влияет на логику). */
const MODEL_CREATED = 1_735_689_600; // 2025-01-01T00:00:00Z

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * OpenAI-совместимый эндпоинт списка моделей.
 * Возвращает ВСЕ модели, подключённые к сервису и доступные на тарифе вызывающего.
 * Именно этот метод вызывают OpenAI SDK, Cursor, LangChain, n8n и др.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateApiRequest(request);
    if (!auth) {
      return NextResponse.json(
        {
          error: {
            message: 'Недействительный или отсутствующий API-ключ.',
            type: 'invalid_request_error',
            code: 401,
          },
        },
        { status: 401, headers: CORS_HEADERS },
      );
    }

    const expiresAt = auth.subscription.plan_expires_at
      ? new Date(auth.subscription.plan_expires_at).getTime()
      : null;
    const planExpired = expiresAt !== null && expiresAt <= Date.now();
    const effectivePlan: PlanId =
      planExpired && auth.subscription.plan !== 'free'
        ? 'free'
        : auth.subscription.plan;

    const allowedIds = new Set(PLANS[effectivePlan].models.map((m) => m.id));

    const data = MODELS.filter((model) => allowedIds.has(model.id)).map(
      (model) => ({
        id: model.id,
        object: 'model' as const,
        created: MODEL_CREATED,
        owned_by: model.vendor,
        // Расширенные поля (OpenAI-клиенты их игнорируют):
        label: model.label,
        context_window: model.contextWindow,
        pricing: {
          input_per_1m_usd: model.inputPricePer1M,
          output_per_1m_usd: model.outputPricePer1M,
        },
        is_free: model.isFree,
      }),
    );

    return NextResponse.json(
      { object: 'list', data },
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'X-Plan': effectivePlan,
          'X-Models-Count': String(data.length),
        },
      },
    );
  } catch (error) {
    console.error('[api/v1/models] unhandled', error);
    return NextResponse.json(
      {
        error: {
          message: 'Внутренняя ошибка сервера.',
          type: 'server_error',
          code: 500,
        },
      },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
