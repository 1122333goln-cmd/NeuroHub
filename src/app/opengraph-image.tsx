import { ImageResponse } from 'next/og';
import { SITE } from '@/config/site';

/**
 * Динамическая Open Graph-карточка (1200×630).
 *
 * Генерируется на этапе сборки через `next/og` (satori → PNG) и подставляется
 * автоматически в `og:image` и `twitter:image`. Никаких внешних файлов и
 * водяных знаков: чистый брендовый превью для соцсетей и мессенджеров,
 * который к тому же отдаётся статическим ассетом — без нагрузки в рантайме.
 */
export const alt = `${SITE.name} — все нейросети в одной подписке и по единому API`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
// Edge-рантайм: использует встроенный в бандл шрифт и не читает файловую систему —
// генерация og-превью одинаково работает и на Windows, и на Linux.
export const runtime = 'edge';

const CHIPS = ['OpenAI-compatible API', 'No VPN', 'SBP & cards'];

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          width: '100%',
          height: '100%',
          padding: '72px',
          backgroundColor: '#08080a',
          backgroundImage:
            'linear-gradient(135deg, #0c0c12 0%, #08080a 55%, #08080a 100%)',
          overflow: 'hidden',
        }}
      >
        {/* Декоративные цветные пятна — та же «аура», что и на сайте. */}
        <div
          style={{
            position: 'absolute',
            top: -160,
            left: -120,
            width: 520,
            height: 520,
            borderRadius: 520,
            backgroundImage:
              'radial-gradient(circle, rgba(16,185,129,0.34) 0%, rgba(16,185,129,0) 68%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            bottom: -200,
            right: -140,
            width: 560,
            height: 560,
            borderRadius: 560,
            backgroundImage:
              'radial-gradient(circle, rgba(139,92,246,0.26) 0%, rgba(139,92,246,0) 70%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            top: 40,
            right: 160,
            width: 420,
            height: 420,
            borderRadius: 420,
            backgroundImage:
              'radial-gradient(circle, rgba(56,189,248,0.20) 0%, rgba(56,189,248,0) 70%)',
          }}
        />

        {/* Шапка: логотип + название */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 68,
              height: 68,
              borderRadius: 18,
              border: '1px solid rgba(255,255,255,0.14)',
              backgroundColor: 'rgba(16,185,129,0.16)',
              boxShadow: 'inset 0 1px 0 0 rgba(255,255,255,0.18)',
            }}
          >
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none">
              <path
                d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"
                stroke="#6ee7b7"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <div
            style={{
              display: 'flex',
              fontSize: 32,
              fontWeight: 700,
              letterSpacing: 4,
              color: '#f4f4f5',
            }}
          >
            {SITE.name}
          </div>
        </div>

        {/* Заголовок и подзаголовок */}
        <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 940 }}>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              fontSize: 66,
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: -1.5,
              color: '#fafafa',
            }}
          >
            <span>All top AI models,</span>
            <span style={{ color: '#34d399' }}>one subscription &amp; API</span>
          </div>
          <div
            style={{
              display: 'flex',
              marginTop: 26,
              fontSize: 26,
              lineHeight: 1.4,
              color: '#a1a1aa',
            }}
          >
            GPT / Claude / Gemini / DeepSeek / Grok - one key, one Base URL
          </div>
        </div>

        {/* Нижняя строка с преимуществами */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          {CHIPS.map((chip) => (
            <div
              key={chip}
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '12px 22px',
                borderRadius: 999,
                border: '1px solid rgba(255,255,255,0.12)',
                backgroundColor: 'rgba(255,255,255,0.05)',
                fontSize: 22,
                color: '#d4d4d8',
              }}
            >
              {chip}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size },
  );
}
