(async function () {
  const P = window.Platform, $ = P.$; P.bindPwToggle();
  if (!P.configured) { P.msg('status', 'Setup needed: paste your Supabase publishable key into assets/js/config.js first.', 'err'); $('form').classList.add('hidden'); return; }
  const db = P.client();
  const { data, error } = await db.rpc('platform_info');
  if (error) { P.msg('status', 'Database not ready: ' + error.message + ' — run the SQL migration first (README step 3).', 'err'); $('form').classList.add('hidden'); return; }
  if (data && data.setup_complete) { $('form').classList.add('hidden'); $('done').classList.remove('hidden'); return; }
  $('form').onsubmit = async (e) => {
    e.preventDefault(); const btn = $('go'); btn.disabled = true; P.msg('status', 'Creating Main Admin…');
    try {
      const token = $('token').value.trim(), email = $('email').value.trim(), p1 = $('p1').value;
      if (!token) throw new Error('Enter the setup token.');
      if (p1 !== $('p2').value) throw new Error('The two passwords do not match.');
      if (!P.pwOk(p1, 12)) throw new Error('Password must be 12+ characters with at least one letter and one number.');
      let res;
      try {
        res = await fetch(`${P.cfg.SUPABASE_URL}/functions/v1/bootstrap-main-admin`, { method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: P.cfg.SUPABASE_PUBLISHABLE_KEY }, body: JSON.stringify({ setup_token: token, email, password: p1 }) });
      } catch { throw new Error('Could not reach the setup function. It is probably not deployed yet (README step 4).'); }
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || `Setup failed (HTTP ${res.status}).`);
      P.msg('status', 'Main Admin created. Redirecting to sign in…', 'ok'); setTimeout(() => location.replace('../login/'), 1500);
    } catch (err) { console.error(err); P.msg('status', err.message, 'err'); btn.disabled = false; }
  };
})().catch((e) => { console.error(e); window.Platform.msg('status', e.message, 'err'); });
