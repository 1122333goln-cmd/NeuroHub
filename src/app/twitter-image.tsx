/**
 * Twitter/X-карточка использует тот же рендер, что и Open Graph-превью
 * (см. `opengraph-image.tsx`). Файл нужен, чтобы Next подставил
 * `twitter:image` и `twitter:card=summary_large_image` на всех страницах.
 */
export { default, alt, size, contentType } from './opengraph-image';

// Строковый литерал обязателен: Next читает это поле статически на этапе сборки.
export const runtime = 'edge';
