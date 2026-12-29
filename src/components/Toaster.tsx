'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'info';

type ToastItem = {
  id: number;
  title: string;
  description?: string;
  variant: ToastVariant;
  duration: number;
  leaving: boolean;
  paused: boolean;
};

type ToastInput = {
  title: string;
  description?: string;
  variant?: ToastVariant;
  duration?: number;
};

type ToastApi = {
  toast: (input: ToastInput) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
};

const ToastContext = createContext<ToastApi | null>(null);

/** Хук для показа уведомлений: const { success, error, info } = useToast(); */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast нужно вызывать внутри <ToastProvider>');
  return api;
}

const VARIANTS: Record<
  ToastVariant,
  { Icon: typeof Info; bubble: string; bar: string; live: 'polite' | 'assertive' }
> = {
  success: {
    Icon: CheckCircle2,
    bubble: 'border-accent-400/40 bg-accent-500/15 text-accent-300',
    bar: 'bg-gradient-to-r from-accent-300 to-accent-500',
    live: 'polite',
  },
  error: {
    Icon: AlertTriangle,
    bubble: 'border-rose-400/40 bg-rose-500/15 text-rose-300',
    bar: 'bg-gradient-to-r from-rose-400 to-rose-600',
    live: 'assertive',
  },
  info: {
    Icon: Info,
    bubble: 'border-sky-400/40 bg-sky-500/15 text-sky-300',
    bar: 'bg-gradient-to-r from-sky-300 to-sky-500',
    live: 'polite',
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const clearTimer = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  // Для каждого тоста храним один «следующий шаг»: либо авто-скрытие, либо удаление из DOM.
  const dismiss = useCallback(
    (id: number, delay = 0) => {
      clearTimer(id);
      const hide = setTimeout(() => {
        setItems((list) =>
          list.map((item) => (item.id === id ? { ...item, leaving: true } : item)),
        );
        const removal = setTimeout(() => {
          setItems((list) => list.filter((item) => item.id !== id));
          timers.current.delete(id);
        }, 260);
        timers.current.set(id, removal);
      }, delay);
      timers.current.set(id, hide);
    },
    [clearTimer],
  );

  const toast = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      const variant = input.variant ?? 'info';
      const duration = input.duration ?? (variant === 'error' ? 6500 : 4200);
      setItems((list) =>
        [
          ...list,
          {
            id,
            title: input.title,
            description: input.description,
            variant,
            duration,
            leaving: false,
            paused: false,
          },
        ].slice(-4),
      );
      dismiss(id, duration);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      toast,
      success: (title, description) => toast({ title, description, variant: 'success' }),
      error: (title, description) => toast({ title, description, variant: 'error' }),
      info: (title, description) => toast({ title, description, variant: 'info' }),
    }),
    [toast],
  );

  // Наведение — «залипаем»: таймер и полоска прогресса на паузе.
  const pause = (id: number) => {
    clearTimer(id);
    setItems((list) => list.map((item) => (item.id === id ? { ...item, paused: true } : item)));
  };

  const resume = (id: number) => {
    setItems((list) => list.map((item) => (item.id === id ? { ...item, paused: false } : item)));
    dismiss(id, 1500);
  };

  return (
    <ToastContext.Provider value={api}>
      {children}

      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-3 bottom-4 z-[90] flex flex-col items-center gap-2.5 sm:inset-x-auto sm:bottom-auto sm:right-5 sm:top-20 sm:items-end"
      >
        {items.map((item) => {
          const { Icon, bubble, bar, live } = VARIANTS[item.variant];
          return (
            <div
              key={item.id}
              role={item.variant === 'error' ? 'alert' : 'status'}
              aria-live={live}
              onMouseEnter={() => pause(item.id)}
              onMouseLeave={() => resume(item.id)}
              className={[
                'glass-strong animate-pop-in pointer-events-auto relative w-full overflow-hidden rounded-2xl p-3.5 pr-10 sm:w-[22rem]',
                item.leaving ? 'opacity-0 translate-x-3 transition-all duration-200' : '',
              ].join(' ')}
            >
              <div className="flex items-start gap-3">
                <span
                  className={`mt-px flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${bubble}`}
                >
                  <Icon size={16} />
                </span>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium leading-snug text-zinc-100">{item.title}</p>
                  {item.description && (
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">
                      {item.description}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => dismiss(item.id, 0)}
                aria-label="Закрыть уведомление"
                className="absolute right-1.5 top-1.5 rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-white/[0.08] hover:text-zinc-200"
              >
                <X size={14} />
              </button>

              <span
                aria-hidden
                className={`absolute bottom-0 left-0 h-[2px] w-full origin-left ${bar}`}
                style={{
                  animation: `toast-progress ${item.duration}ms linear forwards`,
                  animationPlayState: item.paused ? 'paused' : 'running',
                }}
              />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
