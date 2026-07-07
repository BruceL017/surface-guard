import { copyFileSync, existsSync, mkdirSync, renameSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    {
      name: "copy-extension-manifest",
      closeBundle() {
        const target = resolve(__dirname, "dist/manifest.json");
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(resolve(__dirname, "manifest.json"), target);

        const generatedOptions = resolve(__dirname, "dist/src/options/index.html");
        const manifestOptions = resolve(__dirname, "dist/options/index.html");
        if (existsSync(generatedOptions)) {
          mkdirSync(dirname(manifestOptions), { recursive: true });
          const html = readFileSync(generatedOptions, "utf8").replaceAll('src="/', 'src="../').replaceAll('href="/', 'href="../');
          writeFileSync(generatedOptions, html);
          renameSync(generatedOptions, manifestOptions);
        }
      }
    }
  ],
  publicDir: false,
  build: {
    outDir: "dist",
    emptyOutDir: true,
    modulePreload: false,
    sourcemap: false,
    rollupOptions: {
      input: {
        options: resolve(__dirname, "src/options/index.html"),
        "background/service-worker": resolve(__dirname, "src/background/service-worker.ts"),
        "content/isolated-health": resolve(__dirname, "src/content/isolated-health.ts"),
        "content/main-world": resolve(__dirname, "src/content/main-world.ts")
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name][extname]"
      }
    }
  }
});
