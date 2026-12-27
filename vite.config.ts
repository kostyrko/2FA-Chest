import { resolve } from "node:path";
import { defineConfig } from "vite";

const src = (path: string) => resolve(import.meta.dirname, "src", path);

export default defineConfig({
  root: "src",
  publicDir: "../public",
  // Relative paths, because the extension's address differs per installation.
  base: "./",
  worker: { format: "es", rollupOptions: { output: { entryFileNames: "[name].js" } } },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "chrome150",
    // Readable output lets people compare a store build with the source.
    minify: false,
    // Vite's preload helper would add code the extension doesn't need.
    modulePreload: false,
    rollupOptions: {
      input: {
        popup: src("popup/popup.html"),
        account: src("account/account.html"),
        recovery: src("recovery/recovery.html"),
        settings: src("settings/settings.html"),
        spaces: src("spaces/spaces.html"),
        backup: src("backup/backup.html"),
        undo: src("undo/undo.html"),
        history: src("history/history.html"),
        report: src("report/report.html"),
        import: src("import/import.html"),
        restore: src("backup/restore.html"),
        unlock: src("unlock/unlock.html"),
        setup: src("setup/setup.html"),
        keeper: src("keeper/keeper.html"),
        background: src("background/index.ts"),
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
});
