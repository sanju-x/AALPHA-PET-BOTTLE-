(async function () {
  const P = window.Platform, $ = P.$, esc = P.esc;
  const FN = 'manage-company-admin';
  let db, rows = [], view = 'overview';
  const origin = location.origin;
  const publicUrl = (slug) => `${origin}/?company=${encodeURIComponent(slug)}`;
  const loginUrl = () => `${origin}/login/`;

  function boot(text, err) { $('boot').classList.remove('hidden'); $('app').classList.add('hidden'); const m = $('bootMsg'); m.textContent = text; m.className = 'msg' + (err ? ' err' : ''); }
  function globalErr(e) { console.error(e); const g = $('globalMsg'); g.textContent = e.message || String(e); g.classList.remove('hidden'); }
  const clearErr = () => $('globalMsg').classList.add('hidden');

  // ---------- statuses ----------
  const isSoon = (c) => c.status === 'active' && c.days_left !== null && c.days_left >= 0 && c.days_left <= 30;
  const LABEL = { active: 'Active', expired: 'Expired', suspended: 'Suspended', disabled: 'Website off', not_started: 'Not started', soon: 'Expiring soon' };
  function badge(c) { const k = isSoon(c) ? 'soon' : c.status; return `<span class="badge ${k}">${LABEL[k]}</span>`; }
  function validityText(c) {
    const range = `${P.fmtDate(c.valid_from)} → ${c.valid_until ? P.fmtDate(c.valid_until) : 'No expiry'}`;
    let note = ''; if (c.valid_until) note = c.days_left < 0 ? `expired ${-c.days_left} day(s) ago` : c.days_left === 0 ? 'expires today' : `${c.days_left} day(s) left`;
    return `${range}<small>${note}</small>`;
  }

  // ---------- data ----------
  async function load() {
    clearErr();
    try { const out = await P.callFn(FN, { action: 'list' }); rows = out.companies; renderAll(); }
    catch (e) { globalErr(e); }
  }
  function renderAll() { renderStats(); renderSoon(); renderTable(); }
  function renderStats() {
    const n = (f) => rows.filter(f).length;
    const cards = [['Total companies', rows.length], ['Active', n((c) => c.status === 'active')], ['Suspended', n((c) => c.status === 'suspended')],
      ['Expired', n((c) => c.status === 'expired')], ['Expiring in 30 days', n(isSoon)], ['Owner accounts', n((c) => c.owner)]];
    $('stats').innerHTML = cards.map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('');
  }
  function renderSoon() {
    const s = rows.filter(isSoon).sort((a, b) => a.days_left - b.days_left);
    $('soon').innerHTML = s.length ? s.map((c) => `<div class="list-item"><div class="grow"><strong>${esc(c.name)}</strong><small class="hint"> ${esc(c.slug)}</small><br><span class="hint">Expires ${P.fmtDate(c.valid_until)} · ${c.days_left} day(s) left</span></div><button class="btn sm" data-manage="${c.id}">Manage</button></div>`).join('')
      : '<p class="hint">No companies are expiring in the next 30 days.</p>';
    $('soon').querySelectorAll('[data-manage]').forEach((b) => b.onclick = () => openManage(b.dataset.manage));
  }
  function renderTable() {
    const q = $('q').value.trim().toLowerCase(), f = $('statusFilter').value;
    const list = rows.filter((c) => {
      if (q && !`${c.name} ${c.slug} ${c.owner ? c.owner.email : ''}`.toLowerCase().includes(q)) return false;
      if (!f) return true; if (f === 'soon') return isSoon(c); if (f === 'other') return ['disabled', 'not_started'].includes(c.status); return c.status === f;
    });
    $('rows').innerHTML = list.map((c) => `<tr>
      <td><strong>${esc(c.name)}</strong><small>${esc(c.slug)} · ${c.product_count} product(s)</small></td>
      <td>${c.owner ? `${esc(c.owner.name || '—')}<small>${esc(c.owner.email || '')}${c.owner.disabled ? ' · login disabled' : ''}</small>` : '<small>No owner</small>'}</td>
      <td>${badge(c)}</td><td>${validityText(c)}</td><td>${P.fmtDate(c.created_at)}</td>
      <td><div class="row"><button class="btn sm" data-manage="${c.id}">Manage</button><button class="btn sm sec" data-copy="${esc(publicUrl(c.slug))}">Copy link</button></div></td></tr>`).join('')
      || `<tr><td colspan="6" class="hint" style="padding:22px">${rows.length ? 'No companies match your search.' : 'No companies yet. Click “Create company”.'}</td></tr>`;
    $('rows').querySelectorAll('[data-manage]').forEach((b) => b.onclick = () => openManage(b.dataset.manage));
    $('rows').querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => P.copy(b.dataset.copy, 'Public link copied'));
  }

  // ---------- create ----------
  function shareText(name, slug, email, pw, link) {
    return `${name} — your website account\n\nSign-in page: ${loginUrl()}\nLogin email: ${email}\n` +
      (pw ? `Temporary password: ${pw}\n(You will be asked to choose your own password at first sign-in.)\n` : `Set your password using this one-time link:\n${link}\n`) +
      `\nYour public website: ${publicUrl(slug)}`;
  }
  function openCreate() {
    const today = P.todayISO();
    const m = P.modal(`<h2>Create company &amp; owner login</h2>
      <form id="cf" novalidate><div class="grid2">
        <div class="field"><label>Business name *</label><input id="c_name" maxlength="120" required></div>
        <div class="field"><label>Public link ID *</label><input id="c_slug" maxlength="40" required><div class="hint" id="c_prev"></div></div>
        <div class="field"><label>Owner name *</label><input id="c_owner" maxlength="100" required></div>
        <div class="field"><label>Owner email / login ID *</label><input id="c_email" type="email" required></div>
        <div class="field full"><label>How does the owner get access?</label>
          <label style="font-weight:600"><input type="radio" name="mode" value="password" checked> Temporary password (owner changes it at first sign-in)</label>
          <label style="font-weight:600"><input type="radio" name="mode" value="invite"> Secure invitation link (owner sets their own password; no email setup needed)</label></div>
        <div class="field full" id="pwBox"><label>Temporary password *</label><div class="row"><div class="pw" style="flex:1;min-width:200px"><input id="c_pw" type="password" autocomplete="new-password"><button type="button">Show</button></div><button type="button" class="btn sec" id="gen">Generate</button></div><div class="hint">${esc(P.PW_RULE)}</div></div>
        <div class="field"><label>Validity start *</label><input id="c_from" type="date" value="${today}" required></div>
        <div class="field"><label>Validity expiry</label><input id="c_until" type="date" value="${P.addMonths(today, 12)}"><div class="hint">Leave blank for no expiry.</div></div>
      </div><div class="row"><button class="btn" id="c_go" type="submit">Create company</button><button class="btn ghost" type="button" id="c_cancel">Cancel</button></div></form>
      <div id="c_msg" class="msg hidden" role="alert"></div>`);
    const el = m.el, g = (id) => el.querySelector('#' + id); P.bindPwToggle(el);
    let slugTouched = false;
    const prev = () => { g('c_prev').textContent = g('c_slug').value ? `Website: ${publicUrl(g('c_slug').value)}` : ''; };
    g('c_name').oninput = () => { if (!slugTouched) g('c_slug').value = P.slugify(g('c_name').value); prev(); };
    g('c_slug').oninput = () => { slugTouched = true; g('c_slug').value = g('c_slug').value.toLowerCase().replace(/[^a-z0-9-]/g, ''); prev(); };
    g('gen').onclick = () => { const a = new Uint32Array(14); crypto.getRandomValues(a); const cs = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; let p = Array.from(a, (x) => cs[x % cs.length]).join('') + '47'; g('c_pw').value = p; g('c_pw').type = 'text'; };
    el.querySelectorAll('[name=mode]').forEach((r) => r.onchange = () => g('pwBox').classList.toggle('hidden', el.querySelector('[name=mode]:checked').value !== 'password'));
    g('c_cancel').onclick = m.close;
    g('cf').onsubmit = async (e) => {
      e.preventDefault(); const btn = g('c_go'); const mode = el.querySelector('[name=mode]:checked').value; const pw = g('c_pw').value;
      const mg = (t, k) => { const x = g('c_msg'); x.textContent = t; x.className = 'msg ' + (k || ''); };
      try {
        if (g('c_name').value.trim().length < 2) throw new Error('Enter the business name.');
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(g('c_slug').value) || g('c_slug').value.length < 2) throw new Error('Public link ID: lowercase letters, numbers and single hyphens.');
        if (g('c_owner').value.trim().length < 2) throw new Error('Enter the owner name.');
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(g('c_email').value.trim())) throw new Error('Enter a valid owner email.');
        if (mode === 'password' && !P.pwOk(pw)) throw new Error('Temporary password: ' + P.PW_RULE);
        if (!g('c_from').value) throw new Error('Choose the validity start date.');
        if (g('c_until').value && g('c_until').value < g('c_from').value) throw new Error('Expiry cannot be before the start date.');
        btn.disabled = true; mg('Creating company, owner login and website settings…');
        const out = await P.callFn('create-company-admin', { name: g('c_name').value.trim(), slug: g('c_slug').value, owner_name: g('c_owner').value.trim(),
          email: g('c_email').value.trim(), mode, password: mode === 'password' ? pw : undefined, valid_from: g('c_from').value, valid_until: g('c_until').value || null });
        const text = shareText(out.company.name, out.company.slug, out.owner.email, mode === 'password' ? pw : null, out.invite_link);
        m.el.innerHTML = `<button class="x" aria-label="Close">&times;</button><h2>&#10003; ${esc(out.company.name)} created</h2>
          ${out.warning ? `<div class="msg err">${esc(out.warning)}</div>` : ''}
          <p class="hint">Save or send these details now. ${mode === 'password' ? 'The temporary password is not stored and cannot be shown again.' : 'The invitation link works once.'}</p>
          <div class="cred">${esc(text)}</div>
          <div class="row" style="margin-top:12px"><button class="btn" id="cp">Copy details</button><a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">Share on WhatsApp</a>
          <a class="btn sec" target="_blank" rel="noopener" href="${esc(publicUrl(out.company.slug))}">Open website</a></div>`;
        m.el.querySelector('.x').onclick = m.close; m.el.querySelector('#cp').onclick = () => P.copy(text, 'Details copied'); load();
      } catch (err) { console.error(err); mg(err.message, 'err'); btn.disabled = false; }
    };
  }

  // ---------- manage ----------
  function openManage(id) {
    const c = rows.find((r) => r.id === id); if (!c) return;
    const o = c.owner;
    const m = P.modal(`<h2>${esc(c.name)} ${badge(c)}</h2>
      <p class="hint">Created ${P.fmtDate(c.created_at)} · ${c.product_count} product(s) · Owner last sign-in: ${o ? P.fmtDateTime(o.last_sign_in_at) : '—'}</p>
      <div class="row"><button class="btn sm sec" id="m_cp1">Copy website link</button><a class="btn sm sec" target="_blank" rel="noopener" href="${esc(publicUrl(c.slug))}">Open website</a><button class="btn sm sec" id="m_cp2">Copy login link</button>${o && o.email ? '<button class="btn sm sec" id="m_cp3">Copy login email</button>' : ''}</div>
      <div id="m_msg" class="msg hidden" role="alert"></div><div id="m_cred" class="cred hidden" style="margin-top:12px"></div>

      <div class="sec-box"><h3>Company information</h3><div class="grid2">
        <div class="field"><label>Business name</label><input id="m_name" value="${esc(c.name)}" maxlength="120"></div>
        <div class="field"><label>Public link ID</label><input id="m_slug" value="${esc(c.slug)}" maxlength="40"><div class="hint">Changing it breaks old website links.</div></div>
        <div class="field full"><label>Owner name</label><input id="m_oname" value="${esc(c.owner_name || '')}" maxlength="100"></div></div>
        <button class="btn" id="m_saveinfo">Save information</button></div>

      <div class="sec-box"><h3>Validity</h3><div class="grid2">
        <div class="field"><label>Start date</label><input id="m_from" type="date" value="${esc(c.valid_from)}"></div>
        <div class="field"><label>Expiry date (blank = no expiry)</label><input id="m_until" type="date" value="${esc(c.valid_until || '')}"></div></div>
        <div class="row" style="margin-bottom:10px"><span class="hint">Extend from current expiry:</span><button class="btn sm sec" data-ext="d30">+30 days</button><button class="btn sm sec" data-ext="m3">+3 months</button><button class="btn sm sec" data-ext="m12">+1 year</button><button class="btn sm ghost" data-ext="none">No expiry</button></div>
        <label style="font-weight:600"><input type="checkbox" id="m_web" ${c.website_enabled ? 'checked' : ''}> Website online</label>
        <div style="margin-top:10px"><button class="btn" id="m_savevalid">Save validity</button></div></div>

      <div class="sec-box"><h3>Account status</h3><p class="hint">${c.is_active ? 'Suspending blocks the public website and the owner dashboard immediately.' : 'This account is suspended.'}</p>
        <button class="btn ${c.is_active ? 'bad' : ''}" id="m_status">${c.is_active ? 'Suspend company' : 'Activate company'}</button></div>

      <div class="sec-box"><h3>Owner login</h3>${o ? `
        <p>Login email: <strong>${esc(o.email)}</strong> ${o.disabled ? '<span class="badge suspended">disabled</span>' : ''} ${o.must_change_password ? '<span class="badge soon">must change password</span>' : ''}</p>
        <div class="field"><label>Change login email</label><div class="row"><input id="m_email" type="email" placeholder="new@email.com" style="flex:1;min-width:200px"><button class="btn" id="m_saveemail">Change email</button></div></div>
        <div class="field"><label>Reset password (leave blank to generate one)</label><div class="row"><div class="pw" style="flex:1;min-width:200px"><input id="m_pw" type="password" autocomplete="new-password"><button type="button">Show</button></div><button class="btn" id="m_resetpw">Reset password</button></div></div>
        <div class="row"><button class="btn sec" id="m_link">Create reset link</button><button class="btn ${o.disabled ? '' : 'bad'}" id="m_toggleowner">${o.disabled ? 'Re-enable owner login' : 'Disable owner login'}</button></div>` : '<p class="hint">No owner is assigned.</p>'}</div>

      <div class="sec-box"><h3 style="color:var(--bad)">Delete company</h3><p class="hint">Permanently deletes the company, its products, images and owner login. Type <strong>${esc(c.slug)}</strong> to confirm.</p>
        <div class="row"><input id="m_confirm" placeholder="${esc(c.slug)}" style="max-width:240px"><button class="btn bad" id="m_delete">Delete permanently</button></div></div>`, true);
    const el = m.el, g = (x) => el.querySelector('#' + x); P.bindPwToggle(el);
    g('m_cp1').onclick = () => P.copy(publicUrl(c.slug), 'Website link copied'); g('m_cp2').onclick = () => P.copy(loginUrl(), 'Login link copied');
    if (g('m_cp3')) g('m_cp3').onclick = () => P.copy(o.email, 'Login email copied');
    const mg = (t, k) => { const x = g('m_msg'); x.textContent = t; x.className = 'msg ' + (k || '') + (t ? '' : ' hidden'); };
    const showCred = (t) => { const x = g('m_cred'); x.textContent = t; x.classList.remove('hidden'); };
    async function run(btn, payload, after) {
      btn.disabled = true; mg('Working…');
      try { const out = await P.callFn(FN, { company_id: id, ...payload }); mg(out.message, 'ok'); P.toast(out.message); if (after) after(out); await load(); }
      catch (e) { console.error(e); mg(e.message, 'err'); } finally { btn.disabled = false; }
    }
    g('m_saveinfo').onclick = (e) => run(e.target, { action: 'update', name: g('m_name').value, slug: g('m_slug').value.trim().toLowerCase(), owner_name: g('m_oname').value });
    g('m_savevalid').onclick = (e) => run(e.target, { action: 'update', valid_from: g('m_from').value, valid_until: g('m_until').value || null, website_enabled: g('m_web').checked });
    el.querySelectorAll('[data-ext]').forEach((b) => b.onclick = () => {
      const k = b.dataset.ext; if (k === 'none') { g('m_until').value = ''; return; }
      const t = P.todayISO(), cur = g('m_until').value, base = cur && cur > t ? cur : t;
      g('m_until').value = k === 'd30' ? P.addDays(base, 30) : P.addMonths(base, k === 'm3' ? 3 : 12);
    });
    g('m_status').onclick = (e) => { if (c.is_active && !confirm(`Suspend ${c.name}? Its website and owner login will stop working.`)) return; run(e.target, { action: 'set_status', is_active: !c.is_active }); };
    if (o) {
      g('m_saveemail').onclick = (e) => { if (!g('m_email').value.trim()) return mg('Enter the new email address.', 'err'); run(e.target, { action: 'change_owner_email', email: g('m_email').value }); };
      g('m_resetpw').onclick = (e) => { const pw = g('m_pw').value; if (pw && !P.pwOk(pw)) return mg(P.PW_RULE, 'err');
        run(e.target, { action: 'reset_password', password: pw || undefined }, (out) => { showCred(`New temporary password for ${o.email}:\n${out.temp_password}\n\nIt is shown only now. The owner must change it at next sign-in.\n\n` + shareText(c.name, c.slug, o.email, out.temp_password)); g('m_pw').value = ''; }); };
      g('m_link').onclick = (e) => run(e.target, { action: 'send_reset_link' }, (out) => showCred(`One-time password reset link for ${o.email}:\n${out.link}`));
      g('m_toggleowner').onclick = (e) => run(e.target, { action: 'set_owner_active', active: o.disabled });
    }
    g('m_delete').onclick = async (e) => {
      if (g('m_confirm').value.trim() !== c.slug) return mg(`Type "${c.slug}" in the box to confirm.`, 'err');
      if (!confirm(`Delete ${c.name} and ALL its data? This cannot be undone.`)) return;
      e.target.disabled = true; mg('Deleting…');
      try { const out = await P.callFn(FN, { action: 'delete', company_id: id, confirm_slug: g('m_confirm').value.trim() }); P.toast(out.message); m.close(); await load(); }
      catch (err) { console.error(err); mg(err.message, 'err'); e.target.disabled = false; }
    };
  }

  // ---------- settings / account / nav ----------
  async function loadSettings() {
    const { data, error } = await db.from('platform_settings').select('platform_name,contact_name,contact_phone,contact_whatsapp,contact_email').eq('id', 1).single();
    if (error) return P.msg('settingsMsg', 'Could not load settings: ' + error.message, 'err');
    $('s_name').value = data.contact_name || ''; $('s_platform').value = data.platform_name || ''; $('s_phone').value = data.contact_phone || '';
    $('s_wa').value = data.contact_whatsapp || ''; $('s_email').value = data.contact_email || '';
  }
  $('settingsForm').onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await db.from('platform_settings').update({ platform_name: $('s_platform').value.trim() || 'Aalpha Platform', contact_name: $('s_name').value.trim() || null,
      contact_phone: $('s_phone').value.trim() || null, contact_whatsapp: $('s_wa').value.trim() || null, contact_email: $('s_email').value.trim() || null, updated_at: new Date().toISOString() }).eq('id', 1);
    if (error) { console.error(error); return P.msg('settingsMsg', error.message, 'err'); } P.msg('settingsMsg', 'Contact details saved.', 'ok');
  };
  $('pwForm').onsubmit = async (e) => {
    e.preventDefault(); const a = $('mp1').value;
    if (a !== $('mp2').value) return P.msg('pwMsg', 'The two passwords do not match.', 'err');
    if (!P.pwOk(a, 12)) return P.msg('pwMsg', 'Use 12+ characters with letters and numbers.', 'err');
    const { error } = await db.auth.updateUser({ password: a }); if (error) { console.error(error); return P.msg('pwMsg', error.message, 'err'); }
    $('pwForm').reset(); P.msg('pwMsg', 'Password updated.', 'ok');
  };
  const TITLES = { overview: 'Overview', companies: 'Companies', settings: 'Settings', account: 'My account' };
  function go(v) {
    view = v; $('title').textContent = TITLES[v]; $('side').classList.remove('open');
    document.querySelectorAll('.nav[data-view]').forEach((n) => n.classList.toggle('on', n.dataset.view === v));
    ['overview', 'companies', 'settings', 'account'].forEach((x) => $('v-' + x).classList.toggle('hidden', x !== v));
    if (v === 'settings') loadSettings();
  }

  // ---------- start ----------
  try {
    if (!P.configured) throw new Error('Setup needed: paste your Supabase publishable key into assets/js/config.js.');
    db = P.client();
    const { data: { session } } = await db.auth.getSession();
    if (!session) return location.replace('../login/');
    const { data, error } = await db.rpc('my_access');
    if (error) throw new Error('Could not verify your role: ' + error.message);
    if (data.role !== 'main_admin') return location.replace(data.role === 'owner' ? '../admin/' : '../login/');
    $('boot').classList.add('hidden'); $('app').classList.remove('hidden');
    document.querySelectorAll('.nav[data-view]').forEach((n) => n.onclick = () => go(n.dataset.view));
    $('menuBtn').onclick = () => $('side').classList.toggle('open');
    $('logout').onclick = async () => { await db.auth.signOut(); location.replace('../login/'); };
    $('refresh').onclick = load; $('newCo').onclick = openCreate;
    $('q').oninput = P.debounce(renderTable); $('statusFilter').onchange = renderTable;
    db.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.replace('../login/'); });
    await load();
  } catch (e) { console.error(e); boot(e.message, true); }
})();
