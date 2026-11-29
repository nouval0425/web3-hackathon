import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        sg: {
          canvas: "rgb(var(--sg-bg-canvas-rgb) / <alpha-value>)",
          surface: "rgb(var(--sg-bg-surface-rgb) / <alpha-value>)",
          elevated: "rgb(var(--sg-bg-elevated-rgb) / <alpha-value>)",
          hover: "rgb(var(--sg-bg-hover-rgb) / <alpha-value>)",
          active: "rgb(var(--sg-bg-active-rgb) / <alpha-value>)",
          primary: "rgb(var(--sg-text-primary-rgb) / <alpha-value>)",
          secondary: "rgb(var(--sg-text-secondary-rgb) / <alpha-value>)",
          divider: "rgb(var(--sg-border-divider-rgb) / <alpha-value>)",
          control: "rgb(var(--sg-border-control-rgb) / <alpha-value>)",
          forest: "rgb(var(--sg-forest-surface-rgb) / <alpha-value>)",
          "forest-muted": "rgb(var(--sg-forest-muted-rgb) / <alpha-value>)",
          accent: "rgb(var(--sg-accent-primary-rgb) / <alpha-value>)",
          "accent-hover": "rgb(var(--sg-accent-hover-rgb) / <alpha-value>)",
          "accent-soft": "rgb(var(--sg-accent-soft-rgb) / <alpha-value>)",
          "accent-ink": "rgb(var(--sg-accent-ink-rgb) / <alpha-value>)",
          approved: "rgb(var(--sg-status-approved-rgb) / <alpha-value>)",
          "approved-bg": "rgb(var(--sg-status-approved-bg-rgb) / <alpha-value>)",
          softblock: "rgb(var(--sg-status-softblock-rgb) / <alpha-value>)",
          "softblock-bg": "rgb(var(--sg-status-softblock-bg-rgb) / <alpha-value>)",
          hardblock: "rgb(var(--sg-status-hardblock-rgb) / <alpha-value>)",
          "hardblock-bg": "rgb(var(--sg-status-hardblock-bg-rgb) / <alpha-value>)",
          notice: "rgb(var(--sg-notice-text-rgb) / <alpha-value>)",
          "notice-bg": "rgb(var(--sg-notice-bg-rgb) / <alpha-value>)",
        },
      },
      fontFamily: {
        serif: ['Georgia', '"Times New Roman"', 'serif'],
        sans: ['Inter', '"Segoe UI"', 'system-ui', '-apple-system', 'sans-serif'],
        tight: ['var(--font-inter-tight)', 'Inter', '"Segoe UI"', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
