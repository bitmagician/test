'use strict';
const $ = (id) => document.getElementById(id),
  KEY = 'tabemono-v1',
  locations = ['冷蔵', '野菜室', '冷凍', '常温', 'その他'];
let foods = [];
try {
  foods = JSON.parse(localStorage.getItem(KEY) || '[]');
  if (!Array.isArray(foods)) foods = [];
  else
    foods = foods.map((f) =>
      f.datePrecision === 'month' && f.date ? { ...f, date: f.date.slice(0, 7) + '-01' } : f,
    );
} catch {}
let filter = 'all',
  editing = null,
  photos = [],
  toastTimer,
  scanToken = 0;
// --- 期限日・日付の処理 ---
const localDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function days(date, now = new Date()) {
  if (!date) return NaN;
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(
    (Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000,
  );
}
const status = (f) =>
  !f.date ? 'unknown' : days(f.date) < 0 ? 'expired' : days(f.date) <= 3 ? 'soon' : 'fresh';
function monthStart(value) {
  const [y, m] = value.split('-').map(Number);
  if (!y || m < 1 || m > 12) return '';
  return localDate(new Date(y, m - 1, 1));
}
function displayDeadline(food) {
  if (!food.date) return '未登録';
  return (
    food.datePrecision === 'month' ? monthStart(food.date.slice(0, 7)) : food.date
  ).replaceAll('-', '/');
}
function setDatePrecision(month, value) {
  const input = $('date');
  input.type = 'date';
  input.value = month && value ? monthStart(value.slice(0, 7)) : value || '';
}
function applyDateCandidate(candidate) {
  setDatePrecision(candidate.precision === 'month', candidate.value);
}
// --- 在庫データと一覧表示 ---
function persist(next) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    foods = next;
    return true;
  } catch {
    toast('保存できませんでした。写真を減らすか、端末の空き容量を確認してください。');
    return false;
  }
}
function el(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
}
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4500);
}
function render() {
  const counts = {
    all: foods.length,
    soon: foods.filter((f) => status(f) === 'soon').length,
    expired: foods.filter((f) => status(f) === 'expired').length,
  };
  $('count').textContent = counts.all;
  $('soon').textContent = counts.soon;
  $('expired').textContent = counts.expired;
  const filters = [
    ['all', 'すべて'],
    ...locations.map((l) => [l, l]),
    ['soon', '期限間近'],
    ['expired', '期限切れ'],
  ];
  $('filters').replaceChildren(
    ...filters.map(([id, label]) => {
      const b = el('button', 'filter' + (filter === id ? ' active' : ''), label);
      b.setAttribute('aria-pressed', filter === id);
      b.onclick = () => {
        filter = id;
        render();
      };
      return b;
    }),
  );
  let list = foods.filter((f) =>
    filter === 'all'
      ? status(f) !== 'expired'
      : filter === 'soon' || filter === 'expired'
        ? status(f) === filter
        : f.location === filter && status(f) !== 'expired',
  );
  const sort = $('sort').value;
  list.sort((a, b) =>
    sort === 'new'
      ? b.created - a.created
      : sort === 'name'
        ? a.name.localeCompare(b.name, 'ja')
        : (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99'),
  );
  $('result').textContent = `${list.length} 件の食品`;
  $('items').replaceChildren();
  if (!list.length) {
    const box = el('div', 'empty');
    box.append(
      el('div', '', filter === 'expired' ? '✨' : '🧺'),
      el('b', '', filter === 'expired' ? '期限切れの食品はありません' : '食品はまだありません'),
      el(
        'span',
        '',
        filter === 'all'
          ? '「食品を登録」から追加しましょう。'
          : 'この一覧に表示する食品はありません。',
      ),
    );
    $('items').append(box);
    return;
  }
  for (const f of list) {
    const card = el('article', 'card'),
      thumb =
        f.thumbnail || f.photos?.[0] || f.front
          ? el('img', 'thumb')
          : el(
              'div',
              'thumb',
              { 冷蔵: '🥛', 野菜室: '🥦', 冷凍: '🧊', 常温: '🍞', その他: '🍽️' }[f.location] ||
                '🍽️',
            );
    if (f.thumbnail || f.photos?.[0] || f.front) {
      thumb.src = f.thumbnail || f.photos?.[0] || f.front;
      thumb.alt = '登録写真';
    }
    const info = el('div');
    const remaining = days(f.date),
      s = status(f);
    info.append(
      el('h3', '', f.name),
      el('div', 'meta', `${f.location} ・ ${f.quantity}個 ・ ${f.type} ${displayDeadline(f)}`),
      el(
        'span',
        `badge ${s}`,
        !f.date
          ? '期限未登録'
          : remaining < 0
            ? `${-remaining}日 超過`
            : remaining === 0
              ? '本日まで'
              : `あと ${remaining} 日`,
      ),
    );
    if (f.memo) info.append(el('div', 'meta', f.memo));
    const actions = el('div', 'actions');
    const edit = el('button', '', '編集');
    edit.onclick = () => openEditor(f);
    const del = el('button', 'delete', '削除');
    del.onclick = () => {
      if (confirm(`「${f.name}」を削除しますか？`) && persist(foods.filter((x) => x.id !== f.id))) {
        if (f.photoKey) photoStore('readwrite', f.photoKey).catch(() => {});
        render();
        toast('削除しました');
      }
    };
    actions.append(edit, del);
    card.append(thumb, info, actions);
    $('items').append(card);
  }
}
// --- 写真の保存と登録画面 ---
let photoDB;
function getPhotoDB() {
  if (!photoDB)
    photoDB = new Promise((resolve, reject) => {
      const req = indexedDB.open('tabemono-photos-v1', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('photos');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  return photoDB;
}
async function photoStore(mode, id, data) {
  const db = await getPhotoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('photos', mode),
      store = tx.objectStore('photos'),
      req =
        mode === 'readonly'
          ? store.get(id)
          : data === undefined
            ? store.delete(id)
            : store.put(data, id);
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
async function makeThumbnail(data) {
  if (!data) return '';
  try {
    const img = new Image();
    img.src = data;
    await img.decode();
    const c = document.createElement('canvas'),
      scale = Math.min(1, 180 / Math.max(img.naturalWidth, img.naturalHeight));
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.75);
  } catch {
    return '';
  }
}
function preview() {
  const gallery = $('photoGallery');
  gallery.replaceChildren();
  if (!photos[0]) return;
  const tile = el('div', 'photo-tile');
  const img = el('img');
  const remove = el('button', '', '×');
  img.src = photos[0];
  img.alt = '食品写真';
  remove.type = 'button';
  remove.setAttribute('aria-label', '写真を削除');
  remove.onclick = () => {
    scanToken++;
    photos = [];
    resetScan();
    preview();
  };
  tile.append(img, remove);
  gallery.append(tile);
}
function clampQuantity(value) {
  return Math.min(999, Math.max(1, Math.round(Number(value) || 1)));
}
function setQuantity(value) {
  const quantity = clampQuantity(value);
  $('quantity').value = quantity;
  $('quantityMinus').disabled = quantity <= 1;
  $('quantityPlus').disabled = quantity >= 999;
}
function resetScan() {
  $('scanStatus').textContent = '';
  $('dateCamera').disabled = false;
  $('ocrDetails').hidden = true;
}
async function openEditor(f) {
  const token = ++scanToken;
  editing = f?.id || null;
  photos = Array.isArray(f?.photos) ? [...f.photos] : [f?.front, f?.back].filter(Boolean);
  $('foodForm').reset();
  $('formTitle').textContent = f ? '食品を編集' : '食品を登録';
  $('name').value = f?.name || '';
  setDatePrecision(
    f?.datePrecision === 'month',
    f?.datePrecision === 'month' ? f.date.slice(0, 7) : f?.date || '',
  );
  $('type').value = f?.type || '賞味期限';
  $('location').value = f?.location || '冷蔵';
  setQuantity(f?.quantity || 1);
  $('memo').value = f?.memo || '';
  resetScan();
  currentCodes = Array.isArray(f?.barcodes) ? [...f.barcodes] : [];
  $('barcodeNumber').value = currentCodes[0] || '';
  $('productMatch').textContent = '';
  $('ocrCandidates').replaceChildren();
  preview();
  $('editor').showModal();
  if (f?.photoKey) {
    try {
      const saved = await photoStore('readonly', f.photoKey);
      if (token === scanToken) {
        photos = saved || [];
        preview();
      }
    } catch {
      if (token === scanToken) toast('保存された写真を読み込めませんでした');
    }
  }
}
// Decode once using the camera's EXIF orientation before resizing. If the browser
// cannot do this reliably, keep the original photo and its orientation metadata.
function originalPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
async function compress(file) {
  if (typeof createImageBitmap !== 'function') return originalPhoto(file);
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 2600 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.94);
  } catch {
    return originalPhoto(file);
  } finally {
    bitmap?.close();
  }
}
$('photoFiles').onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const token = ++scanToken;
  try {
    const data = await compress(file);
    if (token !== scanToken) return;
    photos = [data];
    resetScan();
    preview();
  } catch {
    toast('画像を読み込めませんでした');
  } finally {
    event.target.value = '';
  }
};
// Capture the exact live video frame rather than asking the OS camera to
// create a still photo. Canvas JPEGs have no device-orientation metadata.
// --- カメラ制御・撮影範囲 ---
let cameraStream = null,
  cameraSide = null,
  cameraRequest = 0,
  autoScanController = null,
  diagnosticFrameUrl = null;
function clearDateDiagnostics() {
  if (diagnosticFrameUrl) URL.revokeObjectURL(diagnosticFrameUrl);
  diagnosticFrameUrl = null;
  const preview = $('dateScanPreview');
  preview.hidden = true;
  preview.removeAttribute('src');
  $('dateScanTiming').textContent = '';
  $('dateScanText').textContent = '';
  $('dateScanDiagnostics').hidden = true;
  $('dateScanDiagnostics').open = false;
}
function showDateDiagnosticFrame(data, attempt) {
  $('dateScanTiming').textContent = `試行 ${attempt}：画像を送信中…`;
  if (!$('dateScanDiagnostics').open) return;
  if (diagnosticFrameUrl) URL.revokeObjectURL(diagnosticFrameUrl);
  diagnosticFrameUrl =
    typeof Blob !== 'undefined' && data instanceof Blob ? URL.createObjectURL(data) : null;
  const preview = $('dateScanPreview');
  preview.src = diagnosticFrameUrl || data;
  preview.hidden = false;
}
function stopAutoScan() {
  autoScanController?.abort();
  autoScanController = null;
}
function stopCamera() {
  stopAutoScan();
  clearDateDiagnostics();
  cameraRequest++;
  if (cameraStream) cameraStream.getTracks().forEach((t) => t.stop());
  cameraStream = null;
  cameraSide = null;
  $('cameraVideo').srcObject = null;
  $('cameraCapture').disabled = true;
}
function closeCamera() {
  stopCamera();
  if ($('cameraDialog').open) $('cameraDialog').close();
}
async function startCamera(side) {
  stopCamera();
  const request = cameraRequest;
  cameraSide = side;
  const dialog = $('cameraDialog'),
    video = $('cameraVideo');
  $('cameraFrame').dataset.mode = side;
  $('dateScanDiagnostics').hidden = side !== 'date';
  $('cameraTitle').textContent =
    side === 'barcode' ? 'バーコード読み取り' : side === 'date' ? '期限日読み取り' : 'カメラ撮影';
  $('cameraStatus').textContent = 'カメラを準備しています…';
  $('cameraCapture').textContent = side === 'photos' ? '📷 撮影する' : '手動で読み取る（補助）';
  dialog.showModal();
  try {
    if (!navigator.mediaDevices?.getUserMedia)
      throw new Error('このブラウザーはカメラに対応していません');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 3840 },
        height: { ideal: 2160 },
      },
    });
    if (request !== cameraRequest) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    cameraStream = stream;
    video.srcObject = stream;
    await video.play();
    if (request !== cameraRequest) return;
    $('cameraStatus').textContent =
      side === 'barcode'
        ? 'バーコードを枠に合わせると自動で読み取ります。'
        : side === 'date'
          ? '期限日が枠内にあれば、位置を探して自動で読み取ります。'
          : 'この映像の向きのまま撮影します。';
    $('cameraCapture').disabled = false;
    if (side !== 'photos') startAutoScan(side, request);
  } catch {
    if (request === cameraRequest) {
      stopCamera();
      $('cameraStatus').textContent =
        'カメラを開けませんでした。SafariでHTTPSのURLを開き、カメラの許可を確認してください。写真からの選択もできます。';
    }
  }
}
function captureVideoFrame(video) {
  if (!video.videoWidth || !video.videoHeight) throw new Error('カメラの映像がありません');
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 2600 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.94);
}
function cropFrameBounds(width, height, ratio) {
  if (!width || !height || !ratio) throw Error('Invalid camera frame');
  const w = Math.min(width, height * ratio),
    h = Math.min(height, width / ratio);
  return [(width - w) / 2, (height - h) / 2, w, h];
}
function drawGuidedFrame(video, frame) {
  const ratio = frame.clientWidth / frame.clientHeight;
  const [x, y, w, h] = cropFrameBounds(video.videoWidth, video.videoHeight, ratio);
  const scale = Math.min(1, 2600 / Math.max(w, h)),
    canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d').drawImage(video, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return canvas;
}
function captureGuidedFrame(video, frame) {
  const canvas = drawGuidedFrame(video, frame);
  return canvas.toDataURL('image/jpeg', 0.96);
}
function captureGuidedBlob(video, frame) {
  const canvas = drawGuidedFrame(video, frame);
  return encodeCameraCanvas(canvas);
}
function encodeCameraCanvas(canvas) {
  if (!canvas.toBlob) return Promise.resolve(canvas.toDataURL('image/jpeg', 0.96));
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('Camera image unavailable'))),
      'image/jpeg',
      0.96,
    );
  });
}
// Relative sharpness of the central part of a small preview. Only used to select a full-resolution frame.
function focusScore(pixels, width, height) {
  const gray = (index) =>
    pixels[index * 4] * 0.299 + pixels[index * 4 + 1] * 0.587 + pixels[index * 4 + 2] * 0.114;
  let sum = 0,
    count = 0;
  const left = Math.max(1, Math.floor(width * 0.15)),
    right = Math.min(width - 1, Math.ceil(width * 0.85));
  const top = Math.max(1, Math.floor(height * 0.15)),
    bottom = Math.min(height - 1, Math.ceil(height * 0.85));
  for (let y = top; y < bottom; y += 2) {
    for (let x = left; x < right; x += 2) {
      const i = y * width + x;
      const laplacian = 4 * gray(i) - gray(i - 1) - gray(i + 1) - gray(i - width) - gray(i + width);
      sum += laplacian * laplacian;
      count++;
    }
  }
  return count ? sum / count : 0;
}
// A sharp floor or table is not a date. Look locally for a compact horizontal group of
// several contrasting character strokes before spending time uploading a frame.
function hasDateLikeText(pixels, width, height, contrast = 20, minGroups = 6, minDensity = 0.15) {
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = Math.round(
      pixels[i * 4] * 0.299 + pixels[i * 4 + 1] * 0.587 + pixels[i * 4 + 2] * 0.114,
    );
  }
  const stride = width + 1;
  const integral = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let running = 0;
    for (let x = 0; x < width; x++) {
      running += gray[y * width + x];
      integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + running;
    }
  }
  const radius = Math.max(3, Math.round(width / 90));
  const left = Math.floor(width * 0.08),
    right = Math.ceil(width * 0.92);
  const top = Math.floor(height * 0.08),
    bottom = Math.ceil(height * 0.92);
  for (const polarity of [-1, 1]) {
    const mask = new Uint8Array(gray.length),
      rows = new Uint16Array(height);
    for (let y = top; y < bottom; y++) {
      const y0 = Math.max(0, y - radius),
        y1 = Math.min(height, y + radius + 1);
      for (let x = left; x < right; x++) {
        const x0 = Math.max(0, x - radius),
          x1 = Math.min(width, x + radius + 1);
        const area = (x1 - x0) * (y1 - y0);
        const mean =
          (integral[y1 * stride + x1] -
            integral[y0 * stride + x1] -
            integral[y1 * stride + x0] +
            integral[y0 * stride + x0]) /
          area;
        if (polarity * (gray[y * width + x] - mean) > contrast) {
          mask[y * width + x] = 1;
          rows[y]++;
        }
      }
    }
    // Examine overlapping small rows of text, allowing gaps between individual characters.
    for (const bandHeight of [10, 16, 24, 36]) {
      if (bandHeight > height * 0.55) continue;
      for (let y = top; y + bandHeight <= bottom; y += Math.max(3, Math.floor(bandHeight / 3))) {
        let rowInk = 0;
        for (let r = y; r < y + bandHeight; r++) rowInk += rows[r];
        if (rowInk < bandHeight * 3) continue;
        let groups = [],
          start = -1,
          last = -1,
          ink = 0;
        for (let x = left; x < right; x++) {
          let count = 0;
          for (let r = y; r < y + bandHeight; r++) count += mask[r * width + x];
          if (count >= Math.max(2, bandHeight * 0.12)) {
            if (start < 0) {
              start = x;
              ink = 0;
            }
            last = x;
            ink += count;
          } else if (start >= 0) {
            groups.push({ start, end: last, ink });
            start = -1;
          }
        }
        if (start >= 0) groups.push({ start, end: last, ink });
        for (let from = 0; from < groups.length; from++) {
          let end = groups[from].end,
            total = groups[from].ink;
          for (let to = from + 1; to < groups.length; to++) {
            if (groups[to].start - end > Math.max(8, bandHeight * 0.7)) break;
            end = groups[to].end;
            total += groups[to].ink;
            const span = end - groups[from].start + 1;
            const density = total / (span * bandHeight);
            const center = (groups[from].start + end) / 2;
            if (
              center >= width * 0.25 &&
              center <= width * 0.75 &&
              y + bandHeight / 2 >= height * 0.12 &&
              y + bandHeight / 2 <= height * 0.88 &&
              to - from + 1 >= minGroups &&
              span >= Math.max(38, bandHeight * 2.5) &&
              span <= width * 0.8 &&
              density >= minDensity &&
              density <= 0.5
            )
              return true;
          }
        }
      }
    }
  }
  return false;
}
function hasFaintDateLikeText(pixels, width, height) {
  // Lower contrast only when the horizontal character pattern is more substantial.
  return hasDateLikeText(pixels, width, height, 13, 8, 0.15);
}
function hasBarcodeLikeLines(pixels, width, height) {
  const gray = (x, y) => {
    const i = (y * width + x) * 4;
    return pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
  };
  const rows = [];
  for (const fraction of [0.2, 0.3, 0.4, 0.45, 0.5, 0.55, 0.6, 0.7, 0.8]) {
    const y = Math.round((height - 1) * fraction);
    const values = Array.from(
      { length: width },
      (_, x) => (gray(x, y - 1) + gray(x, y) + gray(x, y + 1)) / 3,
    );
    const sorted = [...values].sort((a, b) => a - b);
    const dark = sorted[Math.floor(width * 0.05)],
      light = sorted[Math.floor(width * 0.95)];
    if (light - dark < 28) continue;
    const threshold = (dark + light) / 2;
    const edges = [];
    for (let x = 2; x < width - 2; x++) {
      if (values[x] < threshold !== values[x - 1] < threshold) edges.push(x);
    }
    // Barcode bars have many transitions in a relatively compact horizontal span.
    for (let start = 0; start + 25 < edges.length; start++) {
      const window = edges.slice(start, start + 26);
      const span = window.at(-1) - window[0];
      if (
        span < 45 ||
        span > width * 0.9 ||
        (window[0] + window.at(-1)) / 2 < width * 0.2 ||
        (window[0] + window.at(-1)) / 2 > width * 0.8
      )
        continue;
      const gaps = window.slice(1).map((edge, i) => edge - window[i]);
      const narrow = gaps.filter((gap) => gap <= Math.max(3, span / 18)).length;
      if (narrow < 20) continue;
      rows.push(window);
      break;
    }
  }
  // A barcode repeats the same vertical edges on different horizontal scan lines.
  for (let a = 0; a < rows.length; a++)
    for (let b = a + 1; b < rows.length; b++) {
      const matching = rows[a].filter((edge) =>
        rows[b].some((other) => Math.abs(edge - other) <= 5),
      ).length;
      if (matching >= 18) return true;
    }
  return false;
}
async function captureBarcodeCandidate(video, frame) {
  const preview = document.createElement('canvas');
  const ratio = frame.clientWidth / frame.clientHeight;
  preview.width = 640;
  preview.height = Math.max(3, Math.round(640 / ratio));
  const ctx = preview.getContext('2d', { willReadFrequently: true });
  try {
    let matches = 0;
    for (let sample = 0; sample < 2; sample++) {
      if (sample) await new Promise((resolve) => setTimeout(resolve, 45));
      const bounds = cropFrameBounds(video.videoWidth, video.videoHeight, ratio);
      ctx.drawImage(video, ...bounds, 0, 0, preview.width, preview.height);
      if (
        hasBarcodeLikeLines(
          ctx.getImageData(0, 0, preview.width, preview.height).data,
          preview.width,
          preview.height,
        )
      )
        matches++;
    }
    return matches === 2 ? captureGuidedBlob(video, frame) : null;
  } catch {
    return null;
  }
}
async function captureSharpDateFrame(video, frame) {
  let bestCanvas,
    bestScore = -1,
    textFrames = 0;
  const preview = document.createElement('canvas');
  const ratio = frame.clientWidth / frame.clientHeight;
  preview.width = 480;
  preview.height = Math.max(1, Math.round(preview.width / ratio));
  const ctx = preview.getContext('2d', { willReadFrequently: true });
  try {
    for (let sample = 0; sample < 3; sample++) {
      if (sample) await new Promise((resolve) => setTimeout(resolve, 65));
      const [x, y, w, h] = cropFrameBounds(video.videoWidth, video.videoHeight, ratio);
      ctx.drawImage(video, x, y, w, h, 0, 0, preview.width, preview.height);
      const pixels = ctx.getImageData(0, 0, preview.width, preview.height).data;
      if (
        !hasDateLikeText(pixels, preview.width, preview.height) &&
        !hasFaintDateLikeText(pixels, preview.width, preview.height)
      )
        continue;
      textFrames++;
      const score = focusScore(pixels, preview.width, preview.height);
      if (score > bestScore) {
        bestScore = score;
        bestCanvas = drawGuidedFrame(video, frame);
      }
    }
  } catch {
    // A missing or transitioning video frame is not sent. The next preview can be checked instead.
  }
  // Require the pattern in at least two preview frames so a passing edge is not uploaded.
  return bestCanvas && textFrames >= 2 ? encodeCameraCanvas(bestCanvas) : null;
}
// Send exactly the captured JPEG bytes. Base64 JSON was about 33% larger over ngrok.
async function requestLocalOcr(kind, data, timeout, cancelSignal, fast = false) {
  let mime, bytes, encoded;
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    mime = data.type || 'image/jpeg';
    bytes = data;
  } else {
    const [header, payload] = data.split(',', 2);
    encoded = payload;
    mime = header.match(/^data:([^;]+);base64$/)?.[1] || 'image/jpeg';
    const decoded = atob(encoded);
    bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  }
  const endpoint = `/api/ocr/${kind}${fast ? '?fast=1' : ''}`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': mime },
    body: bytes,
    signal:
      cancelSignal && AbortSignal.any
        ? AbortSignal.any([cancelSignal, AbortSignal.timeout(timeout)])
        : cancelSignal || AbortSignal.timeout(timeout),
  });
  // Compatibility with an older running server during an update.
  if (response.status === 415) {
    if (!encoded)
      encoded = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(data);
      });
    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: encoded }),
      signal:
        cancelSignal && AbortSignal.any
          ? AbortSignal.any([cancelSignal, AbortSignal.timeout(timeout)])
          : cancelSignal || AbortSignal.timeout(timeout),
    });
  }
  return response;
}
// Scan one frame at a time. A strong date is accepted immediately; uncertain dates need agreement.
async function scanLiveFrames({
  active,
  capture,
  recognize,
  accept,
  pause,
  required = 1,
  maxMisses = 0,
}) {
  let previous = null,
    matches = 0,
    misses = 0;
  while (active()) {
    let result = null;
    try {
      const frame = await capture();
      if (!active()) return;
      if (frame) result = await recognize(frame);
    } catch {
      /* Try the next frame. */
    }
    if (!active()) return;
    if (result) {
      if (result.key === previous?.key) matches++;
      else matches = 1;
      previous = result;
      misses = 0;
      if (result.strong || matches >= required) {
        accept(result);
        return;
      }
    } else if (++misses > maxMisses) {
      previous = null;
      matches = 0;
    }
    await pause();
  }
}
function startAutoScan(mode, request) {
  stopAutoScan();
  const controller = new AbortController();
  autoScanController = controller;
  const active = () =>
    request === cameraRequest && !controller.signal.aborted && $('cameraDialog').open;
  const capture = async () => {
    if (mode !== 'date') {
      const data = await captureBarcodeCandidate($('cameraVideo'), $('cameraFrame'));
      if (!data && active())
        $('cameraStatus').textContent = 'バーコードが枠内に映るのを待っています。';
      return data;
    }
    const data = await captureSharpDateFrame($('cameraVideo'), $('cameraFrame'));
    if (!data && active()) {
      $('cameraStatus').textContent = '期限日の印字が枠内に映るのを待っています。';
      $('dateScanTiming').textContent = '印字検出待ち：画像は送信していません';
    }
    return data;
  };
  let attempts = 0;
  const recognize = async (data) => {
    const fast = mode === 'date' && ++attempts % 3 !== 0;
    if (mode === 'date') showDateDiagnosticFrame(data, attempts);
    const started = performance.now();
    const response = await requestLocalOcr(
      mode === 'barcode' ? 'barcode' : 'date',
      data,
      mode === 'date' ? 12000 : 6500,
      controller.signal,
      fast,
    );
    if (!active()) return null;
    if (!response.ok) {
      if (mode === 'date')
        $('dateScanTiming').textContent = `試行 ${attempts}：サーバー応答 ${response.status}`;
      return null;
    }
    const output = await response.json();
    if (mode === 'barcode') {
      const codes = [...new Set((output.codes || []).filter(validBarcode))];
      return codes.length ? { key: codes.sort().join(','), codes } : null;
    }
    const lines = output.lines || [];
    $('dateScanTiming').textContent =
      `試行 ${attempts}：通信込み ${((performance.now() - started) / 1000).toFixed(2)}秒・PC処理 ${(Number(output.elapsedMs || 0) / 1000).toFixed(2)}秒`;
    $('dateScanText').textContent =
      lines.map((line) => line.text).join('\n') || '文字を検出できませんでした';
    const candidate = choosePaddleDeadline(lines);
    if (!candidate) {
      $('cameraStatus').textContent = '枠内から期限日を探しています。ピントを合わせてください。';
      return null;
    }
    const strong = candidate.precision === 'day' && candidate.confidence >= 0.95;
    if (!strong)
      $('cameraStatus').textContent = '日付を検出しました。もう一度読み取りを確認しています…';
    return { key: candidate.value, candidate, strong, texts: lines.map((line) => line.text) };
  };
  const accept = (result) => {
    if (!active()) return;
    closeCamera();
    if (mode === 'barcode') chooseBarcodes(result.codes);
    else {
      applyDateCandidate(result.candidate);
      if (result.candidate.score >= 100) $('type').value = result.candidate.type;
      $('ocrText').textContent = result.texts.join('\n\n');
      $('ocrDetails').hidden = false;
      $('scanStatus').textContent = '期限日を自動で読み取りました。現物と照合してください。';
    }
  };
  const pause = () => new Promise((resolve) => setTimeout(resolve, 200));
  // Dates start as soon as the live video is available; missed focus is handled by retries.
  setTimeout(() => {
    if (active())
      scanLiveFrames({
        active,
        capture,
        recognize,
        accept,
        pause,
        required: mode === 'date' ? 2 : 1,
        maxMisses: mode === 'date' ? 1 : 0,
      });
  }, 0);
}
async function readDatePhoto(data) {
  const token = ++scanToken;
  let worker;
  $('dateCamera').disabled = true;
  $('scanStatus').textContent = '期限日の数字を読み取り中…';
  try {
    let result = null;
    try {
      const response = await requestLocalOcr('date', data, 22000);
      if (response.ok) {
        const output = await response.json();
        const candidate = choosePaddleDeadline(output.lines || []);
        if (candidate) result = { candidate, texts: output.lines.map((line) => line.text) };
      }
    } catch {
      /* If the PC OCR service is unavailable, use the browser fallback. */
    }
    if (token !== scanToken) return;
    if (!result) {
      $('scanStatus').textContent = '補助の文字認識で確認中…';
      const T = await loadOCR();
      worker = await T.createWorker('eng', 1);
      result = await recognizeDeadline(
        worker,
        data,
        () => token === scanToken,
        (message) => {
          $('scanStatus').textContent = message;
        },
      );
    }
    if (!result || token !== scanToken) return;
    $('ocrText').textContent = result.texts.join('\n\n');
    $('ocrDetails').hidden = false;
    if (result.candidate) {
      applyDateCandidate(result.candidate);
      if (result.candidate.score >= 100) $('type').value = result.candidate.type;
      $('scanStatus').textContent = '期限日を読み取りました。現物と照合してください。';
    } else {
      $('scanStatus').textContent =
        '期限日を確定できませんでした。もう一度撮影するか、手入力してください。';
    }
  } catch {
    if (token === scanToken)
      $('scanStatus').textContent =
        '期限日の読み取りに失敗しました。再撮影または手入力してください。';
  } finally {
    if (worker) await worker.terminate().catch(() => {});
    if (token === scanToken) $('dateCamera').disabled = false;
  }
}
$('addCamera').onclick = () => startCamera('photos');
$('barcodeCamera').onclick = () => startCamera('barcode');
$('dateCamera').onclick = () => startCamera('date');
$('cameraCapture').onclick = async () => {
  if (!cameraSide) return;
  stopAutoScan();
  try {
    const mode = cameraSide,
      data =
        mode === 'photos'
          ? captureVideoFrame($('cameraVideo'))
          : captureGuidedFrame($('cameraVideo'), $('cameraFrame'));
    if (mode === 'date') {
      closeCamera();
      readDatePhoto(data);
      return;
    }
    if (mode === 'barcode') {
      const request = cameraRequest;
      $('cameraCapture').disabled = true;
      $('cameraStatus').textContent = 'バーコードを読み取り中…';
      const codes = await detectPhotoBarcode(data);
      if (request !== cameraRequest) return;
      if (!codes.length) {
        $('cameraStatus').textContent =
          '読み取れませんでした。バーコード全体を画面に入れ、ピントを合わせてもう一度撮影してください。';
        $('cameraCapture').disabled = false;
        return;
      }
      closeCamera();
      chooseBarcodes(codes);
      return;
    }
    photos = [data];
    scanToken++;
    resetScan();
    preview();
    closeCamera();
  } catch {
    $('cameraStatus').textContent =
      '映像を撮影できませんでした。少し待ってから再試行してください。';
    $('cameraCapture').disabled = false;
  }
};

