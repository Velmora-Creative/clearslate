'use strict';
/* ============================================================
   Clearpane – structure
   1. State & helpers      4. History (undo)       7. Cloudflare Worker AI inpainting
   2. Image loading        5. Selection tools      8. Compare slider, export, modals
   3. Sample generator     6. Auto-detect
   ============================================================ */

/* ---------- 1. State & helpers ---------- */
const $ = s => document.querySelector(s);
const stage = $('#stage'), wrap = $('#wrap'), view = $('#view'), before = $('#before'), maskCv = $('#mask'), ring = $('#ring'), marq = $('#marq');
const vctx = view.getContext('2d', { willReadFrequently: true });
const bctx = before.getContext('2d');
const mctx = maskCv.getContext('2d', { willReadFrequently: true });
const MAX_SIDE = 1600;                    // longest edge kept in the editor (matches the API payload limit)
const INDIGO = 'rgb(99,102,241)';
const S = { tool: 'brush', size: 32, has: false, edited: false, cmp: false, busy: false, cover: 0, base: null, cur: null, hist: [], drag: null };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tick = () => new Promise(r => setTimeout(r));
let toastT;
function toast(msg, isErr = false) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', isErr); t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), isErr ? 6000 : 2600); }

function ui() {
  const rightsOk = $('#rights').checked, has = S.cover > 0, dis = !S.has || S.cmp || S.busy;
  $('#removeBtn').disabled = dis || !has || !rightsOk;
  $('#removeBtn').classList.toggle('loading', S.busy);
  $('#removeLbl').textContent = S.busy ? 'Removing…' : 'Remove object';
  $('#hint').textContent = S.busy ? 'Running AI locally in your browser. First run downloads the model once.' : !S.has ? 'Add a photo to begin.' : S.cmp ? 'Comparing. Go back to editing to select more.' : !has ? 'Paint or box what you want removed.' : !rightsOk ? 'Confirm you own the rights to continue.' : 'Ready to remove.';
  $('#cover').textContent = has ? (S.cover * 100).toFixed(S.cover < .01 ? 2 : 1) + '% of the photo selected' : 'Nothing selected';
  ['brush', 'box', 'auto', 'undo', 'clear'].forEach(n => $('#t-' + n).disabled = dis);
  $('#cmpBtn').disabled = !S.edited || S.busy;
  $('#cmpBtn').textContent = S.cmp ? 'Back to editing' : 'Compare before / after';
  $('#dlBtn').disabled = !S.edited || S.busy;
}

/* ---------- 2. Image loading ---------- */
function fit() {
  if (!S.has) return;
  const cs = getComputedStyle(stage);
  const aw = stage.clientWidth - parseFloat(cs.paddingLeft) * 2, ah = stage.clientHeight - parseFloat(cs.paddingTop) * 2;
  const k = Math.min(aw / view.width, ah / view.height);
  wrap.style.width = view.width * k + 'px'; wrap.style.height = view.height * k + 'px';
}
function loadSource(src, w, h) {
  const k = Math.min(1, MAX_SIDE / Math.max(w, h)), W = Math.round(w * k), H = Math.round(h * k);
  [view, before, maskCv].forEach(c => { c.width = W; c.height = H; });
  vctx.drawImage(src, 0, 0, W, H); bctx.drawImage(src, 0, 0, W, H);
  S.base = S.cur = vctx.getImageData(0, 0, W, H);
  S.hist = [{ mask: snapMask(), work: S.cur }];
  S.has = true; S.edited = false; S.cover = 0;
  $('#drop').style.display = 'none'; wrap.style.display = 'block';
  setCmp(false); fit(); ui();
}
function handleFile(f) {
  if (!f || !/^image\/(png|jpeg|webp)$/.test(f.type)) return toast('Use a PNG, JPG or WebP image.');
  const url = URL.createObjectURL(f), img = new Image();
  img.onload = () => { loadSource(img, img.naturalWidth, img.naturalHeight); URL.revokeObjectURL(url); };
  img.onerror = () => toast('That file could not be read.');
  img.src = url;
}
const pick = () => $('#file').click();
$('#uploadBtn').onclick = $('#chooseBtn').onclick = pick;
$('#file').onchange = e => { handleFile(e.target.files[0]); e.target.value = ''; };
['dragenter', 'dragover'].forEach(t => stage.addEventListener(t, e => { e.preventDefault(); $('#drop').classList.add('over'); }));
['dragleave', 'drop'].forEach(t => stage.addEventListener(t, e => { e.preventDefault(); $('#drop').classList.remove('over'); }));
stage.addEventListener('drop', e => handleFile(e.dataTransfer.files[0]));
addEventListener('resize', fit);

