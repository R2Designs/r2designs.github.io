import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// base "./" so the build can be hosted from any sub-path (e.g. r2designs.github.io/find-india/dist)
export default defineConfig({
  plugins: [react()],
  base: "./",
  worker: { format: "es" },
});
