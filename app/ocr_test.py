"""PaddleOCR integration checks; run with the installed OCR Python environment."""
import io
import runpy
import sys
from pathlib import Path
import cv2
import numpy as np

sys.stdin = io.StringIO('')
worker = runpy.run_path(str(Path(__file__).with_name('ocr_worker.py')))
keys = worker['date_keys']
assert keys('2027.6.14 /E') == {'2027-06-14'}
assert keys('2027.02.30') == set()
box = np.array([[15, 15], [80, 15], [80, 45], [15, 45]])
crop = worker['crop_text_region'](np.full((100, 100, 3), 255, np.uint8), box, .13)
assert crop.shape[0] > 30 and crop.shape[1] > 65

# Date occupying only a small fraction of the wide camera frame.
image = np.full((480, 1440, 3), 225, np.uint8)
cv2.putText(image, '2027.06.14', (540, 240), cv2.FONT_HERSHEY_SIMPLEX, .65, (30, 30, 30), 2, cv2.LINE_AA)
lines = worker['recognize'](image)
recognized = set().union(*(keys(line['text']) for line in lines if line['confidence'] >= .7))
assert recognized == {'2027-06-14'}, lines
print('PaddleOCR date location integration tests passed')
