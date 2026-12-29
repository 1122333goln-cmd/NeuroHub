import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: [
    './src/app/**/*.{ts,tsx}',
    './src/components/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // Палитра в стиле Vercel / Linear — глубокий графит + изумрудный акцент.
        ink: {
          950: '#08080a',
          900: '#0c0c0f',
          800: '#131317',
          700: '#1b1b21',
          600: '#26262e',
          500: '#3a3a45',
        },
        accent: {
          50: '#ecfdf5',
          100: '#d1fae5',
          200: '#a7f3d0',
          300: '#6ee7b7',
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          700: '#047857',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(16,185,129,0.35), 0 12px 40px -12px rgba(16,185,129,0.45)',
        // Мягкое свечение для декоративных пятен и активных поверхностей.
        'glow-soft': '0 0 60px -12px rgba(16,185,129,0.45)',
        // Стеклянные поверхности: внутренний блик + мягкая тень под элементом.
        glass:
          'inset 0 1px 0 0 rgba(255,255,255,0.10), inset 0 -1px 0 0 rgba(255,255,255,0.03), 0 20px 45px -30px rgba(0,0,0,0.95)',
        'glass-lg':
          'inset 0 1px 0 0 rgba(255,255,255,0.14), inset 0 -1px 0 0 rgba(255,255,255,0.04), 0 40px 90px -40px rgba(0,0,0,1)',
        lift: '0 26px 60px -30px rgba(16,185,129,0.5)',
      },
      keyframes: {
        'fade-in': {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(16px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'pop-in': {
          '0%': { opacity: '0', transform: 'translateY(10px) scale(0.975)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-500px 0' },
          '100%': { backgroundPosition: '500px 0' },
        },
        // Медленный дрейф цветных пятен фона (только transform — считается на GPU).
        aurora: {
          '0%,100%': { transform: 'translate3d(0,0,0) scale(1) rotate(0deg)' },
          '33%': { transform: 'translate3d(4%,-5%,0) scale(1.08) rotate(6deg)' },
          '66%': { transform: 'translate3d(-4%,4%,0) scale(0.96) rotate(-5deg)' },
        },
        float: {
          '0%,100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        'gradient-x': {
          '0%,100%': { backgroundPosition: '0% 50%' },
          '50%': { backgroundPosition: '100% 50%' },
        },
        caret: {
          '0%,100%': { opacity: '0' },
          '50%': { opacity: '1' },
        },
        // Плавное появление с лёгким увеличением — для карточек и панелей.
        'fade-scale': {
          '0%': { opacity: '0', transform: 'translateY(14px) scale(0.97)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        // Появление «из размытия» — для премиальных поверхностей.
        'blur-in': {
          '0%': { opacity: '0', filter: 'blur(10px)', transform: 'translateY(8px)' },
          '100%': { opacity: '1', filter: 'blur(0)', transform: 'translateY(0)' },
        },
        'slide-left': {
          '0%': { opacity: '0', transform: 'translateX(26px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        'slide-right': {
          '0%': { opacity: '0', transform: 'translateX(-26px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        // Медленное парение декоративных пятен.
        'float-slow': {
          '0%,100%': { transform: 'translateY(0) rotate(0deg)' },
          '50%': { transform: 'translateY(-16px) rotate(5deg)' },
        },
        'spin-slow': {
          to: { transform: 'rotate(360deg)' },
        },
        // Пульсирующее свечение вокруг активных элементов.
        'glow-pulse': {
          '0%,100%': { opacity: '0.5', transform: 'scale(1)' },
          '50%': { opacity: '0.9', transform: 'scale(1.05)' },
        },
        // Блик, пробегающий по кнопке/карточке при наведении.
        sheen: {
          '0%': { transform: 'translateX(-160%) skewX(-16deg)' },
          '100%': { transform: 'translateX(260%) skewX(-16deg)' },
        },
        // Вход страницы при навигации.
        'page-in': {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.35s ease-out both',
        'fade-up': 'fade-up 0.55s cubic-bezier(0.22, 1, 0.36, 1) both',
        'pop-in': 'pop-in 0.3s cubic-bezier(0.22, 1, 0.36, 1) both',
        'fade-scale': 'fade-scale 0.55s cubic-bezier(0.22, 1, 0.36, 1) both',
        'blur-in': 'blur-in 0.65s cubic-bezier(0.22, 1, 0.36, 1) both',
        'slide-left': 'slide-left 0.55s cubic-bezier(0.22, 1, 0.36, 1) both',
        'slide-right': 'slide-right 0.55s cubic-bezier(0.22, 1, 0.36, 1) both',
        shimmer: 'shimmer 1.6s linear infinite',
        aurora: 'aurora 26s ease-in-out infinite',
        float: 'float 7s ease-in-out infinite',
        'float-slow': 'float-slow 9s ease-in-out infinite',
        'spin-slow': 'spin-slow 16s linear infinite',
        'glow-pulse': 'glow-pulse 6s ease-in-out infinite',
        'gradient-x': 'gradient-x 7s ease infinite',
        'page-in': 'page-in 0.4s cubic-bezier(0.22, 1, 0.36, 1) both',
        caret: 'caret 1s step-end infinite',
      },
      transitionTimingFunction: {
        smooth: 'cubic-bezier(0.22, 1, 0.36, 1)',
        // Лёгкий «отскок» для микро-взаимодействий.
        spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
      },
    },
  },
  plugins: [],
};

export default config;
