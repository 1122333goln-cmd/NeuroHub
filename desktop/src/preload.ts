/**
 * Preload: единственный мост между интерфейсом и системой.
 *
 * Renderer не имеет доступа к Node — он видит только аккуратный `window.neurohub`.
 * Все сетевые и файловые операции выполняются в main-процессе.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

type Unsubscribe = () => void;

function subscribe(channel: string, callback: (payload: unknown) => void): Unsubscribe {
  const listener = (_event: IpcRendererEvent, payload: unknown) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api = {
  // Приложение и рабочая папка
  appInfo: () => ipcRenderer.invoke('app:info'),
  pickWorkspace: () => ipcRenderer.invoke('workspace:pick'),
  openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),

  // Авторизация
  authStatus: () => ipcRenderer.invoke('auth:status'),
  login: (baseUrl: string) => ipcRenderer.invoke('auth:login', baseUrl),
  logout: () => ipcRenderer.invoke('auth:logout'),
  copyKey: () => ipcRenderer.invoke('auth:copy-key'),

  // Данные аккаунта
  listModels: () => ipcRenderer.invoke('models:list'),
  getAccount: () => ipcRenderer.invoke('account:get'),
  listTools: () => ipcRenderer.invoke('tools:list'),

  // Чат
  chatSend: (payload: { model: string; messages: Array<{ role: string; content: string }> }) =>
    ipcRenderer.invoke('chat:send', payload),
  chatCancel: () => ipcRenderer.invoke('chat:cancel'),

  // Агент
  agentRun: (payload: { task: string; model: string; auto: boolean; models?: string[] }) =>
    ipcRenderer.invoke('agent:run', payload),
  agentCancel: () => ipcRenderer.invoke('agent:cancel'),
  agentAnswer: (id: number, value: boolean) => ipcRenderer.invoke('agent:answer', { id, value }),

  // Потоковые события
  onAuthLink: (cb: (url: string) => void): Unsubscribe => subscribe('auth:link', cb as (p: unknown) => void),
  onChatDelta: (cb: (text: string) => void): Unsubscribe => subscribe('chat:delta', cb as (p: unknown) => void),
  onAgentEvent: (cb: (event: unknown) => void): Unsubscribe => subscribe('agent:event', cb),
  onAgentAsk: (cb: (payload: { id: number; question: string }) => void): Unsubscribe =>
    subscribe('agent:ask', cb as (p: unknown) => void),
};

contextBridge.exposeInMainWorld('neurohub', api);