/* ---------- 3. Sample generator ---------- */
function makeSample() {
  const W = 1280, H = 853, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  let s = g.createLinearGradient(0, 0, 0, H * .62);
  [[0, '#1b1d4a'], [.5, '#8a5aa8'], [.85, '#f2a37a'], [1, '#ffd2a1']].forEach(a => s.addColorStop(a[0], a[1]));
  g.fillStyle = s; g.fillRect(0, 0, W, H);
  const r = g.createRadialGradient(840, H * .5, 10, 840, H * .5, 280);
  r.addColorStop(0, 'rgba(255,240,200,1)'); r.addColorStop(.25, 'rgba(255,200,140,.8)'); r.addColorStop(1, 'rgba(255,170,120,0)');
  g.fillStyle = r; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.7)';
  for (let i = 0; i < 60; i++) g.fillRect((i * 173) % W, (i * 97) % (H * .28), 2, 2);
  const ridge = (base, amp, col, seed) => {
    g.fillStyle = col; g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, base - amp * (Math.sin(x / 190 + seed) * .5 + Math.sin(x / 77 + seed * 2) * .25 + .6));
    g.lineTo(W, H); g.fill();
  };
  ridge(H * .58, 120, '#8a63a4', 1); ridge(H * .62, 110, '#5e4a88', 3); ridge(H * .67, 90, '#352e62', 5);
  const l = g.createLinearGradient(0, H * .68, 0, H); l.addColorStop(0, '#3a3470'); l.addColorStop(1, '#10112b');
  g.fillStyle = l; g.fillRect(0, H * .68, W, H);
  g.fillStyle = 'rgba(255,200,150,.25)';
  for (let i = 0; i < 40; i++) g.fillRect(840 - 90 + Math.sin(i * 1.7) * 30, H * .69 + i * 6.5, 180 - i * 2, 2);
  g.fillStyle = '#0a0a1c';                                  // stray object: little boat
  g.beginPath(); g.moveTo(330, 618); g.lineTo(430, 618); g.lineTo(410, 640); g.lineTo(350, 640); g.fill();
  g.fillRect(378, 580, 3, 38); g.beginPath(); g.moveTo(382, 582); g.lineTo(382, 616); g.lineTo(418, 616); g.fill();
  g.font = '600 26px system-ui,sans-serif'; g.fillStyle = 'rgba(255,255,255,.78)'; g.fillText('© Studio North', 40, 64);   // corner logo
  g.font = '700 38px "Courier New",monospace';              // camera date stamp
  const t = '2024/03/14  18:42', tw = g.measureText(t).width;
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.roundRect(W - tw - 80, H - 96, tw + 48, 64, 12); g.fill();
  g.shadowColor = 'rgba(255,120,0,.8)'; g.shadowBlur = 8; g.fillStyle = '#ff9d2e'; g.fillText(t, W - tw - 56, H - 52);
  loadSource(c, W, H); toast('Sample loaded. Try the auto-detect wand.');
}
$('#sampleBtn').onclick = $('#sampleBtn2').onclick = makeSample;

