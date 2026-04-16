/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // 03-UI_설계.md §8.1 디자인 토큰
        'app-bg': {
          primary: '#1e1e1e',
          secondary: '#252526',
          tertiary: '#2d2d30'
        },
        'app-text': {
          primary: '#e0e0e0',
          muted: '#8a8a8a'
        },
        'app-accent': '#0e8cff',
        'app-success': '#4ec9b0',
        'app-warning': '#dcdcaa',
        'app-danger': '#f48771'
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Cascadia Code', 'Consolas', 'monospace']
      }
    }
  },
  plugins: []
};
