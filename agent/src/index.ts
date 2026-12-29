#!/usr/bin/env node
/**
 * NEUROHUB Code — точка входа CLI-агента для Windows.
 *
 * Запуск:
 *   neurohub login                      ← авторизация через сайт (один раз)
 *   neurohub "создай проект на React и собери его"
 *   neurohub --model sonnet --auto "напиши тесты"
 *   neurohub --cwd C:\projects\app
 *
 * Ключ берётся из --key, env NEUROHUB_API_KEY или из сохранённой авторизации
 * (~/.neurohub/config.json), поэтому после `neurohub login` параметры не нужны.
 * Без текста задачи и в интерактивном терминале открывается REPL.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { listModels, type ChatConfig } from './client';
import { runTask, type AgentOptions } from './agent';
import { TOOLS, type ToolContext } from './tools';
import {
  CONFIG_PATH,
  clearStoredAuth,
  loadStoredAuth,
  loginViaBrowser,
  saveStoredAuth,
} from './auth';
import { banner, createPrompter, createSpinner, error, info, success, ui } from './ui';

const VERSION = '1.0.0';
const DEFAULT_BASE = 'http://localhost:3000';
const DEFAULT_MODEL = 'openrouter/free';

/** Человекочитаемые алиасы моделей (free + платные). */
const MODEL_ALIASES: Record<string, string> = {
  free: 'openrouter/free',
  glm: 'z-ai/glm-5.3:free',
  gemma: 'google/gemma-4-26b-a4b-it:free',
  nemotron: 'nvidia/nemotron-3.5-super-vl:free',
  flash: 'deepseek/deepseek-v4.1-flash',
  haiku: 'anthropic/claude-haiku-5.5',
  sonnet: 'anthropic/claude-sonnet-5.6',
  opus: 'anthropic/claude-opus-5.6',
  gpt: 'openai/gpt-6.2-sol',
  'gpt-luna': 'openai/gpt-6-luna',
  astra: 'openai/gpt-6.2-astra',
  gemini: 'google/gemini-4-hydrogen',
  deepseek: 'deepseek/deepseek-v4-pro',
};

interface Options {
  key?: string;
  base: string;
  model: string;
  cwd: string;
  auto: boolean;
  maxSteps: number;
  listModels: boolean;
  showTools: boolean;
  help: boolean;
  task: string;
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    base: '',
    model: '',
    cwd: '',
    auto: false,
    maxSteps: 0,
    listModels: false,
    showTools: false,
    help: false,
    task: '',
  };
  const taskParts: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    switch (arg) {
      case '--key':
        options.key = argv[++i];
        break;
      case '--base':
        options.base = argv[++i] ?? '';
        break;
      case '--model':
      case '-m':
        options.model = argv[++i] ?? '';
        break;
      case '--cwd':
        options.cwd = argv[++i] ?? '';
        break;
      case '--auto':
      case '-y':
        options.auto = true;
        break;
      case '--max-steps':
        options.maxSteps = Number(argv[++i] ?? '0') || 0;
        break;
      case '--list-models':
        options.listModels = true;
        break;
      case '--tools':
        options.showTools = true;
        break;
      case '-h':
      case '--help':
        options.help = true;
        break;
      default:
        taskParts.push(arg);
    }
  }

  options.task = taskParts.join(' ').trim();
  return options;
}

/** Минимальный загрузчик .env из текущей папки (не перетирает заданные переменные). */
function loadDotEnv(): void {
  const file = path.join(process.cwd(), '.env');
  if (!fs.existsSync(file)) return;
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    const name = match[1]!;
    if (process.env[name] !== undefined) continue;
    let value = match[2] ?? '';
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[name] = value;
  }
}

function resolveModel(raw: string): string {
  const value = raw.trim();
  if (!value) return DEFAULT_MODEL;
  return MODEL_ALIASES[value.toLowerCase()] ?? value;
}

