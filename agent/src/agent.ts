/**
 * Агентный цикл: модель думает -> вызывает инструмент -> получает результат ->
 * думает снова, пока не выведет блок ```final.
 *
 * Именно эта петля делает ИИ «агентом»: он не просто отвечает текстом, а
 * реально действует на компьютере (создаёт файлы, запускает команды).
 */
import { chatCompletion, type ChatConfig, type ChatMessage } from './client';
import { parseFinalText, parseToolCalls } from './protocol';
import { buildSystemPrompt } from './prompt';
import { TOOLS, type ToolContext } from './tools';
import { error, finalAnswer, info, step, toolHeader, toolResult, ui, summarizeArgs } from './ui';

const TOOL_MAP = new Map(TOOLS.map((tool) => [tool.name, tool]));

/** Бюджет символов на историю диалога (у шлюза лимит 400k на запрос). */
const MAX_HISTORY_CHARS = 300_000;

export interface AgentOptions {
  chat: ChatConfig;
  workspace: string;
  auto: boolean;
  /** 0 — без ограничений (тариф free работает без лимита шагов). */
  maxSteps: number;
  toolContext: ToolContext;
  /** Наблюдатель за ходом работы (используется GUI-приложением). */
  events?: AgentEvents;
  /** Общий флаг отмены: проверяется перед каждым шагом. */
  cancel?: { cancelled: boolean };
  /**
   * Альтернативные модели (в порядке приоритета). Если текущая модель даёт
   * сбой — ошибку шлюза или пустой ответ — агент сам переключается на
   * следующую доступную и повторяет шаг, не прерывая задачу.
   */
  fallbackModels?: string[];
}

/**
 * Хуки для внешнего интерфейса: консоль печатает то же самое, но GUI
 * подписывается на события и рисует шаги/инструменты в окне.
 */
export interface AgentEvents {
  onStep?(index: number): void;
  onInfo?(text: string): void;
  onDelta?(text: string): void;
  onToolStart?(name: string, summary: string): void;
  onToolEnd?(name: string, ok: boolean, output: string): void;
  onFinal?(text: string): void;
  onError?(message: string): void;
}

