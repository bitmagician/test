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

engine = RapidOCR()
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
    text = unicodedata.normalize('NFKC', text)
    text = re.sub(r'(?<=\d)\s*[。・·:‐‑–—−]\s*(?=\d)', '.', text)
    text = re.sub(r'(?<![\d.\-/])(20\d{2}|\d{2})[ \t]+(\d{1,2})[ \t]+(\d{1,2})(?!\d)', r'\1.\2.\3', text)
    text = re.sub(r'(?<!\d)(20\d{2})[ \t]+(\d{4})(?!\d)', r'\1\2', text)
    text = re.sub(r'(?<!\d)(20\d{2})[ \t]+(0?[1-9]|1[0-2])(?![\d.\-/])', r'\1.\2', text)
    matches = list(DAY_PATTERN.finditer(text))
    if matches:
        for match in matches:
            year, month, day = match.groups()[:3] if match.group(1) else match.groups()[3:]
            try:
                date(int(year) + (2000 if len(year) == 2 else 0), int(month), int(day))
                return True
            except ValueError:
                continue
        return False
    for match in MONTH_PATTERN.finditer(text):
        year, month = match.groups()[:2] if match.group(1) else match.groups()[2:]
        if 1 <= int(month) <= 12:
            return True
    return False

def recognize(image):
    # The camera guide frames a single horizontal line. The recognizer alone is considerably faster.
    first = result_lines(engine(image, use_det=False, use_cls=False, use_rec=True))
    if has_date(first, 0.90):
        return first
    # Detection isolates text from the rest of the package when the frame contains multiple lines.
    detected = result_lines(engine(image, use_det=True, use_cls=False, use_rec=True))
    if has_date(detected):
        return detected + first
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    contrast = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray)
    enhanced = cv2.cvtColor(contrast, cv2.COLOR_GRAY2BGR)
    corrected = result_lines(engine(enhanced, use_det=False, use_cls=False, use_rec=True))
    return detected + first + corrected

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
    return {'id': job['id'], 'lines': recognize(image), 'elapsedMs': round((time.perf_counter() - started) * 1000)}

for line in sys.stdin:
    job = None
    try:
        job = json.loads(line)
        result = process(job)
    except Exception:
        result = {'id': job.get('id') if isinstance(job, dict) else None, 'error': 'OCR failed'}
    print(json.dumps(result, ensure_ascii=True), flush=True)
