// engine.mjs : is the blacked-out text in a pdf really gone? the same method as redaction-check/scripts/check.py, with the same pdf engine (PDFium). change both, test both.
import { init } from './lib/index.browser.js';
const K = 150 / 72, SEEN = 40, ANNOT = 1, IMAGE = 3, FORM = 5, REDACT = 28;
export const WHY = { covered: 'Under a box', same: 'White on white, or under a white box', outside: 'Outside the visible page', picture: 'A picture that goes on under a box', mark: 'A redaction mark that was never applied', old: 'Only in an earlier version kept inside the file' };
const word = /[\p{L}\p{N}_]/u;
export const mask = t => t.replace(/[\p{L}\p{N}_]+/gu, w => { const c = [...w]; return c.length > 3 ? c.slice(0, 2).join('') + '*'.repeat(c.length - 2) : '*'.repeat(c.length) });
let P, M;
export async function start(wasmBinary) { P = await init({ wasmBinary }); P.PDFiumExt_Init(); M = P.pdfium }
const mem = (n, f) => { const p = M.wasmExports.malloc(n); try { return f(p) } finally { M.wasmExports.free(p) } };
const dbl = p => M.getValue(p, 'double'), int = p => M.getValue(p, 'i32');

function open(bytes, password = '') {
  const p = M.wasmExports.malloc(bytes.length); M.HEAPU8.set(bytes, p); const d = P.FPDF_LoadMemDocument(p, bytes.length, password);
  if (!d) { const e = P.FPDF_GetLastError(); M.wasmExports.free(p); throw Object.assign(Error(e === 4 ? 'locked' : 'not a pdf'), { code: e }) }
  return { d, close() { P.FPDF_CloseDocument(d); M.wasmExports.free(p) } };
}
function lines(chars) {      // letters that follow each other in the file, joined into words and lines
  const out = [];
  for (const [i, c, b] of chars) {
    const o = out.at(-1), p = o?.now;
    if (p && i - o.last <= 3 && Math.min(Math.max(b[1], p[1]) - Math.min(b[3], p[3]), Math.max(b[0], p[0]) - Math.min(b[2], p[2])) < 3) { o.text += (i - o.last > 1 ? ' ' : '') + c; o.last = i; o.now = b; o.box = [Math.min(o.box[0], b[0]), Math.min(o.box[1], b[1]), Math.max(o.box[2], b[2]), Math.max(o.box[3], b[3])] }
    else out.push({ text: c, last: i, now: b, box: [...b] });
  }
  return out.filter(o => word.test(o.text));
}
function words(tp, dev, G, W, H) {
  const dark = [], same = [], away = [], n = P.FPDFText_CountChars(tp);
  mem(32, q => { for (let i = 0; i < n; i++) {
    const c = String.fromCodePoint(P.FPDFText_GetUnicode(tp, i) || 32); if (!c.trim() || /\p{C}/u.test(c)) continue;
    P.FPDFText_GetCharBox(tp, i, q, q + 8, q + 16, q + 24); const a = dev(dbl(q), dbl(q + 16)), b = dev(dbl(q + 8), dbl(q + 24)), x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]), box = [x0, y0, x1, y1];
    if (x1 - x0 < 1 && y1 - y0 < 1) continue;
    if (x1 <= 0 || y1 <= 0 || x0 >= W || y0 >= H) { away.push([i, c, box]); continue }
    let lo = 255, hi = 0, s = 0, m = 0; for (let y = Math.max(0, y0 - 1); y < Math.min(H, y1 + 2); y++) for (let x = Math.max(0, x0 - 1); x < Math.min(W, x1 + 2); x++) { const v = G[y * W + x]; lo = Math.min(lo, v); hi = Math.max(hi, v); s += v; m++ }
    if (hi - lo < SEEN) (s / m < 250 ? dark : same).push([i, c, box]);
  } });
  return [['covered', dark], ['same', same], ['outside', away]].flatMap(([k, v]) => lines(v).map(q => ({ what: k, text: q.text, box: q.box })));
}
function pictures(doc, page, dev, G, W, H) {      // a flat dark block on the page where the picture itself shows something else
  if (P.FPDFPage_GetRotation(page)) return []; const out = [];
  for (let k = 0, n = P.FPDFPage_CountObjects(page); k < n; k++) {
    const o = P.FPDFPage_GetObject(page, k); if (P.FPDFPageObj_GetType(o) !== IMAGE) continue;
    const r = mem(16, q => P.FPDFPageObj_GetBounds(o, q, q + 4, q + 8, q + 12) && [0, 4, 8, 12].map(z => M.getValue(q + z, 'float'))); if (!r) continue;
    const [x0, y0] = dev(r[0], r[3]), [x1, y1] = dev(r[2], r[1]), w = x1 - x0, h = y1 - y0; if (w < 8 || h < 8) continue;
    const bm = P.FPDFImageObj_GetRenderedBitmap(doc, page, o); if (!bm) continue; const bw = P.FPDFBitmap_GetWidth(bm), bh = P.FPDFBitmap_GetHeight(bm), st = P.FPDFBitmap_GetStride(bm), at = P.FPDFBitmap_GetBuffer(bm), S = M.HEAPU8.slice(at, at + st * bh); P.FPDFBitmap_Destroy(bm);
    const raw = (x, y) => { const i = Math.min(bh - 1, ((y - y0 + .5) * bh / h) | 0) * st + Math.min(bw - 1, ((x - x0 + .5) * bw / w) | 0) * 4; return S[i + 3] > 128 ? (S[i] + S[i + 1] + S[i + 2]) / 3 : 255 };
    const ax = Math.max(0, x0), ay = Math.max(0, y0), cw = Math.min(W, x1) - ax, ch = Math.min(H, y1) - ay; if (cw < 12 || ch < 6) continue; let F = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const v = G[(y + ay) * W + x + ax]; if (v >= 90) continue; let lo = 255, hi = 0; for (let j = Math.max(0, y - 2); j <= Math.min(ch - 1, y + 2); j++) for (let i = Math.max(0, x - 2); i <= Math.min(cw - 1, x + 2); i++) { const g = G[(j + ay) * W + i + ax]; if (g < lo) lo = g; if (g > hi) hi = g } F[y * cw + x] = hi - lo < 6 }
    for (let t = 0; t < 2; t++) { const N = new Uint8Array(cw * ch); for (let y = 1; y < ch - 1; y++) for (let x = 1; x < cw - 1; x++) { const i = y * cw + x; N[i] = F[i] & F[i - 1] & F[i + 1] & F[i - cw] & F[i + cw] } F = N }
    for (let s = 0; s < F.length; s++) if (F[s]) {
      const q = [s]; F[s] = 0; let a = cw, b = ch, c = 0, d = 0; for (let z = 0; z < q.length; z++) { const i = q[z], x = i % cw, y = (i / cw) | 0; a = Math.min(a, x); c = Math.max(c, x + 1); b = Math.min(b, y); d = Math.max(d, y + 1); for (const j of [x && i - 1, x < cw - 1 && i + 1, i - cw, i + cw]) if (j > 0 && F[j]) { F[j] = 0; q.push(j) } }
      if (c - a < 12 || d - b < 6 || q.length < .85 * (c - a) * (d - b)) continue; const sd = f => { let u = 0, v = 0; for (const i of q) { const g = f(i % cw + ax, ((i / cw) | 0) + ay); u += g; v += g * g } u /= q.length; return Math.sqrt(Math.max(0, v / q.length - u * u)) };
      if (sd((x, y) => G[y * W + x]) < 6 && sd(raw) > 18) out.push({ what: 'picture', text: '', box: [ax + a - 4, ay + b - 4, ax + c + 4, ay + d + 4] });
    }
  }
  return out;
}
function marks(page, dev) {
  const out = []; for (let i = 0; i < P.FPDFPage_GetAnnotCount(page); i++) { const a = P.FPDFPage_GetAnnot(page, i); if (P.FPDFAnnot_GetSubtype(a) === REDACT) mem(16, q => { P.FPDFAnnot_GetRect(a, q); const [l, t, r, b] = [0, 4, 8, 12].map(z => M.getValue(q + z, 'float')), u = dev(l, t), v = dev(r, b); out.push({ what: 'mark', text: '', box: [Math.min(u[0], v[0]), Math.min(u[1], v[1]), Math.max(u[0], v[0]), Math.max(u[1], v[1])] }) }); P.FPDFPage_CloseAnnot(a) } return out;
}
const text = tp => { const n = P.FPDFText_CountChars(tp); return n < 1 ? '' : mem(2 * n + 2, q => { P.FPDFText_GetText(tp, 0, n, q); return M.UTF16ToString(q) }) };
function bag(d) { const S = new Set; for (let i = 0; i < P.FPDF_GetPageCount(d); i++) { const g = P.FPDF_LoadPage(d, i), t = P.FPDFText_LoadPage(g); for (const w of text(t).match(/[\p{L}\p{N}_]{2,}/gu) || []) S.add(w); P.FPDFText_ClosePage(t); P.FPDF_ClosePage(g) } return S }

