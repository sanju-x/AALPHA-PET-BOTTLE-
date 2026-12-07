// ONE-TIME setup of the first Main Admin. Protected by the SETUP_TOKEN secret and
// permanently locked once platform_settings.setup_complete = true.
import { adminClient, cleanEmail, cleanPassword, handle, HttpError, json } from '../_shared/util.ts';

async function same(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const A = new Uint8Array(x), B = new Uint8Array(y);
  let diff = 0; for (let i = 0; i < A.length; i++) diff |= A[i] ^ B[i];
  return diff === 0;
}

Deno.serve(handle(async (_req, body) => {
  const expected = Deno.env.get('SETUP_TOKEN') ?? '';
  if (expected.length < 16) throw new HttpError(503, 'Setup is disabled: the SETUP_TOKEN secret is missing on the server (see README step 5).');
  if (!(await same(String(body.setup_token ?? ''), expected))) throw new HttpError(403, 'Invalid setup token.');
  const email = cleanEmail(body.email);
  const password = cleanPassword(body.password, 12);

  const admin = adminClient();
  // Atomically claim the one-time setup; a second caller gets 0 rows and is refused.
  const claim = await admin.from('platform_settings').update({ setup_complete: true })
    .eq('id', 1).eq('setup_complete', false).select('id');
  if (claim.error) throw new HttpError(500, `Database is not ready (did you run the SQL migration?): ${claim.error.message}`);
  if (!claim.data?.length) throw new HttpError(409, 'Setup has already been completed. Sign in instead.');

  let userId: string | null = null;
  try {
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role: 'main_admin' } });
    if (created.error || !created.data.user) throw new HttpError(400, created.error?.message ?? 'Could not create the Main Admin account.');
    userId = created.data.user.id;
    const ins = await admin.from('main_admins').insert({ user_id: userId, is_active: true });
    if (ins.error) throw new HttpError(500, `Could not register Main Admin: ${ins.error.message}`);
    return json({ success: true, message: 'Main Admin created. You can now sign in.' }, 201);
  } catch (e) {
    // roll back so setup can be retried and no orphan Auth user is left behind
    if (userId) await admin.auth.admin.deleteUser(userId);
    await admin.from('platform_settings').update({ setup_complete: false }).eq('id', 1);
    throw e;
  }
}));
