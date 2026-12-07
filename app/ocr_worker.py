"""Local PaddleOCR (PP-OCRv6) inference worker; JSON lines via stdin/stdout."""
import base64
import json
import os
import sys
import time
import unicodedata
import re
from datetime import date

os.environ.setdefault('OMP_NUM_THREADS', '2')
import cv2
import numpy as np
from rapidocr import RapidOCR

# Keep the camera's up-to-2600-pixel capture intact instead of silently reducing it to 2000 pixels.
cv2.setNumThreads(2)
engine = RapidOCR(params={
    'Global.max_side_len': 2600,
    'EngineConfig.onnxruntime.intra_op_num_threads': 4,
    'EngineConfig.onnxruntime.inter_op_num_threads': 1,
})
# Initialize the recognizer in the background worker before the first camera request.
try:
    warmup = np.full((64, 320, 3), 255, dtype=np.uint8)
    cv2.putText(warmup, '2027.06.14', (8, 45), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 0, 0), 2)
    engine(warmup, use_det=False, use_cls=False, use_rec=True)
    # Also load the slower detector in advance, so difficult prints do not pay its startup cost.
    engine(warmup, use_det=True, use_cls=False, use_rec=True)
except Exception:
    pass
try:
    import zxingcpp
except ImportError:
    pass
DAY_PATTERN = re.compile(r'(?<!\d)(20\d{2}|\d{2})\s*[.\-/年]\s*(\d{1,2})\s*[.\-/月]\s*(\d{1,2})(?!\d)|(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)')
MONTH_PATTERN = re.compile(r'(?<![\d.\-/])(20\d{2}|\d{2})\s*[.\-/年]\s*(\d{1,2})(?!\d)(?!\s*[.\-/]\s*\d)|(?<!\d)(20\d{2})(\d{2})(?!\d)')

def result_lines(output):
    return [{'text': str(text), 'confidence': float(score)}
            for text, score in zip(output.txts or (), output.scores or ())]

def has_date(lines, confidence=0.88):
    return any(line['confidence'] >= confidence and valid_date_pattern(line['text']) for line in lines)

def valid_date_pattern(text):
    return bool(date_keys(text))

def date_keys(text):
    text = unicodedata.normalize('NFKC', text)
    text = re.sub(r'(?<=\d)\s*[。・·:‐‑–—−]\s*(?=\d)', '.', text)
    text = re.sub(r'(?<![\d.\-/])(20\d{2}|\d{2})[ \t]+(\d{1,2})[ \t]+(\d{1,2})(?!\d)', r'\1.\2.\3', text)
    text = re.sub(r'(?<!\d)(20\d{2})[ \t]+(\d{4})(?!\d)', r'\1\2', text)
    text = re.sub(r'(?<!\d)(20\d{2})[ \t]+(0?[1-9]|1[0-2])(?![\d.\-/])', r'\1.\2', text)
    matches = list(DAY_PATTERN.finditer(text))
    keys = set()
    if matches:
        for match in matches:
            year, month, day = match.groups()[:3] if match.group(1) else match.groups()[3:]
            try:
                value = date(int(year) + (2000 if len(year) == 2 else 0), int(month), int(day))
                keys.add(value.isoformat())
            except ValueError:
                continue
        return keys
    for match in MONTH_PATTERN.finditer(text):
        year, month = match.groups()[:2] if match.group(1) else match.groups()[2:]
        if 1 <= int(month) <= 12:
            value = int(year) + (2000 if len(year) == 2 else 0)
            keys.add(f'{value:04d}-{int(month):02d}')
    return keys

def crop_text_region(image, box, trim):
    x0, y0 = np.floor(np.min(box, axis=0)).astype(int)
    x1, y1 = np.ceil(np.max(box, axis=0)).astype(int)
    height = y1 - y0
    if height < 8 or x1 - x0 < 12:
        return None
    horizontal_pad = max(2, round(height * 0.04))
    vertical_trim = round(height * trim)
    crop = image[max(0, y0 + vertical_trim):min(image.shape[0], y1 - vertical_trim),
                 max(0, x0 - horizontal_pad):min(image.shape[1], x1 + horizontal_pad)]
    if not crop.size:
        return None
    # Keep original captured pixels and enlarge only the detected text region.
    scale = max(1.0, min(4.0, 128 / crop.shape[0]))
    return cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC) if scale > 1 else crop