/* ---------- 4. History (undo) ---------- */
// Mask snapshots store only the alpha channel (1 byte/pixel) so 25 steps stay cheap.
function snapMask() { const d = mctx.getImageData(0, 0, maskCv.width, maskCv.height).data, a = new Uint8Array(d.length / 4); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]; return a; }
function restoreMask(a) {
  const im = mctx.createImageData(maskCv.width, maskCv.height), d = im.data;
  for (let i = 0; i < a.length; i++) if (a[i]) { d[i * 4] = 99; d[i * 4 + 1] = 102; d[i * 4 + 2] = 241; d[i * 4 + 3] = a[i]; }
  mctx.putImageData(im, 0, 0);
}
function push() { S.hist.push({ mask: snapMask(), work: S.cur }); if (S.hist.length > 25) S.hist.shift(); measure(); }
function measure() {
  const d = mctx.getImageData(0, 0, maskCv.width, maskCv.height).data; let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++;
  S.cover = n / (d.length / 4); ui();
}
function undo() {
  if (S.busy || S.cmp) return;
  if (S.hist.length < 2) return toast('Nothing to undo.');
  S.hist.pop(); const st = S.hist[S.hist.length - 1];
  restoreMask(st.mask);
  if (st.work !== S.cur) { S.cur = st.work; vctx.putImageData(st.work, 0, 0); }
  S.edited = S.cur !== S.base; measure();
}
function clearMask(record = true) { mctx.clearRect(0, 0, maskCv.width, maskCv.height); if (record) push(); else S.cover = 0; }
$('#t-undo').onclick = undo;
$('#t-clear').onclick = () => { if (S.cover > 0) clearMask(); };

/* ---------- 5. Selection tools ---------- */
function setTool(t) {
  S.tool = t; wrap.classList.toggle('boxmode', t === 'box');
  $('#t-brush').classList.toggle('on', t === 'brush'); $('#t-box').classList.toggle('on', t === 'box');
  if (t === 'box') ring.style.display = 'none';
}
$('#t-brush').onclick = () => setTool('brush'); $('#t-box').onclick = () => setTool('box');
$('#size').oninput = e => { S.size = +e.target.value; $('#sizeOut').textContent = S.size + ' px'; };

function pt(e) {
  const r = maskCv.getBoundingClientRect(), k = maskCv.width / r.width;
  return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, k, sx: e.clientX - r.left, sy: e.clientY - r.top };
}
function stroke(a, b, e) {
  const pr = e.pointerType === 'pen' && e.pressure ? .4 + e.pressure * .9 : 1;   // pen pressure scales the brush
  mctx.strokeStyle = INDIGO; mctx.lineCap = mctx.lineJoin = 'round'; mctx.lineWidth = S.size * b.k * pr;
  mctx.beginPath(); mctx.moveTo(a.x, a.y); mctx.lineTo(b.x + .01, b.y); mctx.stroke();
}
function moveRing(p) {
  if (S.tool !== 'brush' || S.cmp) return;
  ring.style.display = 'block'; ring.style.width = ring.style.height = S.size + 'px';
  ring.style.transform = `translate(${p.sx - S.size / 2}px,${p.sy - S.size / 2}px)`;
}
maskCv.addEventListener('pointerdown', e => {
  if (S.cmp || S.busy || e.button > 0) return;
  maskCv.setPointerCapture(e.pointerId);
  const p = pt(e); S.drag = { p0: p, last: p };
  if (S.tool === 'brush') stroke(p, p, e);
});
maskCv.addEventListener('pointermove', e => {
  const p = pt(e); moveRing(p);
  if (!S.drag) return;
  if (S.tool === 'brush') { stroke(S.drag.last, p, e); S.drag.last = p; }
  else {
    const q = S.drag.p0, x = Math.min(q.sx, p.sx), y = Math.min(q.sy, p.sy);
    Object.assign(marq.style, { display: 'block', left: x + 'px', top: y + 'px', width: Math.abs(p.sx - q.sx) + 'px', height: Math.abs(p.sy - q.sy) + 'px' });
  }
});
function endDrag(e) {
  if (!S.drag) return;
  const q = S.drag.p0, p = pt(e);
  if (S.tool === 'box') {
    marq.style.display = 'none';
    const w = Math.abs(p.x - q.x), h = Math.abs(p.y - q.y);
    if (w > 2 && h > 2) { mctx.fillStyle = INDIGO; mctx.fillRect(Math.min(p.x, q.x), Math.min(p.y, q.y), w, h); }
  }
  S.drag = null; push();
}
maskCv.addEventListener('pointerup', endDrag); maskCv.addEventListener('pointercancel', endDrag);
maskCv.addEventListener('pointerleave', () => { if (!S.drag) ring.style.display = 'none'; });