function printHelp(): void {
  const aliasLines = Object.entries(MODEL_ALIASES)
    .map(([alias, id]) => `  ${alias.padEnd(10)} ${id}`)
    .join('\n');

  console.log(`
${ui.bold('NEUROHUB Code')} — автономный ИИ-агент для Windows на базе сервиса NEUROHUB.

${ui.bold('Использование')}
  neurohub [опции] "текст задачи"
  neurohub login [--base <url>]        вход через сайт (автоматическая авторизация)
  neurohub login --key <sk-ai-...>     сохранить ключ вручную
  neurohub logout                      удалить сохранённую авторизацию

${ui.bold('Опции')}
  --key <sk-ai-...>     API-ключ NEUROHUB (или env NEUROHUB_API_KEY)
  --base <url>          адрес сервиса (по умолчанию ${DEFAULT_BASE})
  --model <id|alias>    модель (по умолчанию ${DEFAULT_MODEL})
  --cwd <path>          рабочая папка агента (по умолчанию текущая)
  --auto, -y            автономный режим: без подтверждений опасных действий
  --max-steps <n>       ограничить число шагов модели (0 = без ограничений)
  --list-models         показать доступные на тарифе модели (free + платные)
  --tools               показать инструменты агента
  -h, --help            эта справка

${ui.bold('Команды в интерактивном режиме')}
  /exit                 выход          /tools — список инструментов
  /help                 справка

${ui.bold('Алиасы моделей')}
${aliasLines}

${ui.bold('Авторизация')}
  neurohub login открывает страницу сервиса в браузере: если вы уже вошли в
  аккаунт, персональный ключ sk-ai-… вернётся в терминал и сохранится в
  ${CONFIG_PATH}
  Дальше агент запускается без ключа в аргументах. Порядок поиска ключа:
  --key → NEUROHUB_API_KEY → сохранённая авторизация.

${ui.bold('Примеры')}
  neurohub login
  neurohub "создай проект на Next.js в папке site и запусти сборку"
  neurohub --model sonnet --auto "добавь тесты для src/lib/billing.ts"
  neurohub --model opus --cwd C:\\projects\\app "почини ошибки типов"
  neurohub --list-models
`);
}

function printTools(): void {
  console.log(`\n${ui.bold('Инструменты агента')}\n`);
  for (const tool of TOOLS) {
    const mark = tool.dangerous ? ui.yellow(' [опасный]') : '';
    console.log(`  ${ui.cyan(tool.name)}${mark}`);
    console.log(`      ${ui.gray(tool.description)}`);
    console.log(`      ${ui.gray(`аргументы: ${tool.signature}`)}`);
  }
  console.log('');
}

async function printModels(chat: ChatConfig): Promise<void> {
  const spinner = createSpinner('Загружаю модели…');
  try {
    const models = await listModels(chat);
    spinner.stop();
    if (models.length === 0) {
      info('Модели не найдены.');
      return;
    }
    console.log(`\n${ui.bold('Доступные модели')}\n`);
    for (const model of models) {
      const tag = model.isFree ? ui.green('[free]') : ui.yellow('[paid]');
      console.log(`  ${tag} ${model.id}`);
      console.log(`        ${ui.gray(`${model.label}${model.vendor ? ` · ${model.vendor}` : ''}`)}`);
    }
    console.log('');
  } catch (caught) {
    spinner.stop();
    error(caught instanceof Error ? caught.message : String(caught));
    process.exitCode = 1;
  }
}

/** Команда, если первым аргументом явно указано login/logout. */
function takeCommand(argv: string[]): 'run' | 'login' | 'logout' {
  if (argv[0] === 'login' || argv[0] === 'logout') return argv.shift() as 'login' | 'logout';
  return 'run';
}

const AUTH_HINT =
  'Выполните `neurohub login` — вход через сайт, ключ сохранится автоматически.';

/** `neurohub login` — авторизация через сайт (или сохранение ключа вручную). */
async function runLogin(options: Options, baseUrl: string): Promise<void> {
  const manualKey = options.key || process.env.NEUROHUB_API_KEY || '';

  if (manualKey) {
    saveStoredAuth({ baseUrl, apiKey: manualKey, savedAt: new Date().toISOString() });
    success(`Ключ сохранён: ${ui.gray(CONFIG_PATH)}`);
    info(ui.gray('Теперь агент запускается без параметров: neurohub "ваша задача"'));
    return;
  }

  console.log(`\n${ui.bold('Авторизация NEUROHUB Code')}`);
  info(`${ui.gray('сервис:')} ${baseUrl}`);
  info(ui.gray('Если браузер не откроется — перейдите по ссылке ниже вручную.'));
  console.log('');

  try {
    const result = await loginViaBrowser(baseUrl, (url) => {
      info(`${ui.gray('ссылка:')} ${ui.cyan(url)}`);
    });
    saveStoredAuth({
      baseUrl,
      apiKey: result.apiKey,
      email: result.email || undefined,
      savedAt: new Date().toISOString(),
    });
    success(
      `Авторизация выполнена${result.email ? ` (${result.email})` : ''}. Ключ сохранён: ${ui.gray(CONFIG_PATH)}`,
    );
    info(ui.gray('Теперь агент запускается без параметров: neurohub "ваша задача"'));
  } catch (caught) {
    console.log('');
    error(caught instanceof Error ? caught.message : String(caught));
    info(ui.gray('Можно сохранить ключ вручную: neurohub login --key sk-ai-...'));
    process.exitCode = 1;
  }
}

