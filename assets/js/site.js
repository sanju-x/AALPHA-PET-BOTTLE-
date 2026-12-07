(async function () {
  const P = window.Platform, esc = P.esc, root = document.getElementById('root');
  const q = new URLSearchParams(location.search);
  const slug = (q.get('company') || P.cfg.DEFAULT_COMPANY || '').toLowerCase().trim();
  const preview = q.get('preview') === '1';
  let company, prof = {}, products = [], contact = {}, cat = 'All', term = '', waNum = '';

  function screen(icon, title, text, withContact) {
    document.title = title;
    root.innerHTML = `<div class="center"><div class="card blocked"><div class="ic">${icon}</div><h1>${esc(title)}</h1><p>${esc(text)}</p>${withContact ? `<div class="card contact-box" style="text-align:left">${P.contactHtml(contact)}</div>` : ''}</div></div>`;
  }
  const capText = (p) => p.capacity_label || (p.capacity_ml ? `${p.capacity_ml} ml` : '');
  const productUrl = (p) => `${location.origin}/?company=${encodeURIComponent(slug)}&product=${p.id}`;
  const waBtn = (label, cls, attrs) => waNum ? `<button class="btn wa ${cls || ''}" ${attrs}>${label}</button>` : '';
  function enquire(p) {
    const lines = [`Hello ${company.name}, I would like to enquire about:`, `Product: ${p.name}`];
    if (p.sku) lines.push(`Product code: ${p.sku}`); lines.push(`Link: ${productUrl(p)}`);
    window.open(P.waLink(waNum, lines.join('\n')), '_blank', 'noopener');
  }

  async function start() {
    if (!P.configured) return screen('⚙️', 'Setup needed', 'Paste your Supabase publishable key into assets/js/config.js.', false);
    const db = P.client();
    const { data: st, error } = await db.rpc('public_site_status', { p_slug: slug });
    if (error) { console.error(error); return screen('⚠️', 'Cannot load website', `${error.message} (has the SQL migration been run?)`, false); }
    contact = st.contact || {};
    if (st.state === 'not_found') return screen('🔍', 'Website not found', 'This website address does not exist. Please check the link.', false);
    if (st.state === 'expired') return screen('⏳', 'Plan expired', 'Your plan has expired. Please contact the admin to renew it.', true);
    if (st.state !== 'active') return screen('🚫', 'Website unavailable', 'This website is currently unavailable. Please contact the admin.', true);
    company = { id: st.company_id, name: st.name };

    const pcols = 'company_id,tagline,description,phone,whatsapp,email,address,logo_url,cover_url,hero_title,hero_description,cta_text,map_url,footer_text,why_choose_points,quality_info,social_links';
    let pq = db.from('products').select('id,name,sku,category,description,specifications,capacity_ml,capacity_label,image_url,is_featured,is_published,sort_order').eq('company_id', company.id);
    if (!preview) pq = pq.eq('is_published', true);
    const [pr, ps] = await Promise.all([db.from('company_profiles').select(pcols).eq('company_id', company.id).maybeSingle(), pq.order('sort_order').order('name')]);
    if (pr.error) throw pr.error; if (ps.error) throw ps.error;
    prof = pr.data || {}; products = ps.data || [];
    if (preview) {   // owners only: RLS returns the draft to the owner and nothing to anyone else
      const d = await db.from('company_profile_drafts').select('data').eq('company_id', company.id).maybeSingle();
      if (!d.error && d.data) { const x = d.data.data || {}; if (x.business_name) company.name = x.business_name;
        Object.keys(x).forEach((k) => { if (k !== 'business_name' && k !== 'social_links') prof[k] = x[k] || null; }); if (x.social_links) prof.social_links = x.social_links; }
      else products = products.filter((p) => p.is_published);
    }
    waNum = P.digits(prof.whatsapp || prof.phone);
    render();
    const pid = q.get('product'); if (pid) { const p = products.find((x) => x.id === pid); if (p) openProduct(p); }
  }

  function render() {
    document.title = company.name + (prof.tagline ? ' — ' + prof.tagline : ''); document.querySelector('meta[name=description]').content = prof.tagline || prof.hero_description || company.name;
    const logo = prof.logo_url ? `<img src="${esc(prof.logo_url)}" alt="${esc(company.name)} logo">` : esc((company.name[0] || 'A').toUpperCase());
    const cats = [...new Set(products.map((p) => p.category))]; const feat = products.filter((p) => p.is_featured);
    const why = (prof.why_choose_points || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const soc = Object.entries(prof.social_links || {}).filter(([, v]) => /^https:\/\//.test(v));
    const cta = prof.cta_text || 'Browse products';
    const has = (x) => x && x.length;
    root.innerHTML = `${preview ? '<div class="pv">Preview — this is how your website will look after you publish. Visitors cannot see this page.</div>' : ''}
    <nav class="nb"><div class="wrap"><a class="brand" href="#top"><span class="logo-mark">${logo}</span><span>${esc(company.name)}</span></a><button class="burger" id="burger" aria-label="Menu">&#9776;</button>
      <div class="links" id="links"><a href="#about">About</a>${has(cats) ? '<a href="#catalogue">Products</a>' : ''}${has(why) ? '<a href="#why">Why us</a>' : ''}<a href="#enquiry">Enquiry</a><a href="#contact">Contact</a></div></div></nav>
    <header class="hero" id="top" ${prof.cover_url ? `style="background-image:url('${esc(prof.cover_url)}')"` : ''}><div class="wrap">${prof.tagline ? `<span class="tag">${esc(prof.tagline)}</span>` : ''}
      <h1>${esc(prof.hero_title || company.name)}</h1>${prof.hero_description ? `<p>${esc(prof.hero_description)}</p>` : ''}
      <div class="row"><a class="btn" href="${has(products) ? '#catalogue' : '#enquiry'}">${esc(cta)}</a>${waNum ? `<button class="btn glass" id="heroWa">WhatsApp us</button>` : ''}</div></div></header>
    ${prof.description ? `<section class="s" id="about"><div class="wrap"><h2>About us</h2><p class="about">${esc(prof.description)}</p></div></section>` : '<span id="about"></span>'}
    ${has(cats) ? `<section class="s alt" id="categories"><div class="wrap"><h2>Product categories</h2><p class="lead">Choose a category to see what we offer.</p><div class="cats">${cats.map((c) => `<div class="cat" data-cat="${esc(c)}" tabindex="0"><b>${esc(c)}</b><span>${products.filter((p) => p.category === c).length} product(s)</span></div>`).join('')}</div></div></section>` : ''}
    ${has(feat) ? `<section class="s" id="featured"><div class="wrap"><h2>Featured products</h2><p class="lead"></p><div class="pgrid">${feat.map(card).join('')}</div></div></section>` : ''}
    <section class="s ${has(feat) ? 'alt' : ''}" id="catalogue"><div class="wrap"><h2>Product catalogue</h2><p class="lead">Search and filter our range.</p>
      <div class="tools2"><input id="search" placeholder="Search products or codes" aria-label="Search products"><div class="chips" id="chips"></div></div><div class="pgrid" id="grid"></div></div></section>
    ${has(why) ? `<section class="s" id="why"><div class="wrap"><h2>Why choose us</h2><p class="lead"></p><div class="why">${why.map((w) => `<div>${esc(w)}</div>`).join('')}</div></div></section>` : ''}
    ${prof.quality_info ? `<section class="s alt" id="quality"><div class="wrap"><h2>Manufacturing &amp; quality</h2><p class="prose">${esc(prof.quality_info)}</p></div></section>` : ''}
    <section class="s ${prof.quality_info ? '' : 'alt'}" id="enquiry"><div class="wrap"><h2>Business enquiry</h2><p class="lead">Tell us what you need and we will respond on WhatsApp.</p>
      ${waNum ? `<form class="card" id="enqForm" style="max-width:680px;margin:0 auto" novalidate><div class="grid2"><div class="field"><label>Your name *</label><input id="e_name" maxlength="80"></div><div class="field"><label>Business name</label><input id="e_biz" maxlength="80"></div>
        <div class="field"><label>Phone *</label><input id="e_phone" type="tel" maxlength="20"></div><div class="field"><label>Estimated quantity</label><input id="e_qty" maxlength="60"></div>
        <div class="field full"><label>Your requirement *</label><textarea id="e_need" maxlength="800"></textarea></div></div><button class="btn wa" type="submit">Send enquiry on WhatsApp</button><div id="e_msg" class="msg err hidden"></div></form>` : '<p class="empty">Enquiries are not available yet. Please use the contact details below.</p>'}</div></section>
    <section class="s" id="contact"><div class="wrap"><h2>Contact us</h2><p class="lead"></p><div class="ctc"><div class="card"><ul class="info">
      ${prof.phone ? `<li><b>Phone</b><a href="tel:+${P.digits(prof.phone)}">${esc(prof.phone)}</a></li>` : ''}${prof.whatsapp ? `<li><b>WhatsApp</b><a target="_blank" rel="noopener" href="${esc(P.waLink(prof.whatsapp, 'Hello ' + company.name))}">${esc(prof.whatsapp)}</a></li>` : ''}
      ${prof.email ? `<li><b>Email</b><a href="mailto:${esc(prof.email)}">${esc(prof.email)}</a></li>` : ''}${prof.address ? `<li><b>Address</b>${esc(prof.address)}</li>` : ''}
      ${/^https:\/\//.test(prof.map_url || '') ? `<li><a class="btn sec sm" target="_blank" rel="noopener" href="${esc(prof.map_url)}">Open in Google Maps</a></li>` : ''}</ul></div>
      <div class="card"><h3>Quick contact</h3><p>${waNum ? 'Chat with us directly on WhatsApp.' : 'Contact details will be added soon.'}</p>${waNum ? '<button class="btn wa" id="ctcWa">WhatsApp us</button>' : ''}</div></div></div></section>
    <footer class="ft"><div class="wrap">${soc.length ? `<div class="soc">${soc.map(([k, v]) => `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">${esc(k[0].toUpperCase() + k.slice(1))}</a>`).join('')}</div>` : ''}
      <div>${esc(prof.footer_text || `© ${new Date().getFullYear()} ${company.name}. All rights reserved.`)}</div></div></footer>`;
    wire(cats);
  }
  function card(p) {
    return `<article class="pc" data-open="${p.id}"><div class="im">${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">` : '&#129380;'}</div><div class="bd">
      <small>${esc(p.category)}${capText(p) ? ' · ' + esc(capText(p)) : ''}</small><h3>${esc(p.name)} ${p.is_published ? '' : '<span class="dt">DRAFT</span>'}</h3>${p.sku ? `<small>Code: ${esc(p.sku)}</small>` : ''}
      ${waBtn('Enquire on WhatsApp', 'sm', `data-enq="${p.id}"`)}</div></article>`;
  }
  function wire(cats) {
    const $ = P.$, on = (id, fn) => { const e = $(id); if (e) e.onclick = fn; };
    on('burger', () => $('links').classList.toggle('open')); $('links').onclick = () => $('links').classList.remove('open');
    const hw = () => window.open(P.waLink(waNum, `Hello ${company.name}, I would like to know more about your products.`), '_blank', 'noopener'); on('heroWa', hw); on('ctcWa', hw);
    document.querySelectorAll('[data-cat]').forEach((c) => c.onclick = () => { cat = c.dataset.cat; drawCatalogue(cats); $('catalogue').scrollIntoView({ behavior: 'smooth' }); });
    $('search').oninput = P.debounce((e) => { term = e.target.value.trim().toLowerCase(); drawGrid(); }, 150); drawCatalogue(cats);
    const f = $('enqForm'); if (f) f.onsubmit = (e) => { e.preventDefault(); const g = (i) => $(i).value.trim(), m = $('e_msg');
      if (g('e_name').length < 2 || g('e_phone').length < 6 || g('e_need').length < 3) { m.textContent = 'Please fill in your name, phone and requirement.'; m.classList.remove('hidden'); return; } m.classList.add('hidden');
      window.open(P.waLink(waNum, `Hello ${company.name}, I would like to make an enquiry.\n\nName: ${g('e_name')}\nBusiness: ${g('e_biz') || '-'}\nPhone: ${g('e_phone')}\nQuantity: ${g('e_qty') || '-'}\nRequirement: ${g('e_need')}`), '_blank', 'noopener'); };
    bindCards(document);
  }
  function bindCards(scope) {
    scope.querySelectorAll('[data-enq]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); enquire(products.find((p) => p.id === b.dataset.enq)); });
    scope.querySelectorAll('[data-open]').forEach((c) => c.onclick = () => openProduct(products.find((p) => p.id === c.dataset.open)));
  }
  function drawCatalogue(cats) {
    const chips = ['All', ...cats]; const el = P.$('chips');
    el.innerHTML = chips.map((c) => `<button class="chip ${c === cat ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
    el.querySelectorAll('.chip').forEach((b) => b.onclick = () => { cat = b.dataset.c; drawCatalogue(cats); }); drawGrid();
  }
  function drawGrid() {
    const list = products.filter((p) => (cat === 'All' || p.category === cat) && (!term || `${p.name} ${p.sku || ''} ${p.description || ''}`.toLowerCase().includes(term)));
    const g = P.$('grid'); g.innerHTML = list.map(card).join('') || `<p class="empty" style="grid-column:1/-1">${products.length ? 'No products match your search.' : 'Products will appear here soon.'}</p>`; bindCards(g);
  }
  function openProduct(p) {
    if (!p) return;
    const m = P.modal(`<div class="pdet"><div class="pim">${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}">` : '<span style="font-size:60px">&#129380;</span>'}</div><div>
      <span class="badge">${esc(p.category)}</span><h2 style="margin-top:10px">${esc(p.name)}</h2>${p.sku ? `<p class="hint">Product code: <strong>${esc(p.sku)}</strong></p>` : ''}${capText(p) ? `<p><strong>Capacity:</strong> ${esc(capText(p))}</p>` : ''}
      ${p.description ? `<p>${esc(p.description)}</p>` : ''}${p.specifications ? `<h3 style="font-size:15px">Specifications</h3><div class="spec">${esc(p.specifications)}</div>` : ''}
      <div style="margin-top:16px">${waBtn('Enquire on WhatsApp', '', 'id="dEnq"') || '<p class="hint">Contact us using the details on this page.</p>'}</div></div></div>`, true);
    const b = m.el.querySelector('#dEnq'); if (b) b.onclick = () => enquire(p);
  }
  try { await start(); } catch (e) { console.error(e); screen('⚠️', 'Something went wrong', e.message || String(e), false); }
})();