/* ---------- 6. Smart auto-detect ---------- */
// Heuristic: Sobel edges -> per-cell edge density -> dense, compact clusters (text/overlays).
async function autoDetect() {
  if (!S.has || S.busy || S.cmp) return;
  wrap.classList.add('sweeping'); await sleep(850); wrap.classList.remove('sweeping');
  const w = view.width, h = view.height, d = S.cur.data, gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  const cs = Math.max(8, Math.round(w / 90)), cw = Math.ceil(w / cs), ch = Math.ceil(h / cs), dens = new Float32Array(cw * ch);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1] - gray[i - w - 1] - 2 * gray[i - 1] - gray[i + w - 1];
    const gy = gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1] - gray[i - w - 1] - 2 * gray[i - w] - gray[i - w + 1];
    if (gx * gx + gy * gy > 90000) dens[((y / cs) | 0) * cw + ((x / cs) | 0)]++;
  }
  const hot = new Uint8Array(cw * ch);
  for (let i = 0; i < hot.length; i++) hot[i] = dens[i] / (cs * cs) > .22 ? 1 : 0;
  const grown = new Uint8Array(hot);                                    // merge neighbouring glyphs
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (hot[y * cw + x])
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < cw && Y < ch) grown[Y * cw + X] = 1; }
  const seen = new Uint8Array(cw * ch); let found = 0;
  mctx.fillStyle = INDIGO;
  for (let s = 0; s < grown.length; s++) {
    if (!grown[s] || seen[s]) continue;
    const q = [s], cells = []; seen[s] = 1; let x0 = cw, y0 = ch, x1 = 0, y1 = 0;
    while (q.length) {
      const i = q.pop(), x = i % cw, y = (i / cw) | 0; cells.push(i);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { const X = x + dx, Y = y + dy, k = Y * cw + X; if (X >= 0 && Y >= 0 && X < cw && Y < ch && grown[k] && !seen[k]) { seen[k] = 1; q.push(k); } });
    }
    const fill = cells.length / ((x1 - x0 + 1) * (y1 - y0 + 1));
    if (cells.length < 4 || fill < .45 || cells.length > cw * ch * .08) continue;   // drop lines, tiny specks, huge areas
    cells.forEach(i => mctx.fillRect((i % cw) * cs, ((i / cw) | 0) * cs, cs, cs)); found++;
  }
  if (!found) return toast('Nothing obvious found. Use the brush or box instead.');
  push(); toast(found + (found === 1 ? ' region' : ' regions') + ' selected. Review, then remove.');
}
$('#t-auto').onclick = autoDetect;

/* ---------- 7. Free In-Browser AI Inpainting (LaMa ONNX + 512x512 Smart Crop) ---------- */
const LAMA_MODEL_URL = 'https://huggingface.co';

const LAMA_SIZE = 512;
let lamaSession = null;

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