def refine_distant_regions(image, output):
    lines = result_lines(output)
    boxes = getattr(output, 'boxes', None)
    if boxes is None or len(boxes) != len(lines):
        return lines
    # Numeric-looking text boxes are more likely to be dates than surrounding package descriptions.
    ranked = sorted(range(len(lines)), key=lambda i: (sum(c.isdigit() for c in lines[i]['text']), lines[i]['confidence']), reverse=True)
    for index in ranked[:3]:
        box = boxes[index]
        if np.ptp(box[:, 0]) >= image.shape[1] * .65 and np.ptp(box[:, 1]) >= image.shape[0] * .5:
            continue
        variants = []
        for trim in (.13, .22):
            crop = crop_text_region(image, box, trim)
            if crop is not None:
                variants += result_lines(engine(crop, use_det=False, use_cls=False, use_rec=True))
        if len(variants) == 2:
            first, second = (date_keys(line['text']) for line in variants)
            if len(first) == 1 and first == second and min(line['confidence'] for line in variants) >= .80:
                # Two independently cropped reads confirmed the same date; replace the less precise detection.
                refined = max(variants, key=lambda line: line['confidence']).copy()
                label = re.search(r'賞味期限|消費期限|製造日|加工日|包装日', lines[index]['text'])
                if label and label.group() not in refined['text']:
                    refined['text'] = label.group() + ' ' + refined['text']
                lines[index] = refined
    return lines

def centered_text_views(image):
    """Try a wide central strip and a tighter one without changing the camera preview."""
    height, width = image.shape[:2]
    for width_ratio, height_ratio in ((.80, .55), (.55, .36)):
        crop_w, crop_h = max(1, round(width * width_ratio)), max(1, round(height * height_ratio))
        left, top = (width - crop_w) // 2, (height - crop_h) // 2
        yield image[top:top + crop_h, left:left + crop_w]

def date_consensus(views, minimum=0.80):
    """Accept only one valid date independently visible in both cropped views."""
    if len(views) < 2:
        return None
    candidates = []
    for lines in views:
        matches = [(line, date_keys(line['text'])) for line in lines if line['confidence'] >= minimum]
        keys = set().union(*(values for _, values in matches))
        if len(keys) != 1:
            return None
        candidates.append((keys, max((line for line, values in matches if values == keys), key=lambda line: line['confidence'])))
    if any(keys != candidates[0][0] for keys, _ in candidates[1:]):
        return None
    return max((line for _, line in candidates), key=lambda line: line['confidence'])

