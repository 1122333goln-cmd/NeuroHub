/**
 * NEUROHUB — главный процесс десктопного приложения.
 *
 * Приложение переиспользует ядро CLI-агента (agent/src/*): тот же клиент шлюза,
 * тот же агентный цикл и те же инструменты реального доступа к ПК. Main-процесс
 * владеет сетью и файловой системой, renderer — только интерфейс (изоляция
 * контекста: window.neurohub через preload).
 */
import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import { appendFileSync } from 'node:fs';
import * as path from 'node:path';

/** Диагностический лог приложения (рядом с данными пользователя). */
function log(...parts: unknown[]): void {
  try {
    const line = `[${new Date().toISOString()}] ${parts
      .map((p) => (typeof p === 'string' ? p : JSON.stringify(p)))
      .join(' ')}\n`;
    appendFileSync(path.join(app.getPath('userData'), 'neurohub-app.log'), line);
  } catch {
    /* логирование не должно мешать работе */
  }
}
import { chatCompletion, fetchAccount, listModels, type ChatMessage } from '../../agent/src/client';
import { runTask, type AgentEvents } from '../../agent/src/agent';
import { TOOLS, type ToolContext } from '../../agent/src/tools';
import {
  clearStoredAuth,
  CONFIG_PATH,
  loadStoredAuth,
  loginViaBrowser,
  saveStoredAuth,
  type StoredAuth,
} from '../../agent/src/auth';
import type { Prompter } from '../../agent/src/ui';

const VERSION = '1.0.0';
// Совместимость: в средах без рабочего GPU (виртуальные машины, RDP, песочницы)
// аппаратное ускорение может мешать созданию окна — отключаем его.
app.disableHardwareAcceleration();
/** Адрес сервиса по умолчанию — как в CLI-агенте. */
const DEFAULT_BASE = 'http://localhost:3000';
const DEFAULT_MODEL = 'openrouter/free';

let win: BrowserWindow | null = null;
/** Рабочая папка агента (по умолчанию — домашний каталог пользователя). */
let workspace = '';
/** Активный запрос чата (для кнопки «Стоп»). */
let chatAbort: AbortController | null = null;
/** Флаг отмены текущей задачи агента. */
const agentCancel = { cancelled: false };

// --- Вспомогательные хелперы ------------------------------------------------

function authConfig(model = DEFAULT_MODEL) {
  const stored = loadStoredAuth();
  if (!stored) throw new Error('Нужно войти в аккаунт NEUROHUB.');
  return { baseUrl: stored.baseUrl, apiKey: stored.apiKey, model, temperature: 0.2 };
}

function maskKey(key: string): string {
  const tail = key.slice(-4);
  return `${key.slice(0, Math.min(6, Math.max(0, key.length - 4)))}${'•'.repeat(12)}${tail}`;
}

function status(auth: StoredAuth | null) {
  return {
    baseUrl: auth?.baseUrl ?? DEFAULT_BASE,
    email: auth?.email ?? null,
    hasKey: Boolean(auth),
    maskedKey: auth ? maskKey(auth.apiKey) : null,
  };
}

// --- Мост подтверждений для агента ------------------------------------------
// Инструменты агента спрашивают разрешение через Prompter; в GUI подтверждение
// приходит из окна — main отправляет вопрос и ждёт ответ renderer'а.

let promptSeq = 0;
const pendingPrompts = new Map<number, (value: boolean) => void>();

function guiPrompter(): Prompter {
  return {
    confirm(question: string): Promise<boolean> {
      return new Promise<boolean>((resolve) => {
        const id = ++promptSeq;
        pendingPrompts.set(id, resolve);
        win?.webContents.send('agent:ask', { id, question });
      });
    },
    async ask(): Promise<string> {
      return '';
    },
    close(): void {
      for (const resolve of pendingPrompts.values()) resolve(false);
      pendingPrompts.clear();
    },
  };
}

// --- Окно -------------------------------------------------------------------

function createWindow(): void {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 940,
    minHeight: 620,
    backgroundColor: '#08080a',
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0c0c0f', symbolColor: '#a1a1aa', height: 48 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.once('ready-to-show', () => {
    log('ready-to-show');
    win?.show();
  });
  win.on('closed', () => {
    win = null;
    for (const resolve of pendingPrompts.values()) resolve(false);
    pendingPrompts.clear();
  });

  win.webContents.on('did-finish-load', () => log('did-finish-load'));
  win.webContents.on('did-fail-load', (_event, code, description, url) =>
    log('did-fail-load', code, description, url),
  );
  win.webContents.on('render-process-gone', (_event, details) =>
    log('render-process-gone', details),
  );
  win.webContents.on('preload-error', (_event, preloadPath, error) =>
    log('preload-error', preloadPath, String(error)),
  );
  win.webContents.on('console-message', (_event, level, message) =>
    log('renderer-console', level, message),
  );

  // Страховка: если ready-to-show не сработал (например, сбой GPU/отрисовки),
  // всё равно показываем окно, чтобы приложение не оставалось невидимым.
  setTimeout(() => {
    if (win && !win.isVisible()) {
      log('fallback show: окно ещё не отрисовано');
      win.show();
    }
  }, 1500);

  const indexPath = path.join(__dirname, 'renderer', 'index.html');
  log('loadFile', indexPath);
  win.loadFile(indexPath).catch((error) => log('loadFile error', String(error)));
}

