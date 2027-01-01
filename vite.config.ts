import { nonaniumUi } from "@nonanium/ui/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // Works both on a custom domain and below /status/ on github.io.
  base: "./",
  plugins: [tailwindcss(), react(), nonaniumUi({ defaultThemeId: "nonanium" })],
});