async function getLamaSession() {
  if (lamaSession) return lamaSession;
  if (typeof ort === 'undefined') throw new Error('ONNX Runtime unavailable');

  ort.env.wasm.wasmPaths = 'https://jsdelivr.net';
  $('#hint').textContent = 'Downloading AI model (one-time ~50 MB)...';

  let modelBuffer;
  if ('caches' in window) {
    const cache = await caches.open('clearpane-ai-v1');
    let cached = await cache.match(LAMA_MODEL_URL);
    if (!cached) {
      const resp = await fetch(LAMA_MODEL_URL);
      if (!resp.ok) throw new Error('Model fetch failed');
      await cache.put(LAMA_MODEL_URL, resp.clone());
      cached = resp;
    }
    modelBuffer = await cached.arrayBuffer();
  } else {
    const resp = await fetch(LAMA_MODEL_URL);
    if (!resp.ok) throw new Error('Model fetch failed');
    modelBuffer = await resp.arrayBuffer();
  }

  $('#hint').textContent = 'Initializing neural engine...';
  lamaSession = await ort.InferenceSession.create(modelBuffer, { executionProviders: ['wasm'] });
  return lamaSession;
}

function getSmartCropBox(W, H) {
  const mdata = mctx.getImageData(0, 0, W, H).data;
  let minX = W, minY = H, maxX = 0, maxY = 0, found = false;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (mdata[(y * W + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (!found) return { x: 0, y: 0, size: Math.min(W, H), w: W, h: H };

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const cx = minX + bw / 2;
  const cy = minY + bh / 2;

  // Add 45% context padding around the selection, keeping at least 512px when possible
  const maxSquare = Math.min(W, H);
  let cropSize = Math.max(LAMA_SIZE, Math.ceil(Math.max(bw, bh) * 1.9));
  cropSize = Math.min(cropSize, maxSquare);

  // If the selection spans wider than a square on a panoramic image, fall back to full image
  if (bw > cropSize || bh > cropSize) {
    return { x: 0, y: 0, w: W, h: H };
  }

  let x = Math.round(cx - cropSize / 2);
  let y = Math.round(cy - cropSize / 2);
  x = Math.max(0, Math.min(W - cropSize, x));
  y = Math.max(0, Math.min(H - cropSize, y));

  return { x, y, w: cropSize, h: cropSize };
}

async function runLamaONNX() {
  const session = await getLamaSession();
  $('#hint').textContent = 'Rebuilding background locally...';

  const W = view.width, H = view.height;
  const crop = getSmartCropBox(W, H);

  const img512 = canvasOf(LAMA_SIZE, LAMA_SIZE);
  const ig = img512.getContext('2d');
  ig.imageSmoothingQuality = 'high';
  ig.drawImage(view, crop.x, crop.y, crop.w, crop.h, 0, 0, LAMA_SIZE, LAMA_SIZE);

  const mask512 = canvasOf(LAMA_SIZE, LAMA_SIZE);
  const mg = mask512.getContext('2d');
  mg.fillStyle = '#000';
  mg.fillRect(0, 0, LAMA_SIZE, LAMA_SIZE);
  mg.drawImage(maskCv, crop.x, crop.y, crop.w, crop.h, 0, 0, LAMA_SIZE, LAMA_SIZE);

  const imgPx = ig.getImageData(0, 0, LAMA_SIZE, LAMA_SIZE).data;
  const maskPx = mg.getImageData(0, 0, LAMA_SIZE, LAMA_SIZE).data;

  const area = LAMA_SIZE * LAMA_SIZE;
  const imageArr = new Float32Array(3 * area);
  const maskArr = new Float32Array(area);

  for (let i = 0; i < area; i++) {
    const p = i * 4;
    imageArr[i] = imgPx[p] / 255;
    imageArr[area + i] = imgPx[p + 1] / 255;
    imageArr[2 * area + i] = imgPx[p + 2] / 255;
    maskArr[i] = (maskPx[p] | maskPx[p + 1] | maskPx[p + 2]) > 20 ? 1.0 : 0.0;
  }

  const imageTensor = new ort.Tensor('float32', imageArr, [1, 3, LAMA_SIZE, LAMA_SIZE]);
  const maskTensor = new ort.Tensor('float32', maskArr, [1, 1, LAMA_SIZE, LAMA_SIZE]);

  const inputNames = session.inputNames;
  const feeds = {};
  feeds[inputNames[0] || 'image'] = imageTensor;
  feeds[inputNames[1] || 'mask'] = maskTensor;

  const results = await session.run(feeds);
  const outTensor = results[session.outputNames[0]];
  const outData = outTensor.data;

  const outCanvas = canvasOf(LAMA_SIZE, LAMA_SIZE);
  const og = outCanvas.getContext('2d');
  const outImg = og.createImageData(LAMA_SIZE, LAMA_SIZE);
  const od = outImg.data;
  const scale = outData[0] <= 1.5 && outData[100] <= 1.5 ? 255 : 1;

  for (let i = 0; i < area; i++) {
    const p = i * 4;
    od[p] = Math.max(0, Math.min(255, outData[i] * scale));
    od[p + 1] = Math.max(0, Math.min(255, outData[area + i] * scale));
    od[p + 2] = Math.max(0, Math.min(255, outData[2 * area + i] * scale));
    od[p + 3] = 255;
  }
  og.putImageData(outImg, 0, 0);

  // Scale the 512x512 AI result back to the exact crop dimensions
  const patchCanvas = canvasOf(crop.w, crop.h);
  const pg = patchCanvas.getContext('2d');
  pg.imageSmoothingQuality = 'high';
  pg.drawImage(outCanvas, 0, 0, crop.w, crop.h);

  // Feather the mask within the cropped region for seamless blending
  const clipMask = canvasOf(crop.w, crop.h);
  const cg = clipMask.getContext('2d');
  cg.filter = 'blur(2.5px)';
  cg.drawImage(maskCv, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);

  pg.globalCompositeOperation = 'destination-in';
  pg.drawImage(clipMask, 0, 0);

  // Composite the sharp AI patch onto the full-resolution canvas
  const merged = canvasOf(W, H);
  const mrg = merged.getContext('2d');
  mrg.drawImage(view, 0, 0);
  mrg.drawImage(patchCanvas, crop.x, crop.y);

  return mrg.getImageData(0, 0, W, H);
}

function runLocalFallback() {
  const w = view.width, h = view.height;
  const src = vctx.getImageData(0, 0, w, h);
  const mdata = mctx.getImageData(0, 0, w, h).data;
  const out = new Uint8ClampedArray(src.data);
  const known = new Uint8Array(w * h);

  for (let i = 0; i < w * h; i++) known[i] = mdata[i * 4 + 3] > 20 ? 0 : 1;

  for (let pass = 0; pass < 60; pass++) {
    let remaining = 0;
    const nextKnown = new Uint8Array(known);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (known[idx]) continue;
        remaining++;
        let r = 0, g = 0, b = 0, cnt = 0;
        const nbs = [idx - 1, idx + 1, idx - w, idx + w];
        for (const n of nbs) {
          if (known[n]) {
            const p = n * 4;
            r += out[p]; g += out[p + 1]; b += out[p + 2]; cnt++;
          }
        }
        if (cnt > 0) {
          const p = idx * 4;
          out[p] = r / cnt; out[p + 1] = g / cnt; out[p + 2] = b / cnt;
          nextKnown[idx] = 1;
        }
      }
    }
    known.set(nextKnown);
    if (!remaining) break;
  }
  return new ImageData(out, w, h);
}

async function removeObject() {
  if ($('#removeBtn').disabled) return;
  S.busy = true; wrap.classList.add('busy'); ring.style.display = 'none'; ui();
  await tick();
  try {
    let data;
    try {
      data = await runLamaONNX();
    } catch (onnxErr) {
      console.warn('ONNX fallback triggered:', onnxErr);
      $('#hint').textContent = 'Applying fast local cleanup...';
      await tick();
      data = runLocalFallback();
    }
    vctx.putImageData(data, 0, 0);
    S.cur = data; S.edited = true;
    clearMask(false); push(); setCmp(true);
    toast('Done. Drag the handle to compare.');
  } catch (err) {
    console.error(err);
    toast('Removal failed. ' + err.message, true);
  } finally {
    S.busy = false; wrap.classList.remove('busy'); ui();
  }
}
$('#removeBtn').onclick = removeObject;
$('#rights').onchange = ui;

/* ---------- 8. Compare slider, export, modals ---------- */
function setCmp(on) { S.cmp = on; wrap.classList.toggle('cmp', on); if (on) setPos(.5); ring.style.display = 'none'; ui(); }
function setPos(f) { f = Math.max(0, Math.min(1, f)); wrap.style.setProperty('--pos', f * 100 + '%'); $('#handle').setAttribute('aria-valuenow', Math.round(f * 100)); }
const posFrom = e => { const r = wrap.getBoundingClientRect(); setPos((e.clientX - r.left) / r.width); };
let sliding = false;
wrap.addEventListener('pointerdown', e => { if (!S.cmp) return; sliding = true; wrap.setPointerCapture(e.pointerId); posFrom(e); });
wrap.addEventListener('pointermove', e => { if (sliding) posFrom(e); });
['pointerup', 'pointercancel'].forEach(t => wrap.addEventListener(t, () => { sliding = false; }));
$('#handle').addEventListener('keydown', e => {
  const cur = parseFloat(getComputedStyle(wrap).getPropertyValue('--pos') || '50') / 100;
  if (e.key === 'ArrowLeft') setPos(cur - .05); if (e.key === 'ArrowRight') setPos(cur + .05);
});
$('#cmpBtn').onclick = () => setCmp(!S.cmp);
$('#dlBtn').onclick = () => view.toBlob(b => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'clearpane-cleaned.png'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}, 'image/png');

