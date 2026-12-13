import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
const backend = `http://localhost:${process.env.API_PORT || 4000}`;
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "charts",
              test: /node_modules[\\/](recharts|d3-|@reduxjs|immer|react-redux)/,
            },
            {
              name: "react",
              test: /node_modules[\\/](react-dom|react-router|scheduler)/,
            },
            { name: "validation", test: /node_modules[\\/](zod|decimal.js)/ },
          ],
        },
      },
    },
  },
  server: {
    fs: {
      allow: [fileURLToPath(new URL("..", import.meta.url))],
      deny: [
        "**/private/**",
        "**/.env*",
        "**/*.pem",
        "**/.git/**",
        "**/server/**",
      ],
    },
    proxy: { "/api": backend, "/socket.io": { target: backend, ws: true } },
  },
});
