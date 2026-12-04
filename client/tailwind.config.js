/** @type {import('tailwindcss').Config} */
// EquipShare design tokens ("Alpine"). Every colour is a CSS variable defined per theme in
// src/index.css, so one set of class names serves the light and the dark theme. Values are
// "R G B" triplets so opacity modifiers (bg-surface/80) still work.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        // Accent for text, links, focus rings, borders and checkbox accents (Forest / Sage).
        forest: {
          DEFAULT: token('accent'),
          dark: token('accent-strong'),
          tint: token('accent-tint'),
        },
        paper: token('bg'),
        surface: { DEFAULT: token('surface'), raised: token('surface-raised') },
        ink: token('text'),
        // Secondary text: at least 4.5:1 on paper and both surfaces in both themes.
        sage: token('muted'),
        line: token('border'),
        // Reserved for meaningful warnings and errors only.
        warn: { DEFAULT: token('warn'), bg: token('warn-bg') },
        danger: { DEFAULT: token('danger'), bg: token('danger-bg') },
        'on-primary': token('on-primary'),
        // The fixed brand colours, the same in both themes (brand panel, brand mark).
        brand: { pine: '#203B30', forest: '#315C47', sage: '#A6C7AC', mist: '#DCE7DA' },
      },
      // Filled controls differ from accent text in the dark theme (sage fill, pine text).
      backgroundColor: {
        forest: { DEFAULT: token('primary'), dark: token('primary-hover'), tint: token('accent-tint') },
        danger: { DEFAULT: token('danger-solid'), bg: token('danger-bg') },
        warn: { DEFAULT: token('warn-solid'), bg: token('warn-bg') },
      },
      fontFamily: {
        // Inter where loaded; otherwise the platform's own UI font (San Francisco on Apple devices).
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        // Display sizes for page and section headings; body sizes are Tailwind's defaults.
        'display-sm': ['1.5rem', { lineHeight: '2rem', letterSpacing: '-0.015em', fontWeight: '600' }],
        'display-md': ['1.875rem', { lineHeight: '2.25rem', letterSpacing: '-0.02em', fontWeight: '600' }],
      },
      borderRadius: {
        // Small controls 10px, inputs and buttons 12px, cards 16px, dialogs 22px.
        DEFAULT: '0.625rem',
        control: '0.625rem',
        field: '0.75rem',
        card: '1rem',
        dialog: '1.375rem',
      },
      boxShadow: {
        soft: 'var(--shadow-soft)',
        raised: 'var(--shadow-raised)',
        overlay: 'var(--shadow-overlay)',
      },
      height: { control: '2.75rem', 'control-sm': '2.25rem', 'control-lg': '3rem' },
      minHeight: { control: '2.75rem' },
      transitionDuration: { DEFAULT: '160ms' },
      transitionTimingFunction: { DEFAULT: 'cubic-bezier(0.2, 0, 0, 1)' },
      spacing: {
        // Height of the mobile bottom navigation, plus the device's safe area.
        'bottom-nav': 'calc(4rem + env(safe-area-inset-bottom))',
      },
    },
  },
  plugins: [],
};
