import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Sign in required.' }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const tokenClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } }, auth: { persistSession: false }
  });
  const { data: { user }, error: userError } = await tokenClient.auth.getUser();
  if (userError || !user) return json({ error: 'Invalid session.' }, 401);

  const { data: mainAdmin } = await admin.from('main_admins').select('user_id')
    .eq('user_id', user.id).eq('is_active', true).maybeSingle();
  if (!mainAdmin) return json({ error: 'Main admin permission required.' }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON.' }, 400); }
  const name = String(body.name || '').trim();
  const slug = String(body.slug || '').trim().toLowerCase();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !email || password.length < 10) {
    return json({ error: 'Enter company name, a URL-safe slug, valid email and a password of at least 10 characters.' }, 400);
  }

  const { data: company, error: companyError } = await admin.from('companies')
    .insert({ name, slug, is_active: true }).select('id,name,slug').single();
  if (companyError) return json({ error: companyError.message }, 400);

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { company_name: name }
  });
  if (createError || !created.user) {
    await admin.from('companies').delete().eq('id', company.id);
    return json({ error: createError?.message || 'Could not create owner account.' }, 400);
  }

  const { error: membershipError } = await admin.from('company_admins').insert({
    company_id: company.id, user_id: created.user.id, role: 'admin', is_active: true
  });
  if (membershipError) {
    await admin.auth.admin.deleteUser(created.user.id);
    await admin.from('companies').delete().eq('id', company.id);
    return json({ error: membershipError.message }, 400);
  }

  const { error: profileError } = await admin.from('company_profiles').insert({ company_id: company.id });
  if (profileError) return json({ error: `Company and owner created, but profile setup failed: ${profileError.message}` }, 500);

  return json({ company, owner: { id: created.user.id, email }, public_url: `/?company=${encodeURIComponent(slug)}`, admin_url: '/admin/' }, 201);
});
