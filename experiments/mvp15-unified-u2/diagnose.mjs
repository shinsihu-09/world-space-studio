import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { openWorldSession } from './world-session.mjs';

const path = process.argv[2];
if (!path || (await stat(path)).size >= 50_000_000) throw new Error('U2_CHECKPOINT_SIZE');
const session = await openWorldSession(await readFile(path, 'utf8'));
const page = await readFile(new URL('./diagnostic.html', import.meta.url));
const headers = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
};

const server = createServer((request, response) => {
  const resources = {
    '/': [page, 'text/html; charset=utf-8'],
    '/diagnostic.js': [new URL('./diagnostic.js', import.meta.url), 'text/javascript; charset=utf-8'],
    '/summary': [JSON.stringify(session.summary()), 'application/json; charset=utf-8'],
  };
  if (request.method !== 'GET' || !Object.hasOwn(resources, request.url)) {
    response.writeHead(404, headers).end();
    return;
  }
  const [body, type] = resources[request.url];
  if (body instanceof URL) {
    readFile(body).then(
      bytes => response.writeHead(200, { ...headers, 'content-type': type }).end(bytes),
      () => response.writeHead(500, headers).end(),
    );
    return;
  }
  response.writeHead(200, { ...headers, 'content-type': type }).end(body);
});
server.listen(0, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}/`));