// --- Регистрация IPC --------------------------------------------------------

function registerIpc(): void {
  ipcMain.handle('app:info', () => ({
    version: VERSION,
    workspace,
    platform: process.platform,
    configPath: CONFIG_PATH,
  }));

  ipcMain.handle('app:open-external', async (_event, url: string) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('workspace:pick', async () => {
    const options: Electron.OpenDialogOptions = {
      title: 'Выберите рабочую папку агента',
      defaultPath: workspace,
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (!result.canceled && result.filePaths[0]) workspace = result.filePaths[0];
    return workspace;
  });

  ipcMain.handle('auth:status', () => status(loadStoredAuth()));

  ipcMain.handle('auth:login', async (_event, baseUrlRaw: string) => {
    const baseUrl = (baseUrlRaw || DEFAULT_BASE).replace(/\/+$/, '');
    const result = await loginViaBrowser(
      baseUrl,
      (url) => {
        win?.webContents.send('auth:link', url);
      },
      300_000,
      // В Electron ссылку надёжнее открыть системным обработчиком: он не
      // искажает query-строку (порт + state) в отличие от запуска через cmd.
      (url) => {
        void shell.openExternal(url);
      },
    );
    saveStoredAuth({
      baseUrl,
      apiKey: result.apiKey,
      email: result.email || undefined,
      savedAt: new Date().toISOString(),
    });
    return status(loadStoredAuth());
  });

  ipcMain.handle('auth:logout', () => {
    clearStoredAuth();
    return status(null);
  });

  ipcMain.handle('auth:copy-key', () => {
    const auth = loadStoredAuth();
    if (!auth) return false;
    clipboard.writeText(auth.apiKey);
    return true;
  });

  ipcMain.handle('models:list', () => listModels(authConfig()));

  ipcMain.handle('account:get', () => fetchAccount(authConfig()));

  ipcMain.handle('tools:list', () =>
    TOOLS.map((tool) => ({
      name: tool.name,
      description: tool.description,
      signature: tool.signature,
      dangerous: tool.dangerous === true,
    })),
  );

  ipcMain.handle('chat:send', async (_event, payload: { model: string; messages: ChatMessage[] }) => {
    chatAbort?.abort();
    const controller = new AbortController();
    chatAbort = controller;
    try {
      const outcome = await chatCompletion(
        authConfig(payload.model || DEFAULT_MODEL),
        payload.messages,
        (delta) => win?.webContents.send('chat:delta', delta),
        controller.signal,
      );
      return { ok: true, ...outcome };
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return { ok: false, aborted: true, content: '', error: 'Остановлено' };
      }
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, content: '', error: message };
    } finally {
      if (chatAbort === controller) chatAbort = null;
    }
  });

  ipcMain.handle('chat:cancel', () => {
    chatAbort?.abort();
    chatAbort = null;
    return true;
  });

  ipcMain.handle('agent:run', async (_event, payload: { task: string; model: string; auto: boolean; models?: string[] }) => {
    agentCancel.cancelled = false;
    const prompter = guiPrompter();
    const events: AgentEvents = {
      onStep: (index) => win?.webContents.send('agent:event', { type: 'step', index }),
      onInfo: (text) => win?.webContents.send('agent:event', { type: 'info', text }),
      onDelta: (text) => win?.webContents.send('agent:event', { type: 'delta', text }),
      onToolStart: (name, summary) =>
        win?.webContents.send('agent:event', { type: 'tool-start', name, summary }),
      onToolEnd: (name, ok, output) =>
        win?.webContents.send('agent:event', { type: 'tool-end', name, ok, output }),
      onFinal: (text) => win?.webContents.send('agent:event', { type: 'final', text }),
      onError: (message) => win?.webContents.send('agent:event', { type: 'error', text: message }),
    };

    const toolContext: ToolContext = { workspace, auto: payload.auto, prompter };
    try {
      await runTask(
        {
          chat: authConfig(payload.model || DEFAULT_MODEL),
          // Запасные модели для авто-переключения при сбое/пустом ответе.
          fallbackModels: payload.models,
          workspace,
          auto: payload.auto,
          maxSteps: 0,
          toolContext,
          events,
          cancel: agentCancel,
        },
        payload.task,
      );
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      events.onError?.(message);
      return { ok: false, error: message };
    } finally {
      prompter.close();
    }
  });

  ipcMain.handle('agent:cancel', () => {
    agentCancel.cancelled = true;
    for (const resolve of pendingPrompts.values()) resolve(false);
    pendingPrompts.clear();
    return true;
  });

  ipcMain.handle('agent:answer', (_event, payload: { id: number; value: boolean }) => {
    const resolve = pendingPrompts.get(payload.id);
    if (resolve) {
      pendingPrompts.delete(payload.id);
      resolve(payload.value);
    }
    return true;
  });
}

// --- Запуск -----------------------------------------------------------------

app.whenReady().then(() => {
  workspace = app.getPath('home');
  registerIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
