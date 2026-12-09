const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm');
const js = fs.readFileSync(require('node:path').join(__dirname, 'app.js'), 'utf8');
const ctx = vm.createContext({});
const start = js.indexOf('const localDate ='),
  end = js.indexOf('function persist');
vm.runInContext(js.slice(start, end), ctx);
const start2 = js.indexOf('function normalizeDateText'),
  end2 = js.indexOf('let ocrLoader');
vm.runInContext(js.slice(start2, end2), ctx);
vm.runInContext(
  "function extractDate(text) { return rankCandidates([text], dateCandidates)[0]?.value || ''; }",
  ctx,
);
const run = (s) => vm.runInContext(s, ctx);
assert.equal(run("days('2026-12-09',new Date(2026,11,6))"), 3);
assert.equal(run("days('2026-12-05',new Date(2026,11,6))"), -1);
assert.equal(run("days('2026-12-06',new Date(2026,11,6))"), 0);
assert.equal(run("extractDate('製造日 2026.11.01\\n賞味期限 ２０２６年１２月９日')"), '2026-12-09');
assert.equal(run("extractDate('賞味期限 26/12/09')"), '2026-12-09');
assert.equal(run("extractDate('賞味期限 2026/02/30')"), '');
console.log('6 tests passed');
// The camera frame must retain its dimensions, with no rotation or mirroring.
const captureStart = js.indexOf('function captureVideoFrame('),
  captureEnd = js.indexOf("$('addCamera')", captureStart);
