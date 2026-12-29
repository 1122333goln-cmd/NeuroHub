/**
 * Инструменты агента: РЕАЛЬНЫЙ доступ к файловой системе и командам ОС.
 *
 * Каждый инструмент получает аргументы (объект из `args` блока ```tool) и
 * возвращает результат `{ ok, output }`, который уходит обратно в модель.
 *
 * Безопасность: файловые операции внутри рабочей папки выполняются молча,
 * всё потенциально разрушительное (команды ОС, удаление, открытие приложений,
 * а также любой доступ вне рабочей папки) требует подтверждения пользователя —
 * кроме автономного режима (`--auto`).
 */
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { formatBytes, type Prompter } from './ui';

export interface ToolContext {
  /** Корень, внутри которого агент работает без подтверждений. */
  workspace: string;
  /** Автономный режим: подтверждения отключены. */
  auto: boolean;
  prompter: Prompter;
}

export interface ToolResult {
  ok: boolean;
  output: string;
}

export interface ToolDef {
  name: string;
  /** Компактная схема вызова для системного промпта. */
  signature: string;
  description: string;
  /** Требует подтверждения всегда (а не только вне рабочей папки). */
  dangerous?: boolean;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
}

const MAX_READ_CHARS = 40_000;
const MAX_OUTPUT_CHARS = 20_000;
const MAX_LIST_ENTRIES = 400;
const MAX_SEARCH_MATCHES = 200;
const MAX_SEARCH_FILE_BYTES = 2_000_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;
const MAX_COMMAND_TIMEOUT_MS = 600_000;

/** Служебные каталоги, которые не обходим при рекурсивном поиске. */
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'build',
  '.cache',
  '.turbo',
  'out',
  'coverage',
]);

// --- Разбор аргументов ------------------------------------------------------

function str(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  return String(value);
}

