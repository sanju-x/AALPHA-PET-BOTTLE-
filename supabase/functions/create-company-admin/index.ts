// Main Admin only. One call creates: company + owner login + owner link + profile + draft + validity.
import { checkDateOrder, cleanDate, cleanEmail, cleanPassword, cleanSlug, cleanText, dbError, handle, HttpError,
  json, randomPassword, requireMainAdmin, siteUrl } from '../_shared/util.ts';

Deno.serve(handle(async (req, body) => {
  const { admin } = await requireMainAdmin(req);

  const name = cleanText(body.name, 'Business name', 2, 120);
  const ownerName = cleanText(body.owner_name, 'Owner name', 2, 100);
  const slug = cleanSlug(body.slug);
  const email = cleanEmail(body.email);
  const validFrom = cleanDate(body.valid_from, 'Validity start date')!;
  const validUntil = cleanDate(body.valid_until, 'Validity expiry date', true);
  checkDateOrder(validFrom, validUntil);
  const mode = body.mode === 'invite' ? 'invite' : 'password';
  const password = mode === 'password' ? cleanPassword(body.password) : randomPassword(20);

  const dup = await admin.from('companies').select('id').eq('slug', slug).maybeSingle();
  if (dup.error) throw new HttpError(500, `Database error: ${dup.error.message}`);
  if (dup.data) throw new HttpError(409, 'That public link ID is already used by another company.');

  // 1) Auth user
  const created = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name: ownerName, role: 'owner', must_change_password: true },
  });
  if (created.error || !created.data.user) {
    const m = created.error?.message ?? '';
    if (/already|registered|exists/i.test(m)) throw new HttpError(409, 'This email already has a login. Use a different owner email.');
    throw new HttpError(400, m || 'Could not create the owner account.');
  }
  const userId = created.data.user.id;

  // 2) Company + profile + draft + membership in ONE database transaction
  const tx = await admin.rpc('create_company_tx', {
    p_name: name, p_slug: slug, p_owner_id: userId, p_owner_name: ownerName, p_owner_email: email,
    p_valid_from: validFrom, p_valid_until: validUntil,
  });
  if (tx.error) {
    const del = await admin.auth.admin.deleteUser(userId); // roll back the Auth user
    if (del.error) console.error('Rollback failed for user', userId, del.error.message);
    throw dbError(tx.error, 'Could not create the company');
  }

  // 3) Optional invitation link (works without any email/SMTP setup: you copy and send it yourself)
  let inviteLink: string | null = null, warning: string | null = null;
  if (mode === 'invite') {
    const link = await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: `${siteUrl(req)}/login/` } });
    if (link.error) warning = `Company created, but the invitation link failed: ${link.error.message}. Use "Send reset link" in Manage.`;
    else inviteLink = link.data.properties.action_link;
  }
  return json({ company: { id: tx.data, name, slug }, owner: { id: userId, email, name: ownerName },
    mode, invite_link: inviteLink, warning }, 201);
}));
