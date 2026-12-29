/**
 * Авторизация агента через сайт NEUROHUB.
 *
 * `neurohub login` поднимает локальный HTTP-сервер на 127.0.0.1, открывает в
 * браузере страницу {base}/cli-auth и ждёт, пока сайт (по действующей cookie-
 * сессии Supabase) не вернёт персональный API-ключ на этот локальный порт.
 * Полученный ключ сохраняется в ~/.neurohub/config.json, поэтому в дальнейшем
 * агент запускается без параметров и без ручного копирования ключа.
 */
import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';

export interface StoredAuth {
  baseUrl: string;
  apiKey: string;
  email?: string;
  savedAt: string;
}

export interface LoginResult {
  apiKey: string;
  email: string;
}

const CONFIG_DIR = path.join(os.homedir(), '.neurohub');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

/** Путь к файлу с сохранённой сессией (для подсказок в консоли). */
export const CONFIG_PATH = CONFIG_FILE;

/** Читает сохранённую авторизацию. Битый/отсутствующий файл — просто null. */
export function loadStoredAuth(): StoredAuth | null {
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const data = parsed as Record<string, unknown>;
    const apiKey = typeof data.apiKey === 'string' ? data.apiKey.trim() : '';
    const baseUrl = typeof data.baseUrl === 'string' ? data.baseUrl.trim() : '';
    if (!apiKey || !baseUrl) return null;
    return {
      apiKey,
      baseUrl,
      email: typeof data.email === 'string' ? data.email : undefined,
      savedAt: typeof data.savedAt === 'string' ? data.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/** Сохраняет авторизацию в домашнюю папку пользователя. */
export function saveStoredAuth(auth: StoredAuth): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, `${JSON.stringify(auth, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    // На Windows вызов безвреден, на Unix дополнительно закрывает файл от других.
    fs.chmodSync(CONFIG_FILE, 0o600);
  } catch {
    /* не критично */
  }
}

/** Удаляет сохранённую авторизацию. true — файл был. */
export function clearStoredAuth(): boolean {
  try {
    fs.rmSync(CONFIG_FILE);
    return true;
  } catch {
    return false;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

const PAGE_STYLE = [
  'body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;',
  "background:#09090b;color:#e4e4e7;font-family:system-ui,'Segoe UI',sans-serif}",
  '.card{max-width:440px;padding:32px;border:1px solid #27272a;border-radius:16px;background:#111113;text-align:center}',
  'h1{margin:0 0 10px;font-size:20px}p{margin:0;color:#a1a1aa;font-size:14px;line-height:1.5}',
].join('');

function htmlPage(title: string, text: string, accent: string): string {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>NEUROHUB Code</title><style>${PAGE_STYLE}</style></head>
<body><div class="card"><h1 style="color:${accent}">${escapeHtml(title)}</h1><p>${text}</p></div></body></html>`;
}

/** Открывает URL в браузере по умолчанию (как двойной клик по ссылке). */
function openBrowser(url: string): void {
  // Windows: НЕ `cmd /c start` — в командной строке символы `&`/`^` из
  // query-строки (порт + одноразовый state) трактуются как разделители команд,
  // и браузер получает обрезанный URL без `state`. rundll32 вызывает обработчик
  // протокола напрямую, без участия шелла, поэтому ссылка доходит целиком.
  const [command, args] =
    process.platform === 'win32'
      ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];

  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {
      /* браузер не найден — пользователь откроет ссылку вручную */
    });
    child.unref();
  } catch {
    /* ссылка всё равно напечатана в консоли */
  }
}

/**
 * Ждёт возврата API-ключа от сайта на локальный порт.
 * onUrl вызывается с готовой ссылкой авторизации (для печати в консоль).
 * openUrl можно переопределить (например, Electron shell.openExternal), чтобы
 * открывать ссылку максимально надёжно для конкретной среды.
 */
export async function loginViaBrowser(
  baseUrl: string,
  onUrl: (url: string) => void,
  timeoutMs = 300_000,
  openUrl: (url: string) => void = openBrowser,
): Promise<LoginResult> {
  const state = crypto.randomBytes(16).toString('hex');

  const deferred: { resolve: (value: LoginResult) => void; reject: (reason: Error) => void } = {
    resolve: () => {},
    reject: () => {},
  };
  const result = new Promise<LoginResult>((resolve, reject) => {
    deferred.resolve = resolve;
    deferred.reject = reject;
  });

  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    response.setHeader('Cache-Control', 'no-store');

    if (url.pathname !== '/callback') {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Не найдено.');
      return;
    }

    const stateGot = url.searchParams.get('state') ?? '';
    const apiKey = (url.searchParams.get('key') ?? '').trim();
    const email = (url.searchParams.get('email') ?? '').trim();

    if (stateGot !== state || !apiKey) {
      // Неверный state (чужой локальный процесс, предзагрузка ссылки) — просто
      // отвечаем отказом и продолжаем ждать настоящий ответ от сайта.
      response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(
        htmlPage('Не получилось', 'Ответ авторизации не распознан. Повторите вход из терминала.', '#f87171'),
      );
      return;
    }

    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
    response.end(
      htmlPage(
        'Готово',
        `Агент авторизован${email ? ` как <b>${escapeHtml(email)}</b>` : ''}. Вернитесь в терминал — вкладку можно закрыть.`,
        '#4ade80',
      ),
    );
    deferred.resolve({ apiKey, email });
  });

  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') resolve(address.port);
      else reject(new Error('Не удалось открыть локальный порт для авторизации.'));
    });
  });

  const authUrl = `${baseUrl}/cli-auth?port=${port}&state=${state}`;
  const timer = setTimeout(() => {
    deferred.reject(new Error(`Не дождался входа в браузере (${Math.round(timeoutMs / 1000)} с).`));
  }, timeoutMs);

  try {
    onUrl(authUrl);
    openUrl(authUrl);
    return await result;
  } finally {
    clearTimeout(timer);
    server.close();
    // Keep-alive соединение браузера иначе держит процесс живым после входа.
    server.closeAllConnections();
  }
}
