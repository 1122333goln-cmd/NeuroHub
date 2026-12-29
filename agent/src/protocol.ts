/**
 * Разбор ответа модели.
 *
 * Модель (в т.ч. бесплатные, без нативного function calling) отвечает по
 * простому текстовому протоколу:
 *
 *   ```tool
 *   {"name": "read_file", "args": {"path": "package.json"}}
 *   ```
 *
 * либо финальным блоком:
 *
 *   ```final
 *   Итог задачи…
 *   ```
 *
 * Парсер устойчив к «шуму»: ищет последний валидный tool-блок, затем final-блок,
 * а если блоков нет — пытается вытащить первый сбалансированный JSON-объект.
 */

export type Parsed =
  | { kind: 'tool'; name: string; args: Record<string, unknown> }
  | { kind: 'final'; text: string }
  | { kind: 'none'; text: string };

interface Fence {
  lang: string;
  body: string;
}

function fencedBlocks(text: string): Fence[] {
  const result: Fence[] = [];
  const re = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    result.push({ lang: (match[1] ?? '').toLowerCase(), body: match[2] ?? '' });
  }
  return result;
}

function toTool(raw: string): Parsed | null {
  const parsed = safeJsonObject(raw);
  if (!parsed) return null;
  const name = typeof parsed.name === 'string' ? parsed.name : null;
  if (!name) return null;
  const args =
    parsed.args && typeof parsed.args === 'object'
      ? (parsed.args as Record<string, unknown>)
      : parsed.arguments && typeof parsed.arguments === 'object'
        ? (parsed.arguments as Record<string, unknown>)
        : {};
  return { kind: 'tool', name, args };
}

function toFinal(raw: string): Parsed {
  return { kind: 'final', text: raw.trim() };
}

function safeJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  // Снимаем возможную обёртку в один объект вида {"tool": ..., "args": ...}
  try {
    const value = JSON.parse(trimmed) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    // не JSON — попробуем найти объект внутри текста
    const inner = extractFirstJsonObject(trimmed);
    if (inner) {
      try {
        const value = JSON.parse(inner) as unknown;
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          return value as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Извлекает первый сбалансированный JSON-объект из произвольного текста. */
export function extractFirstJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

/**
 * Извлекает ВСЕ вызовы инструментов из ответа: сильная модель может одним
 * сообщением запросить несколько действий подряд — выполняем их по порядку,
 * не тратя лишний шаг «модель думает».
 */
export function parseToolCalls(text: string): ToolCall[] {
  const calls: ToolCall[] = [];
  for (const block of fencedBlocks(text)) {
    if (block.lang !== 'tool' && block.lang !== 'json' && block.lang !== '') continue;
    const tool = toTool(block.body);
    if (tool && tool.kind === 'tool') calls.push({ name: tool.name, args: tool.args });
  }
  if (calls.length === 0) {
    const raw = extractFirstJsonObject(text);
    if (raw) {
      const tool = toTool(raw);
      if (tool && tool.kind === 'tool') calls.push({ name: tool.name, args: tool.args });
    }
  }
  return calls;
}

/** Финальный текст из блока ```final (или null, если его нет). */
export function parseFinalText(text: string): string | null {
  const blocks = fencedBlocks(text);
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    if (blocks[i]!.lang === 'final') return blocks[i]!.body.trim();
  }
  const raw = extractFirstJsonObject(text);
  if (raw) {
    const parsed = safeJsonObject(raw);
    if (parsed && typeof parsed.final === 'string') return parsed.final.trim();
  }
  return null;
}

export function parseModelOutput(text: string): Parsed {
  const blocks = fencedBlocks(text);

  // 1. Последний корректный tool-блок (lang=tool или json).
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i]!;
    if (block.lang === 'tool' || block.lang === 'json') {
      const tool = toTool(block.body);
      if (tool) return tool;
    }
  }

  // 2. Последний final-блок.
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i]!;
    if (block.lang === 'final') return toFinal(block.body);
  }

  // 3. Блок без метки, но с валидным JSON инструмента.
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const tool = toTool(blocks[i]!.body);
    if (tool) return tool;
  }

  // 4. Голый JSON-объект в тексте.
  const raw = extractFirstJsonObject(text);
  if (raw) {
    const tool = toTool(raw);
    if (tool) return tool;
    const parsed = safeJsonObject(raw);
    if (parsed && typeof parsed.final === 'string') return toFinal(parsed.final);
  }

  return { kind: 'none', text };
}