let drawn, canvas;
ctx.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    return (canvas = {
      getContext() {
        return {
          drawImage(...args) {
            drawn = args;
          },
        };
      },
      toDataURL() {
        return 'data:image/jpeg;base64,frame';
      },
    });
  },
};
vm.runInContext(js.slice(captureStart, captureEnd), ctx);
for (const [w, h, expectedW, expectedH] of [
  [3840, 2160, 2600, 1463],
  [2160, 3840, 1463, 2600],
  [800, 800, 800, 800],
]) {
  ctx.video = { videoWidth: w, videoHeight: h };
  assert.equal(run('captureVideoFrame(video)'), 'data:image/jpeg;base64,frame');
  assert.deepEqual([canvas.width, canvas.height], [expectedW, expectedH]);
  assert.deepEqual(drawn, [ctx.video, 0, 0, expectedW, expectedH]);
}
console.log('3 camera frame tests passed');
assert.equal(run("extractDate('賞 味 期 限\\n20261209')"), '2026-12-09');
assert.equal(run("extractDate('製造日 2026/12/01')"), '');
assert.equal(
  run(
    "rankCandidates(['製造日 2026/12/01','商品名：北海道牛乳','賞味期限 2026/12/09'],dateCandidates)[0].value",
  ),
  '2026-12-09',
);
assert.equal(
  run("rankCandidates(['消費期限 26.12.09','消費期限 26.12.09'],dateCandidates)[0].votes"),
  2,
);
console.log('4 OCR candidate tests passed');
assert.equal(run("rankFoodTypes(['商品名：北海道小粒納豆'])[0].value"), '納豆');
assert.equal(run("rankFoodTypes(['名称：豆腐','原材料：大豆、牛乳'])[0].value"), '豆腐');
assert.equal(run("rankFoodTypes(['賞味期限 26.12.09']).length"), 0);
console.log('3 food category tests passed');
assert.equal(run("validBarcode('4901234567894')"), true);
assert.equal(run("validBarcode('4901234567895')"), false);
assert.equal(run("productFoodCandidates({product_name_ja:'北海道小粒納豆'})[0].value"), '納豆');
assert.equal(run("productFoodCandidates({categories_tags:['en:tofu']})[0].value"), '豆腐');
assert.equal(
  run("learnedMatches(['4901234567894'],[{name:'納豆',codes:['04901234567894']}])[0].value"),
  '納豆',
);
assert.equal(
  run(
    "mergeFoodCandidates([{value:'牛乳',score:5}],[{value:'納豆',score:300},{value:'牛乳',score:10}])[0].value",
  ),
  '納豆',
);
console.log('6 barcode lookup and memory tests passed');
assert.equal(run("rankFoodTypes(['名称：かつお削りぶし'])[0].value"), 'かつお節');
assert.equal(run("rankFoodTypes(['花かつお'])[0].value"), 'かつお節');
assert.equal(run("rankFoodTypes(['鰹 節'])[0].value"), 'かつお節');
assert.equal(
  run("productFoodCandidates({categories_tags:['en:bonito-flakes']})[0].value"),
  'かつお節',
);
console.log('4 dried food recognition tests passed');
assert.ok(run('FOOD_TYPES.length') >= 250);
assert.equal(run('new Set(FOOD_TYPES.map(x=>x[0])).size'), run('FOOD_TYPES.length'));
assert.equal(run("rankFoodTypes(['名称：魚肉ソーセージ'])[0].value"), '魚肉ソーセージ');
assert.equal(run("rankFoodTypes(['名称：高野豆腐'])[0].value"), '高野豆腐');
assert.equal(run("rankFoodTypes(['名称：ホットケーキミックス'])[0].value"), 'ホットケーキミックス');
assert.equal(run("rankFoodTypes(['名称：冷凍チャーハン'])[0].value"), '冷凍チャーハン');
assert.equal(run("rankFoodTypes(['名称：青のり'])[0].value"), '青のり');
assert.equal(run("rankFoodTypes(['名称：ポテトチップス'])[0].value"), 'ポテトチップス');
assert.equal(run("rankFoodTypes(['名称：サラダチキン'])[0].value"), 'サラダチキン');
console.log('9 dictionary tests passed; ' + run('FOOD_TYPES.length') + ' categories');
assert.deepEqual(
  JSON.parse(JSON.stringify(run('cropFrameBounds(1920,1080,4)'))),
  [0, 300, 1920, 480],
);
assert.deepEqual(
  JSON.parse(JSON.stringify(run('cropFrameBounds(1080,1920,3)'))),
  [0, 780, 1080, 360],
);
ctx.video = { videoWidth: 1920, videoHeight: 1080 };
ctx.frame = { clientWidth: 400, clientHeight: 100 };
run('captureGuidedFrame(video,frame)');
assert.deepEqual([canvas.width, canvas.height], [1920, 480]);
assert.deepEqual(drawn, [ctx.video, 0, 300, 1920, 480, 0, 0, 1920, 480]);
console.log('4 guided crop tests passed');
assert.equal(run("extractDate('賞味期限 2027年3月')"), '2027-03');
assert.equal(run("extractDate('賞味期限 27.03')"), '2027-03');
assert.equal(run("extractDate('2027/03')"), '2027-03');
assert.equal(run("extractDate('賞味期限 202703')"), '2027-03');
assert.equal(run("dateCandidates('賞味期限 2027.03.15').length"), 1);
assert.equal(run("dateCandidates('賞味期限 2027.03.15')[0].precision"), 'day');
assert.equal(run("dateCandidates('賞味期限 2027年3月')[0].precision"), 'month');
assert.equal(run("monthStart('2028-02')"), '2028-02-01');
assert.equal(run("monthStart('2027-02')"), '2027-02-01');
assert.equal(run("displayDeadline({date:'2027-03-31',datePrecision:'month'})"), '2027/03/01');
console.log('10 month precision tests passed');
const fields = { date: { type: 'date', value: '' } };
ctx.$ = (id) => fields[id];
run("applyDateCandidate(dateCandidates('賞味期限 2027年3月')[0])");
assert.equal(fields.date.value, '2027-03-01');
assert.equal(fields.date.type, 'date');
run("applyDateCandidate(dateCandidates('賞味期限 2027年3月15日')[0])");
assert.equal(fields.date.value, '2027-03-15');
console.log('3 visible date field tests passed');
assert.equal(run("status({date:''})"), 'unknown');
assert.equal(run("displayDeadline({date:''})"), '未登録');
assert.ok(Number.isNaN(run("days('')")));
console.log('3 optional date tests passed');
assert.equal(
  run(
    "productFoodCandidates({product_name_ja:'ピーナッツクリーム'}).some(c=>c.value==='ピーナッツクリーム'&&c.source==='商品データベースに登録された名称')",
  ),
  true,
);
assert.equal(
  run("productFoodCandidates({product_name_ja:'特製マロンペースト'})[0].value"),
  '特製マロンペースト',
);
assert.equal(
  run(
    "productFoodCandidates({generic_name_ja:'栗ペースト',product_name_ja:'特製マロンペースト'})[0].value",
  ),
  '栗ペースト',
);
assert.equal(run('productFoodCandidates({}).length'), 0);
console.log('4 product name fallback tests passed');
assert.deepEqual(
  Array.from(run('stretchGrayscale(new Uint8Array([180,180,210,210]))')),
  [0, 0, 255, 255],
);
assert.deepEqual(
  Array.from(run('stretchGrayscale(new Uint8Array([25,25,25,75]))')),
  [255, 255, 255, 0],
);
assert.deepEqual(
  Array.from(run('adaptiveThreshold(new Uint8Array([220,220,220,220,170,220,220,220,220]),3,3)')),
  [255, 255, 255, 255, 0, 255, 255, 255, 255],
);
assert.equal(
  run(
    "rankCandidates(['製造日 2026.12.01\\n賞味期限 2027.03.15','2027.03.15','2027.03.15'],dateCandidates)[0].value",
  ),
  '2027-03-15',
);
console.log('4 low contrast and mixed text tests passed');
const quantityStart = js.indexOf('function clampQuantity('),
  quantityEnd = js.indexOf('function resetScan()', quantityStart);
