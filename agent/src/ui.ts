/**
 * Консольный вывод агента: цвета, символы, компактные превью.
 *
 * Цвет включается только в интерактивном терминале (или при FORCE_COLOR=1),
 * поэтому вывод остаётся чистым при перенаправлении в файл/лог.
 */

const supportsColor =
  !process.env.NO_COLOR &&
  process.env.TERM !== 'dumb' &&
  (process.env.FORCE_COLOR === '1' ||
    process.env.FORCE_COLOR === 'true' ||
    Boolean(process.stdout.isTTY));

function paint(code: string, text: string): string {
  return supportsColor ? `\u001b[${code}m${text}\u001b[0m` : text;
}

export const ui = {
  bold: (s: string) => paint('1', s),
  dim: (s: string) => paint('2', s),
  red: (s: string) => paint('31', s),
  green: (s: string) => paint('32', s),
  yellow: (s: string) => paint('33', s),
  blue: (s: string) => paint('34', s),
  magenta: (s: string) => paint('35', s),
  cyan: (s: string) => paint('36', s),
  gray: (s: string) => paint('90', s),
};

export const sym = {
  ok: supportsColor ? '✔' : '[ok]',
  fail: supportsColor ? '✖' : '[x]',
  bullet: supportsColor ? '•' : '-',
  arrow: supportsColor ? '→' : '->',
  gear: supportsColor ? '⚙' : '*',
  robot: supportsColor ? '🤖' : 'AI',
};

export function banner(version: string, model: string, workspace: string): void {
  console.log('');
  console.log(`  ${ui.bold(ui.cyan('NEUROHUB Code'))} ${ui.gray('v' + version)}`);
  console.log(`  ${ui.gray('Автономный ИИ-агент для Windows на базе сервиса NEUROHUB')}`);
  console.log('');
  console.log(`  ${ui.gray('модель:')}    ${ui.green(model)}`);
  console.log(`  ${ui.gray('рабочая папка:')} ${workspace}`);
  console.log('');
}

export function info(message: string): void {
  console.log(ui.gray(message));
}

export function success(message: string): void {
  console.log(`${ui.green(sym.ok)} ${message}`);
}

export function warn(message: string): void {
  console.log(`${ui.yellow('!')} ${ui.yellow(message)}`);
}

export function error(message: string): void {
  console.error(`${ui.red(sym.fail)} ${ui.red(message)}`);
}

export function step(label: string): void {
  console.log(`\n${ui.magenta(sym.arrow)} ${ui.bold(label)}`);
}

/** Печать заголовка обращения к инструменту. */
export function toolHeader(name: string, summary: string): void {
  console.log(`\n${ui.blue(sym.gear)} ${ui.bold(name)} ${ui.gray(summary)}`);
}

/** Печать результата инструмента (с обрезкой длинного вывода). */
export function toolResult(ok: boolean, output: string): void {
  const mark = ok ? ui.green(sym.ok) : ui.red(sym.fail);
  const text = truncate(output.trim(), 1200);
  const lines = text.split('\n');
  for (const line of lines) {
    console.log(`  ${ui.gray('│')} ${line}`);
  }
  console.log(`  ${mark}`);
}

export function finalAnswer(text: string): void {
  console.log(`\n${ui.green(ui.bold('Готово'))}`);
  console.log(ui.gray('─'.repeat(60)));
  console.log(text.trim());
  console.log(ui.gray('─'.repeat(60)));
}

/** Обрезка текста до max символов (по границе строки, если возможно). */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const cut = head.lastIndexOf('\n');
  const body = cut > max * 0.6 ? head.slice(0, cut) : head;
  return `${body}\n${ui.gray(`… (обрезано, всего ${text.length} символов)`)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

/** Однострочное представление аргументов инструмента для консоли. */
export function summarizeArgs(args: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined) continue;
    let shown: string;
    if (typeof value === 'string') {
      shown = value.length > 60 ? `"${value.slice(0, 57)}…"` : `"${value}"`;
    } else {
      shown = JSON.stringify(value) ?? String(value);
    }
    parts.push(`${key}=${shown}`);
  }
  return parts.join(' ');
}

/** Крутилка ожидания. В неинтерактивном терминале — пустышка. */
export interface Spinner {
  stop(): void;
}

export function createSpinner(label: string): Spinner {
  if (!supportsColor || !process.stdout.isTTY) {
    return { stop() {} };
  }
  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let index = 0;
  const timer = setInterval(() => {
    const frame = frames[index % frames.length]!;
    process.stdout.write(`\r${ui.cyan(frame)} ${ui.gray(label)}   `);
    index += 1;
  }, 80);
  return {
    stop() {
      clearInterval(timer);
      process.stdout.write('\r\u001b[2K');
    },
  };
}

/** Промптер: подтверждения и ввод строк в REPL-режиме. */
export interface Prompter {
  confirm(question: string): Promise<boolean>;
  ask(question: string): Promise<string>;
  close(): void;
}

export function createPrompter(): Prompter {
  // readline грузим лениво: в неинтерактивном режиме он не нужен.
  let rl: import('node:readline/promises').Interface | null = null;

  async function getInterface(): Promise<import('node:readline/promises').Interface> {
    if (!rl) {
      const readline = await import('node:readline/promises');
      rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    }
    return rl;
  }

  return {
    async confirm(question: string): Promise<boolean> {
      if (!process.stdin.isTTY) {
        warn('Нет интерактивного ввода — действие пропущено. Используйте --auto для автономного режима.');
        return false;
      }
      const iface = await getInterface();
      const answer = (await iface.question(`${question} ${ui.gray('[y/N]')} `))
        .trim()
        .toLowerCase();
      return answer === 'y' || answer === 'yes' || answer === 'д' || answer === 'да';
    },
    async ask(question: string): Promise<string> {
      const iface = await getInterface();
      return iface.question(question);
    },
    close(): void {
      rl?.close();
      rl = null;
    },
  };
}