/** bytes of a pdf → {pages, finds, picturesOnly, attached, details}. `each(i, n)` hears how far it is. */
export async function check(bytes, password = '', each = () => {}) {
  const D = open(bytes, password), d = D.d, finds = [], n = P.FPDF_GetPageCount(d); let only = 0;
  try {
    for (let i = 0; i < n; i++) {
      await each(i, n); const v = view(d, i), { page, G, W, H, dev } = v, tp = P.FPDFText_LoadPage(page);
      try { const got = [...words(tp, dev, G, W, H), ...pictures(d, page, dev, G, W, H), ...marks(page, dev)]; finds.push(...got.map(f => ({ page: i + 1, ...f }))); if (!text(tp).trim() && G.some(x => x < 200)) only++ } finally { P.FPDFText_ClosePage(tp); P.FPDF_ClosePage(page) }
    }
    const ends = []; for (let i = 0; i < bytes.length - 4; i++) if (bytes[i] === 37 && bytes[i + 1] === 37 && bytes[i + 2] === 69 && bytes[i + 3] === 79 && bytes[i + 4] === 70) ends.push(i + 5);
    if (ends.length > 1) { const now = bag(d); let last; for (const e of ends.slice(0, -1).slice(-6)) try { const o = open(bytes.slice(0, e), password), gone = [...bag(o.d)].filter(w => !now.has(w)); o.close(); if (gone.length) last = gone } catch {} if (last) finds.push({ page: 0, what: 'old', text: last.sort().slice(0, 60).join(' '), box: null }) }
    const details = {}; for (const k of ['Title', 'Author', 'Subject', 'Keywords']) { const z = P.FPDF_GetMetaText(d, k, 0, 0); if (z > 2) details[k] = mem(z, q => { P.FPDF_GetMetaText(d, k, q, z); return M.UTF16ToString(q) }) }
    return { pages: n, finds, picturesOnly: only, attached: P.FPDFDoc_GetAttachmentCount(d), oldForm: [2, 3].includes(P.FPDF_GetFormType(d)), details };
  } finally { D.close() }
}
function view(d, i) {
  const page = P.FPDF_LoadPage(d, i); if (!page) throw Error('a page is broken'); const pw = P.FPDF_GetPageWidthF(page), ph = P.FPDF_GetPageHeightF(page), W = Math.ceil(pw * K), H = Math.ceil(ph * K); if (W * H > 6e7) { P.FPDF_ClosePage(page); throw Error('a page is too large') }
  const bm = P.FPDFBitmap_Create(W, H, 0); P.FPDFBitmap_FillRect(bm, 0, 0, W, H, 0xffffffff); P.FPDF_RenderPageBitmap(bm, page, 0, 0, W, H, 0, ANNOT); const at = P.FPDFBitmap_GetBuffer(bm), st = P.FPDFBitmap_GetStride(bm), B = M.HEAPU8.slice(at, at + st * H); P.FPDFBitmap_Destroy(bm);
  const G = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const j = y * st + x * 4; G[y * W + x] = (B[j + 2] * 299 + B[j + 1] * 587 + B[j] * 114) / 1000 }
  return { page, W, H, G, B, st, dev: (x, y) => mem(8, q => { P.FPDF_PageToDevice(page, 0, 0, W, H, 0, x, y, q, q + 4); return [int(q), int(q + 4)] }) };
}
/** one page as rgba pixels, for showing */
export function picture(bytes, i, password = '') { const D = open(bytes, password); try { const { page, W, H, B, st } = view(D.d, i - 1), A = new Uint8ClampedArray(W * H * 4); P.FPDF_ClosePage(page); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = (y * W + x) * 4, b = y * st + x * 4; A[a] = B[b + 2]; A[a + 1] = B[b + 1]; A[a + 2] = B[b]; A[a + 3] = 255 } return { W, H, A } } finally { D.close() } }
