const $ = (id) => document.getElementById(id);
const base = location.pathname.replace(/\/$/, '');
let email = '', shownPdf = '';

async function api(name, body) {
  let r;
  try {
    r = await fetch(`${base}/api/${name}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  } catch { return { status: 0, error: "We couldn't connect. Check your internet and try again." }; }
  const data = await r.json().catch(() => ({ error: 'Something went wrong. Please try again.' }));
  return { ...data, httpStatus: r.status, ok: r.ok };
}

function show(step) {
  for (const id of ['email-step', 'code-step', 'closed-step', 'doc-step']) $(id).hidden = id !== step;
  if (step !== 'doc-step') { $('bar').hidden = true; $('download').hidden = true; }
}
const setError = (form, text = '') => { form.querySelector('.error').textContent = text; };

function onSubmit(form, run) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('button:not(.link)');
    if (button.disabled) return;
    button.disabled = true;
    setError(form);
    try { await run(); } finally { button.disabled = false; }
  });
}

onSubmit($('email-step'), async () => {
  email = $('email').value.trim();
  const r = await api('code', { email });
  if (!r.ok) return setError($('email-step'), r.error);
  $('sent-to').textContent = email;
  $('code').value = '';
  show('code-step');
  $('code').focus();
  waitToResend();
});

let timer;
function waitToResend() {
  const b = $('resend');
  let left = 60;
  clearInterval(timer);
  const tick = () => {
    b.disabled = left > 0;
    b.textContent = left > 0 ? `Send a new code (${left}s)` : 'Send a new code';
    if (left-- <= 0) clearInterval(timer);
  };
  tick();
  timer = setInterval(tick, 1000);
}
$('resend').addEventListener('click', async () => {
  $('resend').disabled = true;
  setError($('code-step'));
  const r = await api('code', { email });
  if (!r.ok) { $('resend').disabled = false; return setError($('code-step'), r.error); }
  waitToResend();
});
$('change').addEventListener('click', () => { setError($('code-step')); show('email-step'); $('email').focus(); });

onSubmit($('code-step'), async () => {
  const r = await api('verify', { email, code: $('code').value });
  if (!r.ok) return setError($('code-step'), r.error);
  await load();
});

async function load() {
  const s = await api('state');
  if (s.httpStatus === 410) { $('closed-text').textContent = s.error; return show('closed-step'); }
  if (!s.ok) {
    show('email-step');
    if (s.httpStatus !== 401) setError($('email-step'), s.error);
    return;
  }
  const signed = s.status === 'signed';
  document.title = `${s.title} · ${s.company}`;
  $('title').textContent = s.title;
  $('consent').textContent = s.consent;
  $('sign-heading').textContent = `Sign this ${s.type}`;
  $('sign-button').textContent = `Sign ${s.type}`;
  $('job-label').textContent = s.individual ? 'Your title (optional)' : 'Your title';
  $('sign').hidden = $('bar').hidden = signed;
  $('download').hidden = false;
  if (signed && $('done').hidden) {
    $('done').textContent = `Signed by ${s.signedBy} on ${new Date(s.signedAt).toLocaleDateString('en-US', { dateStyle: 'long' })}.`;
    $('done').hidden = false;
  }
  show('doc-step');
  const key = new URL(s.pdf, location).pathname;
  if (key !== shownPdf) { shownPdf = key; await render(s.pdf); }
}

async function render(url) {
  const box = $('pages');
  try {
    const pdfjs = await import('/static/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/static/pdf.worker.mjs';
    const pdf = await pdfjs.getDocument({ url }).promise;
    box.replaceChildren();
    const width = Math.min(box.clientWidth * Math.min(devicePixelRatio || 1, 2.5), 1800);
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Page ${n} of ${pdf.numPages}`);
      box.append(canvas);
      await page.render({ canvas, viewport }).promise;
    }
    box.dataset.ready = pdf.numPages;
  } catch (e) {
    console.error(e);
    shownPdf = '';
    const p = document.createElement('p');
    p.className = 'loading';
    p.textContent = "We couldn't show the document here. Use Download PDF above to read it.";
    box.replaceChildren(p);
  }
}

// File links last 15 minutes, so get a fresh one on every click.
$('download').addEventListener('click', async () => {
  const s = await api('state');
  if (s.ok) location.assign(s.download); else load();
});

$('name').addEventListener('input', () => { $('preview').textContent = $('name').value; });
$('jump').addEventListener('click', () => { $('sign').scrollIntoView({ behavior: 'smooth' }); $('name').focus({ preventScroll: true }); });
new IntersectionObserver(([e]) => { $('bar').style.visibility = e.isIntersecting ? 'hidden' : ''; }).observe($('sign'));

onSubmit($('sign'), async () => {
  const r = await api('sign', { name: $('name').value, title: $('job').value, agree: $('agree').checked });
  if (r.httpStatus === 401) { show('email-step'); return setError($('email-step'), 'For your security you were signed out. Please confirm your email again to sign.'); }
  if (r.httpStatus === 409 || r.httpStatus === 410) return load();
  if (!r.ok) return setError($('sign'), r.error);
  $('done').textContent = r.emailed
    ? 'Signed. Thank you! A copy is on its way to your inbox, and you can download it above.'
    : "Signed. Thank you! We couldn't email your copy just now, so please download it above.";
  $('done').hidden = false;
  await load();
  scrollTo({ top: 0 });
  $('done').focus({ preventScroll: true });
});

load();
