// HTTPS + HTTP/2 server for the benchmark. It serves one build with the
// production cache, compression and CSP rules, and it answers for the map and
// Overpass hosts with recorded or generated data. No public server is used.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http2 from 'node:http2';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const FIXTURES = fileURLToPath(new URL('../e2e/fixtures/', import.meta.url));
const TYPES = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
const COMPRESSED = /javascript|css|svg|json|html|icon/;
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tiles.openfreemap.org; font-src 'self' data: https://tiles.openfreemap.org; connect-src 'self' blob: https://tiles.openfreemap.org https://nominatim.openstreetmap.org https://overpass-api.de https://overpass.kumi.systems https://overpass.private.coffee; worker-src 'self' blob:; child-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';";

/** A dense-city Overpass answer around `pin`: 3,000 buildings and 1,500 trees. */
export function cityObstructions(pin) {
  let seed = 42;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const metre = 1 / 111_320;
  const metreLng = metre / Math.cos((pin.lat * Math.PI) / 180);
  const at = (x, y) => ({ lat: pin.lat + y * metre, lon: pin.lng + x * metreLng });
  const place = (min, max) => {
    const angle = random() * 2 * Math.PI;
    const r = Math.sqrt(min * min + random() * (max * max - min * min));
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  };
  const elements = [];
  for (let i = 0; i < 3000; i++) {
    const [x, y] = place(30, 1000);
    const w = 5 + random() * 12;
    const d = 5 + random() * 12;
    const ring = [
      [-w, -d],
      [0, -d],
      [0, -d * 0.6],
      [w, -d * 0.6],
      [w, d],
      [-w, d],
      [-w, -d],
    ];
    elements.push({
      type: 'way',
      id: i,
      tags: { building: 'yes', 'building:levels': String(1 + Math.floor(random() * 10)) },
      geometry: ring.map(([dx, dy]) => at(x + dx, y + dy)),
    });
  }
  for (let i = 0; i < 1500; i++) {
    const [x, y] = place(8, 400);
    elements.push({ type: 'node', id: 1e6 + i, ...at(x, y), tags: { natural: 'tree' } });
  }
  return JSON.stringify({ elements });
}

function selfSignedCertificate(dir) {
  const key = path.join(dir, 'bench.key');
  const cert = path.join(dir, 'bench.crt');
  if (!fs.existsSync(cert)) {
    const args = `req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 -subj /CN=solux.test -addext subjectAltName=DNS:solux.test -keyout ${key} -out ${cert}`;
    execFileSync('openssl', args.split(' '), { stdio: 'ignore' });
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

export async function startServer({ dist, tmp, overpass, overpassDelayMs }) {
  const log = [];
  const cache = new Map();
  const style = fs.readFileSync(path.join(FIXTURES, 'tineretului-style.json'));
  const tile = fs.readFileSync(path.join(FIXTURES, 'tineretului-buildings.pbf'));

  const server = http2.createSecureServer({ ...selfSignedCertificate(tmp), allowHTTP1: true });
  server.on('error', () => {});
  server.on('request', (req, res) => {
    const host = (req.headers[':authority'] ?? req.headers.host ?? '').split(':')[0];
    const pathname = new URL(req.url, 'https://solux.test').pathname;

    const send = (status, body, type, extra = {}) => {
      const headers = { 'content-type': type, ...extra };
      let payload = Buffer.from(body);
      if (COMPRESSED.test(type) && payload.length >= 256) {
        const id = `${host}${pathname}`;
        if (!cache.has(id)) cache.set(id, zlib.gzipSync(payload, { level: 5 }));
        payload = cache.get(id);
        headers['content-encoding'] = 'gzip';
      }
      headers['content-length'] = payload.length;
      log.push({ url: `${host}${pathname}`, bytes: payload.length });
      if (res.stream?.destroyed) return;
      res.writeHead(status, headers);
      res.end(payload);
    };

    if (host !== 'solux.test') {
      const cors = { 'access-control-allow-origin': '*' };
      if (host.includes('overpass')) {
        setTimeout(() => send(200, overpass, 'application/json', cors), overpassDelayMs);
      } else if (pathname.endsWith('/styles/liberty')) {
        send(200, style, 'application/json', cors);
      } else {
        const isBuildings = pathname.endsWith('/15/18760/11863.pbf');
        send(200, isBuildings ? tile : '', 'application/x-protobuf', cors);
      }
      return;
    }

    let file = path.join(dist, pathname.replace(/^\/solux\//, ''));
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(dist, 'index.html');
    }
    const hashed = pathname.startsWith('/solux/assets/');
    send(200, fs.readFileSync(file), TYPES[path.extname(file)] ?? 'application/octet-stream', {
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-store',
      'content-security-policy': CSP,
      'x-content-type-options': 'nosniff',
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, log, close: () => server.close() };
}