async function main(): Promise<void> {
  loadDotEnv();
  const argv = process.argv.slice(2);
  const command = takeCommand(argv);
  const options = parseArgs(argv);

  if (options.help) {
    printHelp();
    return;
  }
  if (options.showTools) {
    printTools();
    return;
  }

  const stored = loadStoredAuth();
  const baseUrl = (
    options.base ||
    process.env.NEUROHUB_BASE_URL ||
    stored?.baseUrl ||
    DEFAULT_BASE
  ).replace(/\/+$/, '');

  if (command === 'logout') {
    if (clearStoredAuth()) success(`Сохранённая авторизация удалена: ${ui.gray(CONFIG_PATH)}`);
    else info(ui.gray('Сохранённой авторизации нет — удалять нечего.'));
    return;
  }

  if (command === 'login') {
    await runLogin(options, baseUrl);
    return;
  }

  let apiKey = options.key || process.env.NEUROHUB_API_KEY || '';
  let authSource = options.key ? 'ключ из --key' : 'ключ из NEUROHUB_API_KEY';
  if (!apiKey && stored) {
    apiKey = stored.apiKey;
    authSource = stored.email ? `аккаунт ${stored.email}` : 'сохранённая авторизация';
  }

  const model = resolveModel(options.model || process.env.NEUROHUB_MODEL || DEFAULT_MODEL);
  const workspace = path.resolve(options.cwd || process.cwd());

  if (!apiKey) {
    error('Не задан API-ключ.');
    info(ui.gray(AUTH_HINT));
    info(ui.gray('Либо укажите --key sk-ai-... / переменную NEUROHUB_API_KEY.'));
    process.exitCode = 1;
    return;
  }

  try {
    fs.mkdirSync(workspace, { recursive: true });
  } catch (caught) {
    error(`Не удалось создать рабочую папку ${workspace}: ${caught instanceof Error ? caught.message : String(caught)}`);
    process.exitCode = 1;
    return;
  }

  const chat: ChatConfig = { baseUrl, apiKey, model, temperature: 0.2 };

  if (options.listModels) {
    await printModels(chat);
    return;
  }

  const prompter = createPrompter();
  const toolContext: ToolContext = { workspace, auto: options.auto, prompter };
  const agentOptions: AgentOptions = {
    chat,
    workspace,
    auto: options.auto,
    maxSteps: options.maxSteps,
    toolContext,
  };

  process.on('SIGINT', () => {
    prompter.close();
    console.log('');
    process.exit(0);
  });

  banner(VERSION, model, workspace);
  info(`${ui.gray('сервер:')} ${baseUrl}`);
  info(`${ui.gray('авторизация:')} ${authSource}`);
  info(
    `${ui.gray('режим:')} ${
      options.auto ? ui.yellow('автономный (без подтверждений)') : ui.green('с подтверждениями опасных действий')
    }`,
  );

  if (options.task) {
    await runTask(agentOptions, options.task);
    prompter.close();
    return;
  }

  if (!process.stdin.isTTY) {
    error('Текст задачи не передан. Укажите задачу аргументом: neurohub "ваша задача".');
    prompter.close();
    process.exitCode = 1;
    return;
  }

  info(ui.gray('Введите задачу. /exit — выход, /tools — инструменты, /help — справка.'));
  for (;;) {
    const input = (await prompter.ask(`\n${ui.cyan('▌')} `)).trim();
    if (!input) continue;
    if (input === '/exit' || input === '/quit' || input === 'exit' || input === 'quit') break;
    if (input === '/tools') {
      printTools();
      continue;
    }
    if (input === '/help') {
      printHelp();
      continue;
    }
    await runTask(agentOptions, input);
  }
  prompter.close();
}

main().catch((caught) => {
  error(caught instanceof Error ? caught.stack ?? caught.message : String(caught));
  process.exitCode = 1;
});
