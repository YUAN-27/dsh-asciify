import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT_DIR, 'dist-plugin');
const OUT_FILE = path.join(ROOT_DIR, 'client.js');

async function main() {
  await build({
    configFile: false,
    root: ROOT_DIR,
    logLevel: 'warn',
    publicDir: false,
    build: {
      outDir: OUT_DIR,
      emptyOutDir: true,
      lib: {
        entry: path.join(ROOT_DIR, 'src/plugin/client.entry.ts'),
        name: 'DshAsciifyClient',
        formats: ['iife'],
        fileName: () => 'client.bundle.js',
      },
      rollupOptions: {
        external: ['react'],
        output: {
          globals: {
            react: 'React',
          },
          inlineDynamicImports: true,
        },
      },
      assetsInlineLimit: 0,
      minify: false,
    },
    plugins: [
      {
        name: 'dsh-strip-inline-maps',
        transform(code, id) {
          if (id.replace(/\\/g, '/').endsWith('/src/celestial/globe.ts')) {
            return code.replace(
              /function defaultMapUrls[\s\S]*?\n\}/,
              `function defaultMapUrls() { return ['/dsh-asciify/assets/land_ocean_ice_2048.jpg','/dsh-asciify/assets/cloud_combined_2048.jpg','/dsh-asciify/assets/lroc_color_2k.jpg']; }`
            );
          }
          return null;
        },
      },
    ],
  });

  const bundlePath = path.join(OUT_DIR, 'client.bundle.js');
  const rawBundle = fs.readFileSync(bundlePath, 'utf8');

  // 包装为 DSH 宿主 ModuleLoader 格式
  const wrapped = `window.__ModuleLoader__.load({
  id: 'dsh-asciify',
  factory(require) {
    var React = require('react');
    var mod = (function (React) {
${rawBundle}
      return DshAsciifyClient;
    })(React);
    return {
      inject: mod.inject || ['slots', 'locale'],
      apply: mod.apply,
    };
  },
});
`;

  fs.writeFileSync(OUT_FILE, wrapped, 'utf8');
  fs.rmSync(OUT_DIR, { recursive: true, force: true });

  const sizeKb = (Buffer.byteLength(wrapped, 'utf8') / 1024).toFixed(2);
  console.log(`[build-plugin] Wrote client.js (${sizeKb} kB)`);
}

main().catch((err) => {
  console.error('[build-plugin] Failed:', err);
  process.exit(1);
});
