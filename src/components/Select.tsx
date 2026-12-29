'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  /** Необязательный бейдж справа (например, «free»). */
  badge?: string;
}

interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  ariaLabel: string;
  disabled?: boolean;
  /** Классы для внешнего контейнера (ширина/отступы в раскладке). */
  className?: string;
}

/**
 * Выпадающий список в стиле сайта.
 *
 * Зачем вместо нативного <select>: список опций у нативного элемента рисует
 * система — на Windows/Chrome это белая «простыня», которая выпадает из тёмной
 * темы. Здесь триггер оформлен как `.input`, а панель — как `.glass-strong`,
 * поэтому раскрытый список выглядит частью интерфейса.
 *
 * Доступность: combobox-паттерн с клавиатурой (↑/↓, Home/End, Enter, Esc),
 * role="listbox"/"option", закрытие по клику вне и по Esc.
 */
export function Select({
  value,
  onChange,
  options,
  ariaLabel,
  disabled,
  className,
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const id = useId();

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const selected = options[selectedIndex];

  // Клик вне компонента / Esc — закрываем.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onScrollAway = () => setOpen(false);
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', onScrollAway);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', onScrollAway);
    };
  }, [open]);

  // При открытии активной становится текущая опция.
  useEffect(() => {
    if (open) setActiveIndex(selectedIndex);
  }, [open, selectedIndex]);

  // Держим активную опцию в зоне видимости при навигации с клавиатуры.
  useEffect(() => {
    if (!open || !listRef.current) return;
    const node = listRef.current.children[activeIndex] as HTMLElement | undefined;
    node?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  function choose(index: number) {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (disabled) return;

    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }

    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        setOpen(false);
        break;
      case 'ArrowDown':
        event.preventDefault();
        setActiveIndex((i) => Math.min(options.length - 1, i + 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
        break;
      case 'Home':
        event.preventDefault();
        setActiveIndex(0);
        break;
      case 'End':
        event.preventDefault();
        setActiveIndex(options.length - 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        choose(activeIndex);
        break;
      default:
        break;
    }
  }

  return (
    <div ref={rootRef} className={`relative ${className ?? ''}`}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onKeyDown}
        className={[
          'input flex items-center gap-2 text-left',
          'disabled:cursor-not-allowed disabled:opacity-50',
          open ? 'border-accent-400/60 bg-white/[0.06] ring-2 ring-accent-500/20' : '',
        ].join(' ')}
      >
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? ''}</span>
        {selected?.badge && (
          <span className="shrink-0 rounded-full border border-accent-400/30 bg-accent-500/10 px-2 py-0.5 text-[11px] font-medium text-accent-300">
            {selected.badge}
          </span>
        )}
        <ChevronDown
          size={16}
          aria-hidden
          className={`shrink-0 text-zinc-500 transition-transform duration-200 ease-smooth ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <ul
          ref={listRef}
          role="listbox"
          id={`${id}-list`}
          aria-label={ariaLabel}
          className="glass-strong scroll-area animate-pop-in absolute z-50 mt-2 max-h-72 w-full overflow-y-auto p-1.5"
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            const isActive = index === activeIndex;
            return (
              <li
                key={option.value}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(index)}
                className={[
                  'flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors duration-150',
                  isActive ? 'bg-white/[0.08] text-zinc-100' : 'text-zinc-300',
                ].join(' ')}
              >
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.badge && (
                  <span className="shrink-0 rounded-full border border-accent-400/30 bg-accent-500/10 px-2 py-0.5 text-[11px] font-medium text-accent-300">
                    {option.badge}
                  </span>
                )}
                {isSelected && <Check size={14} aria-hidden className="shrink-0 text-accent-300" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
