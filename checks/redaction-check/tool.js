import { WHY, mask } from './engine.mjs';
const $ = s => document.querySelector(s), art = $('#art'), g = art.getContext('2d'), say = $('#say'), more = $('#more'), list = $('#places'), bar = $('#bar'), show = $('#show');
let w, id = 0, R, page = 1, open = false, name = '', keep, pic;
const work = () => { if (w) return w; w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.onmessage = hear; w.onerror = () => { stop(); say.textContent = 'The checker didn’t load. Try again, or use another browser.' }; return w };
const stop = () => { bar.hidden = true; document.body.classList.remove('busy') };
function start(buf, n, pass) { id++; keep = buf.slice(0); name = n; R = null; open = false; show.hidden = true; $('#lock').hidden = true; list.replaceChildren(); more.textContent = ''; $('#name').textContent = n; say.textContent = 'Checking…'; bar.hidden = false; bar.value = 0; document.body.classList.add('busy'); work().postMessage({ file: buf, id, pass }, [buf]) }
function hear({ data: m }) {
  if (m.id !== id) return;
  if ('at' in m) { bar.value = m.at; if (m.n > 3) say.textContent = `Checking page ${m.i + 1} of ${m.n}…`; return }
  if (m.bad) { stop(); if (m.bad === 'locked') { say.textContent = 'This PDF is locked. Type its password.'; $('#lock').hidden = false; $('#pw').focus() } else say.textContent = m.bad === 'not a pdf' ? 'That file isn’t a PDF we can open.' : `We couldn’t finish: ${m.bad}. This is not a pass.`; return }
  if (m.done) {
    stop(); R = m.done; const n = R.finds.length, extra = [];
    say.textContent = n ? `Don’t send it yet. ${n === 1 ? 'One place is' : n + ' places are'} still in the file.` : R.picturesOnly === R.pages ? 'These pages are only pictures, so there are no words to check.' : 'Nothing hidden was found.';
    if (R.picturesOnly && R.picturesOnly < R.pages) extra.push(`${R.picturesOnly} of ${R.pages} pages are only a picture. Read those yourself.`); if (R.attached) extra.push(`${R.attached} file(s) attached inside. We didn’t open them.`); if (R.oldForm) extra.push('It’s an old kind of form, and some of its fields don’t show here.');
    const d = Object.entries(R.details).map(([k, v]) => `${k}: ${v}`); if (d.length) extra.push('Anyone can also read its details. ' + d.join(', ') + '.'); if (!n) extra.push('We can’t know which words you meant to remove, and we don’t read words in pictures.'); more.textContent = extra.join(' ');
    show.hidden = !R.finds.some(f => f.text); fill(); go(R.finds.find(f => f.page)?.page || 1);
  }
  if (m.page) { pic = m; page = m.page; draw() }
}
function fill() { show.textContent = open ? 'Hide the words' : 'Show the words'; list.replaceChildren(...R.finds.slice(0, 200).map(f => { const l = document.createElement('li'), b = document.createElement('button'), a = document.createElement('span'), c = document.createElement('span'); b.type = 'button'; a.textContent = f.text ? (open ? f.text : mask(f.text)) : WHY[f.what]; c.textContent = f.page ? `page ${f.page}` : 'old version'; b.title = WHY[f.what]; if (f.text) { const s = document.createElement('small'); s.textContent = WHY[f.what]; a.append(s) } b.append(a, c); b.onclick = () => { if (f.page) { go(f.page); if (innerWidth < 821) art.scrollIntoView({ block: 'center' }) } }; l.append(b); return l })) }
const go = p => work().postMessage({ page: p, id });
function draw() {
  art.width = pic.W; art.height = pic.H; g.putImageData(new ImageData(pic.A, pic.W, pic.H), 0, 0); const F = R.finds.filter(f => f.page === page && f.box);
  for (const f of F) { const [a, b, c, d] = f.box, x = a - 5, y = b - 5, W = c - a + 10, H = d - b + 10; if (open && f.text) { g.fillStyle = '#ffd9cf'; g.fillRect(x, y, W, H); g.fillStyle = '#8c1c08'; let z = Math.min(H * .72, 40); g.font = `600 ${z}px F, sans-serif`; const t = g.measureText(f.text).width; if (t > W - 8) { z *= (W - 8) / t; g.font = `600 ${z}px F, sans-serif` } g.textBaseline = 'middle'; g.fillText(f.text, x + 4, y + H / 2) } g.strokeStyle = '#d3260b'; g.lineWidth = 4; g.strokeRect(x, y, W, H) }
  art.setAttribute('aria-label', `Page ${page} of ${name}, with ${F.length} place(s) marked`); document.body.dataset.done = id;
}
show.onclick = () => { open = !open; fill(); draw() };
const take = async f => { if (!f) return; if (f.size > 1.5e8) { say.textContent = 'That file is over 150 MB, which is too much for a browser.'; return } start(await f.arrayBuffer(), f.name) };
$('#file').onchange = e => { take(e.target.files[0]); e.target.value = '' };
$('#try').onclick = async () => { say.textContent = 'Loading our sample…'; try { start(await (await fetch(new URL('./sample.pdf', import.meta.url))).arrayBuffer(), 'our sample.pdf') } catch { say.textContent = 'The sample didn’t load.' } };
$('#lock').onsubmit = e => { e.preventDefault(); start(keep, name, $('#pw').value) };
let deep = 0; addEventListener('dragenter', e => { e.preventDefault(); deep++; document.body.classList.add('over') }); addEventListener('dragleave', () => { if (!--deep) document.body.classList.remove('over') }); addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); deep = 0; document.body.classList.remove('over'); take(e.dataTransfer.files[0]) });
