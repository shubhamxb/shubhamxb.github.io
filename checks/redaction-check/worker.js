import * as E from './engine.mjs';
let ready, bytes, pass = '';
onmessage = async ({ data: m }) => {
  try {
    ready ||= fetch(new URL('./lib/pdfium.wasm', import.meta.url)).then(r => { if (!r.ok) throw Error('the checker did not load'); return r.arrayBuffer() }).then(E.start); await ready;
    if (m.file) { bytes = new Uint8Array(m.file); pass = m.pass || ''; const r = await E.check(bytes, pass, (i, n) => postMessage({ at: i / n, i, n, id: m.id })); postMessage({ done: r, id: m.id }) }
    if (m.page) { const p = E.picture(bytes, m.page, pass); postMessage({ page: m.page, W: p.W, H: p.H, A: p.A, id: m.id }, [p.A.buffer]) }
  } catch (e) { postMessage({ bad: e.code === 4 ? 'locked' : e.message, id: m.id }) }
};