def ink_text_regions(image):
    """Quickly find dark horizontal text-like regions (including dot-matrix stamps)."""
    height, width = image.shape[:2]
    scale = min(1.0, 1000 / width)
    preview = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else image
    gray = cv2.cvtColor(preview, cv2.COLOR_BGR2GRAY)
    rows, cols = gray.shape
    kernel_size = max(7, round(cols / 85))
    dark_strokes = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, np.ones((kernel_size, kernel_size), np.uint8))
    mask = ((dark_strokes > 20) & (gray < 145)).astype(np.uint8) * 255
    joined = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((max(3, rows // 60), max(11, cols // 45)), np.uint8))
    contours, _ = cv2.findContours(joined, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    ranked = []
    for contour in contours:
        x, y, w, h = cv2.boundingRect(contour)
        if w < max(28, cols * .035) or h < 7 or not 2.5 <= w / h <= 24 or h > rows * .45:
            continue
        density = np.count_nonzero(mask[y:y+h, x:x+w]) / (w * h)
        score = density * 2 + 1 - abs(x + w / 2 - cols / 2) / (cols / 2) - abs(y + h / 2 - rows / 2) / (rows / 2)
        ranked.append((score, tuple(round(value / scale) for value in (x, y, w, h))))
    return [box for _, box in sorted(ranked, reverse=True)[:4]]

def fast_ink_date(image):
    candidates = []
    for x, y, w, h in ink_text_regions(image):
        reads = []
        for pad in (.20, .40):
            px, py = max(2, round(h * pad)), max(2, round(h * .25))
            crop = image[max(0, y-py):min(image.shape[0], y+h+py), max(0, x-px):min(image.shape[1], x+w+px)]
            if not crop.size:
                continue
            scale = max(1.0, min(4.0, 100 / crop.shape[0]))
            if scale > 1:
                crop = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
            reads.append(result_lines(engine(crop, use_det=False, use_cls=False, use_rec=True)))
        match = date_consensus(reads, minimum=.90)
        if match and not re.search(r'製造日|加工日|包装日', match['text']):
            candidates.append(match)
    values = set().union(*(date_keys(line['text']) for line in candidates))
    # A complete date must agree in both crops. Ambiguous dates go to the full detector.
    if len(values) == 1 and len(next(iter(values))) == 10:
        return max(candidates, key=lambda line: line['confidence'])
    return None

def recognize(image, fast_only=False):
    # The camera guide frames a single horizontal line. The recognizer alone is considerably faster.
    first = result_lines(engine(image, use_det=False, use_cls=False, use_rec=True))
    if has_date(first, 0.90):
        return first
    # Avoid an expensive neural text-detection pass when the stamp can be located by its dark dots.
    ink_date = fast_ink_date(image)
    if ink_date:
        return [ink_date]
    # A distant date can be too small for the recognizer when the entire wide frame is resized.
    # Read two smaller central views directly before the slower full text detector.
    views = list(centered_text_views(image))
    central_reads = [result_lines(engine(view, use_det=False, use_cls=False, use_rec=True)) for view in views]
    verified = date_consensus(central_reads)
    if verified:
        return [verified]
    if fast_only:
        # A live camera frame may simply be out of focus. Let the next frame arrive quickly.
        # The browser periodically requests the complete recognition pipeline as well.
        return []
    # Detection isolates text from the rest of the package when the frame contains multiple lines.
    detection = engine(image, use_det=True, use_cls=False, use_rec=True, box_thresh=.30, unclip_ratio=1.8)
    detected = refine_distant_regions(image, detection)
    if has_date(detected):
        return detected + first
    # If the full-frame detector missed small print, run it on the smaller central strip.
    # This gives the detector more pixels per character without reducing the captured resolution.
    central_detection = engine(views[0], use_det=True, use_cls=False, use_rec=True, box_thresh=.30, unclip_ratio=1.8)
    central_detected = refine_distant_regions(views[0], central_detection)
    if has_date(central_detected):
        return central_detected + detected + first
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    contrast = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray)
    enhanced = cv2.cvtColor(contrast, cv2.COLOR_GRAY2BGR)
    corrected = result_lines(engine(enhanced, use_det=False, use_cls=False, use_rec=True))
    return central_detected + detected + first + corrected + [line for lines in central_reads for line in lines]

def process(job):
    raw = base64.b64decode(job['image'], validate=True)
    if len(raw) > 4 * 1024 * 1024:
        raise ValueError('image too large')
    image = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None or image.shape[0] * image.shape[1] > 12000000:
        raise ValueError('invalid image')
    started = time.perf_counter()
    if job.get('kind') == 'barcode':
        # A missing barcode dependency must never prevent date OCR from starting.
        import zxingcpp
        formats = zxingcpp.BarcodeFormat.EAN13 | zxingcpp.BarcodeFormat.EAN8 | zxingcpp.BarcodeFormat.UPCA | zxingcpp.BarcodeFormat.ITF
        codes = [hit.text for hit in zxingcpp.read_barcodes(image, formats=formats, try_rotate=False)]
        return {'id': job['id'], 'codes': list(dict.fromkeys(codes)), 'elapsedMs': round((time.perf_counter() - started) * 1000)}
    return {'id': job['id'], 'lines': recognize(image, fast_only=job.get('fast') is True), 'elapsedMs': round((time.perf_counter() - started) * 1000)}

for line in sys.stdin:
    job = None
    try:
        job = json.loads(line)
        result = process(job)
    except Exception:
        result = {'id': job.get('id') if isinstance(job, dict) else None, 'error': 'OCR failed'}
    print(json.dumps(result, ensure_ascii=True), flush=True)
