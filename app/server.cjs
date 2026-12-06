const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
]);
const productCache = new Map();
const requestTimes = [];
async function lookupProduct(code, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const cached = productCache.get(code);
  if (cached && Date.now() - cached.time < 86400000) return res.end(JSON.stringify(cached.data));
  while (requestTimes.length && Date.now() - requestTimes[0] > 60000) requestTimes.shift();
  if (requestTimes.length >= 10) {
    res.writeHead(429);
    return res.end(JSON.stringify({ error: 'rate limit' }));
  }
  requestTimes.push(Date.now());
  try {
    const fields =
      'code,product_name,product_name_ja,generic_name,generic_name_ja,categories,categories_tags,brands';
    const response = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${code}?fields=${fields}`,
      {
        headers: { 'User-Agent': 'TabemonoCho/1.0.2 (https://github.com/bitmagician/test)' },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (response.status === 404) {
      const data = { status: 0 };
      productCache.set(code, { time: Date.now(), data });
      return res.end(JSON.stringify(data));
    }
    if (!response.ok) throw Error('upstream ' + response.status);
    const data = await response.json();
    productCache.set(code, { time: Date.now(), data });
    res.end(JSON.stringify(data));
  } catch {
    res.writeHead(502);
    res.end(JSON.stringify({ error: 'product database unavailable' }));
  }
}
const handler = (req, res) => {
  const productMatch = req.url
    .split('?')[0]
    .match(/^\/api\/product\/(\d{8}|\d{12}|\d{13}|\d{14})$/);
  if (req.method === 'GET' && productMatch) return lookupProduct(productMatch[1], res);
  const entry = files.get(req.url.split('?')[0]);
  if (!entry) {
    res.writeHead(404);
    return res.end('Not found');
  }
  res.setHeader('Content-Type', entry[1] + '; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  fs.createReadStream(path.join(__dirname, entry[0])).pipe(res);
};
const port = Number(process.env.PORT || 8000);
for (const host of ['127.0.0.1', '::1']) {
  http
    .createServer(handler)
    .listen(port, host, () =>
      console.log('Food app on ' + host + ':' + port + ' (keep this window open)'),
    );
}
