// Тестовый стенд: раздаёт сайт из docs/ под /quiz/ и даёт браузеру доступ к базе в памяти.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { memoryServer } from './memdb';
const s = memoryServer('long-test-pin');
createServer((req, res) => {
  const url = new URL(req.url!, 'http://x');
  if (url.pathname === '/op') {
    let body = '';
    req.on('data', (d) => (body += d)).on('end', () => {
      const { uid, op, path, value } = JSON.parse(body);
      try { res.end(JSON.stringify({ v: op === 'set' ? (s.write(uid, path, value), null) : s.read(uid, path) })); }
      catch (e) { res.end(JSON.stringify({ error: String(e) })); }
    });
    return;
  }
  let p = url.pathname.replace(/^\/quiz\//, ''); if (p === '' || p.endsWith('/')) p += 'index.html';
  try {
    const file = readFileSync('docs/' + p);
    res.setHeader('content-type', p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.html') ? 'text/html' : 'font/woff2');
    res.end(file);
  } catch { res.statusCode = 404; res.end(); }
}).listen(3333);