$('cameraClose').onclick = closeCamera;
$('cameraDialog').addEventListener('cancel', (e) => {
  e.preventDefault();
  closeCamera();
});
$('cameraDialog').addEventListener('close', () => {
  if (!$('cameraDialog').open) stopCamera();
});
window.addEventListener('pagehide', closeCamera);
// --- 期限印字のOCR解析 ---
function normalizeDateText(text) {
  return (
    text
      .normalize('NFKC')
      .replace(/賞\s*味\s*期\s*限/g, '賞味期限')
      .replace(/消\s*費\s*期\s*限/g, '消費期限')
      // OCR sometimes renders a printed dot as a different punctuation mark.
      .replace(/(?<=\d)\s*[。・·:‐‑–—−]\s*(?=\d)/g, '.')
      // Explicit three-part, space-separated date patterns, e.g. 2027 6 14.
      .replace(/(?<![\d.\/-])(20\d{2}|\d{2})[ \t]+(\d{1,2})[ \t]+(\d{1,2})(?!\d)/g, '$1.$2.$3')
      .replace(/(?<!\d)(20\d{2})[ \t]+(\d{4})(?!\d)/g, '$1$2')
      .replace(/(?<!\d)(20\d{2})[ \t]+(0?[1-9]|1[0-2])(?![\d.\/-])/g, '$1.$2')
  );
}
function dateCandidates(text) {
  const t = normalizeDateText(text);
  const found = [],
    occupied = [];
  const labelFor = (index, length) => {
    const before = t.slice(Math.max(0, index - 45), index),
      after = t.slice(index + length, index + length + 12);
    const labels = [...before.matchAll(/賞味期限|消費期限|製造日|加工日|包装日/g)];
    return labels.at(-1)?.[0] || after.match(/^\s*(賞味期限|消費期限)/)?.[1] || '';
  };
  const re =
    /(?<!\d)(20\d{2}|\d{2})\s*[年.\/\-]\s*(\d{1,2})\s*[月.\/\-]\s*(\d{1,2})(?:日)?(?!\d)|(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/g;
  for (const m of t.matchAll(re)) {
    occupied.push([m.index, m.index + m[0].length]);
    const y = m[1] || m[4],
      year = Number(y) + (y.length === 2 ? 2000 : 0),
      month = Number(m[2] || m[5]),
      day = Number(m[3] || m[6]),
      d = new Date(year, month - 1, day);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) continue;
    const label = labelFor(m.index, m[0].length);
    if (/製造日|加工日|包装日/.test(label)) continue;
    found.push({
      value: localDate(d),
      precision: 'day',
      type: label === '消費期限' ? '消費期限' : '賞味期限',
      score: label ? 105 : 30,
    });
  }
  const monthRe =
    /(?<![\d.\/\-])(20\d{2}|\d{2})\s*(?:年\s*(\d{1,2})\s*月|[.\/\-]\s*(\d{1,2})(?:月)?)(?!\s*[.\/\-]\s*\d)(?!\d)|(?<!\d)(20\d{2})(0[1-9]|1[0-2])(?!\d)/g;
  for (const m of t.matchAll(monthRe)) {
    if (occupied.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue;
    const y = m[1] || m[4],
      year = Number(y) + (y.length === 2 ? 2000 : 0),
      month = Number(m[2] || m[3] || m[5]);
    if (month < 1 || month > 12) continue;
    const label = labelFor(m.index, m[0].length);
    if (/製造日|加工日|包装日/.test(label)) continue;
    found.push({
      value: `${year}-${String(month).padStart(2, '0')}`,
      precision: 'month',
      type: label === '消費期限' ? '消費期限' : '賞味期限',
      score: label ? 100 : 25,
    });
  }
  return found;
}
function rankCandidates(results, extract) {
  const grouped = new Map();
  for (const text of results) {
    const seen = new Set();
    for (const candidate of extract(text)) {
      const key = candidate.value + '|' + (candidate.type || '');
      if (seen.has(key)) continue;
      seen.add(key);
      const old = grouped.get(key);
      grouped.set(key, {
        ...candidate,
        score: Math.max(old?.score || 0, candidate.score),
        votes: (old?.votes || 0) + 1,
      });
    }
  }
  return [...grouped.values()].sort(
    (a, b) =>
      b.score + Math.min(30, (b.votes - 1) * 10) - (a.score + Math.min(30, (a.votes - 1) * 10)),
  );
}
// Accept a fast result only if the entire numeric OCR output is one valid date.
function numericDateCandidate(text) {
  const normalized = text
    .normalize('NFKC')
    .trim()
    .replace(/[。・]/g, '.');
  const compact = normalized.replace(/\s*([.\/-])\s*/g, '$1').replace(/[.\/-]$/, '');
  if (!/^(?:20\d{2}|\d{2})[.\/-]\d{1,2}(?:[.\/-]\d{1,2})?$|^20\d{4}(?:\d{2})?$/.test(compact))
    return null;
  const dates = dateCandidates(compact);
  return dates.length === 1 ? dates[0] : null;
}
// PaddleOCR detects date text and lot codes separately; only accept an unambiguous valid date.
function choosePaddleDeadline(lines) {
  const reliable = lines.filter((line) => typeof line.text === 'string' && line.confidence >= 0.55);
  const text = reliable.map((line) => line.text).join('\n');
  const explicit = dateCandidates(text).filter((c) => c.score >= 100);
  const explicitDates = new Map(explicit.map((c) => [c.value, c]));
  const confidenceFor = (date) =>
    Math.max(
      0,
      ...reliable
        .filter((line) => dateCandidates(line.text).some((c) => c.value === date.value))
        .map((line) => line.confidence),
    );
  if (explicitDates.size === 1) {
    const candidate = [...explicitDates.values()][0];
    return { ...candidate, confidence: confidenceFor(candidate) };
  }
  if (explicitDates.size > 1) return null;
  const found = new Map();
  for (const line of lines) {
    if (typeof line.text !== 'string' || line.confidence < 0.7) continue;
    for (const date of dateCandidates(line.text)) {
      const existing = found.get(date.value);
      if (!existing || existing.confidence < line.confidence)
        found.set(date.value, { ...date, confidence: line.confidence });
    }
  }
  if (found.size === 1) return [...found.values()][0];
  // A partial YYYY/MM result can be the same date with its day obscured.
  const fullDates = [...found.values()].filter((candidate) => candidate.precision === 'day');
  if (
    fullDates.length === 1 &&
    fullDates[0].confidence >= 0.9 &&
    [...found.values()].every(
      (candidate) =>
        candidate.precision === 'day' || fullDates[0].value.startsWith(candidate.value + '-'),
    )
  ) {
    return fullDates[0];
  }
  // Detection may split a single printed date across adjacent text boxes.
  if (!found.size && reliable.length >= 2 && reliable.every((line) => line.confidence >= 0.7)) {
    const joined = dateCandidates(reliable.map((line) => line.text).join(' '));
    if (joined.length === 1)
      return { ...joined[0], confidence: Math.min(...reliable.map((line) => line.confidence)) };
  }
  return null;
}
function chooseDeadline(results) {
  const labeled = rankCandidates(
    results.filter((r) => r.kind === 'label').map((r) => r.text),
    dateCandidates,
  );
  const explicit = labeled.filter((c) => c.score >= 100);
  if (explicit.length) {
    if (explicit.length === 1 || explicit[0].votes > explicit[1].votes) return explicit[0];
    return null;
  }
  // If Japanese OCR found a manufacturing date, never re-use that value just because a numeric pass read it.
  const blocked = new Set();
  for (const r of results.filter((r) => r.kind === 'label')) {
    for (const line of r.text.split(/\r?\n/)) {
      if (/製造\s*日|加工\s*日|包装\s*日/.test(line)) {
        const raw = line.replace(/製造\s*日|加工\s*日|包装\s*日/g, '');
        for (const date of dateCandidates(raw)) blocked.add(date.value);
      }
    }
  }
  const votes = new Map();
  for (const result of results) {
    const dates =
      result.kind === 'numeric'
        ? [numericDateCandidate(result.text)].filter(Boolean)
        : dateCandidates(result.text);
    if (dates.length !== 1 || blocked.has(dates[0].value)) continue;
    const date = dates[0],
      previous = votes.get(date.value);
    votes.set(date.value, {
      candidate: date,
      count: (previous?.count || 0) + 1,
      confidence: Math.max(previous?.confidence || 0, result.confidence || 0),
    });
  }
  const ranked = [...votes.values()].sort(
    (a, b) => b.count - a.count || b.confidence - a.confidence,
  );
  if (!ranked.length || (ranked.length > 1 && ranked[0].count === ranked[1].count)) return null;
  return ranked[0].count >= 2 || ranked[0].confidence >= 80 ? ranked[0].candidate : null;
}
async function recognizeDeadline(worker, photo, active, progress, preprocess = enhancePhoto) {
  const results = [];
  const read = async (kind, mode, image) => {
    if (!active()) return null;
    await worker.setParameters({
      tessedit_pageseg_mode: mode,
      tessedit_char_whitelist: kind === 'numeric' ? '0123456789./- ' : '',
      preserve_interword_spaces: '1',
    });
    const { data } = await worker.recognize(image);
    const result = { kind, text: data.text || '', confidence: Number(data.confidence) || 0 };
    results.push(result);
    return result;
  };
  const finish = (candidate) => ({ candidate, texts: results.map((r) => r.text) });
  const first = await read('numeric', '7', photo);
  if (!first || !active()) return null;
  const initial = numericDateCandidate(first.text);
  if (initial && first.confidence >= 92) return finish(initial);
  progress('数字を補正して読み取り中…');
  const contrast = await Promise.resolve()
    .then(() => preprocess(photo, 'contrast'))
    .catch(() => photo);
  const second = await read('numeric', '6', contrast);
  if (!second || !active()) return null;
  const corrected = numericDateCandidate(second.text);
  if (
    initial &&
    corrected &&
    initial.value === corrected.value &&
    Math.max(first.confidence, second.confidence) >= 75
  )
    return finish(corrected);
  // Dot-matrix dates can fail conventional OCR even with good contrast.
  // Only run these additional passes when ordinary numeric OCR has not produced a plausible date.
  if (!initial && !corrected) {
    progress('点状の印字を補正して読み取り中…');
    for (const rotation of [0]) {
      const dotted = await Promise.resolve()
        .then(() => preprocess(photo, 'dots', rotation))
        .catch(() => null);
      if (!dotted || !active()) continue;
      const dot = await read('numeric', '7', dotted);
      if (!dot || !active()) return null;
      const candidate = numericDateCandidate(dot.text);
      if (candidate && dot.confidence >= 85) return finish(candidate);
    }
  }
  // Only difficult cases load Japanese OCR, so surrounding labels can distinguish expiry from manufacture dates.
  progress('読み取りにくい文字と印字を確認中…');
  await worker.reinitialize('jpn+eng', 1);
  const label = await read('label', '11', contrast);
  if (!label || !active()) return null;
  const labeledDates = dateCandidates(label.text).filter((c) => c.score >= 100);
  if (labeledDates.length === 1 && label.confidence >= 75) return finish(labeledDates[0]);
  const adaptive = await Promise.resolve()
    .then(() => preprocess(photo, 'adaptive'))
    .catch(() => photo);
  await read('label', '6', adaptive);
  if (!active()) return null;
  return finish(chooseDeadline(results));
}
// Stretch the actual brightness range, then optionally use a local threshold.
// A local threshold handles pale ink, shadows and uneven packaging backgrounds.
function stretchGrayscale(gray) {
  const histogram = new Uint32Array(256);
  for (const value of gray) histogram[value]++;
  function percentile(fraction) {
    const target = Math.max(1, Math.ceil(gray.length * fraction));
    let count = 0;
    for (let value = 0; value < 256; value++) {
      count += histogram[value];
      if (count >= target) return value;
    }
    return 255;
  }
  const low = percentile(0.01),
    high = percentile(0.99),
    median = percentile(0.5);
  const range = high - low;
  const invert = median < 110;
  return Uint8Array.from(gray, (value) => {
    const stretched = range >= 8 ? Math.round(((value - low) * 255) / range) : value;
    const clamped = Math.max(0, Math.min(255, stretched));
    return invert ? 255 - clamped : clamped;
  });
}
function adaptiveThreshold(gray, width, height) {
  const stride = width + 1;
  const sum = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let running = 0;
    for (let x = 0; x < width; x++) {
      running += gray[y * width + x];
      sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1] + running;
    }
  }
  const radius = Math.max(8, Math.round(height / 22));
  const result = new Uint8Array(gray.length);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius),
      bottom = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius),
        right = Math.min(width, x + radius + 1);
      const area = (bottom - top) * (right - left);
      const mean =
        (sum[bottom * stride + right] -
          sum[top * stride + right] -
          sum[bottom * stride + left] +
          sum[top * stride + left]) /
        area;
      result[y * width + x] = gray[y * width + x] < mean - 10 ? 0 : 255;
    }
  }
  return result;
}
// Join nearby dark dots along horizontal and vertical strokes without changing the original photo.
function bridgeDotStrokes(gray, width, height, gap = 3) {
  const result = gray.slice();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (gray[index] !== 0) continue;
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [1, 1],
        [-1, 1],
      ]) {
        for (let distance = 2; distance <= gap + 1; distance++) {
          const nx = x + dx * distance,
            ny = y + dy * distance;
          if (nx < 0 || nx >= width || ny >= height) break;
          if (gray[ny * width + nx] !== 0) continue;
          for (let step = 1; step < distance; step++)
            result[(y + dy * step) * width + x + dx * step] = 0;
          break;
        }
      }
    }
  }
  return result;
}
async function enhancePhoto(data, mode = 'contrast', rotation = 0) {
  const img = new Image();
  img.src = data;
  await img.decode();
  const canvas = document.createElement('canvas');
  const scale = Math.min(2.4, 3000 / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const sideways = rotation === 90 || rotation === 270;
  canvas.width = sideways ? height : width;
  canvas.height = sideways ? width : height;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  if (rotation) {
    c.translate(canvas.width / 2, canvas.height / 2);
    c.rotate((rotation * Math.PI) / 180);
    c.drawImage(img, -width / 2, -height / 2, width, height);
  } else {
    c.drawImage(img, 0, 0, width, height);
  }
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
  const p = pixels.data,
    gray = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < gray.length; i++) {
    const offset = i * 4;
    gray[i] = Math.round(p[offset] * 0.299 + p[offset + 1] * 0.587 + p[offset + 2] * 0.114);
  }
  let output = stretchGrayscale(gray);
  if (mode === 'adaptive' || mode === 'dots')
    output = adaptiveThreshold(output, canvas.width, canvas.height);
  if (mode === 'dots')
    output = bridgeDotStrokes(
      output,
      canvas.width,
      canvas.height,
      Math.min(5, Math.max(2, Math.round(Math.min(canvas.width, canvas.height) / 240))),
    );
  for (let i = 0; i < output.length; i++) {
    p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = output[i];
  }
  c.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/png');
}
// Barcode product database aliases: map formal product names to broad food names.
const FOOD_TYPES = [
  ['納豆', '納豆|なっとう|ナットウ|natto'],
  ['豆腐', '豆腐|とうふ|トウフ|tofu'],
  ['牛乳', '牛乳|生乳|ミルク|milk'],
  ['ヨーグルト', 'ヨーグルト|yogurt'],
  ['チーズ', 'チーズ|cheese'],
  ['バター', 'バター|butter'],
  ['卵', '鶏卵|たまご|卵|egg'],
  ['ハム', 'ハム|ham'],
  ['ソーセージ', 'ソーセージ|ウインナー|ウィンナー|sausage'],
  ['ベーコン', 'ベーコン|bacon'],
  ['豚肉', '豚肉|豚こま|ポーク'],
  ['牛肉', '牛肉|牛こま|ビーフ'],
  ['鶏肉', '鶏肉| chicken|とり肉'],
  ['魚', '鮮魚|刺身|さしみ|切身|魚'],
  ['ツナ缶', 'ツナ缶|ツナ|まぐろ油漬け'],
  ['缶詰', '缶詰'],
  ['食パン', '食パン'],
  ['パン', 'パン|bread'],
  ['米', '精米|米飯|ごはん'],
  ['麺類', 'うどん|そば|ラーメン|パスタ|そうめん|焼きそば|麺'],
  ['冷凍食品', '冷凍食品'],
  ['餃子', '餃子|ぎょうざ|ギョーザ'],
  ['惣菜', '惣菜|そうざい|おかず'],
  ['弁当', '弁当|べんとう'],
  ['サラダ', 'サラダ'],
  ['レタス', 'レタス'],
  ['キャベツ', 'キャベツ'],
  ['白菜', '白菜'],
  ['ほうれん草', 'ほうれん草|ほうれんそう'],
  ['ブロッコリー', 'ブロッコリー'],
  ['にんじん', 'にんじん|ニンジン|人参'],
  ['大根', '大根|だいこん'],
  ['玉ねぎ', '玉ねぎ|たまねぎ|玉葱'],
  ['じゃがいも', 'じゃがいも|ジャガイモ|馬鈴薯'],
  ['きゅうり', 'きゅうり|キュウリ'],
  ['トマト', 'トマト'],
  ['なす', 'なす|ナス|茄子'],
  ['ピーマン', 'ピーマン'],
  ['きのこ', 'きのこ|しめじ|えのき|しいたけ|舞茸'],
  ['もやし', 'もやし'],
  ['りんご', 'りんご|リンゴ|林檎'],
  ['バナナ', 'バナナ'],
  ['みかん', 'みかん|ミカン'],
  ['いちご', 'いちご|イチゴ|苺'],
  ['果物', '果物|フルーツ'],
  ['野菜', '野菜'],
  ['漬物', '漬物|キムチ|たくあん'],
  ['味噌', '味噌|みそ|ミソ'],
  ['醤油', '醤油|しょうゆ'],
  ['ドレッシング', 'ドレッシング'],
  ['調味料', '調味料|たれ|ソース'],
  ['豆乳', '豆乳'],
  ['ジュース', 'ジュース|果汁'],
  ['お茶', '緑茶|麦茶|紅茶|お茶'],
  ['コーヒー', 'コーヒー'],
  ['飲料', '飲料'],
  ['ゼリー', 'ゼリー'],
  ['プリン', 'プリン'],
  ['アイス', 'アイス'],
  ['お菓子', '菓子|スナック|チョコレート|クッキー'],
  [
    'かつお節',
    'かつおs*節|鰹s*節|カツオs*節|かつおぶし|カツオブシ|花かつお|花鰹|かつお削り(?:ぶし|節)?|鰹削り(?:ぶし|節)?|katsuobushi|bonito flakes',
  ],
  ['だし', 'だしの素|だしパック|和風だし|出汁|顆粒だし|粉末だし|dashi'],
  ['煮干し', '煮干し|にぼし|いりこ|dried sardines'],
  ['昆布', '昆布|こんぶ|昆布だし|kombu'],
  ['わかめ', 'わかめ|ワカメ|若布|wakame'],
  ['海苔', '海苔|焼きのり|焼のり|味付けのり|nori'],
  ['乾物', '乾物|干しえび|切り干し大根|乾燥食品'],
  ['その他の食品', ''],
  ['アスパラガス', 'アスパラガス|fresh green asparagus'],
  ['オクラ', 'オクラ|fresh okra'],
  ['かぼちゃ', 'かぼちゃ|カボチャ|南瓜|kabocha squash or pumpkin'],
  ['さつまいも', 'さつまいも|サツマイモ|薩摩芋|Japanese sweet potatoes'],
  ['里芋', '里芋|さといも|taro root'],
  ['長芋', '長芋|ながいも|山芋|Japanese nagaimo yam'],
  ['ごぼう', 'ごぼう|ゴボウ|牛蒡|burdock root'],
  ['れんこん', 'れんこん|レンコン|蓮根|lotus root'],
  ['小松菜', '小松菜|komatsuna leafy greens'],
  ['チンゲン菜', 'チンゲン菜|青梗菜|bok choy'],
  ['水菜', '水菜|mizuna greens'],
  ['春菊', '春菊|chrysanthemum greens'],
  ['ニラ', 'ニラ|韮|garlic chives'],
  ['長ねぎ', '長ねぎ|長ネギ|長葱|白ねぎ|Japanese long green onions'],
  ['青ねぎ', '青ねぎ|青ネギ|小ねぎ|万能ねぎ|green scallions'],
  ['にんにく', 'にんにく|ニンニク|大蒜|garlic bulbs'],
  ['しょうが', 'しょうが|ショウガ|生姜|ginger root'],
  ['セロリ', 'セロリ|celery stalks'],
  ['大葉', '大葉|青じそ|青シソ|green shiso leaves'],
  ['パプリカ', 'パプリカ|red yellow bell peppers'],
  ['枝豆', '枝豆|えだまめ|green edamame soybeans'],
  ['そら豆', 'そら豆|空豆|ソラマメ|broad beans'],
  ['グリーンピース', 'グリーンピース|green peas'],
  ['いんげん', 'いんげん|インゲン|green beans'],
  ['とうもろこし', 'とうもろこし|トウモロコシ|スイートコーン|corn on the cob'],
  ['カリフラワー', 'カリフラワー|cauliflower'],
  ['ズッキーニ', 'ズッキーニ|zucchini'],
  ['大豆', '大豆|水煮大豆|dried soybeans'],
  ['ひよこ豆', 'ひよこ豆|ガルバンゾ|chickpeas'],
  ['レンズ豆', 'レンズ豆|lentils'],
  ['ビーンズ', 'ミックスビーンズ|金時豆|うずら豆|mixed beans'],
  ['春雨', '春雨|はるさめ|clear glass noodles'],
  ['ぶどう', 'ぶどう|ブドウ|葡萄|シャインマスカット|fresh grapes'],
  ['なし', '梨|和梨|洋梨|ラフランス|Japanese pear'],
  ['桃', '白桃|黄桃|桃|ピーチ|fresh peaches'],
  ['柿', '柿|かき|persimmon fruit'],
  ['キウイ', 'キウイ|キウイフルーツ|kiwi fruit'],
  ['パイナップル', 'パイナップル|pineapple fruit'],
  ['マンゴー', 'マンゴー|mango fruit'],
  ['メロン', 'メロン|melon fruit'],
  ['すいか', 'すいか|スイカ|西瓜|watermelon'],
  ['オレンジ', 'オレンジ|ネーブル|orange fruit'],
  ['グレープフルーツ', 'グレープフルーツ|grapefruit'],
  ['レモン', 'レモン|lemons'],
  ['ブルーベリー', 'ブルーベリー|blueberries'],
  ['さくらんぼ', 'さくらんぼ|サクランボ|cherries'],
  ['アボカド', 'アボカド|avocado fruit'],
  ['プルーン', 'プルーン|dried plums or prunes'],
  ['ドライフルーツ', 'ドライフルーツ|レーズン|干しぶどう|dried fruit'],
  ['ひき肉', 'ひき肉|挽肉|ミンチ|合挽|ground minced meat on a tray'],
  ['鶏むね肉', '鶏むね|鶏胸肉|むね肉|raw chicken breast'],
  ['鶏もも肉', '鶏もも|鶏腿肉|もも肉|raw chicken thighs'],
  ['ささみ', 'ささみ|ササミ|raw chicken tenderloins'],
  ['手羽先', '手羽先|手羽元|raw chicken wings'],
  ['牛ステーキ', '牛ステーキ|ステーキ肉|beef steak'],
  ['豚バラ肉', '豚バラ|豚ばら|pork belly slices'],
  ['豚ロース', '豚ロース|トンカツ用|pork loin meat'],
  ['鶏レバー', '鶏レバー|鶏肝|chicken liver'],
  ['焼豚', '焼豚|焼き豚|チャーシュー|char siu roast pork'],
  ['サラダチキン', 'サラダチキン|packaged cooked salad chicken'],
  ['ローストビーフ', 'ローストビーフ|packaged roast beef'],
  ['肉団子', '肉団子|ミートボール|meatballs'],
  ['うずら卵', 'うずら卵|うずらの卵|quail eggs'],
  ['温泉卵', '温泉卵|温泉たまご|soft boiled Japanese onsen egg'],
  ['卵焼き', '卵焼き|玉子焼き|だし巻き卵|Japanese rolled omelet tamagoyaki'],
  ['鮭', '鮭|サケ|サーモン|塩鮭|salmon fillet'],
  ['さば', '鯖|さば|サバ|mackerel fish'],
  ['いわし', '鰯|いわし|イワシ|sardines'],
  ['あじ', '鯵|アジ|真あじ|horse mackerel fish'],
  ['さんま', 'さんま|サンマ|秋刀魚|Pacific saury fish'],
  ['まぐろ', 'まぐろ|マグロ|鮪|tuna fish sashimi'],
  ['かつお', '刺身用かつお|鰹たたき|カツオたたき|bonito fish steak'],
  ['ぶり', 'ぶり|ブリ|鰤|yellowtail fish'],
  ['たら', '真鱈|たら切身|タラ|鱈|cod fish fillets'],
  ['ししゃも', 'ししゃも|シシャモ|smelt fish'],
  ['うなぎ', 'うなぎ|ウナギ|鰻|grilled eel'],
  ['えび', 'えび|エビ|海老|shrimp prawns'],
  ['かに', 'かに|カニ|蟹|crab meat'],
  ['いか', 'いか|イカ|烏賊|squid'],
  ['たこ', 'たこ|タコ|蛸|octopus tentacles'],
  ['ほたて', 'ほたて|ホタテ|帆立|scallops'],
  ['あさり', 'あさり|アサリ|浅利|clams'],
  ['しじみ', 'しじみ|シジミ|small shijimi clams'],
  ['牡蠣', '牡蠣|カキ|かき|oysters'],
  ['明太子', '明太子|めんたいこ|spicy cod roe mentaiko'],
  ['たらこ', 'たらこ|タラコ|cod roe'],
  ['しらす', 'しらす|シラス|ちりめんじゃこ|whitebait fish'],
  ['いくら', 'いくら|イクラ|salmon roe'],
  ['干物', '干物|ひもの|一夜干し|Japanese dried fish'],
  ['ちくわ', 'ちくわ|チクワ|竹輪|Japanese fish cake chikuwa'],
  ['かまぼこ', 'かまぼこ|カマボコ|蒲鉾|Japanese fish cake kamaboko'],
  ['はんぺん', 'はんぺん|ハンペン|white fluffy fish cake hanpen'],
  ['さつま揚げ', 'さつま揚げ|薩摩揚げ|fried fish cake satsuma age'],
  ['カニカマ', 'カニカマ|かにかま|カニ風味かまぼこ|imitation crab sticks'],
  ['魚肉ソーセージ', '魚肉ソーセージ|Japanese fish sausage'],
  ['さば缶', 'さば缶|サバ缶|鯖缶|さば水煮|さば味噌煮|canned mackerel'],
  ['クリーム', '生クリーム|ホイップクリーム|純生クリーム|fresh whipping cream carton'],
  ['マーガリン', 'マーガリン|margarine'],
  ['練乳', '練乳|コンデンスミルク|condensed milk tube'],
  ['粉ミルク', '粉ミルク|脱脂粉乳|milk powder'],
  ['飲むヨーグルト', '飲むヨーグルト|のむヨーグルト|drinkable yogurt'],
  ['乳酸菌飲料', '乳酸菌飲料|ヤクルト|probiotic milk drink bottles'],
  ['油揚げ', '油揚げ|あぶらあげ|薄揚げ|Japanese fried tofu aburaage'],
  ['厚揚げ', '厚揚げ|あつあげ|thick fried tofu atsuage'],
  ['がんもどき', 'がんもどき|がんも|fried tofu fritters ganmodoki'],
  ['高野豆腐', '高野豆腐|凍り豆腐|freeze dried koya tofu'],
  ['おから', 'おから|卯の花|soy pulp okara'],
  ['豆乳ヨーグルト', '豆乳ヨーグルト|soy yogurt'],
  ['こんにゃく', 'こんにゃく|コンニャク|蒟蒻|Japanese konjac jelly food block'],
  ['しらたき', 'しらたき|白滝|konjac shirataki noodles'],
  ['湯葉', '湯葉|ゆば|soybean curd skin yuba'],
  ['玄米', '玄米|brown rice grains'],
  ['もち米', 'もち米|餅米|glutinous rice grains'],
  ['雑穀米', '雑穀米|十六穀|五穀米|mixed multigrain rice'],
  ['もち', '切り餅|切りもち|丸餅|おもち|Japanese rice cakes mochi'],
  ['シリアル', 'シリアル|コーンフレーク|グラノーラ|breakfast cereal'],
  ['オートミール', 'オートミール|オーツ麦|oat flakes'],
  ['うどん', 'うどん|饂飩|Japanese thick udon noodles'],
  ['そば', 'そば|蕎麦|Japanese buckwheat soba noodles'],
  ['そうめん', 'そうめん|素麺|ひやむぎ|thin Japanese somen noodles'],
  ['ラーメン', 'ラーメン|中華麺|中華めん|packaged ramen noodles'],
  ['焼きそば', '焼きそば|焼そば|焼きソバ|packaged yakisoba noodles'],
  ['パスタ', 'パスタ|スパゲッティ|スパゲティ|マカロニ|dry Italian pasta spaghetti'],
  ['カップ麺', 'カップ麺|カップヌードル|即席カップめん|instant cup noodles'],
  ['インスタント麺', '即席めん|即席麺|インスタントラーメン|instant noodle packets'],
  ['小麦粉', '小麦粉|薄力粉|強力粉|中力粉|flour bag'],
  ['片栗粉', '片栗粉|かたくり粉|potato starch bag'],
  ['パン粉', 'パン粉|panko breadcrumbs'],
  ['米粉', '米粉|rice flour bag'],
  ['ホットケーキミックス', 'ホットケーキミックス|パンケーキミックス|pancake mix bag'],
  ['餃子の皮', '餃子の皮|ギョーザの皮|round dumpling wrappers'],
  ['春巻きの皮', '春巻きの皮|春巻の皮|spring roll wrappers'],
  ['ロールパン', 'ロールパン|バターロール|bread rolls'],
  ['クロワッサン', 'クロワッサン|croissant pastries'],
  ['ベーグル', 'ベーグル|bagel bread'],
  ['菓子パン', '菓子パン|あんぱん|クリームパン|メロンパン|sweet Japanese bread buns'],
  ['サンドイッチ', 'サンドイッチ|サンドウィッチ|sandwiches'],
  ['おにぎり', 'おにぎり|おむすび|Japanese rice ball onigiri'],
  ['塩', '食塩|岩塩|粗塩|天然塩|table salt'],
  ['砂糖', '砂糖|上白糖|グラニュー糖|きび砂糖|sugar bag'],
  ['酢', '米酢|穀物酢|黒酢|調味酢|rice vinegar bottle'],
  ['みりん', 'みりん|味醂|Japanese mirin cooking seasoning'],
  ['料理酒', '料理酒|清酒|Japanese cooking sake bottle'],
  ['食用油', '食用油|サラダ油|なたね油|キャノーラ油|cooking oil bottle'],
  ['オリーブオイル', 'オリーブオイル|オリーブ油|olive oil bottle'],
  ['ごま油', 'ごま油|胡麻油|sesame oil bottle'],
  ['マヨネーズ', 'マヨネーズ|mayonnaise squeeze bottle'],
  ['ケチャップ', 'ケチャップ|tomato ketchup bottle'],
  ['ソース', 'ウスターソース|とんかつソース|中濃ソース|お好みソース|Japanese brown sauce bottle'],
  ['ポン酢', 'ポン酢|ぽん酢|ponzu citrus soy sauce bottle'],
  ['めんつゆ', 'めんつゆ|麺つゆ|Japanese noodle soup base bottle'],
  ['白だし', '白だし|Japanese white dashi stock bottle'],
  ['焼肉のたれ', '焼肉のたれ|焼肉のタレ|Japanese barbecue sauce bottle'],
  ['わさび', 'わさび|山葵|ワサビ|wasabi tube'],
  ['からし', 'からし|辛子|マスタード|Japanese mustard tube'],
  ['こしょう', 'こしょう|胡椒|コショウ|ブラックペッパー|black pepper spice jar'],
  ['唐辛子', '唐辛子|とうがらし|七味|一味|chili pepper spice'],
  ['カレー粉', 'カレー粉|カレーパウダー|curry powder spice'],
  ['カレールー', 'カレールウ|カレールー|カレー固形|Japanese curry roux blocks'],
  ['シチュールー', 'シチュールウ|シチュールー|Japanese stew roux box'],
  ['コンソメ', 'コンソメ|ブイヨン|bouillon stock cubes'],
  ['鶏ガラスープ', '鶏ガラスープ|鶏がらスープ|chicken stock powder'],
  ['ごま', 'いりごま|すりごま|白ごま|黒ごま|胡麻|sesame seeds'],
  ['青のり', '青のり|青海苔|green seaweed powder aonori'],
  ['ひじき', 'ひじき|ヒジキ|鹿尾菜|dried hijiki seaweed'],
  ['切り干し大根', '切り干し大根|切干大根|dried shredded daikon radish'],
  ['干ししいたけ', '干ししいたけ|干し椎茸|乾燥しいたけ|dried shiitake mushrooms'],
  ['きくらげ', 'きくらげ|キクラゲ|木耳|dried wood ear mushrooms'],
  ['麩', '焼麩|焼き麩|お麩|Japanese dried wheat gluten fu'],
  ['ふりかけ', 'ふりかけ|Japanese rice seasoning furikake'],
  ['お茶漬けの素', 'お茶漬け|茶づけ|お茶づけ|ochazuke rice seasoning sachets'],
  ['ジャム', 'ジャム|マーマレード|fruit jam jar'],
  ['はちみつ', 'はちみつ|蜂蜜|ハチミツ|honey bottle or jar'],
  ['ピーナッツバター', 'ピーナッツバター|peanut butter jar'],
  ['ナッツ', 'ナッツ|アーモンド|カシューナッツ|くるみ|ピスタチオ|mixed nuts'],
  ['トマト缶', 'トマト缶|ホールトマト|カットトマト|canned tomatoes'],
  ['コーン缶', 'コーン缶|スイートコーン缶|canned sweet corn'],
  ['から揚げ', 'から揚げ|唐揚げ|からあげ|カラアゲ|Japanese fried chicken karaage'],
  ['とんかつ', 'とんかつ|トンカツ|豚カツ|breaded pork cutlet tonkatsu'],
  ['コロッケ', 'コロッケ|breaded Japanese croquettes'],
  ['メンチカツ', 'メンチカツ|ミンチカツ|breaded minced meat cutlets'],
  ['天ぷら', '天ぷら|天麩羅|てんぷら|Japanese tempura'],
  ['シュウマイ', 'シュウマイ|しゅうまい|焼売|Japanese steamed shumai dumplings'],
  ['春巻き', '春巻き|春巻|fried spring rolls'],
  ['ハンバーグ', 'ハンバーグ|Japanese hamburger steak patty'],
  ['ミートソース', 'ミートソース|ボロネーゼ|pasta meat sauce packaged'],
  ['レトルトカレー', 'レトルトカレー|カレーライス|ready to eat curry'],
  ['レトルトご飯', 'パックご飯|パックごはん|レトルトご飯|microwave packaged cooked rice'],
  ['冷凍チャーハン', '冷凍チャーハン|冷凍炒飯|frozen fried rice'],
  ['ピラフ', 'ピラフ|pilaf rice package'],
  ['冷凍野菜', '冷凍野菜|冷凍ブロッコリー|bag of frozen vegetables'],
  ['フライドポテト', 'フライドポテト|frozen french fries'],
  ['冷凍パスタ', '冷凍パスタ|冷凍スパゲッティ|packaged frozen pasta meal'],
  ['ピザ', 'ピザ|ピッツァ|frozen or chilled pizza package'],
  ['グラタン', 'グラタン|packaged gratin meal'],
  ['ドリア', 'ドリア|Japanese rice casserole doria'],
  ['肉まん', '肉まん|豚まん|中華まん|steamed meat buns'],
  ['おでん', 'おでん|Japanese oden stew ingredients'],
  ['鍋つゆ', '鍋つゆ|鍋の素|鍋スープ|Japanese hot pot soup base pouch'],
  ['スープ', 'スープ|ポタージュ|packaged or instant soup'],
  ['味噌汁', '味噌汁|みそ汁|instant miso soup sachets'],
  ['ポテトサラダ', 'ポテトサラダ|potato salad'],
  ['マカロニサラダ', 'マカロニサラダ|macaroni salad'],
  ['きんぴら', 'きんぴら|金平|Japanese kinpira burdock side dish'],
  ['煮物', '煮物|Japanese simmered vegetables side dish'],
  ['寿司', '寿司|すし|鮨|sushi assortment'],
  ['刺身', '刺身|さしみ|sashimi'],
  ['キムチ', 'キムチ|packaged kimchi'],
  ['梅干し', '梅干し|梅ぼし|pickled ume plums'],
  ['たくあん', 'たくあん|沢庵|yellow pickled daikon'],
  ['福神漬け', '福神漬け|福神漬|Japanese fukujinzuke pickles'],
  ['佃煮', '佃煮|つくだ煮|Japanese tsukudani preserved food'],
  ['チョコレート', 'チョコレート|チョコ|chocolate bars or pieces'],
  ['クッキー', 'クッキー|ビスケット|cookies and biscuits'],
  ['せんべい', 'せんべい|煎餅|Japanese rice crackers senbei'],
  ['ポテトチップス', 'ポテトチップス|ポテチ|potato chips bag'],
  ['スナック菓子', 'スナック菓子|savory snack foods'],
  ['キャンディ', 'キャンディ|キャンデー|飴|wrapped hard candy'],
  ['グミ', 'グミ|gummy candies'],
  ['ガム', 'ガム|chewing gum package'],
  ['ラムネ', 'ラムネ菓子|ラムネ|Japanese ramune candy'],
  ['ケーキ', 'ケーキ|cake dessert slices'],
  ['シュークリーム', 'シュークリーム|cream puff dessert'],
  ['ドーナツ', 'ドーナツ|donuts pastries'],
  ['どら焼き', 'どら焼き|ドラ焼き|どらやき|Japanese dorayaki red bean pancake'],
  ['大福', '大福|Japanese daifuku rice cake'],
  ['饅頭', '饅頭|まんじゅう|Japanese manju sweet buns'],
  ['羊羹', '羊羹|ようかん|Japanese yokan bean jelly'],
  ['団子', '団子|だんご|Japanese dango sweets on skewers'],
  ['杏仁豆腐', '杏仁豆腐|almond jelly dessert'],
  ['わらび餅', 'わらび餅|わらびもち|Japanese warabi mochi dessert'],
  ['ホットケーキ', 'ホットケーキ|パンケーキ|cooked pancakes'],
  ['カステラ', 'カステラ|Japanese castella sponge cake'],
  ['バウムクーヘン', 'バウムクーヘン|バームクーヘン|Baumkuchen ring cake'],
  ['カップデザート', 'デザートカップ|カップデザート|dessert cup'],
  ['水', '飲料水|天然水|ミネラルウォーター|bottled drinking water'],
  ['炭酸飲料', '炭酸飲料|サイダー|コーラ|carbonated soft drink bottle'],
  ['スポーツ飲料', 'スポーツ飲料|スポーツドリンク|sports drink bottle'],
  ['野菜ジュース', '野菜ジュース|野菜飲料|vegetable juice carton'],
  ['トマトジュース', 'トマトジュース|tomato juice bottle'],
  ['甘酒', '甘酒|Japanese amazake drink'],
  ['ビール', 'ビール|beer can or bottle'],
  ['チューハイ', 'チューハイ|酎ハイ|サワー|Japanese canned chu hi alcoholic drink'],
  ['ワイン', 'ワイン|wine bottle'],
  ['日本酒', '日本酒|清酒|Japanese sake bottle'],
  ['焼酎', '焼酎|Japanese shochu bottle'],
  ['ウイスキー', 'ウイスキー|ウィスキー|whiskey bottle'],
  ['ココア', 'ココア|cocoa drink carton or powder'],
  ['紅茶', '紅茶|black tea beverage or tea leaves'],
  ['緑茶', '緑茶|煎茶|Japanese green tea beverage or tea leaves'],
  ['麦茶', '麦茶|barley tea bottle or tea bags'],
];
function foodTextEvidence(results) {
  const scores = new Map();
  for (const raw of results) {
    const text = raw
      .normalize('NFKC')
      .replace(/(?<=[ぁ-んァ-ヶ一-龯])\s+(?=[ぁ-んァ-ヶ一-龯])/g, '');
    for (const [name, aliases] of FOOD_TYPES) {
      if (!aliases) continue;
      let score = 0;
      for (const line of text.split(/\r?\n/)) {
        if (/原材料|アレルギー|栄養成分|含む|製造者|販売者/.test(line)) continue;
        const match = line.match(new RegExp(aliases, 'i'));
        if (!match) continue;
        const matched = match[0],
          value = line.replace(/^(?:食品名|商品名|品名|名称|種類別)\s*[:：]\s*/, '').trim();
        if (matched.length <= 1 && value !== matched) continue;
        const full = value === matched,
          explicit = value !== line.trim(),
          specific = Math.min(15, matched.length * 1.6);
        score = Math.max(score, (explicit ? 100 : full ? 85 : 65) + specific + (full ? 10 : 0));
      }
      if (score) scores.set(name, (scores.get(name) || 0) + score);
    }
  }
  return scores;
}
function rankFoodTypes(results) {
  return [...foodTextEvidence(results)]
    .map(([value, score]) => ({ value, score: Math.min(135, score) }))
    .filter((c) => c.value !== 'その他の食品' && c.score >= 5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}
// --- JANコード検索と記憶 ---
const MEMORY_KEY = 'tabemono-product-memory-v1';
let currentCodes = [];
let barcodeLoader;
function validBarcode(code) {
  const s = String(code).trim();
  if (!/^\d{8}$|^\d{12,14}$/.test(s)) return false;
  let sum = 0;
  for (let i = s.length - 2, pos = 0; i >= 0; i--, pos++)
    sum += Number(s[i]) * (pos % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(s.at(-1));
}
function getBarcodeLibrary() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  if (!barcodeLoader)
    barcodeLoader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
      script.onload = () =>
        window.ZXing ? resolve(window.ZXing) : reject(Error('barcode library unavailable'));
      script.onerror = () => {
        barcodeLoader = null;
        script.remove();
        reject(Error('barcode library unavailable'));
      };
      document.head.append(script);
    });
  return barcodeLoader;
}
async function detectPhotoBarcode(data) {
  const codes = [];
  try {
    if (window.BarcodeDetector) {
      const bitmap = await createImageBitmap(await (await fetch(data)).blob());
      try {
        const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'itf'] });
        for (const hit of await detector.detect(bitmap))
          if (validBarcode(hit.rawValue)) codes.push(hit.rawValue);
      } finally {
        bitmap.close();
      }
    }
  } catch {}
  if (codes.length) return codes;
  // The local PC decodes the horizontal barcode image using native ZXing-C++.
  try {
    const response = await requestLocalOcr('barcode', data, 6000);
    if (response.ok) {
      const output = await response.json();
      const matches = [...new Set((output.codes || []).filter(validBarcode))];
      if (matches.length) return matches;
    }
  } catch {
    /* Use the browser ZXing fallback if the local PC decoder is unavailable. */
  }
  try {
    const Z = await getBarcodeLibrary(),
      hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
      Z.BarcodeFormat.EAN_13,
      Z.BarcodeFormat.EAN_8,
      Z.BarcodeFormat.UPC_A,
      Z.BarcodeFormat.ITF,
    ]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const reader = new Z.BrowserMultiFormatReader(hints);
    try {
      const img = new Image();
      img.src = data;
      await img.decode();
      const result = await reader.decodeFromImageElement(img);
      const code = result.getText();
      if (validBarcode(code)) codes.push(code);
    } finally {
      reader.reset();
    }
  } catch {}
  return codes;
}
function readMemory() {
  try {
    const rows = JSON.parse(localStorage.getItem(MEMORY_KEY) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
function barcodeKey(code) {
  return String(code).padStart(14, '0');
}
// Remember confirmed names for matching JAN codes; no image matching is used.
function learnedMatches(codes, rows = readMemory()) {
  const keys = new Set(codes.map(barcodeKey));
  return rows
    .filter((row) => row.codes?.some((code) => keys.has(barcodeKey(code))))
    .map((row) => ({ value: row.name, score: 300, source: '過去の登録・バーコード一致' }));
}
function rememberFood(name, codes) {
  if (!codes.length) return;
  const keys = new Set(codes.map(barcodeKey));
  const rows = readMemory().filter((row) => !row.codes?.some((code) => keys.has(barcodeKey(code))));
  rows.unshift({ name, codes: [...new Set(codes)], at: Date.now() });
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(rows.slice(0, 150)));
  } catch {}
}
const CATEGORY_TAGS = [
  ['納豆', /natto|fermented-soybeans/],
  ['豆腐', /tofu/],
  ['牛乳', /cow-milk|milks$/],
  ['ヨーグルト', /yogurt|yoghurt/],
  ['チーズ', /cheeses/],
  ['豆乳', /soy-milk|soy-drinks/],
  ['食パン', /sandwich-breads|sliced-breads/],
  ['パン', /breads/],
  ['卵', /eggs$/],
  ['ソーセージ', /sausages/],
  ['ハム', /hams$/],
  ['豚肉', /pork/],
  ['牛肉', /beef/],
  ['鶏肉', /chicken/],
  ['麺類', /noodles|pastas/],
  ['餃子', /dumplings|gyoza/],
  ['かつお節', /katsuobushi|bonito[- ]flakes|dried[- ]bonito/],
  ['だし', /dashi|soup-stock/],
  ['煮干し', /dried-sardines|dried-anchovies/],
  ['昆布', /kombu|kelp/],
  ['わかめ', /wakame/],
  ['海苔', /nori/],
  ['魚', /fish$/],
  ['ツナ缶', /canned-tuna/],
  ['味噌', /miso/],
  ['醤油', /soy-sauce/],
  ['お菓子', /confectionery|biscuits|chocolates/],
];
function productFoodCandidates(product) {
  const words = [
      product.generic_name_ja,
      product.product_name_ja,
      product.generic_name,
      product.product_name,
      product.categories,
      ...(product.categories_tags || []).map((tag) =>
        tag.replace(/^[a-z]{2}:/i, '').replaceAll('-', ' '),
      ),
    ].filter(Boolean),
    text = rankFoodTypes(words),
    tags = (product.categories_tags || []).join(' ').toLowerCase();
  const tagMatches = CATEGORY_TAGS.filter(([, re]) => re.test(tags)).map(([value]) => ({
    value,
    score: 155,
    source: '商品データベース',
  }));
  const candidates = [
    ...text.map((c) => ({ ...c, score: 200 + c.score / 10, source: '商品データベース' })),
    ...tagMatches,
  ];
  // A successful barcode lookup must still be useful for foods outside our dictionary.
  // Prefer the database's generic food name; fall back to its actual product name.
  const fallbackName = [
    product.generic_name_ja,
    product.product_name_ja,
    product.generic_name,
    product.product_name,
  ].find((name) => typeof name === 'string' && name.trim());
  if (fallbackName) {
    candidates.push({
      value: fallbackName.trim().slice(0, 100),
      score: 140,
      source: '商品データベースに登録された名称',
    });
  }
  return candidates;
}
function mergeFoodCandidates(...groups) {
  const best = new Map();
  for (const group of groups)
    for (const c of group) {
      const old = best.get(c.value);
      if (!old || c.score > old.score) best.set(c.value, c);
    }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, 5);
}
async function lookupBarcode(code) {
  const response = await fetch(`/api/product/${encodeURIComponent(code)}`, {
    signal: AbortSignal.timeout(13000),
  });
  if (!response.ok) throw Error('product lookup failed');
  const data = await response.json();
  return data.status === 1 && data.product ? data.product : null;
}
function showCandidates(names) {
  const box = $('ocrCandidates');
  box.replaceChildren();
  const group = el('div', 'candidate-group', '食品名候補：');
  if (!names.length)
    group.append(el('span', '', '食品の種類を判定できませんでした。食品名を入力してください。'));
  for (const c of names) {
    const b = el('button', '', c.value);
    b.type = 'button';
    if (c.source) b.title = c.source;
    b.onclick = () => {
      $('name').value = c.value;
      $('name').setCustomValidity('');
    };
    group.append(b);
  }
  box.append(group);
}
let ocrLoader;
function loadOCR() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!ocrLoader)
    ocrLoader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => {
        ocrLoader = null;
        script.remove();
        reject(new Error('OCRを読み込めません'));
      };
      document.head.append(script);
    });
  return ocrLoader;
}
// --- 検索操作とフォームイベント ---
let barcodeRequest = 0;
async function searchBarcode(raw) {
  const code = String(raw).normalize('NFKC').replace(/[\s-]/g, '');
  const request = ++barcodeRequest,
    box = $('productMatch');
  $('ocrCandidates').replaceChildren();
  if (!validBarcode(code)) {
    currentCodes = [];
    $('barcodeSearch').disabled = false;
    box.textContent = 'バーコード番号が正しくありません。もう一度確認してください。';
    return;
  }
  $('barcodeNumber').value = code;
  currentCodes = [code];
  const learned = learnedMatches([code]);
  if (learned.length) {
    showCandidates(mergeFoodCandidates(learned));
    box.textContent = '過去に登録したバーコードと一致しました。';
    return;
  }
  box.textContent = '商品データベースを検索中…';
  $('barcodeSearch').disabled = true;
  try {
    const product = await lookupBarcode(code);
    if (request !== barcodeRequest) return;
    if (!product) {
      box.textContent =
        '商品データベースに登録されていません。食品名を入力して保存すると、次回このバーコードから候補を出せます。';
      return;
    }
    const title =
      product.product_name_ja ||
      product.product_name ||
      product.generic_name_ja ||
      product.generic_name ||
      '登録商品';
    box.textContent = `一致した商品：${title}　出典：Open Food Facts`;
    const link = el('a', '', '商品情報');
    link.href = `https://world.openfoodfacts.org/product/${code}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    box.append(' ', link);
    const candidates = mergeFoodCandidates(productFoodCandidates(product));
    showCandidates(candidates);
  } catch {
    if (request === barcodeRequest)
      box.textContent =
        '商品データベースに接続できませんでした。サーバーや通信を確認するか、食品名を手入力してください。';
  } finally {
    if (request === barcodeRequest) $('barcodeSearch').disabled = false;
  }
}
function chooseBarcodes(codes) {
  const unique = [...new Map(codes.map((c) => [barcodeKey(c), c])).values()];
  if (unique.length === 1) {
    searchBarcode(unique[0]);
    return;
  }
  const box = $('productMatch');
  box.replaceChildren(
    el('span', '', '複数のバーコードを検出しました。登録する商品の番号を選択してください。'),
  );
  for (const code of unique) {
    const b = el('button', 'secondary', code);
    b.type = 'button';
    b.onclick = () => searchBarcode(code);
    box.append(b);
  }
}
$('barcodeNumber').addEventListener('input', () => {
  barcodeRequest++;
  currentCodes = [];
  $('barcodeSearch').disabled = false;
  $('productMatch').textContent = '';
  $('ocrCandidates').replaceChildren();
});
$('barcodeSearch').onclick = () => searchBarcode($('barcodeNumber').value);
$('barcodeNumber').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    searchBarcode(e.target.value);
  }
});
$('barcodePhotos').onclick = async () => {
  if (!photos.length) {
    toast('バーコードが写った写真を追加してください');
    return;
  }
  const request = ++barcodeRequest,
    box = $('productMatch');
  $('barcodePhotos').disabled = true;
  box.textContent = '追加した写真からバーコードを探しています…';
  const codes = [];
  try {
    for (const image of [...photos]) {
      if (request !== barcodeRequest) return;
      codes.push(...(await detectPhotoBarcode(image)));
    }
    if (request !== barcodeRequest) return;
    if (codes.length) chooseBarcodes(codes);
    else
      box.textContent =
        'バーコードを読み取れませんでした。専用カメラで撮影するか、番号を入力してください。';
  } finally {
    $('barcodePhotos').disabled = false;
  }
};
$('foodForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('name').value.trim();
  if (!name) {
    $('name').setCustomValidity('食品名を入力してください');
    $('name').reportValidity();
    return;
  }
  const original = foods.find((f) => f.id === editing),
    savedImages = [...photos],
    savedCodes = [...currentCodes];
  const f = {
    id: editing || crypto.randomUUID?.() || String(Date.now()),
    name,
    date: $('date').value,
    datePrecision: 'day',
    type: $('type').value,
    location: $('location').value,
    quantity: clampQuantity($('quantity').value),
    memo: $('memo').value.trim(),
    photoKey: crypto.randomUUID?.() || String(Date.now()) + Math.random(),
    thumbnail: await makeThumbnail(savedImages[0]),
    barcodes: savedCodes,
    created: original?.created || Date.now(),
  };
  try {
    await photoStore('readwrite', f.photoKey, savedImages);
  } catch {
    toast('写真を保存できませんでした。端末の空き容量を確認してください。');
    return;
  }
  const next = editing ? foods.map((x) => (x.id === editing ? f : x)) : [...foods, f];
  if (persist(next)) {
    rememberFood(name, savedCodes);
    if (original?.photoKey) photoStore('readwrite', original.photoKey).catch(() => {});
    $('editor').close();
    filter = status(f) === 'expired' ? 'expired' : 'all';
    render();
    toast('保存しました');
    checkNotifications();
  }
};
$('quantityMinus').onclick = () => setQuantity(Number($('quantity').value) - 1);
$('quantityPlus').onclick = () => setQuantity(Number($('quantity').value) + 1);
$('name').oninput = () => $('name').setCustomValidity('');
$('close').onclick = () => $('editor').close();
$('editor').addEventListener('close', () => {
  scanToken++;
  barcodeRequest++;
  $('barcodeSearch').disabled = false;
});
$('add').onclick = () => openEditor();
$('sort').onchange = render;
document.querySelectorAll('[data-filter]').forEach(
  (b) =>
    (b.onclick = () => {
      filter = b.dataset.filter;
      render();
      $('filters').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }),
);
// --- 期限通知 ---
function checkNotifications() {
  const upcoming = foods.filter((f) => status(f) === 'soon');
  if (!upcoming.length) return;
  if ('Notification' in window && Notification.permission === 'granted') {
    const key = 'tabemono-notified-' + localDate(new Date());
    const ids = upcoming
      .map((f) => f.id)
      .sort()
      .join(',');
    if (localStorage.getItem(key) !== ids) {
      try {
        new Notification('賞味・消費期限が近い食品があります', {
          body: upcoming
            .map((f) => `${f.name}（${days(f.date) === 0 ? '本日' : `あと${days(f.date)}日`}）`)
            .join('、'),
        });
        localStorage.setItem(key, ids);
      } catch {
        toast(`期限まで3日以内の食品が${upcoming.length}件あります`);
      }
    }
  }
}
$('notify').onclick = async () => {
  const upcoming = foods.filter((f) => status(f) === 'soon');
  if ('Notification' in window && Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {}
  }
  checkNotifications();
  toast(
    upcoming.length
      ? `期限まで3日以内の食品が${upcoming.length}件あります`
      : '期限間近の食品はありません',
  );
  filter = 'soon';
  render();
};
render();
checkNotifications();
setInterval(() => {
  render();
  checkNotifications();
}, 60000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    render();
    checkNotifications();
  }
});
