// Main Admin only. Actions: list, update, set_status, change_owner_email, update_owner_name,
// reset_password, send_reset_link, set_owner_active, delete
import { checkDateOrder, cleanDate, cleanEmail, cleanPassword, cleanSlug, cleanText, companyState, dbError, handle,
  HttpError, json, randomPassword, requireMainAdmin, siteUrl, todayIST } from '../_shared/util.ts';

const BUCKETS = ['product-images', 'company-media'];

Deno.serve(handle(async (req, body) => {
  const { admin } = await requireMainAdmin(req);
  const action = String(body.action ?? '');

  if (action === 'list') {
    const [cs, ms, ps] = await Promise.all([
      admin.from('companies').select('id,name,slug,is_active,website_enabled,valid_from,valid_until,created_at,updated_at,owner_name,owner_email')
        .order('created_at', { ascending: false }),
      admin.from('company_admins').select('company_id,user_id,role,is_active'),
      admin.from('products').select('company_id'),
    ]);
    if (cs.error) throw new HttpError(500, cs.error.message);
    if (ms.error) throw new HttpError(500, ms.error.message);
    const counts = new Map<string, number>();
    for (const p of ps.data ?? []) counts.set(p.company_id, (counts.get(p.company_id) ?? 0) + 1);
    const today = todayIST();
    const rows = await Promise.all((cs.data ?? []).map(async (c) => {
      const ms1 = (ms.data ?? []).filter((m) => m.company_id === c.id);
      const m = ms1.find((x) => x.role === 'owner') ?? ms1[0];
      let owner: any = null;
      if (m) {
        const u = await admin.auth.admin.getUserById(m.user_id);
        const au: any = u.data?.user;
        owner = { user_id: m.user_id, email: au?.email ?? c.owner_email, name: c.owner_name, last_sign_in_at: au?.last_sign_in_at ?? null,
          created_at: au?.created_at ?? null, disabled: !m.is_active || (au?.banned_until ? new Date(au.banned_until) > new Date() : false),
          must_change_password: au?.user_metadata?.must_change_password === true };
      }
      const days_left = c.valid_until ? Math.round((Date.parse(c.valid_until) - Date.parse(today)) / 86400000) : null;
      return { ...c, status: companyState(c), days_left, product_count: counts.get(c.id) ?? 0, owner };
    }));
    return json({ companies: rows, today });
  }

  if (action === 'delete') return await deleteCompany(admin, body);

  // everything below targets one existing company
  const companyId = String(body.company_id ?? '');
  const { data: company, error: ce } = await admin.from('companies').select('*').eq('id', companyId).maybeSingle();
  if (ce) throw new HttpError(500, ce.message);
  if (!company) throw new HttpError(404, 'Company not found.');
  const { data: member } = await admin.from('company_admins').select('user_id,role,is_active').eq('company_id', companyId)
    .order('role', { ascending: true }).limit(1).maybeSingle();
  const needOwner = () => { if (!member) throw new HttpError(404, 'No owner account is assigned to this company.'); return member.user_id as string; };

  switch (action) {
    case 'update': {
      const u: Record<string, unknown> = {};
      if (body.name !== undefined) u.name = cleanText(body.name, 'Business name', 2, 120);
      if (body.slug !== undefined) u.slug = cleanSlug(body.slug);
      if (body.owner_name !== undefined) u.owner_name = cleanText(body.owner_name, 'Owner name', 2, 100);
      if (body.valid_from !== undefined) u.valid_from = cleanDate(body.valid_from, 'Validity start date');
      if (body.valid_until !== undefined) u.valid_until = cleanDate(body.valid_until, 'Validity expiry date', true);
      if (body.website_enabled !== undefined) u.website_enabled = body.website_enabled === true;
      checkDateOrder((u.valid_from as string) ?? company.valid_from, ('valid_until' in u ? u.valid_until : company.valid_until) as string | null);
      if (!Object.keys(u).length) throw new HttpError(400, 'Nothing to update.');
      const r = await admin.from('companies').update(u).eq('id', companyId);
      if (r.error) throw dbError(r.error, 'Could not update the company');
      return json({ success: true, message: 'Company updated.' });
    }
    case 'set_status': {
      if (typeof body.is_active !== 'boolean') throw new HttpError(400, 'is_active must be true or false.');
      const r = await admin.from('companies').update({ is_active: body.is_active }).eq('id', companyId);
      if (r.error) throw dbError(r.error, 'Could not change status');
      return json({ success: true, message: body.is_active ? 'Company activated.' : 'Company suspended. Its website and owner login are now blocked.' });
    }
    case 'change_owner_email': {
      const uid = needOwner(); const email = cleanEmail(body.email);
      const r = await admin.auth.admin.updateUserById(uid, { email, email_confirm: true });
      if (r.error) throw new HttpError(/already|registered/i.test(r.error.message) ? 409 : 400,
        /already|registered/i.test(r.error.message) ? 'That email already has a login.' : r.error.message);
      await admin.from('companies').update({ owner_email: email }).eq('id', companyId);
      return json({ success: true, message: `Owner login email changed to ${email}.` });
    }
    case 'update_owner_name': {
      const r = await admin.from('companies').update({ owner_name: cleanText(body.owner_name, 'Owner name', 2, 100) }).eq('id', companyId);
      if (r.error) throw dbError(r.error, 'Could not update owner name');
      return json({ success: true, message: 'Owner name updated.' });
    }
    case 'reset_password': {
      const uid = needOwner();
      const password = body.password ? cleanPassword(body.password) : randomPassword(14);
      const cur = await admin.auth.admin.getUserById(uid);
      const meta = { ...(cur.data?.user?.user_metadata ?? {}), must_change_password: true };
      const r = await admin.auth.admin.updateUserById(uid, { password, user_metadata: meta });
      if (r.error) throw new HttpError(400, r.error.message);
      // The new password is returned ONCE so the Main Admin can pass it on. It is never stored.
      return json({ success: true, message: 'Password reset. The owner must change it at next sign-in.', temp_password: password });
    }
    case 'send_reset_link': {
      const uid = needOwner();
      const au = await admin.auth.admin.getUserById(uid);
      const email = au.data?.user?.email; if (!email) throw new HttpError(404, 'Owner email not found.');
      const l = await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: `${siteUrl(req)}/login/` } });
      if (l.error) throw new HttpError(400, l.error.message);
      return json({ success: true, message: 'Reset link created. Send it to the owner.', link: l.data.properties.action_link });
    }
    case 'set_owner_active': {
      const uid = needOwner(); if (typeof body.active !== 'boolean') throw new HttpError(400, 'active must be true or false.');
      const a = await admin.auth.admin.updateUserById(uid, { ban_duration: body.active ? 'none' : '876000h' });
      if (a.error) throw new HttpError(400, a.error.message);
      const r = await admin.from('company_admins').update({ is_active: body.active }).eq('company_id', companyId).eq('user_id', uid);
      if (r.error) throw dbError(r.error, 'Could not update owner');
      return json({ success: true, message: body.active ? 'Owner login re-enabled.' : 'Owner login disabled.' });
    }
    default: throw new HttpError(400, `Unknown action "${action}".`);
  }
}));

