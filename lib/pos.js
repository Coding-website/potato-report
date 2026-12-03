/* POS receipt reader: image clean-up, OCR (tesseract.js), and a parser for the printed end-of-shift report. */
(function (root) {
  'use strict';

  // ---------- image clean-up: gray, remove shadows with a blurred background, scale ----------
  async function prep(file, maxSide) {
    maxSide = maxSide || 2400;
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const sc = Math.min(1.6, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * sc), h = Math.round(bmp.height * sc);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data, n = w * h;
    const g = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    // integral image -> box blur = local background
    const W = w + 1;
    const I = new Float64Array(W * (h + 1));
    for (let y = 1; y <= h; y++) {
      let row = 0;
      for (let x = 1; x <= w; x++) {
        row += g[(y - 1) * w + (x - 1)];
        I[y * W + x] = I[(y - 1) * W + x] + row;
      }
    }
    const r = Math.max(18, Math.round(Math.min(w, h) / 40));
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const area = (y1 - y0) * (x1 - x0);
        const bg = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / area;
        let v = (g[y * w + x] / Math.max(bg, 1)) * 255;
        v = (v - 150) * 2.2 + 150;           // lift contrast around the paper level
        v = v < 0 ? 0 : v > 255 ? 255 : v;
        const j = (y * w + x) * 4;
        d[j] = d[j + 1] = d[j + 2] = v; d[j + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }

  // ---------- OCR ----------
  let workerP = null;
  function getWorker(onProgress) {
    if (!workerP) {
      workerP = root.Tesseract.createWorker('eng', 1, {
        workerPath: 'lib/worker.min.js',
        corePath: 'lib/core',
        langPath: 'lib/lang',
        gzip: true,
        logger: (m) => { if (onProgress && m && m.status) onProgress(m); }
      }).then(async (w) => {
        await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
        return w;
      });
      workerP.catch(() => { workerP = null; });
    }
    return workerP;
  }
  async function readImage(file, onProgress) {
    const w = await getWorker(onProgress);
    const cv = await prep(file);
    const r = await w.recognize(cv);
    return r.data.text || '';
  }

  // ---------- parser ----------
  const AMT = /-?\d[\d,]*\.\d{2}(?!\d)/g;
  const toN = (s) => parseFloat(String(s).replace(/,/g, ''));
  function lineParts(line) {
    const amts = line.match(AMT) || [];
    const amount = amts.length ? toN(amts[amts.length - 1]) : null;
    const rest = line.replace(AMT, ' ');
    const ints = (rest.match(/(?<![\d\[.])\d{1,3}(?![\d\]])/g) || []).map(Number);
    return { amount, count: ints.length ? ints[ints.length - 1] : null };
  }
  const TENDER = [
    ['cash', /^[^a-z]*cash\b(?!\s*sales)/i],
    ['grab', /^[^a-z]*grab\s*pay/i],
    ['lineman', /^[^a-z]*line\s*pay/i],
    ['prompay', /^[^a-z]*prompt?\s*pay/i],
    ['shopeefood', /^[^a-z]*shopee\s*food/i],
    ['shopeepay', /^[^a-z]*shopee\s*pay/i],
    ['truemoney', /^[^a-z]*true\s*money/i],
    ['wechat', /^[^a-z]*we\s*chat/i],
    ['visa', /^[^a-z]*visa/i],
    ['master', /^[^a-z]*master/i],
    ['credit', /^[^a-z]*credit\s*card|^[^a-z]*cr[e]?dit\b(?!\s*$)/i]
  ];
  const DELIV = [['grab', /grab.*deliver/i], ['lineman', /line\s*man.*deliver/i], ['shopeefood', /shopee\s*food.*deliver/i]];

  function parsePOS(text) {
    const lines = String(text).split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const out = { tenders: {}, net: null, tenderTotal: null, ta: null, voided: null, delivery: {}, notes: [] };
    let sec = '';
    for (const line of lines) {
      const l = line.toLowerCase();
      if (/tender\s*report/.test(l)) sec = 'tender';
      else if (/disc\s*&?\s*promo|price\s*promotion/.test(l)) sec = 'promo';
      else if (/sales\s*mode/.test(l)) sec = 'mode';
      else if (/delivery\s*mode/.test(l)) sec = 'dmode';
      else if (/cashier\s*stat/.test(l)) sec = 'cashier';
      const p = lineParts(line);

      if (/^net\s*sales\s*$|^net\s*sales\s+-?\d/.test(l) && !/inc|exc/.test(l) && p.amount !== null && out.net === null) out.net = p.amount;
      if (/tender\s*total/.test(l) && p.amount !== null) out.tenderTotal = p.amount;
      if (/net\s*tender/.test(l) && p.amount !== null && out.tenderTotal === null) out.tenderTotal = p.amount;

      if (sec === 'tender') {
        for (const [k, re] of TENDER) {
          if (re.test(line) && !/total|over\s*credit|net\s*tender/.test(l)) {
            if (!out.tenders[k]) out.tenders[k] = { c: k === 'cash' ? null : p.count, a: p.amount };
            break;
          }
        }
      }
      if (sec === 'mode' && /take\s*-?\s*away/.test(l) && out.ta === null && p.count !== null) out.ta = p.count;
      if (sec === 'dmode') {
        for (const [k, re] of DELIV) if (re.test(line) && !out.delivery[k]) out.delivery[k] = { c: p.count, a: p.amount };
      }
      if (/void(ed)?\s*bill/.test(l) && (!out.voided || (/voided/.test(l) && out.voided.fallback))) {
        out.voided = { c: p.count === null ? 0 : p.count, a: p.amount === null ? 0 : p.amount, fallback: !/voided/.test(l) };
      }
    }
    return out;
  }

  // Turn parsed data into form values and a short list of findings. Missing/garbled numbers are repaired from totals.
  function toFields(p) {
    const f = {}, msgs = [];
    const T = p.tenders;
    const total = p.tenderTotal !== null ? p.tenderTotal : p.net;
    const keys = Object.keys(T);
    if (!keys.length) return { f, msgs: ['ไม่พบตาราง Tender Report ในรูปนี้ ลองถ่ายให้เห็นทั้งใบ ไม่มีเงาและไม่เอียง'], ok: false };
    const others = keys.filter((k) => k !== 'cash');
    const sumOthers = others.reduce((s, k) => s + (T[k].a || 0), 0);
    let cash = T.cash ? T.cash.a : null;
    if (total !== null) {
      const calc = Math.round((total - sumOthers) * 100) / 100;
      if (cash === null || Math.abs(cash - calc) > 0.5) {
        if (calc >= 0) {
          msgs.push('ยอด Cash ในรูปอ่านไม่ชัด ใช้ค่าที่คำนวณจากยอดรวม (' + calc.toLocaleString('en-US') + ') ตรวจเทียบกับรูปอีกครั้ง');
          cash = calc;
        }
      }
    }
    if (cash !== null) f['cash-a'] = cash;
    others.forEach((k) => {
      if (T[k].a !== null) f[k + '-a'] = T[k].a;
      let c = T[k].c;
      const dm = p.delivery[k];
      if ((c === null || c > 500) && dm && dm.c !== null) c = dm.c;
      if (c !== null && c <= 500) f[k + '-c'] = c;
    });
    if (p.ta !== null) f.ta = p.ta;
    if (p.voided) {
      f['void-c'] = p.voided.c; f['void-a'] = p.voided.a;
      if (p.voided.c || p.voided.a) msgs.push('พบบิล Void ' + p.voided.c + ' บิล ' + p.voided.a.toLocaleString('en-US') + ' บาท เลข 0 กับ 3 อ่านสลับกันได้ ตรวจกับรูปและกรอกเหตุผลเอง');
    }
    const sum = (cash || 0) + sumOthers;
    const ok = total !== null && Math.abs(sum - total) <= 0.5;
    if (!ok && total !== null) msgs.push('ผลรวมช่องชำระเงิน ' + sum.toLocaleString('en-US') + ' ไม่ตรงกับยอดรวมในใบ ' + total.toLocaleString('en-US') + ' ตรวจตัวเลขแต่ละช่องกับรูป');
    others.forEach((k) => { if (T[k].c === null && !(f[k + '-c'] !== undefined)) msgs.push('จำนวนบิลของ ' + k + ' อ่านไม่ได้ กรอกเอง'); });
    if (p.ta === null) msgs.push('อ่านจำนวนบิล Take Away ไม่ได้ กรอกเอง');
    return { f, msgs, ok, net: p.net, total };
  }

  root.POS = { prep, readImage, parsePOS, toFields };
  if (typeof module !== 'undefined') module.exports = root.POS;
})(typeof window !== 'undefined' ? window : globalThis);
