// Serves site/public locally with the same headers file the deploy uses: node site/serve.ts [port]
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const ROOT = new URL('public/', import.meta.url).pathname;
const port = Number(process.argv[2] ?? 4173);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

/** Headers from public/_headers for a path: only the `/prefix/*` rules the site uses. */
function headersFor(path: string): Record<string, string> {
  const file = join(ROOT, '_headers');
  if (!existsSync(file)) return {};
  const headers: Record<string, string> = {};
  let applies = false;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    if (!line.startsWith(' ')) {
      applies = path.startsWith(line.trim().replace(/\*$/, ''));
    } else if (applies) {
      const [name, ...value] = line.trim().split(':');
      if (name) headers[name] = value.join(':').trim();
    }
  }
  return headers;
}

createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  if (path === '/playground') {
    response.writeHead(307, { location: '/playground/' }).end();
    return;
  }
  let file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT)) {
    response.writeHead(400).end();
    return;
  }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) {
    // Like the deploy's `not_found_handling: "404-page"`.
    response.writeHead(404, { 'content-type': TYPES['.html'] });
    createReadStream(join(ROOT, '404.html')).pipe(response);
    return;
  }
  response.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    ...headersFor(path),
  });
  createReadStream(file).pipe(response);
}).listen(port, () => console.log(`serving site/public on http://localhost:${port}`));