vm.runInContext(js.slice(quantityStart, quantityEnd), ctx);
assert.equal(run('clampQuantity(0)'), 1);
assert.equal(run('clampQuantity(1000)'), 999);
assert.equal(run('clampQuantity(2)'), 2);
const quantityFields = {
  quantity: { value: 1 },
  quantityMinus: { disabled: false },
  quantityPlus: { disabled: false },
};
ctx.$ = (id) => quantityFields[id];
run('setQuantity(1)');
assert.equal(quantityFields.quantityMinus.disabled, true);
run('setQuantity(2)');
assert.equal(quantityFields.quantity.value, 2);
assert.equal(quantityFields.quantityMinus.disabled, false);
run('setQuantity(999)');
assert.equal(quantityFields.quantityPlus.disabled, true);
console.log('7 quantity stepper tests passed');
// Numeric recognition rejects extra numbers and invalid dates rather than guessing.
assert.equal(run("numericDateCandidate('２０２７ . ０３ . １５').value"), '2027-03-15');
assert.equal(run("numericDateCandidate('2027.03').value"), '2027-03');
assert.equal(run("numericDateCandidate('2027.02.30')"), null);
assert.equal(run("numericDateCandidate('2027.03.15 1234')"), null);
assert.equal(run("numericDateCandidate('2027.03.15\\n2027.03.20')"), null);
assert.equal(
  run(
    "chooseDeadline([{kind:'numeric',text:'2027.03.15',confidence:80},{kind:'numeric',text:'2027.03.20',confidence:80}])",
  ),
  null,
);
assert.equal(
  run(
    "chooseDeadline([{kind:'numeric',text:'2027.03.15',confidence:85},{kind:'label',text:'製造日 2027.03.15',confidence:90}])",
  ),
  null,
);
assert.equal(
  run(
    "chooseDeadline([{kind:'numeric',text:'2027.03.15',confidence:85},{kind:'label',text:'消費期限 2027.03.20',confidence:90}]).value",
  ),
  '2027-03-20',
);
console.log('8 numeric date recognition tests passed');
(async () => {
  const makeWorker = (outputs) => {
    const calls = [];
    return {
      calls,
      async setParameters(p) {
        calls.push(['parameters', p.tessedit_char_whitelist]);
      },
      async recognize() {
        calls.push(['recognize']);
        return { data: outputs.shift() };
      },
      async reinitialize(lang) {
        calls.push(['language', lang]);
      },
    };
  };
  const recognize = run('recognizeDeadline');
  const first = makeWorker([{ text: '2027.03.15', confidence: 96 }]);
  let prep = 0;
  let result = await recognize(
    first,
    'image',
    () => true,
    () => {},
    async () => {
      prep++;
      return 'enhanced';
    },
  );
  assert.equal(result.candidate.value, '2027-03-15');
  assert.equal(prep, 0);
  assert.equal(first.calls.filter((c) => c[0] === 'recognize').length, 1);
  assert.equal(
    first.calls.some((c) => c[0] === 'language'),
    false,
  );
  const second = makeWorker([
    { text: '2027.03.15', confidence: 78 },
    { text: '2027.03.15', confidence: 91 },
  ]);
  result = await recognize(
    second,
    'image',
    () => true,
    () => {},
    async () => 'enhanced',
  );
  assert.equal(result.candidate.value, '2027-03-15');
  assert.equal(second.calls.filter((c) => c[0] === 'recognize').length, 2);
  const difficult = makeWorker([
    { text: '2027.03.15', confidence: 70 },
    { text: '2027.03.20', confidence: 76 },
    { text: '消費期限 2027.03.20', confidence: 90 },
  ]);
  result = await recognize(
    difficult,
    'image',
    () => true,
    () => {},
    async () => 'enhanced',
  );
  assert.equal(result.candidate.value, '2027-03-20');
  assert.equal(result.candidate.type, '消費期限');
  assert.equal(
    difficult.calls.some((c) => c[0] === 'language' && c[1] === 'jpn+eng'),
    true,
  );
  console.log('9 adaptive OCR pipeline tests passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
assert.deepEqual(
  Array.from(run('bridgeDotStrokes(new Uint8Array([0,255,255,0,255]),5,1,2)')),
  [0, 0, 0, 0, 255],
);
assert.deepEqual(
  Array.from(run('bridgeDotStrokes(new Uint8Array([0,255,255,255,0]),5,1,2)')),
  [0, 255, 255, 255, 0],
);
assert.equal(run("numericDateCandidate('2027.6.14 /').value"), '2027-06-14');
(async () => {
  const recognize = run('recognizeDeadline');
  let attempts = [];
  const outputs = [
    { text: '', confidence: 0 },
    { text: '', confidence: 0 },
    { text: '2027.6.14 /', confidence: 91 },
  ];
  const worker = {
    async setParameters() {},
    async recognize() {
      return { data: outputs.shift() };
    },
    async reinitialize() {
      throw Error('Japanese model should not load for a successful dot correction');
    },
  };
  const result = await recognize(
    worker,
    'image',
    () => true,
    () => {},
    async (photo, mode, rotation) => {
      attempts.push([mode, rotation]);
      return 'enhanced';
    },
  );
  assert.equal(result.candidate.value, '2027-06-14');
  assert.ok(attempts.some(([mode, rotation]) => mode === 'dots' && rotation === 0));
  console.log('5 dotted stamp tests passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
assert.equal(
  run("choosePaddleDeadline([{text:'2027.6.14 /E',confidence:.92522}]).value"),
  '2027-06-14',
);
assert.equal(run("choosePaddleDeadline([{text:'2027.03',confidence:.96}]).value"), '2027-03');
assert.equal(
  run(
    "choosePaddleDeadline([{text:'製造日 2027.03.15',confidence:.94},{text:'消費期限 2027.03.20',confidence:.91}]).value",
  ),
  '2027-03-20',
);
assert.equal(
  run(
    "choosePaddleDeadline([{text:'2027.03.15',confidence:.91},{text:'2027.03.20',confidence:.95}])",
  ),
  null,
);
console.log('4 PaddleOCR result tests passed');
(async () => {
  const request = run('requestLocalOcr');
  ctx.atob = globalThis.atob;
  ctx.AbortSignal = globalThis.AbortSignal;
  const calls = [];
  ctx.fetch = async (url, options) => {
    calls.push([url, options]);
    return { status: 200, ok: true };
  };
  await request('date', 'data:image/jpeg;base64,AQIDBA==', 1000);
  assert.equal(calls[0][0], '/api/ocr/date');
  assert.equal(calls[0][1].headers['Content-Type'], 'image/jpeg');
  assert.deepEqual(Array.from(calls[0][1].body), [1, 2, 3, 4]);
  calls.length = 0;
  ctx.fetch = async (url, options) => {
    calls.push([url, options]);
    return { status: calls.length === 1 ? 415 : 200, ok: calls.length > 1 };
  };
  await request('barcode', 'data:image/jpeg;base64,AQIDBA==', 1000);
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[1][1].body).image, 'AQIDBA==');
  console.log('5 lossless binary upload tests passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
(async () => {
  const scan = run('scanLiveFrames');
  const make = (key) => ({ key });
  let results = [
      null,
      make('2027-06-14'),
      make('2027-06-15'),
      make('2027-06-14'),
      make('2027-06-14'),
    ],
    accepted = null,
    captures = 0,
    pauses = 0;
  await scan({
    active: () => true,
    capture: () => ++captures,
    recognize: async () => results.shift(),
    accept: (r) => {
      accepted = r;
    },
    pause: async () => {
      pauses++;
    },
    required: 2,
  });
  assert.equal(accepted.key, '2027-06-14');
  assert.equal(captures, 5);
  assert.equal(pauses, 4);
  accepted = null;
  captures = 0;
  await scan({
    active: () => true,
    capture: () => ++captures,
    recognize: async () => make('4901234567894'),
    accept: (r) => {
      accepted = r;
    },
    pause: async () => {},
    required: 1,
  });
  assert.equal(accepted.key, '4901234567894');
  assert.equal(captures, 1);
  let active = true;
  accepted = null;
  await scan({
    active: () => active,
    capture: () => 1,
    recognize: async () => {
      active = false;
      return make('2027-06-14');
    },
    accept: (r) => {
      accepted = r;
    },
    pause: async () => {},
    required: 1,
  });
  assert.equal(accepted, null);
  console.log('6 live automatic scan tests passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
assert.equal(run("extractDate('2027 6 14')"), '2027-06-14');
assert.equal(run("extractDate('27:06:14')"), '2027-06-14');
assert.equal(run("extractDate('2027 0614')"), '2027-06-14');
assert.equal(run("extractDate('2027 06')"), '2027-06');
assert.equal(run("extractDate('2027・6・14')"), '2027-06-14');
assert.equal(run("extractDate('2027 2 30')"), '');
assert.equal(
  run("choosePaddleDeadline([{text:'2027',confidence:.95},{text:'6 14',confidence:.94}]).value"),
  '2027-06-14',
);
assert.equal(
  run(
    "choosePaddleDeadline([{text:'2027.06',confidence:.93},{text:'2027.06.14',confidence:.95}]).value",
  ),
  '2027-06-14',
);
assert.equal(run("choosePaddleDeadline([{text:'2027.06.14',confidence:.96}]).confidence"), 0.96);
assert.equal(run("choosePaddleDeadline([{text:'2027.06.14',confidence:.73}]).value"), '2027-06-14');
console.log('10 date-pattern tests passed');
(async () => {
  const scan = run('scanLiveFrames');
  let accepted = null,
    captures = 0;
  await scan({
    active: () => true,
    capture: () => ++captures,
    recognize: async () => ({ key: '2027-06-14', strong: true }),
    accept: (r) => {
      accepted = r;
    },
    pause: async () => {},
    required: 2,
    maxMisses: 1,
  });
  assert.equal(captures, 1);
  assert.equal(accepted.key, '2027-06-14');
  let results = [{ key: '2027-06-14' }, null, { key: '2027-06-14' }];
  accepted = null;
  captures = 0;
  await scan({
    active: () => true,
    capture: () => ++captures,
    recognize: async () => results.shift(),
    accept: (r) => {
      accepted = r;
    },
    pause: async () => {},
    required: 2,
    maxMisses: 1,
  });
  assert.equal(captures, 3);
  assert.equal(accepted.key, '2027-06-14');
  console.log('4 rapid and tolerant automatic confirmation tests passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
(async () => {
  const isolated = vm.createContext({ Blob: globalThis.Blob, AbortSignal: globalThis.AbortSignal });
  const start = js.indexOf('async function requestLocalOcr('),
    end = js.indexOf('// Scan one frame at a time', start);
  vm.runInContext(js.slice(start, end), isolated);
  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' });
  let sent;
  isolated.fetch = async (url, options) => {
    sent = { ...options, url };
    return { status: 200, ok: true };
  };
  await vm.runInContext('requestLocalOcr', isolated)('date', blob, 1000, undefined, true);
  assert.equal(sent.url, '/api/ocr/date?fast=1');
  assert.equal(sent.body, blob);
  assert.equal(sent.headers['Content-Type'], 'image/jpeg');
  const scan = run('scanLiveFrames');
  let captured = false,
    recognized = false;
  await scan({
    active: () => true,
    capture: async () => {
      captured = true;
      return blob;
    },
    recognize: async (frame) => {
      assert.equal(captured, true);
      assert.equal(frame, blob);
      recognized = true;
      return { key: '2027-06-14', strong: true };
    },
    accept: () => {},
    pause: async () => {},
  });
  assert.equal(recognized, true);
  console.log('6 asynchronous full-quality capture tests passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
const focus = run('focusScore');
const flat = new Uint8ClampedArray(16 * 16 * 4).fill(150),
  sharp = new Uint8ClampedArray(16 * 16 * 4);
for (let y = 0; y < 16; y++)
  for (let x = 0; x < 16; x++)
    for (let c = 0; c < 4; c++) sharp[(y * 16 + x) * 4 + c] = x % 2 ? 0 : 255;
assert.equal(focus(flat, 16, 16), 0);
assert.ok(focus(sharp, 16, 16) > focus(flat, 16, 16));
console.log('2 camera focus tests passed');
const gate = run('hasDateLikeText');
const empty = new Uint8ClampedArray(480 * 160 * 4).fill(210);
assert.equal(gate(empty, 480, 160), false);
const stripe = new Uint8ClampedArray(empty);
for (let y = 55; y < 85; y++)
  for (let x = 100; x < 370; x++) for (let c = 0; c < 3; c++) stripe[(y * 480 + x) * 4 + c] = 30;
assert.equal(gate(stripe, 480, 160), false);
const letters = new Uint8ClampedArray(empty);
for (let n = 0; n < 9; n++)
  for (let y = 65; y < 82; y++)
    for (let x = 150 + n * 15; x < 156 + n * 15; x++)
      for (let c = 0; c < 3; c++) letters[(y * 480 + x) * 4 + c] = 35;
assert.equal(gate(letters, 480, 160), true);
console.log('3 local text presence tests passed');
(async () => {
  const scan = run('scanLiveFrames');
  let calls = 0,
    frames = [null, null, 'text-frame'];
  await scan({
    active: () => true,
    capture: () => frames.shift(),
    recognize: async (frame) => {
      calls++;
      assert.equal(frame, 'text-frame');
      return { key: '2027-06-14', strong: true };
    },
    accept: () => {},
    pause: async () => {},
  });
  assert.equal(calls, 1);
  console.log('2 no-upload-before-detection tests passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

const faintGate = run('hasFaintDateLikeText');
const faintLetters = Uint8ClampedArray.from(letters, (value) => (value === 35 ? 180 : value));
assert.equal(faintGate(faintLetters, 480, 160), true);
assert.equal(faintGate(empty, 480, 160), false);
const barcodeGate = run('hasBarcodeLikeLines');
assert.equal(barcodeGate(empty, 480, 160), false);
assert.equal(barcodeGate(stripe, 480, 160), false);
for (const scale of [2, 4]) {
  const pixels = new Uint8ClampedArray(640 * 246 * 4).fill(235);
  const pattern =
    '10100011010100111011001100100110101010011001110010101010110010100111001001100110101';
  for (let y = 95; y < 151; y++)
    for (let x = 0; x < pattern.length * scale; x++)
      for (let c = 0; c < 3; c++)
        pixels[(y * 640 + 320 - Math.floor((pattern.length * scale) / 2) + x) * 4 + c] =
          pattern[Math.floor(x / scale)] === '1' ? 20 : 250;
  assert.equal(barcodeGate(pixels, 640, 246), true);
}
console.log('6 faint date and barcode presence tests passed');
