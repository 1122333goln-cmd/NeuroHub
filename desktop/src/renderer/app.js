/**
 * Интерфейс десктопного приложения NEUROHUB.
 *
 * Вся «тяжёлая» работа (сеть, файлы, команды) выполняется в главном процессе;
 * здесь — только отрисовка и вызовы window.neurohub.*.
 */
const nh = window.neurohub;
const $ = (id) => document.getElementById(id);

const FALLBACK_TEXT = {
  free_plan: 'Тариф Free — ответ сгенерирован бесплатной моделью.',
  budget_exhausted: 'Лимит 5-часового окна исчерпан — ответ дан бесплатной моделью.',
  plan_expired: 'Срок тарифа истёк — ответ дан бесплатной моделью.',
  monthly_exhausted: 'Месячный лимит исчерпан — ответ дан бесплатной моделью.',
  upstream_unavailable: 'Выбранная модель была перегружена — ответ дал бесплатный авто-роутер.',
};

const state = {
  view: 'home',
  info: null,
  auth: { hasKey: false, email: null, baseUrl: '' },
  models: [],
  account: null,
  chat: { model: '', messages: [], busy: false, bodyEl: null, buffer: '' },
  agent: {
    running: false,
    model: '',
    thought: null,
    thoughtBuffer: '',
    thoughtRaf: 0,
    tool: null,
    autoscroll: true,
  },
  askId: null,
};

const VIEW_TITLES = {
  home: 'Обзор',
  chat: 'Чат с ИИ',
  agent: 'Агент',
  account: 'Кабинет',
};

// --- Вспомогательные функции -------------------------------------------------

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function show(node, visible) {
  node.classList.toggle('hidden', !visible);
}

function shortNum(value) {
  return new Intl.NumberFormat('ru-RU').format(value);
}

function money(value) {
  return `$${Number(value).toFixed(4)}`;
}

function setStatus(node, text, isError) {
  node.textContent = text || '';
  node.classList.toggle('err', Boolean(isError));
}

// --- Навигация ---------------------------------------------------------------

function setView(name) {
  state.view = name;
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.nav === name);
  });
  document.querySelectorAll('.view').forEach((view) => {
    view.classList.toggle('active', view.id === `view-${name}`);
  });
  $('topbar-title').innerHTML = `<b>${VIEW_TITLES[name]}</b> · NEUROHUB`;
  if (name === 'account') void loadAccount();
}

// --- Модели ------------------------------------------------------------------

function fillModels() {
  const html = state.models
    .map((m) => `<option value="${m.id}">${m.label}${m.isFree ? ' — free' : ''}</option>`)
    .join('');
  for (const id of ['chat-model', 'agent-model']) {
    const select = $(id);
    if (!select) continue;
    select.innerHTML = html || '<option value="openrouter/free">OpenRouter Auto (Free)</option>';
  }

  const preferred =
    state.models.find((m) => m.id === 'openrouter/free') ??
    state.models.find((m) => m.isFree) ??
    state.models[0];
  const fallback = preferred ? preferred.id : 'openrouter/free';
  state.chat.model = fallback;
  state.agent.model = fallback;
  $('chat-model').value = fallback;
  $('agent-model').value = fallback;
}

async function loadModels() {
  try {
    state.models = await nh.listModels();
    fillModels();
  } catch (error) {
    // Модели недоступны без авторизации — интерфейс работает на значении по умолчанию.
    state.models = [];
    fillModels();
  }
}

// --- Аккаунт -----------------------------------------------------------------

