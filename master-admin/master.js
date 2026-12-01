
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  let db = null;

  // Supabase configuration
  const url = (window.AALPHA_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (window.AALPHA_SUPABASE_ANON_KEY || '').trim();

  const configured =
    url.startsWith('https://') &&
    !url.includes('YOUR-PROJECT') &&
    key.length > 0 &&
    !key.includes('YOUR_SUPABASE');

  // Safe status-message handler
  function msg(id, text, error = false) {
    const element = $(id);

    if (!element) {
      console.warn(`Missing HTML element: #${id}. Message: ${text}`);
      return;
    }

    element.textContent = text;
    element.classList.toggle('error', error);
  }

  // HTML escaping
  function safe(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[char]);
  }

  // Show/hide dashboard
  function showApp(show) {
    const app = $('app');
    const logout = $('logout');

    if (app) app.classList.toggle('hidden', !show);
    if (logout) logout.classList.toggle('hidden', !show);
  }

  // Main Admin authorization
  async function authorize(session) {
    const { data, error } = await db
      .from('main_admins')
      .select('user_id')
      .eq('user_id', session.user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (error) {
      throw new Error(`Main Admin verification failed: ${error.message}`);
    }

    if (!data) {
      throw new Error(
        'This account is not approved as a Main Admin. Check public.main_admins.'
      );
    }

    showApp(true);
    await loadCompanies();
  }

  // Load companies
  async function loadCompanies() {
    msg('listStatus', 'Loading companies...');

    const { data, error } = await db
      .from('companies')
      .select('id,name,slug,is_active,created_at')
      .order('created_at', { ascending: false });

    if (error) throw error;

    const container = $('companies');

    if (!container) {
      throw new Error('HTML element #companies was not found.');
    }

    const companies = data || [];

    container.innerHTML = companies.map(company => {
      const link =
        `${location.origin}/?company=${encodeURIComponent(company.slug)}`;

      return `
        <div class="company">
          <div>
            <strong>${safe(company.name)}</strong>
            <small>
              ${safe(company.slug)} ·
              ${company.is_active ? 'Active' : 'Disabled'}
            </small>
            <br>
            <a href="${safe(link)}" target="_blank" rel="noopener noreferrer">
              ${safe(link)}
            </a>
          </div>

          <button
            type="button"
            class="btn secondary"
            data-copy="${safe(link)}">
            Copy public link
          </button>
        </div>
      `;
    }).join('') || '<p class="muted">No companies found.</p>';

    // Copy public links
    container.querySelectorAll('[data-copy]').forEach(button => {
      button.onclick = async () => {
        try {
          await navigator.clipboard.writeText(button.dataset.copy);
          button.textContent = 'Copied!';
        } catch (error) {
          console.error('Clipboard error:', error);
          msg('listStatus', 'Could not copy the link. Please copy it manually.', true);
        }
      };
    });

    msg('listStatus', `${companies.length} company record(s).`);
  }

  // Application initialization
  async function init() {
    if (!configured) {
      throw new Error(
        'Supabase is not configured. Check admin/config.js.'
      );
    }

    if (!window.supabase?.createClient) {
      throw new Error(
        'Supabase library not loaded. Check the Supabase script in index.html.'
      );
    }

    db = window.supabase.createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });

    // Check current session
    const {
      data: { session },
      error: sessionError
    } = await db.auth.getSession();

    if (sessionError) throw sessionError;

    if (!session) {
      location.replace('../admin/');
      return;
    }

    // Verify Main Admin account
    try {
      await authorize(session);
    } catch (error) {
      console.error('Main Admin authorization error:', error);
      showApp(false);
      msg('loginStatus', error.message, true);
      return;
    }

    // Logout
    const logout = $('logout');

    if (logout) {
      logout.onclick = async () => {
        const { error } = await db.auth.signOut();

        if (error) {
          msg('listStatus', error.message, true);
          return;
        }

        location.replace('../admin/');
      };
    }

    // Refresh companies
    const refresh = $('refresh');

    if (refresh) {
      refresh.onclick = () => {
        loadCompanies().catch(error => {
          console.error(error);
          msg('listStatus', error.message, true);
        });
      };
    }

    // Change Main Admin password
    const passwordForm = $('passwordForm');

    if (passwordForm) {
      passwordForm.onsubmit = async event => {
        event.preventDefault();

        const password = $('newMainPassword')?.value || '';
        const confirmPassword = $('confirmMainPassword')?.value || '';

        if (password !== confirmPassword) {
          msg('passwordStatus', 'The passwords do not match.', true);
          return;
        }

        if (password.length < 12) {
          msg('passwordStatus', 'Use at least 12 characters.', true);
          return;
        }

        msg('passwordStatus', 'Updating password...');

        const { error } = await db.auth.updateUser({
          password
        });

        if (error) {
          msg('passwordStatus', error.message, true);
          return;
        }

        passwordForm.reset();

        msg(
          'passwordStatus',
          'Password updated successfully. Use the new password next time you sign in.'
        );
      };
    }

    // Automatically generate company slug
    const companyName = $('companyName');
    const slug = $('slug');

    if (companyName && slug) {
      companyName.oninput = () => {
        slug.value = companyName.value
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
      };
    }

    // Create company and business owner
    const createForm = $('createForm');

    if (createForm) {
      createForm.onsubmit = async event => {
        event.preventDefault();

        const button = event.submitter ||
          createForm.querySelector('[type="submit"]');

        if (button) button.disabled = true;

        msg('createStatus', 'Creating company and owner...');

        try {
          const {
            data: { session: currentSession },
            error: authError
          } = await db.auth.getSession();

          if (authError) throw authError;
          if (!currentSession) throw new Error('Your session has expired. Please sign in again.');

          const name = $('companyName')?.value.trim() || '';
          const companySlug = $('slug')?.value.trim() || '';
          const email = $('ownerEmail')?.value.trim() || '';
          const password = $('ownerPassword')?.value || '';

          if (!name || !companySlug || !email || !password) {
            throw new Error('Please complete all company and owner fields.');
          }

          const response = await fetch(
            `${url}/functions/v1/create-company-admin`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'apikey': key,
                'Authorization': `Bearer ${currentSession.access_token}`
              },
              body: JSON.stringify({
                name,
                slug: companySlug,
                email,
                password
              })
            }
          );

          const result = await response.json();

          if (!response.ok) {
            throw new Error(
              result.error || 'Could not create company.'
            );
          }

          msg(
            'createStatus',
            `Created ${result.company.name}. Owner login: ${result.owner.email}. Public link: ${location.origin}${result.public_url}`
          );

          createForm.reset();

          await loadCompanies();

        } catch (error) {
          console.error('Company creation error:', error);
          msg('createStatus', error.message, true);

        } finally {
          if (button) button.disabled = false;
        }
      };
    }
  }

  // Start application
  init().catch(error => {
    console.error('Main Admin initialization error:', error);
    showApp(false);
    msg('loginStatus', error.message, true);
  });

})();
