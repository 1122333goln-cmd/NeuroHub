/*
 * Шаблон App Router: создаётся заново при каждом переходе между страницами.
 * Даёт мягкий вход контента (fade + лёгкий подъём) — навигация по сайту
 * воспринимается плавнее. Обёртка пробрасывает flex-раскладку, чтобы страницы
 * с «растянутым» макетом (студия) продолжали занимать всю высоту.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col animate-page-in">{children}</div>
  );
}
