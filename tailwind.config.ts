import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        sg: {
          canvas: "var(--sg-bg-canvas)",
          surface: "var(--sg-bg-surface)",
          elevated: "var(--sg-bg-elevated)",
          hover: "var(--sg-bg-hover)",
          active: "var(--sg-bg-active)",
          primary: "var(--sg-text-primary)",
          secondary: "var(--sg-text-secondary)",
          divider: "var(--sg-border-divider)",
          control: "var(--sg-border-control)",
          forest: "var(--sg-forest-surface)",
          "forest-muted": "var(--sg-forest-muted)",
          accent: "var(--sg-accent-primary)",
          "accent-hover": "var(--sg-accent-hover)",
          "accent-soft": "var(--sg-accent-soft)",
          "accent-ink": "var(--sg-accent-ink)",
          approved: "var(--sg-status-approved)",
          "approved-bg": "var(--sg-status-approved-bg)",
          softblock: "var(--sg-status-softblock)",
          "softblock-bg": "var(--sg-status-softblock-bg)",
          hardblock: "var(--sg-status-hardblock)",
          "hardblock-bg": "var(--sg-status-hardblock-bg)",
          notice: "var(--sg-notice-text)",
          "notice-bg": "var(--sg-notice-bg)",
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