export async function runTask(options: AgentOptions, task: string): Promise<void> {
  const events = options.events;

  const messages: ChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(options.workspace, options.auto) },
    { role: 'user', content: task },
  ];

  // Счётчик повторов «тот же инструмент с теми же аргументами упал»: если модель
  // упорно повторяет одну и ту же неудачную попытку, подсказываем сменить подход.
  const failures = new Map<string, number>();

  // Авто-переключение модели: если выбранная модель недоступна или возвращает
  // пустой ответ, пробуем следующую из списка. Пользователю не нужно вручную
  // менять модель и перезапускать задачу.
  const triedModels = new Set<string>([options.chat.model]);
  const fallbackCandidates = (options.fallbackModels ?? []).filter(
    (id) => id && id !== options.chat.model,
  );

  /** Переключается на следующую непробованную модель. false — запас кончился. */
  const switchModel = (reason: string): boolean => {
    const next = fallbackCandidates.find((id) => !triedModels.has(id));
    if (!next) return false;
    const previous = options.chat.model;
    triedModels.add(next);
    options.chat.model = next;
    const note = `Модель «${previous}» ${reason} — переключаюсь на «${next}».`;
    info(ui.gray(`· ${note}`));
    events?.onInfo?.(note);
    return true;
  };

  for (let stepIndex = 1; ; stepIndex += 1) {
    if (options.cancel?.cancelled) {
      const stopped = 'Остановлено пользователем.';
      error(stopped);
      events?.onInfo?.(stopped);
      return;
    }

    if (options.maxSteps > 0 && stepIndex > options.maxSteps) {
      const limit = `Достигнут лимит шагов (${options.maxSteps}). Задача остановлена.`;
      error(limit);
      events?.onError?.(limit);
      return;
    }

    step(`Шаг ${stepIndex}: модель думает…`);
    events?.onStep?.(stepIndex);
    trimHistory(messages);

    let outcome;
    try {
      outcome = await chatCompletion(options.chat, messages, events?.onDelta);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      // Отмена пользователем — не сбой модели, переключаться не нужно.
      if (caught instanceof Error && caught.name === 'AbortError') {
        error(message);
        events?.onError?.(message);
        return;
      }
      // Ошибка шлюза/модели — пробуем запасную модель, прежде чем сдаваться.
      if (switchModel(`дала сбой: ${message}`)) continue;
      error(message);
      events?.onError?.(message);
      return;
    }

    if (outcome.fallbackActive && outcome.modelUsed) {
      info(ui.gray(`· включён Auto-Fallback → ${outcome.modelUsed}${outcome.fallbackReason ? ` (${outcome.fallbackReason})` : ''}`));
    }
    if (outcome.plan) {
      info(ui.gray(`· тариф: ${outcome.plan} · модель: ${outcome.modelUsed ?? options.chat.model}`));
    }
    if (outcome.modelUsed && outcome.plan) {
      events?.onInfo?.(`модель: ${outcome.modelUsed} · тариф: ${outcome.plan}`);
    }

    const calls = parseToolCalls(outcome.content);

    if (calls.length > 0) {
      messages.push({ role: 'assistant', content: outcome.content });
      const available = TOOLS.map((t) => t.name).join(', ');

      for (const call of calls) {
        if (options.cancel?.cancelled) {
          events?.onInfo?.('Остановлено пользователем.');
          return;
        }

        const tool = TOOL_MAP.get(call.name);
        if (!tool) {
          const message = `Неизвестный инструмент "${call.name}". Доступные: ${available}.`;
          toolHeader(call.name, '(неизвестный инструмент)');
          events?.onToolStart?.(call.name, '(неизвестный инструмент)');
          error(message);
          events?.onToolEnd?.(call.name, false, message);
          messages.push({ role: 'user', content: `[tool result: ${call.name}]\nОШИБКА: ${message}` });
          continue;
        }

        toolHeader(call.name, summarizeArgs(call.args));
        events?.onToolStart?.(call.name, summarizeArgs(call.args));

        let result;
        try {
          result = await tool.run(call.args, options.toolContext);
        } catch (caught) {
          result = { ok: false, output: caught instanceof Error ? caught.message : String(caught) };
        }

        toolResult(result.ok, result.output);
        events?.onToolEnd?.(call.name, result.ok, result.output);
        messages.push({
          role: 'user',
          content: `[tool result: ${call.name}]\n${result.ok ? '' : 'ОШИБКА: '}${result.output}`,
        });

        // Подсказка при зацикливании: тот же вызов подряд падает уже второй раз.
        const key = `${call.name}:${JSON.stringify(call.args)}`;
        if (!result.ok) {
          const count = (failures.get(key) ?? 0) + 1;
          failures.set(key, count);
          if (count >= 2) {
            messages.push({
              role: 'user',
              content:
                `[подсказка] Инструмент "${call.name}" уже ${count} раза подряд завершился ошибкой ` +
                'с теми же аргументами. Разберись в причине: проверь путь/права, прочитай файл, ' +
                'смени команду или способ — и попробуй другой подход вместо повтора.',
            });
          }
        } else {
          failures.delete(key);
        }
      }
      continue;
    }

    const finalText = parseFinalText(outcome.content);
    if (finalText !== null) {
      finalAnswer(finalText);
      events?.onFinal?.(finalText);
      return;
    }

    // Модель ответила обычным текстом без блока — считаем это финальным ответом.
    const text = outcome.content.trim();
    if (!text) {
      // Пустой ответ — частая беда reasoning-моделей и перегруженного
      // free-роутера: молча переключаемся на следующую модель и повторяем шаг.
      if (switchModel('вернула пустой ответ')) continue;
      const message = fallbackCandidates.length
        ? `Ни одна доступная модель не дала ответ (пробовали: ${[...triedModels].join(', ')}). Переформулируйте задачу.`
        : 'Модель вернула пустой ответ. Попробуйте переформулировать задачу или сменить модель (--model).';
      error(message);
      events?.onError?.(message);
      return;
    }
    finalAnswer(text);
    events?.onFinal?.(text);
    return;
  }
}

/** Держит историю в разумных границах, отбрасывая самые старые шаги. */
function trimHistory(messages: ChatMessage[]): void {
  const system = messages[0];
  if (!system || system.role !== 'system') return;

  let total = messages.reduce((sum, message) => sum + message.content.length, 0);
  let cut = 1;
  while (total > MAX_HISTORY_CHARS && cut < messages.length - 4) {
    total -= messages[cut]!.content.length;
    cut += 1;
  }
  if (cut > 1) {
    messages.splice(1, cut - 1, { role: 'user', content: '[часть предыдущей истории опущена из-за размера]' });
  }
}
