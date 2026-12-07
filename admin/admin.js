(async function () {
  const P = window.Platform, $ = P.$, esc = P.esc;
  const FIELDS = ['business_name', 'tagline', 'hero_title', 'hero_description', 'cta_text', 'description', 'why_choose_points', 'quality_info',
    'footer_text', 'phone', 'whatsapp', 'email', 'address', 'map_url', 'logo_url', 'cover_url'];
  const SOCIAL = ['facebook', 'instagram', 'youtube', 'linkedin', 'website', 'x'];
  const TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
  let db, access, cid, slug, live = {}, working = { social_links: {} }, draftMeta = {}, dirty = false, products = [];
  const siteUrl = () => `${location.origin}/?company=${encodeURIComponent(slug)}`;

  function bootErr(e) { console.error(e); $('boot').classList.remove('hidden'); $('app').classList.add('hidden'); $('bootMsg').className = 'msg err'; $('bootMsg').textContent = e.message || String(e); }
  const imgExt = (f) => { if (!TYPES[f.type]) throw new Error('Use a PNG, JPG or WebP image.'); return TYPES[f.type]; };

  // ---------- load ----------
  async function loadProfile() {
    const [lp, dr, co] = await Promise.all([
      db.from('company_profiles').select('*').eq('company_id', cid).maybeSingle(),
      db.from('company_profile_drafts').select('data,updated_at,published_at').eq('company_id', cid).maybeSingle(),
      db.from('companies').select('name').eq('id', cid).maybeSingle()]);
    for (const r of [lp, dr, co]) if (r.error) throw r.error;
    live = lp.data || {}; draftMeta = dr.data || {};
    const base = { business_name: co.data ? co.data.name : access.company_name };
    FIELDS.forEach((k) => { if (k !== 'business_name') base[k] = live[k] || ''; });
    const d = (dr.data && dr.data.data) || {};
    working = { ...base, ...d, social_links: { ...(live.social_links || {}), ...(d.social_links || {}) } };
    dirty = !!(dr.data && (!dr.data.published_at || dr.data.updated_at > dr.data.published_at));
    fillForms(); refreshBar(); $('sideName').textContent = working.business_name;
  }
  function fillForms() {
    document.querySelectorAll('[data-f]').forEach((i) => i.value = working[i.dataset.f] || '');
    document.querySelectorAll('[data-s]').forEach((i) => i.value = (working.social_links || {})[i.dataset.s] || '');
    setImg('logo'); setImg('cover');
    const lm = $('sideLogo'); const lu = working.logo_url; lm.innerHTML = lu ? `<img src="${esc(lu)}" alt="">` : esc((working.business_name || 'A')[0].toUpperCase());
  }
  function setImg(kind) { const u = working[kind + '_url']; const im = $(kind + 'Prev'); if (u) { im.src = u; im.style.visibility = 'visible'; } else { im.removeAttribute('src'); im.style.visibility = 'hidden'; } }
  function refreshBar() { const t = $('dirtyTag'); t.textContent = dirty ? 'Unpublished changes' : 'All changes published'; t.className = 'badge ' + (dirty ? 'soon' : 'active'); }
  function markDirty() { dirty = true; refreshBar(); }

  // ---------- draft / publish ----------
  async function saveDraft() {
    const data = {}; FIELDS.forEach((k) => data[k] = (working[k] || '').trim()); data.social_links = {};
    SOCIAL.forEach((k) => { const v = ((working.social_links || {})[k] || '').trim(); if (v) data.social_links[k] = v; });
    if (data.business_name.length < 2) throw new Error('Business name must be at least 2 characters.');
    if (data.map_url && !/^https:\/\//.test(data.map_url)) throw new Error('Google Maps link must start with https://');
    for (const k of Object.keys(data.social_links)) if (!/^https:\/\//.test(data.social_links[k])) throw new Error(`Social link "${k}" must start with https://`);
    if (data.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) throw new Error('Public email looks invalid.');
    if (data.whatsapp && !/^\+?[0-9 ()-]{8,20}$/.test(data.whatsapp)) throw new Error('WhatsApp: use digits with country code, e.g. +91 95670 64993.');
    if (data.phone && !/^\+?[0-9 ()-]{6,20}$/.test(data.phone)) throw new Error('Phone number looks invalid.');
    const { error } = await db.from('company_profile_drafts').upsert({ company_id: cid, data, updated_at: new Date().toISOString() }, { onConflict: 'company_id' });
    if (error) throw error;
  }
  async function cleanupMedia() {
    try {
      const keep = new Set([live.logo_url, live.cover_url, working.logo_url, working.cover_url].filter(Boolean).map((u) => decodeURIComponent(u.split('/').pop().split('?')[0])));
      const { data: files, error } = await db.storage.from('company-media').list(cid, { limit: 200 });
      if (error) throw error; const junk = (files || []).filter((f) => !keep.has(f.name)).map((f) => `${cid}/${f.name}`);
      if (junk.length) { const r = await db.storage.from('company-media').remove(junk); if (r.error) throw r.error; }
    } catch (e) { console.error('Image cleanup failed (not critical):', e); }
  }
  async function doSave(btn) {
    btn.disabled = true; P.msg('saveMsg', 'Saving…');
    try { await saveDraft(); await loadProfile(); P.msg('saveMsg', 'Changes saved as draft. Click Publish to put them on your website.', 'ok'); return true; }
    catch (e) { console.error(e); P.msg('saveMsg', e.message, 'err'); return false; } finally { btn.disabled = false; }
  }
  $('saveBtn').onclick = (e) => doSave(e.target);
  $('publishBtn').onclick = async (e) => {
    const btn = e.target; btn.disabled = true; P.msg('saveMsg', 'Publishing…');
    try {
      await saveDraft();
      const { error } = await db.rpc('publish_company_profile', { p_company: cid }); if (error) throw error;
      await loadProfile(); await cleanupMedia(); P.msg('saveMsg', 'Published! Your public website is updated.', 'ok'); P.toast('Website published');
    } catch (err) { console.error(err); P.msg('saveMsg', err.message, 'err'); } finally { btn.disabled = false; }
  };
  $('previewBtn').onclick = async (e) => {
    const w = window.open('', '_blank'); const ok = await doSave(e.target);
    if (ok && w) w.location = siteUrl() + '&preview=1'; else if (w) w.close();
  };
  document.querySelectorAll('[data-f]').forEach((i) => i.addEventListener('input', () => { working[i.dataset.f] = i.value; markDirty(); }));
  document.querySelectorAll('[data-s]').forEach((i) => i.addEventListener('input', () => { working.social_links = working.social_links || {}; working.social_links[i.dataset.s] = i.value; markDirty(); }));

  // ---------- company images ----------
  function wireMedia(kind) {
    $(kind + 'File').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try {
        const ext = imgExt(f); if (f.size > 8 * 1024 * 1024) throw new Error('Image must be 8 MB or smaller.');
        P.msg('saveMsg', 'Uploading image…'); const path = `${cid}/${kind}-${crypto.randomUUID()}.${ext}`;
        const { error } = await db.storage.from('company-media').upload(path, f, { contentType: f.type, upsert: false }); if (error) throw error;
        working[kind + '_url'] = db.storage.from('company-media').getPublicUrl(path).data.publicUrl; setImg(kind); fillForms(); markDirty();
        P.msg('saveMsg', 'Image uploaded. Click Save changes or Publish.', 'ok');
      } catch (err) { console.error(err); P.msg('saveMsg', err.message, 'err'); }
    };
    $(kind + 'Rm').onclick = () => { working[kind + '_url'] = ''; fillForms(); markDirty(); };
  }
  wireMedia('logo'); wireMedia('cover');

  // ---------- products ----------
  async function loadProducts() {
    const { data, error } = await db.from('products').select('*').eq('company_id', cid).order('sort_order').order('name');
    if (error) throw error; products = data || []; renderProducts(); renderOverview();
  }
  const capText = (p) => p.capacity_label || (p.capacity_ml ? `${p.capacity_ml} ml` : '');
  function renderProducts() {
    const q = $('pq').value.trim().toLowerCase(), f = $('pf').value;
    const list = products.filter((p) => (!q || `${p.name} ${p.sku || ''} ${p.category}`.toLowerCase().includes(q)) &&
      (!f || (f === 'pub' && p.is_published) || (f === 'draft' && !p.is_published) || (f === 'feat' && p.is_featured)));
    $('plist').innerHTML = list.map((p) => `<div class="list-item">${p.image_url ? `<img class="thumb" src="${esc(p.image_url)}" alt="">` : '<div class="thumb"></div>'}
      <div class="grow"><strong>${esc(p.name)}</strong><br><span class="hint">${esc(p.sku || 'No code')} · ${esc(p.category)}${capText(p) ? ' · ' + esc(capText(p)) : ''} · order ${p.sort_order}</span><br>
      <span class="badge ${p.is_published ? 'active' : ''}">${p.is_published ? 'Published' : 'Unpublished'}</span> ${p.is_featured ? '<span class="badge soon">Featured</span>' : ''}</div>
      <div class="row"><button class="btn sm sec" data-tog="${p.id}">${p.is_published ? 'Unpublish' : 'Publish'}</button><button class="btn sm" data-edit="${p.id}">Edit</button><button class="btn sm bad" data-del="${p.id}">Delete</button></div></div>`).join('')
      || `<p class="hint">${products.length ? 'No products match.' : 'No products yet. Click “Add product” and enter your real product details.'}</p>`;
    $('plist').querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => productForm(b.dataset.edit));
    $('plist').querySelectorAll('[data-del]').forEach((b) => b.onclick = () => delProduct(b.dataset.del));
    $('plist').querySelectorAll('[data-tog]').forEach((b) => b.onclick = async () => {
      const p = products.find((x) => x.id === b.dataset.tog); const { error } = await db.from('products').update({ is_published: !p.is_published }).eq('id', p.id).eq('company_id', cid);
      if (error) { console.error(error); return P.msg('pmsg', error.message, 'err'); } P.msg('pmsg', ''); await loadProducts();
    });
  }
  async function removeImage(path) { if (!path) return; const { error } = await db.storage.from('product-images').remove([path]); if (error) console.error('Could not delete old image:', error); }
  async function delProduct(id) {
    const p = products.find((x) => x.id === id); if (!p || !confirm(`Delete “${p.name}”? This cannot be undone.`)) return;
    const { error } = await db.from('products').delete().eq('id', id).eq('company_id', cid);
    if (error) { console.error(error); return P.msg('pmsg', error.message, 'err'); }
    await removeImage(p.image_path); P.toast('Product deleted'); await loadProducts();
  }
  function productForm(id) {
    const p = id ? products.find((x) => x.id === id) : null; const cats = ['Water Bottles', 'Beverage Bottles', 'Caps & Closures'];
    const maxOrder = products.reduce((m, x) => Math.max(m, x.sort_order), 0);
    const m = P.modal(`<h2>${p ? 'Edit product' : 'Add product'}</h2><form id="pf2" novalidate><div class="grid2">
      <div class="field"><label>Product name *</label><input id="f_name" maxlength="120" value="${esc(p ? p.name : '')}"></div>
      <div class="field"><label>Product code / SKU</label><input id="f_sku" maxlength="60" value="${esc(p ? p.sku || '' : '')}"></div>
      <div class="field"><label>Category *</label><input id="f_cat" list="cats" maxlength="60" value="${esc(p ? p.category : cats[0])}"><datalist id="cats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
      <div class="field"><label>Capacity / size</label><input id="f_cap" maxlength="40" placeholder="e.g. 500 ml" value="${esc(p ? p.capacity_label || (p.capacity_ml ? p.capacity_ml + ' ml' : '') : '')}"></div>
      <div class="field full"><label>Description</label><textarea id="f_desc" maxlength="2000">${esc(p ? p.description || '' : '')}</textarea></div>
      <div class="field full"><label>Specifications (verified details only)</label><textarea id="f_spec" maxlength="4000" placeholder="e.g. Neck finish, weight, material, colour">${esc(p ? p.specifications || '' : '')}</textarea></div>
      <div class="field full"><label>Product image (PNG/JPG/WebP, max 5 MB)</label><div class="imgbox"><img id="f_prev" alt="" ${p && p.image_url ? `src="${esc(p.image_url)}"` : 'style="visibility:hidden"'}><div><input type="file" id="f_file" accept="image/png,image/jpeg,image/webp"><label style="font-weight:600;margin-top:8px"><input type="checkbox" id="f_rmimg"> Remove current image</label></div></div></div>
      <div class="field"><label>Display order (lower shows first)</label><input id="f_order" type="number" step="1" value="${p ? p.sort_order : maxOrder + 1}"></div>
      <div class="field"><label>&nbsp;</label><label style="font-weight:600"><input type="checkbox" id="f_pub" ${!p || p.is_published ? 'checked' : ''}> Published</label><label style="font-weight:600"><input type="checkbox" id="f_feat" ${p && p.is_featured ? 'checked' : ''}> Featured on homepage</label></div>
      </div><div class="row"><button class="btn" id="f_go" type="submit">Save product</button><button class="btn ghost" type="button" id="f_cancel">Cancel</button></div></form><div id="f_msg" class="msg hidden" role="alert"></div>`, true);
    const el = m.el, g = (x) => el.querySelector('#' + x), mg = (t, k) => { const e = g('f_msg'); e.textContent = t; e.className = 'msg ' + (k || ''); };
    g('f_cancel').onclick = m.close;
    g('f_file').onchange = () => { const f = g('f_file').files[0]; if (f) { g('f_prev').src = URL.createObjectURL(f); g('f_prev').style.visibility = 'visible'; g('f_rmimg').checked = false; } };
    g('pf2').onsubmit = async (e) => {
      e.preventDefault(); const btn = g('f_go'); btn.disabled = true; let newPath = null;
      try {
        const name = g('f_name').value.trim(), cat = g('f_cat').value.trim(); if (!name) throw new Error('Product name is required.'); if (!cat) throw new Error('Category is required.');
        const order = Number(g('f_order').value); if (!Number.isInteger(order)) throw new Error('Display order must be a whole number.');
        const file = g('f_file').files[0]; let image_path = p ? p.image_path : null, image_url = p ? p.image_url : null; const oldPath = image_path;
        if (file) { const ext = imgExt(file); if (file.size > 5 * 1024 * 1024) throw new Error('Image must be 5 MB or smaller.'); newPath = `${cid}/${crypto.randomUUID()}.${ext}`;
          mg('Uploading image…'); const up = await db.storage.from('product-images').upload(newPath, file, { contentType: file.type, upsert: false }); if (up.error) throw up.error;
          image_path = newPath; image_url = db.storage.from('product-images').getPublicUrl(newPath).data.publicUrl; }
        else if (g('f_rmimg').checked) { image_path = null; image_url = null; }
        const capLabel = g('f_cap').value.trim(); const capMl = /^\s*(\d+(\.\d+)?)\s*ml\s*$/i.exec(capLabel);
        const row = { company_id: cid, name, sku: g('f_sku').value.trim() || null, category: cat, capacity_label: capLabel || null, capacity_ml: capMl ? Number(capMl[1]) : null,
          description: g('f_desc').value.trim() || null, specifications: g('f_spec').value.trim() || null, image_path, image_url, sort_order: order,
          is_published: g('f_pub').checked, is_featured: g('f_feat').checked };
        mg('Saving…'); const res = p ? await db.from('products').update(row).eq('id', p.id).eq('company_id', cid) : await db.from('products').insert(row);
        if (res.error) throw res.error;
        if (p && oldPath && oldPath !== image_path) await removeImage(oldPath);
        P.toast('Product saved'); m.close(); await loadProducts();
      } catch (err) {
        console.error(err); if (newPath) await removeImage(newPath);
        mg(err.code === '23505' ? 'That product code is already used by another product.' : err.message, 'err'); btn.disabled = false;
      }
    };
  }
  $('addProduct').onclick = () => productForm(null); $('pq').oninput = P.debounce(renderProducts); $('pf').onchange = renderProducts;

  // ---------- overview ----------
  function renderOverview() {
    const pub = products.filter((p) => p.is_published).length, feat = products.filter((p) => p.is_featured).length;
    const days = access.valid_until ? Math.round((Date.parse(access.valid_until) - Date.parse(P.todayISO())) / 86400000) : null;
    $('stats').innerHTML = [['Products', products.length], ['Published', pub], ['Featured', feat], ['Plan valid until', access.valid_until ? P.fmtDate(access.valid_until) : 'No expiry']]
      .map(([l, v]) => `<div class="stat"><b style="font-size:${String(v).length > 6 ? 20 : 30}px">${esc(v)}</b><span>${l}</span></div>`).join('');
    const eb = $('expBanner');
    if (days !== null && days <= 30) { eb.innerHTML = `Your plan ${days === 0 ? 'expires today' : `expires in ${days} day(s)`} (${P.fmtDate(access.valid_until)}). To renew, contact the admin:<br>${P.contactHtml(access.contact)}`; eb.className = 'msg err'; }
    const chk = [[live.logo_url, 'Upload your logo'], [live.cover_url, 'Upload a hero / cover image'], [live.hero_title, 'Write a homepage headline'], [live.description, 'Write your About Us text'],
      [live.whatsapp, 'Add a WhatsApp number (needed for product enquiries)'], [live.phone, 'Add a phone number'], [live.address, 'Add your address'], [pub > 0, 'Publish at least one product']];
    $('checks').innerHTML = chk.map(([ok, t]) => `<li class="${ok ? 'ok' : 'todo'}">${ok ? '&#10003;' : '&#9675;'} ${esc(t)}</li>`).join('');
  }

  // ---------- nav / account / start ----------
  const TITLES = { overview: 'Overview', website: 'Website & homepage', contact: 'Contact & social', products: 'Products', account: 'My account' };
  function go(v) {
    $('title').textContent = TITLES[v]; $('side').classList.remove('open');
    document.querySelectorAll('.nav[data-view]').forEach((n) => n.classList.toggle('on', n.dataset.view === v));
    Object.keys(TITLES).forEach((x) => $('v-' + x).classList.toggle('hidden', x !== v));
    $('pubBar').classList.toggle('hidden', !['website', 'contact'].includes(v));
  }
  $('pwForm').onsubmit = async (e) => {
    e.preventDefault(); const a = $('mp1').value;
    if (a !== $('mp2').value) return P.msg('pwMsg', 'The two passwords do not match.', 'err');
    if (!P.pwOk(a)) return P.msg('pwMsg', P.PW_RULE, 'err');
    const { error } = await db.auth.updateUser({ password: a }); if (error) { console.error(error); return P.msg('pwMsg', error.message, 'err'); }
    $('pwForm').reset(); P.msg('pwMsg', 'Password updated.', 'ok');
  };
  $('pwRule').textContent = P.PW_RULE; P.bindPwToggle();

  try {
    if (!P.configured) throw new Error('Setup needed: paste your Supabase publishable key into assets/js/config.js.');
    db = P.client(); const { data: { session } } = await db.auth.getSession(); if (!session) return location.replace('../login/');
    const { data, error } = await db.rpc('my_access'); if (error) throw new Error('Could not verify your account: ' + error.message);
    if (data.role === 'main_admin') return location.replace('../master-admin/');
    if (data.role !== 'owner') return location.replace('../login/');
    $('logout').onclick = $('bOut').onclick = async () => { await db.auth.signOut(); location.replace('../login/'); };
    if (data.state !== 'active') {
      const T = { expired: ['Plan expired', 'Your plan has expired. Please contact the admin to renew it.'], suspended: ['Account suspended', 'This account has been suspended. Please contact the admin.'] };
      const [t, x] = T[data.state] || ['Access unavailable', 'Your dashboard is currently unavailable. Please contact the admin.'];
      $('bTitle').textContent = t; $('bText').textContent = x; $('bContact').innerHTML = P.contactHtml(data.contact);
      $('boot').classList.add('hidden'); $('blocked').classList.remove('hidden'); return;
    }
    access = data; cid = data.company_id; slug = data.slug;
    $('siteLink').textContent = siteUrl(); $('siteLink').href = siteUrl(); $('openSite').href = siteUrl(); $('copySite').onclick = () => P.copy(siteUrl(), 'Website link copied');
    $('boot').classList.add('hidden'); $('app').classList.remove('hidden');
    document.querySelectorAll('.nav[data-view]').forEach((n) => n.onclick = () => go(n.dataset.view)); $('menuBtn').onclick = () => $('side').classList.toggle('open');
    await loadProfile(); await loadProducts(); go('overview');
    db.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.replace('../login/'); });
  } catch (e) { bootErr(e); }
})();
