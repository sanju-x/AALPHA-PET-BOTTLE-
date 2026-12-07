/* Shared helpers for every page. Plain script; exposes window.Platform. */
(function () {
  const cfg = window.PLATFORM_CONFIG || {};
  const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cfg.SUPABASE_URL || '') &&
    !!cfg.SUPABASE_PUBLISHABLE_KEY && !/PASTE_|YOUR_/i.test(cfg.SUPABASE_PUBLISHABLE_KEY);
  let db = null;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const digits = (s) => String(s ?? '').replace(/\D/g, '');
  const fmtDate = (d) => { if (!d) return '—'; const [y, m, dd] = String(d).slice(0, 10).split('-'); return `${dd}-${m}-${y}`; };
  const fmtDateTime = (d) => d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never';
  const todayISO = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const addMonths = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
  const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const waLink = (num, text) => `https://wa.me/${digits(num)}?text=${encodeURIComponent(text)}`;
  const slugify = (s) => String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

  function client() {
    if (!configured) throw new Error('Setup needed: open assets/js/config.js and paste your Supabase publishable key.');
    if (!db) db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY,
      { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
    return db;
  }
  function msg(id, text, kind) { const el = $(id); if (!el) { console.error('Missing element', id, text); return; } el.textContent = text; el.className = 'msg' + (kind ? ' ' + kind : ''); el.classList.toggle('hidden', !text); }
  function toast(text, err) {
    let box = $('toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = text; box.appendChild(t);
    setTimeout(() => t.remove(), err ? 7000 : 3500);
  }
  async function copy(text, label = 'Copied') {
    try { await navigator.clipboard.writeText(text); toast(label); }
    catch { window.prompt('Copy this text:', text); }
  }
  /** Call an Edge Function with the signed-in user's token. Never hides errors. */
  async function callFn(name, payload) {
    const { data: { session } } = await client().auth.getSession();
    if (!session) throw new Error('Your session expired. Please sign in again.');
    let res;
    try {
      res = await fetch(`${cfg.SUPABASE_URL}/functions/v1/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(payload || {}),
      });
    } catch (e) {
      throw new Error(`Could not reach the server function "${name}". It is probably not deployed yet (see README step 4), or you are offline.`);
    }
    const text = await res.text(); let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!res.ok) throw new Error((data && data.error) || (res.status === 404 ? `Function "${name}" is not deployed.` : `Server error ${res.status}.`));
    return data;
  }
  /** Open a modal; returns { el, close }. */
  function modal(html, wide) {
    const ov = document.createElement('div'); ov.className = 'overlay';
    ov.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true"><button class="x" aria-label="Close">&times;</button>${html}</div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    ov.querySelector('.x').onclick = close; document.addEventListener('keydown', onKey);
    document.body.appendChild(ov); return { el: ov.querySelector('.modal'), close };
  }
  function bindPwToggle(root) {
    (root || document).querySelectorAll('.pw button').forEach((b) => b.onclick = () => {
      const i = b.parentElement.querySelector('input'); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.textContent = show ? 'Hide' : 'Show';
    });
  }
  const PW_RULE = 'At least 10 characters with a letter and a number.';
  const pwOk = (p, min = 10) => p.length >= min && p.length <= 72 && /[A-Za-z]/.test(p) && /[0-9]/.test(p);
  function friendlyAuthError(e) {
    const m = (e && e.message) || String(e);
    if (/invalid login credentials/i.test(m)) return 'Incorrect email or password.';
    if (/email not confirmed/i.test(m)) return 'This email is not confirmed. Ask the admin to resend your login.';
    if (/banned|disabled/i.test(m)) return 'This login has been disabled. Please contact the admin.';
    if (/rate limit|too many/i.test(m)) return 'Too many attempts. Please wait a few minutes and try again.';
    if (/failed to fetch|networkerror/i.test(m)) return 'Cannot reach the server. Check your internet connection and the Supabase URL in config.js.';
    return m;
  }
  function contactHtml(c) {
    c = c || {}; const out = [];
    if (c.name) out.push(`<strong>${esc(c.name)}</strong>`);
    if (c.phone) out.push(`<a href="tel:${esc(digits(c.phone) ? '+' + digits(c.phone) : '')}">&#9990; ${esc(c.phone)}</a>`);
    if (c.whatsapp) out.push(`<a href="${esc(waLink(c.whatsapp, 'Hello, I need help with my account.'))}" target="_blank" rel="noopener">WhatsApp ${esc(c.whatsapp)}</a>`);
    if (c.email) out.push(`<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`);
    return out.length ? out.join('<br>') : 'Please contact the administrator.';
  }
  window.Platform = { cfg, configured, $, esc, digits, fmtDate, fmtDateTime, todayISO, addDays, addMonths, debounce, waLink, slugify,
    client, msg, toast, copy, callFn, modal, bindPwToggle, PW_RULE, pwOk, friendlyAuthError, contactHtml };
})();