function renderAccount() {
  const account = state.account;
  const planName = account ? account.planName : state.auth.hasKey ? '…' : 'Free';

  $('plan-badge').textContent = planName;
  $('home-plan').textContent = account ? account.planName : '—';
  $('home-email').textContent = state.auth.email || (state.auth.hasKey ? 'Аккаунт' : 'Гость');
  $('home-version').textContent = state.info
    ? `Версия ${state.info.version} · сервис ${state.auth.baseUrl}`
    : '';

  const side = $('side-account');
  side.innerHTML = '';
  if (state.auth.hasKey) {
    side.append(el('div', 'who', state.auth.email || 'Аккаунт NEUROHUB'));
    side.append(el('div', 'miss', `Тариф ${planName}`));
  } else {
    side.append(el('div', 'miss', 'Нет входа в аккаунт'));
  }

  // Кабинет
  $('acc-email').textContent = state.auth.email || (state.auth.hasKey ? 'Аккаунт' : 'Гость');
  $('acc-sub').textContent = state.auth.hasKey
    ? `ID ключа: ${state.auth.maskedKey || '—'}`
    : 'Войдите, чтобы увидеть ключ и лимиты';
  $('acc-plan').textContent = account ? account.planName : '—';
  $('acc-plan-sub').textContent = account
    ? account.planExpiresAt
      ? `Действует до ${new Date(account.planExpiresAt).toLocaleDateString('ru-RU')}`
      : 'Бессрочно'
    : '—';
  $('acc-keycode').textContent = state.auth.maskedKey || '—';
  $('acc-base').textContent = state.auth.baseUrl
    ? `Base URL: ${state.auth.baseUrl}/api/v1 — совместим с OpenAI SDK, Cursor, LangChain`
    : '';

  // Лимиты окна
  const usageK = $('acc-usage-k');
  const usage = $('acc-usage');
  const usageSub = $('acc-usage-sub');
  const bar = $('acc-bar');
  const chatLimit = $('chat-limit');

  if (account) {
    const isFree = account.plan === 'free';
    if (isFree) {
      const left = Math.max(0, account.requestsLimit - account.requestsUsed);
      usageK.textContent = 'Остаток 5-часового окна';
      usage.textContent = `${shortNum(left)} / ${shortNum(account.requestsLimit)} запросов`;
      usageSub.textContent = account.windowResetAt
        ? `Окно обновится ${new Date(account.windowResetAt).toLocaleString('ru-RU')}`
        : 'Бесплатные модели';
      // Для free лимит окна — запросы, полоса считается по остатку.
      const pct = account.requestsLimit > 0 ? (left / account.requestsLimit) * 100 : 0;
      bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      chatLimit.textContent = `${shortNum(left)} / ${shortNum(account.requestsLimit)} запросов`;
    } else {
      const left = Math.max(0, account.budgetLimitUsd - account.budgetUsedUsd);
      usageK.textContent = 'Остаток 5-часового окна';
      usage.textContent = `${money(left)} из $${Number(account.budgetLimitUsd).toFixed(2)}`;
      usageSub.textContent = account.windowResetAt
        ? `Окно обновится ${new Date(account.windowResetAt).toLocaleString('ru-RU')}`
        : 'Бюджет окна';
      const pct = account.budgetLimitUsd > 0 ? (left / account.budgetLimitUsd) * 100 : 0;
      bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      chatLimit.textContent = `${money(left)} в окне`;
    }
    if (account.isBlocked) {
      usageSub.textContent = 'Аккаунт заблокирован — обратитесь в поддержку';
    }
  } else {
    usageK.textContent = 'Остаток 5-часового окна';
    usage.textContent = '—';
    usageSub.textContent = state.auth.hasKey ? 'Не удалось получить данные' : 'Войдите в аккаунт';
    bar.style.width = '0%';
    chatLimit.textContent = '—';
  }
}

async function loadAccount() {
  if (!state.auth.hasKey) {
    state.account = null;
    renderAccount();
    return;
  }
  try {
    state.account = await nh.getAccount();
  } catch {
    state.account = null;
  }
  renderAccount();
}

// --- Авторизация -------------------------------------------------------------

const loginOverlay = $('login-overlay');
const loginStatus = $('login-status');

function showLogin() {
  show(loginOverlay, true);
}

async function refreshAuth() {
  state.auth = await nh.authStatus();
  renderAccount();
  if (state.auth.hasKey) {
    show(loginOverlay, false);
    await Promise.all([loadModels(), loadAccount()]);
  }
}

async function doLogin() {
  const baseUrl = ($('login-base').value || '').trim() || 'http://localhost:3000';
  const go = $('login-go');
  go.disabled = true;
  show($('login-link'), false);
  loginStatus.innerHTML = '';
  loginStatus.append(el('span', 'spinner'), el('span', '', 'Ожидаю вход в браузере…'));
  try {
    state.auth = await nh.login(baseUrl);
    setStatus(loginStatus, state.auth.email ? `Вход выполнен: ${state.auth.email}` : 'Вход выполнен.');
    await refreshAuth();
  } catch (error) {
    setStatus(loginStatus, error && error.message ? error.message : 'Не удалось выполнить вход.', true);
  } finally {
    go.disabled = false;
  }
}

// --- Чат ---------------------------------------------------------------------

const chatScroll = $('chat-scroll');
const chatInput = $('chat-input');
const chatEmptyEl = $('chat-empty');

