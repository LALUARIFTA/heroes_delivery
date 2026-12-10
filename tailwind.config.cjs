module.exports = {
  content: ["./frontend/index.html", "./frontend/assets/js/*.js"],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'Inter', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#EEF2FF', 100: '#E0E7FF', 200: '#C7D2FE', 300: '#A5B4FC',
          400: '#818CF8', 500: '#6366F1', 600: '#4F46E5', 700: '#4338CA',
          800: '#3730A3', 900: '#312E81',
        },
        accent: {
          50: '#FFFBEB', 100: '#FEF3C7', 400: '#FBBF24', 500: '#F59E0B', 600: '#D97706',
        },
        obsidian: {
          950: '#080D1A', 900: '#0B1120', 800: '#111827', 700: '#1E293B',
        }
      },
      boxShadow: {
        card: '0 2px 14px -3px rgba(15, 23, 42, 0.045), 0 1px 4px -1px rgba(15, 23, 42, 0.03)',
        cardHover: '0 10px 26px -6px rgba(79, 70, 229, 0.10), 0 4px 10px -4px rgba(15, 23, 42, 0.05)',
        soft: '0 4px 20px rgba(15, 23, 42, 0.06)',
      }
    }
  }
};