async function deleteCompany(admin: any, body: any) {
  const id = String(body.company_id ?? '');
  const { data: c } = await admin.from('companies').select('id,slug,name').eq('id', id).maybeSingle();
  if (!c) throw new HttpError(404, 'Company not found.');
  if (String(body.confirm_slug ?? '') !== c.slug) throw new HttpError(400, `Type the company's link ID "${c.slug}" to confirm deletion.`);
  const { data: members } = await admin.from('company_admins').select('user_id').eq('company_id', id);
  const { data: mains } = await admin.from('main_admins').select('user_id');
  const protectedIds = new Set((mains ?? []).map((m: any) => m.user_id));

  // 1) stored images  2) company row (cascades products/profile/draft/membership)  3) owner login(s)
  for (const bucket of BUCKETS) {
    for (let i = 0; i < 20; i++) {
      const { data: files, error } = await admin.storage.from(bucket).list(id, { limit: 1000 });
      if (error) throw new HttpError(500, `Could not list ${bucket} files: ${error.message}`);
      if (!files?.length) break;
      const rm = await admin.storage.from(bucket).remove(files.map((f: any) => `${id}/${f.name}`));
      if (rm.error) throw new HttpError(500, `Could not delete ${bucket} files: ${rm.error.message}`);
    }
  }
  const del = await admin.from('companies').delete().eq('id', id);
  if (del.error) throw new HttpError(500, `Could not delete company: ${del.error.message}`);
  const failed: string[] = [];
  for (const m of members ?? []) {
    if (protectedIds.has(m.user_id)) continue; // never delete a Main Admin login
    const r = await admin.auth.admin.deleteUser(m.user_id);
    if (r.error) failed.push(r.error.message);
  }
  return json({ success: true, message: failed.length
    ? `Company deleted, but an owner login could not be removed: ${failed[0]}` : `${c.name} and all its data were deleted.` });
}
