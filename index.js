import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MAPS_DIR = path.join(ROOT_DIR, 'src', 'celestial', 'maps');

const ALLOWED_ASSETS = new Map([
  ['land_ocean_ice_2048.jpg', path.join(MAPS_DIR, 'land_ocean_ice_2048.jpg')],
  ['cloud_combined_2048.jpg', path.join(MAPS_DIR, 'cloud_combined_2048.jpg')],
  ['lroc_color_2k.jpg', path.join(MAPS_DIR, 'lroc_color_2k.jpg')],
]);

const ROUTE_REGISTRY = Symbol.for('dsh-asciify.registered-routes');

function registerAssets(webServer) {
  if (!webServer || typeof webServer.register !== 'function') return;
  const registered = globalThis[ROUTE_REGISTRY] || (globalThis[ROUTE_REGISTRY] = new Set());

  for (const [filename, filePath] of ALLOWED_ASSETS.entries()) {
    const routePath = `/dsh-asciify/assets/${filename}`;
    if (registered.has(routePath)) continue;

    webServer.register({
      kind: 'exact',
      path: routePath,
      handler(req, res) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }
        try {
          const stat = fs.statSync(filePath);
          const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
          const lastModified = stat.mtime.toUTCString();
          const headers = req.headers || {};
          const ifNoneMatch = headers['if-none-match'] || headers['If-None-Match'];
          const ifModifiedSince = headers['if-modified-since'] || headers['If-Modified-Since'];

          res.setHeader('ETag', etag);
          res.setHeader('Last-Modified', lastModified);
          res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');

          const matchesEtag =
            typeof ifNoneMatch === 'string' &&
            ifNoneMatch
              .split(',')
              .map((s) => s.trim())
              .some((tag) => tag === '*' || tag === etag || tag.replace(/^W\//, '') === etag.replace(/^W\//, ''));

          const notModifiedSince =
            !ifNoneMatch &&
            typeof ifModifiedSince === 'string' &&
            Number.isFinite(Date.parse(ifModifiedSince)) &&
            Math.floor(stat.mtimeMs / 1000) <= Math.floor(Date.parse(ifModifiedSince) / 1000);

          if (matchesEtag || notModifiedSince) {
            res.statusCode = 304;
            res.end();
            return;
          }

          res.statusCode = 200;
          res.setHeader('Content-Type', 'image/jpeg');
          res.setHeader('Content-Length', String(stat.size));
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          fs.createReadStream(filePath).pipe(res);
        } catch {
          res.statusCode = 404;
          res.end('Not Found');
        }
      },
    });

    registered.add(routePath);
  }
}

export const name = 'dsh-asciify';

/**
 * Host half of dsh-asciify bundle.
 * Registers allowlisted same-origin routes for the bundled NASA 2K textures;
 * all rendering and empty-state lifecycle live in the client module.
 */
export function apply(ctx) {
  const tryMount = (target) => {
    let ws = null;
    try {
      ws = typeof target?.get === 'function' ? target.get('webServer') : null;
    } catch {
      ws = null;
    }
    if (ws) registerAssets(ws);
  };

  tryMount(ctx);
  if (typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['webServer'], (injected) => tryMount(injected));
    } catch {
      // Safe fallback if host runs without webServer service.
    }
  }
}
