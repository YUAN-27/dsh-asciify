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
      minify: 'esbuild',
    },
    plugins: [
      {
        name: 'dsh-strip-inline-maps',
        transform(code, id) {
          const norm = id.replace(/\\/g, '/');
          let out = code;
          if (norm.endsWith('/src/celestial/globe.ts')) {
            out = out.replace(
              /function defaultMapUrls[\s\S]*?\n\}/,
              `function defaultMapUrls() { return ['/dsh-asciify/assets/land_ocean_ice_2048.jpg','/dsh-asciify/assets/cloud_combined_2048.jpg','/dsh-asciify/assets/lroc_color_2k.jpg']; }`
            );
          }
          // 构建时精简 GLSL 注释与冗余空白（保留 #version 300 es 等预处理指令独占行），进一步压缩插件体积
          if (
            norm.endsWith('/src/celestial/globe.ts') ||
            norm.endsWith('/src/celestial/starlight.ts') ||
            norm.endsWith('/src/custom/renderer.ts') ||
            norm.endsWith('/src/custom/shaders.ts')
          ) {
            const compactGlsl = (glsl) => {
              const lines = glsl
                .split('\n')
                .map((line) => {
                  const trimmed = line.replace(/\/\/.*$/, '').trim();
                  if (!trimmed || trimmed.startsWith('#')) return trimmed;
                  return trimmed
                    .replace(/\s+/g, ' ')
                    .replace(/\s*([,;{}()?:])\s*/g, '$1')
                    .replace(/\s*([=!<>]=|\+=|-=|\*=|\/=|&&|\|\||[=<>*/])\s*/g, '$1')
                    .replace(/([\w.)])\s+([+-])\s+([\w.(])/g, '$1$2$3');
                })
                .filter(Boolean);
              let joined = '';
              for (const line of lines) {
                if (!joined) {
                  joined = line;
                } else if (joined.endsWith('\n') || line.startsWith('#')) {
                  joined += (joined.endsWith('\n') ? '' : '\n') + line;
                } else if (/[;{}]$/.test(joined)) {
                  joined += line;
                } else {
                  joined += '\n' + line;
                }
                if (line.startsWith('#')) joined += '\n';
              }
              return joined.trimEnd();
            };

            out = out.replace(/`(#version 300 es[\s\S]*?)`/g, (_m, glsl) => '`' + compactGlsl(glsl) + '`');
            out = out.replace(
              /(export const (?:STARLIGHT_(?:VERTEX|GLSL)|ASCII_(?:HASH|COMMON)_GLSL) = `)([\s\S]*?)(`;)/g,
              (_m, head, glsl, tail) => head + compactGlsl(glsl) + tail
            );
          }
          if (
            norm.endsWith('/src/plugin/config-popover.ts') ||
            norm.endsWith('/src/plugin/popover-styles.ts') ||
            norm.endsWith('/src/plugin/client.entry.ts')
          ) {
            out = out.replace(/((?:export )?const (?:POPOVER_CSS|PLUGIN_CSS) = `)([\s\S]*?)(`;)/g, (_m, head, css, tail) => {
              const compact = css
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/\s*\n\s*/g, ' ')
                .replace(/\s*([{}:;,])\s*/g, '$1')
                .replace(/;}/g, '}')
                .replace(/\b0\.(\d)/g, '.$1')
                .trim();
              return head + compact + tail;
            });
          }
          return out === code ? null : out;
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