const openDoc = key => {                    // legal pages live in #docs (in the HTML source) and open in the dialog
  const src = document.getElementById('d-' + key); if (!src) return;
  $('#dlgBody').innerHTML = src.innerHTML; $('#dlg').showModal(); $('#dlgBody').scrollTop = 0;
  const f = $('#dlgBody form');
  if (f) f.onsubmit = e => {                // no backend needed: opens the visitor's email app
    e.preventDefault(); const v = n => f.elements[n].value.trim();
    location.href = 'mailto:support@clearpane.com?subject=' + encodeURIComponent('[' + v('topic') + '] ' + v('name')) + '&body=' + encodeURIComponent(v('message') + '\n\nReply to: ' + v('email'));
    toast('Opening your email app…');
  };
};
document.querySelectorAll('[data-doc]').forEach(a => a.onclick = e => { e.preventDefault(); openDoc(a.dataset.doc); history.replaceState(null, '', '#' + a.dataset.doc); });
$('#dlgClose').onclick = () => $('#dlg').close();
$('#dlg').addEventListener('close', () => history.replaceState(null, '', location.pathname + location.search));
if (['privacy', 'terms', 'about', 'contact'].includes(location.hash.slice(1))) openDoc(location.hash.slice(1));
$('#dlg').addEventListener('click', e => { if (e.target.id === 'dlg') e.target.close(); });

addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
  if (e.target.tagName === 'INPUT' || e.target.id === 'handle' || !S.has || S.cmp || S.busy) return;
  const k = e.key.toLowerCase();
  if (k === 'b') setTool('brush'); else if (k === 'm') setTool('box');
  else if (k === '[' || k === ']') { S.size = Math.max(5, Math.min(100, S.size + (k === ']' ? 5 : -5))); $('#size').value = S.size; $('#sizeOut').textContent = S.size + ' px'; }
});
ui();