function autosize(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight, 190)}px`;
}

function scrollChat() {
  chatScroll.scrollTop = chatScroll.scrollHeight;
}

function clearChat() {
  state.chat.messages = [];
  state.chat.bodyEl = null;
  state.chat.buffer = '';
  chatScroll.innerHTML = '';
  chatScroll.append(chatEmptyEl);
  show(chatEmptyEl, true);
  $('chat-note').textContent = '';
}

function appendUser(text) {
  const wrap = el('div', 'msg user');
  wrap.append(el('div', 'bubble', text));
  const avatar = el('div', 'avatar', 'Я');
  wrap.append(avatar);
  chatScroll.append(wrap);
  scrollChat();
}

function appendAssistant(model) {
  const wrap = el('div', 'msg ai');
  const avatar = el('div', 'avatar ai');
  avatar.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><use href="#i-sparkles"/></svg>';
  const col = el('div');
  col.style.minWidth = '0';
  col.style.flex = '1';
  const meta = el('div', 'meta');
  meta.append(el('span', 'badge', model));
  const body = el('div', 'bubble caret');
  col.append(meta, body);
  wrap.append(avatar, col);
  chatScroll.append(wrap);
  scrollChat();
  return { wrap, meta, body };
}

function setChatBusy(busy) {
  state.chat.busy = busy;
  $('chat-send').disabled = busy;
  show($('chat-send'), !busy);
  show($('chat-stop'), busy);
  chatInput.disabled = busy;
  $('chat-model').disabled = busy;
}

async function sendChat() {
  const text = chatInput.value.trim();
  if (!text || state.chat.busy) return;
  if (!state.auth.hasKey) {
    showLogin();
    return;
  }

  chatInput.value = '';
  autosize(chatInput);
  show(chatEmptyEl, false);
  setChatBusy(true);

  appendUser(text);
  state.chat.messages.push({ role: 'user', content: text });

  const assistant = appendAssistant(state.chat.model);
  state.chat.bodyEl = assistant.body;
  state.chat.buffer = '';
  assistant.body.textContent = '';

  const result = await nh.chatSend({
    model: state.chat.model,
    messages: state.chat.messages,
  });

  state.chat.bodyEl = null;
  setChatBusy(false);
  assistant.body.classList.remove('caret');

  if (result && result.ok) {
    assistant.body.textContent = result.content;
    assistant.meta.innerHTML = '';
    assistant.meta.append(el('span', 'badge', result.modelUsed || state.chat.model));
    if (result.fallbackActive) {
      const note = el('div', 'fallback-note');
      note.textContent =
        FALLBACK_TEXT[result.fallbackReason] ?? 'Сработал Auto-Fallback на бесплатную модель.';
      assistant.meta.parentElement.insertBefore(note, assistant.meta.nextSibling);
    }
    state.chat.messages.push({ role: 'assistant', content: result.content });
    void loadAccount();
  } else if (result && result.aborted) {
    assistant.body.textContent += '\n\n(остановлено)';
    state.chat.messages.pop();
  } else {
    assistant.body.classList.add('error');
    assistant.body.textContent = (result && result.error) || 'Не удалось получить ответ.';
    state.chat.messages.pop();
  }
  scrollChat();
}

// --- Агент -------------------------------------------------------------------

const agentLog = $('agent-log');
const agentLogEmpty = $('agent-log-empty');
const agentToBottom = $('agent-to-bottom');

/** Пользователь «у низа» лога? Если да — можно следовать за новыми шагами. */
function agentAtBottom() {
  return agentLog.scrollHeight - agentLog.scrollTop - agentLog.clientHeight < 48;
}

function agentScrollBottom() {
  agentLog.scrollTop = agentLog.scrollHeight;
}

/** Кнопка «Вниз» видна, только когда пользователь пролистал историю вверх. */
function agentUpdateToBottom() {
  show(agentToBottom, !agentAtBottom());
}

function clearAgentLog() {
  if (state.agent.thoughtRaf) {
    cancelAnimationFrame(state.agent.thoughtRaf);
    state.agent.thoughtRaf = 0;
  }
  state.agent.thought = null;
  state.agent.thoughtBuffer = '';
  agentLog.innerHTML = '';
  agentLog.append(agentLogEmpty);
  show(agentLogEmpty, true);
  show(agentToBottom, false);
}

/**
 * Добавляет элемент в лог. Прокручиваем вниз ТОЛЬКО если пользователь сам
 * находится у нижней границы — иначе он мог бы читать историю, а её бы дёргало.
 */
function logAppend(node) {
  show(agentLogEmpty, false);
  agentLog.append(node);
  if (state.agent.autoscroll) agentScrollBottom();
  agentUpdateToBottom();
  return node;
}

/**
 * Батчит обновление текста «размышлений» модели через requestAnimationFrame:
 * на один чанк стрима не перерисовываем DOM и не дёргаем скролл.
 */
function scheduleThoughtFlush() {
  if (state.agent.thoughtRaf) return;
  state.agent.thoughtRaf = requestAnimationFrame(() => {
    state.agent.thoughtRaf = 0;
    const node = state.agent.thought;
    if (!node) return;
    if (node.textContent !== state.agent.thoughtBuffer) {
      node.textContent = state.agent.thoughtBuffer;
    }
    if (state.agent.autoscroll) agentScrollBottom();
  });
}

function setAgentRunning(running) {
  state.agent.running = running;
  $('agent-run').disabled = running;
  show($('agent-run'), !running);
  show($('agent-stop'), running);
  $('agent-state').textContent = running ? 'работает' : 'ожидание';
  $('agent-state').className = running ? 'badge accent' : 'badge';
}

function handleAgentEvent(event) {
  if (!event || !event.type) return;
  switch (event.type) {
    case 'step': {
      state.agent.tool = null;
      const row = el('div', 'ev-step');
      row.append(el('span', 'dot'), el('span', '', `Шаг ${event.index}: модель думает…`));
      row.querySelector('.dot').style.cssText =
        'height:7px;width:7px;border-radius:999px;background:var(--accent-400);flex-shrink:0';
      logAppend(row);
      break;
    }
    case 'info': {
      logAppend(el('div', 'ev-info', event.text));
      break;
    }
    case 'delta': {
      if (!state.agent.thought) {
        state.agent.thoughtBuffer = '';
        state.agent.thought = logAppend(el('div', 'ev-thought'));
      }
      state.agent.thoughtBuffer += event.text;
      scheduleThoughtFlush();
      break;
    }
    case 'tool-start': {
      state.agent.thought = null;
      state.agent.thoughtBuffer = '';
      const box = el('div', 'tool run');
      const head = el('div', 'tool-head');
      head.append(el('span', 'dot'), el('span', 'name', event.name));
      if (event.summary) head.append(el('span', 'sum', event.summary));
      box.append(head);
      state.agent.tool = box;
      logAppend(box);
      break;
    }
    case 'tool-end': {
      const box = state.agent.tool;
      if (box) {
        box.classList.remove('run');
        box.classList.add(event.ok ? 'ok' : 'fail');
        const pre = el('pre', '', event.output || '(нет вывода)');
        box.append(pre);
        state.agent.tool = null;
      }
      if (state.agent.autoscroll) agentScrollBottom();
      agentUpdateToBottom();
      break;
    }
    case 'final': {
      state.agent.thought = null;
      state.agent.thoughtBuffer = '';
      const box = el('div', 'ev-final');
      const title = el('div', 't');
      title.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-check"/></svg>';
      title.append(el('span', '', 'Готово'));
      box.append(title, el('div', '', event.text));
      logAppend(box);
      break;
    }
    case 'error': {
      logAppend(el('div', 'ev-error', event.text));
      break;
    }
    default:
      break;
  }
}

async function runAgent() {
  const task = $('agent-task').value.trim();
  if (!task || state.agent.running) return;
  if (!state.auth.hasKey) {
    showLogin();
    return;
  }
  clearAgentLog();
  state.agent.thought = null;
  state.agent.thoughtBuffer = '';
  state.agent.tool = null;
  state.agent.autoscroll = true;
  setAgentRunning(true);
  // Запасные модели для авто-переключения при сбое/пустом ответе: сначала
  // бесплатные (чтобы не тянуть платные без нужды), затем остальные.
  const others = state.models.filter((m) => m.id !== state.agent.model);
  const isFree = (m) => m.isFree || m.id === 'openrouter/free';
  const ordered = [...others.filter(isFree), ...others.filter((m) => !isFree(m))];
  const models = [state.agent.model, ...ordered.map((m) => m.id)].slice(0, 4);
  const result = await nh.agentRun({
    task,
    model: state.agent.model,
    auto: $('agent-auto').checked,
    models,
  });
  setAgentRunning(false);
  if (result && !result.ok && result.error) handleAgentEvent({ type: 'error', text: result.error });
  void loadAccount();
}

// --- Подтверждения агента ----------------------------------------------------

function askOverlaySetup() {
  $('ask-allow').addEventListener('click', () => answerAsk(true));
  $('ask-deny').addEventListener('click', () => answerAsk(false));
}

function answerAsk(value) {
  if (state.askId === null) return;
  void nh.agentAnswer(state.askId, value);
  state.askId = null;
  show($('ask-overlay'), false);
}

// --- Данные инструментов -----------------------------------------------------

async function loadTools() {
  try {
    const tools = await nh.listTools();
    $('agent-tools').textContent = `Доступно инструментов: ${tools.length} — файлы, папки, поиск, команды ОС, запуск приложений.`;
  } catch {
    $('agent-tools').textContent = '';
  }
}

// --- Инициализация -----------------------------------------------------------

async function init() {
  // Навигация
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.addEventListener('click', () => setView(item.dataset.nav));
  });
  document.querySelectorAll('[data-goto]').forEach((node) => {
    node.addEventListener('click', () => setView(node.dataset.goto));
  });

  // Информация о приложении
  state.info = await nh.appInfo();
  $('agent-workspace').value = state.info.workspace;
  $('acc-base').textContent = `Base URL: ${state.auth.baseUrl || 'http://localhost:3000'}/api/v1`;

  // Модели и селекты
  $('chat-model').addEventListener('change', (e) => {
    state.chat.model = e.target.value;
  });
  $('agent-model').addEventListener('change', (e) => {
    state.agent.model = e.target.value;
  });

  // Чат
  chatInput.addEventListener('input', () => autosize(chatInput));
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendChat();
    }
  });
  $('chat-send').addEventListener('click', () => void sendChat());
  $('chat-stop').addEventListener('click', () => void nh.chatCancel());
  $('chat-clear').addEventListener('click', clearChat);

  // Агент
  $('agent-run').addEventListener('click', () => void runAgent());
  $('agent-stop').addEventListener('click', () => void nh.agentCancel());
  agentToBottom.addEventListener('click', () => {
    state.agent.autoscroll = true;
    agentScrollBottom();
    agentUpdateToBottom();
  });
  // Если пользователь прокрутил историю вверх — больше не тянем лог вниз.
  agentLog.addEventListener('scroll', () => {
    state.agent.autoscroll = agentAtBottom();
    agentUpdateToBottom();
  });
  $('agent-pick').addEventListener('click', async () => {
    const dir = await nh.pickWorkspace();
    if (dir) $('agent-workspace').value = dir;
  });

  // Кабинет
  $('acc-copy').addEventListener('click', async () => {
    const ok = await nh.copyKey();
    if (ok) {
      const button = $('acc-copy');
      const original = button.innerHTML;
      button.textContent = 'Скопировано';
      setTimeout(() => {
        button.innerHTML = original;
      }, 1600);
    }
  });
  $('acc-logout').addEventListener('click', async () => {
    state.auth = await nh.logout();
    state.account = null;
    state.models = [];
    renderAccount();
    setView('home');
    showLogin();
  });
  $('acc-site').addEventListener('click', () => void nh.openExternal(state.auth.baseUrl || 'http://localhost:3000'));

  // Вход
  $('login-go').addEventListener('click', () => void doLogin());
  $('login-skip').addEventListener('click', () => show(loginOverlay, false));

  // Обновление
  $('btn-refresh').addEventListener('click', async () => {
    if (!state.auth.hasKey) {
      showLogin();
      return;
    }
    await Promise.all([loadModels(), loadAccount()]);
  });

  askOverlaySetup();
  await loadTools();

  // Потоковые события
  nh.onChatDelta((text) => {
    if (!state.chat.bodyEl) return;
    state.chat.buffer += text;
    state.chat.bodyEl.textContent = state.chat.buffer;
    scrollChat();
  });
  nh.onAgentEvent((event) => handleAgentEvent(event));
  nh.onAgentAsk((payload) => {
    state.askId = payload.id;
    $('ask-question').textContent = payload.question;
    show($('ask-overlay'), true);
  });
  nh.onAuthLink((url) => {
    const box = $('login-link');
    box.textContent = url;
    show(box, true);
  });

  // Стартовое состояние авторизации
  await refreshAuth();
  if (!state.auth.hasKey) showLogin();
  setView('home');
}

void init();
