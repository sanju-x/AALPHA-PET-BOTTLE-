(async function () {
  const P = window.Platform, $ = P.$;
  const isRecovery = /type=recovery/.test(location.hash);   // captured before supabase-js clears the hash
  const show = (id) => ['signinForm', 'forgotForm', 'setpwForm', 'blocked'].forEach((x) => $(x).classList.toggle('hidden', x !== id));
  $('pwRule').textContent = P.PW_RULE; P.bindPwToggle();
  if (!P.configured) { P.msg('status', 'Setup needed: paste your Supabase publishable key into assets/js/config.js.', 'err'); return; }
  const db = P.client();

  try { const { data } = await db.rpc('platform_info'); if (data && data.setup_complete === false) $('setupHint').classList.remove('hidden'); }
  catch (e) { console.error(e); }

  const blockedText = {
    expired: ['Plan expired', 'Your plan has expired. Please contact the admin to renew it.'],
    suspended: ['Account suspended', 'This account has been suspended. Please contact the admin.'],
    disabled: ['Website disabled', 'This account is currently disabled. Please contact the admin.'],
    not_started: ['Plan not started', 'Your plan has not started yet. Please contact the admin.'],
    owner_disabled: ['Login disabled', 'Your login has been disabled. Please contact the admin.'],
    none: ['No access', 'This login is not linked to any company. Please contact the admin.'],
  };
  function showBlocked(state, contact) {
    const [t, m] = blockedText[state] || blockedText.none;
    $('blockedTitle').textContent = t; $('blockedText').textContent = m; $('blockedContact').innerHTML = P.contactHtml(contact);
    P.msg('status', ''); show('blocked');
  }
  $('blockedOut').onclick = async () => { await db.auth.signOut(); show('signinForm'); };

  async function route(session) {
    if (session.user.user_metadata && session.user.user_metadata.must_change_password === true) { show('setpwForm'); P.msg('status', ''); return; }
    const { data, error } = await db.rpc('my_access');
    if (error) throw new Error('Could not check your account: ' + error.message + ' (has the SQL migration been run?)');
    if (data.role === 'main_admin') return location.replace('../master-admin/');
    if (data.role === 'owner') return data.state === 'active' ? location.replace('../admin/') : showBlocked(data.state, data.contact);
    showBlocked('none', data.contact);
  }

  $('signinForm').onsubmit = async (e) => {
    e.preventDefault(); const btn = $('signinBtn'); btn.disabled = true; P.msg('status', 'Signing in…');
    try {
      const email = $('email').value.trim(), password = $('password').value;
      if (!email || !password) throw new Error('Enter your email and password.');
      const { data, error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error; await route(data.session);
    } catch (err) { console.error(err); P.msg('status', P.friendlyAuthError(err), 'err'); } finally { btn.disabled = false; }
  };
  $('forgotLink').onclick = (e) => { e.preventDefault(); P.msg('status', ''); show('forgotForm'); };
  $('backLink').onclick = (e) => { e.preventDefault(); P.msg('status', ''); show('signinForm'); };
  $('forgotForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const email = $('fEmail').value.trim(); if (!email) throw new Error('Enter your login email.');
      const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/login/' });
      if (error) throw error; P.msg('status', 'If that email has an account, a reset link has been sent.', 'ok');
    } catch (err) { console.error(err); P.msg('status', P.friendlyAuthError(err), 'err'); }
  };
  $('setpwForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const a = $('np1').value, b = $('np2').value;
      if (a !== b) throw new Error('The two passwords do not match.');
      if (!P.pwOk(a)) throw new Error(P.PW_RULE);
      const { error } = await db.auth.updateUser({ password: a, data: { must_change_password: false } });
      if (error) throw error;
      const { data: { session } } = await db.auth.getSession(); P.msg('status', 'Password saved.', 'ok'); await route(session);
    } catch (err) { console.error(err); P.msg('status', P.friendlyAuthError(err), 'err'); }
  };

  const { data: { session } } = await db.auth.getSession();
  if (session) {
    if (isRecovery) { show('setpwForm'); P.msg('status', 'Choose a new password to continue.'); }
    else { try { await route(session); } catch (err) { console.error(err); P.msg('status', err.message, 'err'); } }
  }
  db.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') { show('setpwForm'); P.msg('status', 'Choose a new password to continue.'); } });
})().catch((e) => { console.error(e); window.Platform.msg('status', e.message, 'err'); });
