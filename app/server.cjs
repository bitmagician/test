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
// Keep one local PaddleOCR worker alive so the model is loaded only once.
const { spawn } = require('node:child_process');
const readline = require('node:readline');
let ocrWorker, activeOcr, ocrId = 0;
function getOcrWorker() {
  if (ocrWorker && !ocrWorker.killed) return ocrWorker;
  const installed = path.join(__dirname, 'ocr-runtime', 'python.exe');
  const local = path.join(process.env.LOCALAPPDATA || '', 'TabemonoOCR', 'Scripts', 'python.exe');
  const python = process.env.OCR_PYTHON || (fs.existsSync(installed) ? installed : fs.existsSync(local) ? local : 'python');
  const child = spawn(python, ['-u', path.join(__dirname, 'ocr_worker.py')], {
    cwd: __dirname, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  });
  ocrWorker = child;
  const fail = () => {
    if (ocrWorker === child) ocrWorker = null;
    if (activeOcr?.child === child) { const job = activeOcr; activeOcr = null; clearTimeout(job.timer); job.reject(Error('OCR unavailable')); }
  };
  child.on('error', fail);
  child.on('exit', fail);
  child.stdin.on('error', fail);
  readline.createInterface({ input: child.stdout }).on('line', line => {
    try {
      const result = JSON.parse(line);
      if (!activeOcr || activeOcr.child !== child || result.id !== activeOcr.id) return;
      const job = activeOcr; activeOcr = null; clearTimeout(job.timer);
      if (result.error) job.reject(Error(result.error)); else job.resolve(result);
    } catch { /* Ignore diagnostic lines. */ }
  });
  return child;
}
function runOcr(image, kind, fast = false) {
  if (activeOcr) return Promise.reject(Error('OCR busy'));
  const child = getOcrWorker();
  return new Promise((resolve, reject) => {
    const id = ++ocrId;
    const timer = setTimeout(() => {
      if (activeOcr?.id === id) { activeOcr = null; child.kill(); reject(Error('OCR timeout')); }
    }, 20000);
    activeOcr = { id, child, resolve, reject, timer };
    child.stdin.write(JSON.stringify({ id, image, kind, fast }) + '\n');
  });
}
const MAX_OCR_BODY = 6 * 1024 * 1024;
async function handleOcr(req, res, kind) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (activeOcr) { res.writeHead(429); return res.end(JSON.stringify({ error: 'OCR busy' })); }
  if (Number(req.headers['content-length'] || 0) > MAX_OCR_BODY) { res.writeHead(413); return res.end(JSON.stringify({ error: 'Image too large' })); }
  const contentType = req.headers['content-type'] || '';
  const binary = /^image\/(jpeg|png|webp)\b/i.test(contentType);
  if (!binary && !/^application\/json\b/i.test(contentType)) { res.writeHead(415); return res.end(JSON.stringify({ error: 'Unsupported image format' })); }
  try {
    let size = 0; const chunks = [];
    for await (const chunk of req) { size += chunk.length; if (size > MAX_OCR_BODY) { res.writeHead(413); res.end(JSON.stringify({ error: 'Image too large' })); return; } chunks.push(chunk); }
    const body = Buffer.concat(chunks);
    const image = binary ? body.toString('base64') : JSON.parse(body.toString('utf8')).image;
    if (typeof image !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) { res.writeHead(400); return res.end(JSON.stringify({ error: 'Invalid image' })); }
    const fast = kind === 'date' && new URL(req.url, 'http://localhost').searchParams.get('fast') === '1';
    const result = await runOcr(image, kind, fast);
    res.setHeader("Server-Timing", `ocr;dur=${result.elapsedMs || 0}`);
    res.end(JSON.stringify({ lines: result.lines, codes: result.codes, elapsedMs: result.elapsedMs }));
  } catch (e) {
    res.writeHead(e.message === 'OCR busy' ? 429 : 503);
    res.end(JSON.stringify({ error: 'Local OCR unavailable' }));
  }
}
const handler = (req, res) => {
  const ocrMatch = req.url.split('?')[0].match(/^\/api\/ocr\/(date|barcode)$/);
  if (req.method === 'POST' && ocrMatch) return handleOcr(req, res, ocrMatch[1]);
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

// Prewarm the local OCR model while the server is waiting for requests.
if (fs.existsSync(path.join(__dirname, 'ocr_worker.py'))) getOcrWorker();
