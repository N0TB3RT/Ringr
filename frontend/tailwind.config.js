/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#0D0B09',
          900: '#12100E',
          850: '#17140F',
          800: '#1C1915',
          750: '#221E18',
          700: '#2A251E',
          600: '#3B342A',
        },
        cream: {
          50: '#FAF7F2',
          100: '#F4EFE6',
          200: '#E8DFD1',
          300: '#D6C9B8',
          400: '#BBA991',
        },
        amber: {
          glow: '#F59E0B',
          light: '#FBBF24',
          dark: '#D97706',
        },
        sage: {
          400: '#84CC16',
          500: '#65A30D',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        'soft': '0 4px 20px -2px rgba(0, 0, 0, 0.5)',
        'glow-amber': '0 0 20px rgba(245, 158, 11, 0.15)',
        'card': '0 8px 32px 0 rgba(0, 0, 0, 0.37)',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'float': 'float 6s ease-in-out infinite',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' },
        }
      }
    },
  },
  plugins: [],
}