function num(args: Record<string, unknown>, key: string): number | null {
  const value = args[key];
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function fail(error: unknown): ToolResult {
  return { ok: false, output: error instanceof Error ? error.message : String(error) };
}

/** Превращает аргумент пути в абсолютный путь (по умолчанию — рабочая папка). */
function targetPath(raw: string, ctx: ToolContext): string {
  const value = raw.trim();
  if (!value) return ctx.workspace;
  return path.isAbsolute(value) ? path.normalize(value) : path.resolve(ctx.workspace, value);
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Спрашивает подтверждение для опасных/внешних операций. null — можно идти. */
async function guard(
  name: string,
  dangerous: boolean,
  target: string | null,
  ctx: ToolContext,
): Promise<ToolResult | null> {
  if (ctx.auto) return null;
  const outside = target !== null && !isInside(ctx.workspace, target);
  if (!dangerous && !outside) return null;
  const what = outside
    ? `${name}: ДОСТУП ВНЕ рабочей папки → ${target}`
    : `${name}: потенциально опасная операция`;
  const confirmed = await ctx.prompter.confirm(`${what}. Выполнить?`);
  return confirmed ? null : { ok: false, output: 'Отклонено пользователем.' };
}

// --- Вспомогательные функции ------------------------------------------------

async function execCommand(
  command: string,
  cwd: string,
  timeoutMs: number,
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const child = isWin
      ? spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', command], { cwd, windowsHide: true })
      : spawn('/bin/sh', ['-c', command], { cwd, windowsHide: true });

    let output = '';
    const push = (chunk: Buffer) => {
      if (output.length < MAX_OUTPUT_CHARS * 2) output += chunk.toString('utf8');
    };
    child.stdout?.on('data', push);
    child.stderr?.on('data', push);

    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, output: `Ошибка запуска: ${err.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output });
    });
  });
}

async function openTarget(raw: string, ctx: ToolContext): Promise<void> {
  const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  const finalTarget = isUrl ? raw : targetPath(raw, ctx);
  const isWin = process.platform === 'win32';
  const [cmd, cmdArgs] = isWin
    ? ['cmd.exe', ['/c', 'start', '', finalTarget]]
    : process.platform === 'darwin'
      ? ['open', [finalTarget]]
      : ['xdg-open', [finalTarget]];

  const child = spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {
    /* приложение не найдено — молча игнорируем, откроется чем-нибудь другим */
  });
  child.unref();
}

async function walk(dir: string, visit: (file: string) => Promise<void>): Promise<void> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(path.join(dir, entry.name), visit);
    } else if (entry.isFile()) {
      await visit(path.join(dir, entry.name));
    }
  }
}

// --- Инструменты ------------------------------------------------------------

const listDir: ToolDef = {
  name: 'list_dir',
  signature: 'list_dir({ path?: string })',
  description: 'Список файлов и папок в каталоге (по умолчанию — рабочая папка).',
  async run(args, ctx) {
    const dir = targetPath(str(args, 'path'), ctx);
    const stop = await guard('list_dir', false, dir, ctx);
    if (stop) return stop;
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const items = entries
        .map((e) => ({ name: e.name, dir: e.isDirectory() }))
        .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
      if (items.length === 0) return { ok: true, output: `(пусто) ${dir}` };

      const shown = items.slice(0, MAX_LIST_ENTRIES);
      const lines: string[] = [];
      for (const item of shown) {
        if (item.dir) {
          lines.push(`${item.name}/`);
          continue;
        }
        let size = '';
        try {
          const stat = await fs.stat(path.join(dir, item.name));
          size = formatBytes(stat.size);
        } catch {
          size = '';
        }
        lines.push(`${item.name}${size ? `  (${size})` : ''}`);
      }
      if (items.length > shown.length) lines.push(`… ещё ${items.length - shown.length} элементов`);
      return { ok: true, output: `${dir}\n${lines.join('\n')}` };
    } catch (error) {
      return fail(error);
    }
  },
};

const readFile: ToolDef = {
  name: 'read_file',
  signature: 'read_file({ path: string, start_line?: number, end_line?: number })',
  description: 'Прочитать текстовый файл. Можно указать диапазон строк.',
  async run(args, ctx) {
    if (!str(args, 'path').trim()) return { ok: false, output: 'Не указан path.' };
    const file = targetPath(str(args, 'path'), ctx);
    const stop = await guard('read_file', false, file, ctx);
    if (stop) return stop;
    try {
      const raw = await fs.readFile(file, 'utf8');
      const allLines = raw.split(/\r?\n/);
      const total = allLines.length;
      const startArg = num(args, 'start_line');
      const endArg = num(args, 'end_line');
      const from = startArg && startArg > 0 ? Math.min(Math.floor(startArg), total) : 1;
      const to = endArg && endArg > 0 ? Math.min(Math.floor(endArg), total) : total;
      const slice = allLines.slice(from - 1, Math.max(from, to));

      let body = slice.join('\n');
      let note = startArg || endArg ? ` (строки ${from}–${Math.max(from, to)} из ${total})` : ` (${total} строк)`;
      if (body.length > MAX_READ_CHARS) {
        body = `${body.slice(0, MAX_READ_CHARS)}\n… (файл обрезан)`;
        note += ' [обрезано]';
      }
      return { ok: true, output: `${file}${note}\n\n${body || '(пусто)'}` };
    } catch (error) {
      return fail(error);
    }
  },
};

const writeFile: ToolDef = {
  name: 'write_file',
  signature: 'write_file({ path: string, content: string })',
  description: 'Создать или перезаписать файл (родительские папки создаются автоматически).',
  async run(args, ctx) {
    if (!str(args, 'path').trim()) return { ok: false, output: 'Не указан path.' };
    const file = targetPath(str(args, 'path'), ctx);
    const stop = await guard('write_file', false, file, ctx);
    if (stop) return stop;
    const content = typeof args.content === 'string' ? args.content : str(args, 'content');
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content, 'utf8');
      return { ok: true, output: `Записано ${formatBytes(Buffer.byteLength(content, 'utf8'))}: ${file}` };
    } catch (error) {
      return fail(error);
    }
  },
};

const editFile: ToolDef = {
  name: 'edit_file',
  signature: 'edit_file({ path: string, old: string, new: string, all?: boolean })',
  description: 'Заменить фрагмент текста в файле (old → new). По умолчанию — первое вхождение.',
  async run(args, ctx) {
    if (!str(args, 'path').trim()) return { ok: false, output: 'Не указан path.' };
    const file = targetPath(str(args, 'path'), ctx);
    const stop = await guard('edit_file', false, file, ctx);
    if (stop) return stop;
    const oldText = typeof args.old === 'string' ? args.old : str(args, 'old');
    const newText = typeof args.new === 'string' ? args.new : str(args, 'new');
    if (!oldText) return { ok: false, output: 'Не указан old (что искать).' };

    try {
      const current = await fs.readFile(file, 'utf8');
      const occurrences = current.split(oldText).length - 1;
      if (occurrences === 0) return { ok: false, output: `Фрагмент не найден в ${file}.` };
      const replaceAll = args.all === true || args.all === 'true';
      const updated = replaceAll
        ? current.split(oldText).join(newText)
        : current.replace(oldText, newText);
      await fs.writeFile(file, updated, 'utf8');
      const done = replaceAll ? occurrences : 1;
      return { ok: true, output: `Заменено вхождений: ${done} в ${file}` };
    } catch (error) {
      return fail(error);
    }
  },
};

const makeDir: ToolDef = {
  name: 'make_dir',
  signature: 'make_dir({ path: string })',
  description: 'Создать папку (рекурсивно).',
  async run(args, ctx) {
    if (!str(args, 'path').trim()) return { ok: false, output: 'Не указан path.' };
    const dir = targetPath(str(args, 'path'), ctx);
    const stop = await guard('make_dir', false, dir, ctx);
    if (stop) return stop;
    try {
      await fs.mkdir(dir, { recursive: true });
      return { ok: true, output: `Создана папка: ${dir}` };
    } catch (error) {
      return fail(error);
    }
  },
};

const movePath: ToolDef = {
  name: 'move_path',
  signature: 'move_path({ from: string, to: string })',
  description: 'Переместить или переименовать файл/папку.',
  async run(args, ctx) {
    if (!str(args, 'from').trim() || !str(args, 'to').trim()) {
      return { ok: false, output: 'Нужны from и to.' };
    }
    const from = targetPath(str(args, 'from'), ctx);
    const to = targetPath(str(args, 'to'), ctx);
    const stop = (await guard('move_path', false, from, ctx)) ?? (await guard('move_path', false, to, ctx));
    if (stop) return stop;
    try {
      await fs.mkdir(path.dirname(to), { recursive: true });
      await fs.rename(from, to);
      return { ok: true, output: `${from} → ${to}` };
    } catch {
      // Частный случай: перемещение между разными дисками — копируем и удаляем.
      try {
        await fs.cp(from, to, { recursive: true });
        await fs.rm(from, { recursive: true, force: true });
        return { ok: true, output: `${from} → ${to}` };
      } catch (error) {
        return fail(error);
      }
    }
  },
};

const deletePath: ToolDef = {
  name: 'delete_path',
  signature: 'delete_path({ path: string })',
  description: 'Удалить файл или папку (рекурсивно). ОПАСНО.',
  dangerous: true,
  async run(args, ctx) {
    if (!str(args, 'path').trim()) return { ok: false, output: 'Не указан path.' };
    const target = targetPath(str(args, 'path'), ctx);
    if (target === ctx.workspace) {
      return { ok: false, output: 'Отказано: нельзя удалить саму рабочую папку.' };
    }
    const stop = await guard('delete_path', true, target, ctx);
    if (stop) return stop;
    try {
      await fs.rm(target, { recursive: true, force: true });
      return { ok: true, output: `Удалено: ${target}` };
    } catch (error) {
      return fail(error);
    }
  },
};

const searchFiles: ToolDef = {
  name: 'search_files',
  signature: 'search_files({ pattern: string, path?: string, ext?: string })',
  description:
    'Найти строки по регулярному выражению в файлах (рекурсивно, без node_modules/.git). Необязательный ext — расширение файла.',
  async run(args, ctx) {
    const patternRaw = str(args, 'pattern');
    if (!patternRaw) return { ok: false, output: 'Не указан pattern.' };
    let regex: RegExp;
    try {
      regex = new RegExp(patternRaw, 'i');
    } catch {
      return { ok: false, output: `Некорректное регулярное выражение: ${patternRaw}` };
    }
    const root = targetPath(str(args, 'path'), ctx);
    const stop = await guard('search_files', false, root, ctx);
    if (stop) return stop;
    const ext = str(args, 'ext').trim().replace(/^\./, '').toLowerCase();

    const results: string[] = [];
    await walk(root, async (file) => {
      if (results.length >= MAX_SEARCH_MATCHES) return;
      if (ext && !file.toLowerCase().endsWith(`.${ext}`)) return;
      try {
        const stat = await fs.stat(file);
        if (stat.size > MAX_SEARCH_FILE_BYTES) return;
        const text = await fs.readFile(file, 'utf8');
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i] ?? '';
          if (regex.test(line)) {
            results.push(`${path.relative(ctx.workspace, file)}:${i + 1}: ${line.trim().slice(0, 200)}`);
            if (results.length >= MAX_SEARCH_MATCHES) break;
          }
        }
      } catch {
        /* бинарный/недоступный файл — пропускаем */
      }
    });

    if (results.length === 0) return { ok: true, output: 'Совпадений не найдено.' };
    return { ok: true, output: results.join('\n') };
  },
};

const runCommand: ToolDef = {
  name: 'run_command',
  signature: 'run_command({ command: string, cwd?: string, timeout_sec?: number })',
  description:
    'Выполнить команду оболочки (cmd.exe на Windows). Возвращает stdout+stderr и код выхода. Не запускайте долгоживущие процессы (dev-серверы).',
  dangerous: true,
  async run(args, ctx) {
    const command = str(args, 'command');
    if (!command.trim()) return { ok: false, output: 'Не указана command.' };
    const cwd = targetPath(str(args, 'cwd'), ctx);
    const stop = await guard('run_command', true, cwd, ctx);
    if (stop) return stop;
    const timeoutSec = num(args, 'timeout_sec');
    const timeoutMs = clamp(
      timeoutSec && timeoutSec > 0 ? timeoutSec * 1000 : DEFAULT_COMMAND_TIMEOUT_MS,
      1_000,
      MAX_COMMAND_TIMEOUT_MS,
    );
    const { code, output } = await execCommand(command, cwd, timeoutMs);
    const body =
      output.length > MAX_OUTPUT_CHARS ? `${output.slice(0, MAX_OUTPUT_CHARS)}\n… (вывод обрезан)` : output;
    return {
      ok: code === 0,
      output: `$ ${command}\n(код выхода: ${code ?? 'null'})\n\n${body || '(нет вывода)'}`,
    };
  },
};

const openPath: ToolDef = {
  name: 'open_path',
  signature: 'open_path({ target: string })',
  description:
    'Открыть приложение, файл, папку или URL средствами ОС (как двойной клик). Например "notepad", "https://ya.ru", "C:\\\\project".',
  dangerous: true,
  async run(args, ctx) {
    const target = str(args, 'target').trim();
    if (!target) return { ok: false, output: 'Не указан target.' };
    const stop = await guard('open_path', true, null, ctx);
    if (stop) return stop;
    try {
      await openTarget(target, ctx);
      return { ok: true, output: `Открыто: ${target}` };
    } catch (error) {
      return fail(error);
    }
  },
};

export const TOOLS: ToolDef[] = [
  listDir,
  readFile,
  writeFile,
  editFile,
  makeDir,
  movePath,
  deletePath,
  searchFiles,
  runCommand,
  openPath,
];
