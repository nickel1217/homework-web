import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      boxShadow: {
        soft: "0 4px 18px rgba(29, 45, 74, 0.055), 0 1px 3px rgba(29, 45, 74, 0.04)",
      },
    },
  },
  plugins: [],
} satisfies Config;
