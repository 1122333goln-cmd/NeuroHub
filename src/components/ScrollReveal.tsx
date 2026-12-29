'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Глобальный «проявитель» блоков при прокрутке.
 *
 * Работает по атрибуту data-reveal (см. комментарий в globals.css):
 *  - при монтировании помечает классом .reveal-pending ТОЛЬКО элементы ниже
 *    вьюпорта — контент над сгибом остаётся видимым (нет «мигания»);
 *  - когда элемент входит в экран, класс снимается и блок плавно проявляется.
 *
 * Один IntersectionObserver + один MutationObserver на всё приложение, только
 * GPU-анимации (opacity/transform) — эффект почти не влияет на производительность.
 */
export function ScrollReveal() {
  const pathname = usePathname();

  // Режим экономии (perf-lite): один раз определяем слабое устройство и вешаем
  // класс на <html>. CSS (.perf-lite) отключает бесконечные анимации и
  // backdrop-filter — сайт остаётся читаемым, но перестаёт постоянно
  // перерисовываться. Работает даже на очень слабом железе.
  useEffect(() => {
    const nav = navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean; effectiveType?: string };
    };
    const weak =
      (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 4) ||
      (typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 && nav.deviceMemory <= 4) ||
      nav.connection?.saveData === true ||
      nav.connection?.effectiveType === 'slow-2g' ||
      nav.connection?.effectiveType === '2g';

    if (weak) document.documentElement.classList.add('perf-lite');
  }, []);

  useEffect(() => {
    // Уважаем системную настройку «уменьшить движение» — ничего не прячем.
    if (
      typeof IntersectionObserver === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      document
        .querySelectorAll<HTMLElement>('[data-reveal].reveal-pending')
        .forEach((el) => el.classList.remove('reveal-pending'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.remove('reveal-pending');
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );

    const prepare = () => {
      const viewport = window.innerHeight || document.documentElement.clientHeight;
      document.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
        if (el.classList.contains('reveal-pending')) return;
        // Прячем лишь то, что гарантированно ниже первого экрана.
        if (el.getBoundingClientRect().top > viewport * 0.92) {
          el.classList.add('reveal-pending');
          observer.observe(el);
        }
      });
    };

    // Ограничиваем сканирование одним разом на кадр (важно во время стриминга).
    let scheduled = false;
    const schedulePrepare = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        prepare();
      });
    };

    prepare();

    // Ловим блоки, добавленные позже: смена страницы, динамические списки.
    // Реагируем ТОЛЬКО на добавление узлов, содержащих [data-reveal]: во время
    // стриминга ответа DOM меняется на каждый токен, и прежний вариант запускал
    // полное сканирование страницы по нескольку раз на кадр. Теперь текстовые и
    // прочие мутации игнорируются, планирование не срабатывает.
    const mutation = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          const element = node as Element;
          if (element.matches('[data-reveal]') || element.querySelector('[data-reveal]')) {
            schedulePrepare();
            return;
          }
        }
      }
    });
    mutation.observe(document.body, { childList: true, subtree: true });

    // После смены вьюпорта (поворот экрана, изменение размера) часть блоков
    // может уже оказаться в кадре — перепроверяем, чтобы они не «залипли» скрытыми.
    window.addEventListener('resize', schedulePrepare);

    return () => {
      observer.disconnect();
      mutation.disconnect();
      window.removeEventListener('resize', schedulePrepare);
    };
  }, [pathname]);

  return null;
}
