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
fast_lines = worker['recognize'](image, fast_only=True)
assert set().union(*(keys(line['text']) for line in fast_lines)) == {'2027-06-14'}, fast_lines
assert worker['recognize'](np.full((160, 480, 3), 255, np.uint8), fast_only=True) == []
ink_match = worker['fast_ink_date'](image)
assert ink_match is not None and keys(ink_match['text']) == {'2027-06-14'}, ink_match
views = list(worker['centered_text_views'](np.full((480, 1440, 3), 225, np.uint8)))
assert views[0].shape[:2] == (264, 1152)
assert views[1].shape[:2] == (173, 792)
consensus = worker['date_consensus']
assert consensus([[{'text': '2027.6.14', 'confidence': .92}], [{'text': '2027.06.14', 'confidence': .94}]])['confidence'] == .94
assert consensus([[{'text': '2027.6.14', 'confidence': .92}], [{'text': '2027.06.4', 'confidence': .94}]]) is None
assert consensus([[{'text': '2027.6.14', 'confidence': .65}], [{'text': '2027.06.14', 'confidence': .94}]]) is None
print('PaddleOCR date location integration tests passed')
