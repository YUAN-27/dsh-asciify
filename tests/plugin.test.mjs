import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apply, name } from '../index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('DSH host registers allowlisted asset routes once and handles HEAD/405', () => {
  assert.equal(name, 'dsh-asciify');
  const registrySymbol = Symbol.for('dsh-asciify.registered-routes');
  delete globalThis[registrySymbol];

  const routes = [];
  const webServer = {
    register(route) {
      routes.push(route);
    },
  };
  const ctx = {
    get(svc) {
      return svc === 'webServer' ? webServer : null;
    },
  };

  // Double mount must not duplicate exact routes
  apply(ctx);
  apply(ctx);
  assert.equal(routes.length, 3);
  assert.deepEqual(
    routes.map((r) => r.path),
    [
      '/dsh-asciify/assets/land_ocean_ice_2048.jpg',
      '/dsh-asciify/assets/cloud_combined_2048.jpg',
      '/dsh-asciify/assets/lroc_color_2k.jpg',
    ]
  );

  // HEAD returns 200 with image/jpeg, ETag, Last-Modified, and must-revalidate (no immutable on fixed path)
  const headRes = {
    statusCode: 0,
    headers: {},
    ended: false,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end() {
      this.ended = true;
    },
  };
  routes[0].handler({ method: 'HEAD' }, headRes);
  assert.equal(headRes.statusCode, 200);
  assert.equal(headRes.headers['Content-Type'], 'image/jpeg');
  assert.ok(Number(headRes.headers['Content-Length']) > 10000);
  assert.ok(headRes.headers['ETag']);
  assert.ok(headRes.headers['Last-Modified']);
  assert.doesNotMatch(headRes.headers['Cache-Control'], /immutable/i);
  assert.match(headRes.headers['Cache-Control'], /must-revalidate/i);
  assert.equal(headRes.ended, true);

  // Conditional GET with matching If-None-Match returns 304 Not Modified
  const etagRes = {
    statusCode: 0,
    headers: {},
    ended: false,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end() {
      this.ended = true;
    },
  };
  routes[0].handler({ method: 'GET', headers: { 'if-none-match': headRes.headers['ETag'] } }, etagRes);
  assert.equal(etagRes.statusCode, 304);
  assert.equal(etagRes.ended, true);

  // Conditional GET with current Last-Modified returns 304 Not Modified
  const imsRes = {
    statusCode: 0,
    headers: {},
    ended: false,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end() {
      this.ended = true;
    },
  };
  routes[0].handler({ method: 'GET', headers: { 'if-modified-since': headRes.headers['Last-Modified'] } }, imsRes);
  assert.equal(imsRes.statusCode, 304);
  assert.equal(imsRes.ended, true);

  // POST returns 405
  const postRes = {
    statusCode: 0,
    body: '',
    end(b) {
      this.body = b;
    },
  };
  routes[0].handler({ method: 'POST' }, postRes);
  assert.equal(postRes.statusCode, 405);
});

test('DSH plugin manifest, patch and built client.js satisfy loader contract', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.exports['.'], './index.js');
  assert.equal(pkg.exports['./client'], './client.js');
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh?.client?.platform, 'web');

  const patch = fs.readFileSync(path.join(ROOT, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /id:\s*dsh-asciify/);

  const clientJs = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8');
  assert.match(clientJs, /window\.__ModuleLoader__\.load\(/);
  assert.match(clientJs, /id:\s*'dsh-asciify'/);
  // Native PixelWhale mounts before a session ID exists. Session-only options miss that state.
  assert.match(clientJs, /conversation\.hero\.frame/);
  assert.match(clientJs, /plugins\.bundle\.config/);
  // Must hide native DSH home whale, isolate layout, and use zero-copy dissolve (no readPixels / no copyTexImage2D)
  assert.match(clientJs, /canvas\[data-home-whale\]/);
  assert.match(clientJs, /data-dsh-asciify/);
  assert.match(clientJs, /contain:\s*strict/);
  assert.match(clientJs, /premultipliedAlpha:\s*(?:true|!0)/);
  assert.doesNotMatch(clientJs, /readPixels/);
  assert.doesNotMatch(clientJs, /copyTexImage2D/);
  // Robustness, accessibility, and bilingual i18n must be present in the built bundle
  assert.match(clientJs, /webglcontextlost/);
  assert.match(clientJs, /webglcontextrestored/);
  assert.match(clientJs, /QuotaExceededError/);
  assert.match(clientJs, /aria-modal/);
  assert.match(clientJs, /tablist/);
  assert.match(clientJs, /Zero-State Backdrop/);
  // Must stay slim (textures served via HTTP routes, no base64 inlined / no heavy ML weights)
  assert.ok(Buffer.byteLength(clientJs, 'utf8') < 140 * 1024);
});
