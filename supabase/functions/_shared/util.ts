import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

const allowed = Deno.env.get('ALLOWED_ORIGIN') ?? '*';
export const corsHeaders = {
  'Access-Control-Allow-Origin': allowed,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

/** Wraps a handler: CORS preflight, POST-only, and every error becomes a clear JSON message. */
export function handle(fn: (req: Request, body: any) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
      let body: any = {};
      try { body = await req.json(); } catch { throw new HttpError(400, 'Request body must be valid JSON.'); }
      return await fn(req, body ?? {});
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error('Unhandled error:', e);
      return json({ error: 'Unexpected server error. Check the function logs in Supabase.' }, 500);
    }
  };
}

export function adminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new HttpError(500, 'Server is missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Verifies the bearer token AND that the user is an active Main Admin in the database. */
export async function requireMainAdmin(req: Request) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Please sign in again.');
  const admin = adminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, 'Your session is invalid or expired. Please sign in again.');
  const { data: row, error: rowErr } = await admin.from('main_admins')
    .select('user_id').eq('user_id', data.user.id).eq('is_active', true).maybeSingle();
  if (rowErr) throw new HttpError(500, `Database error: ${rowErr.message}`);
  if (!row) throw new HttpError(403, 'Main Admin permission required.');
  return { admin, user: data.user };
}

// ---------- validation ----------
export const RESERVED_SLUGS = new Set(['admin', 'master-admin', 'login', 'setup', 'assets', 'api', 'www', 'support', 'static']);
export const isEmail = (s: string) => s.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(s);
export function cleanSlug(s: unknown): string {
  const slug = String(s ?? '').trim().toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length < 2 || slug.length > 40)
    throw new HttpError(400, 'Public link ID must be 2-40 characters: lowercase letters, numbers and single hyphens.');
  if (RESERVED_SLUGS.has(slug)) throw new HttpError(400, `"${slug}" is reserved. Choose another public link ID.`);
  return slug;
}
export function cleanEmail(s: unknown): string {
  const e = String(s ?? '').trim().toLowerCase();
  if (!isEmail(e)) throw new HttpError(400, 'Enter a valid email address.');
  return e;
}
export function cleanText(s: unknown, label: string, min: number, max: number): string {
  const v = String(s ?? '').trim();
  if (v.length < min || v.length > max) throw new HttpError(400, `${label} must be ${min}-${max} characters.`);
  return v;
}
export function cleanPassword(s: unknown, min = 10): string {
  const p = String(s ?? '');
  if (p.length < min || p.length > 72 || !/[A-Za-z]/.test(p) || !/[0-9]/.test(p))
    throw new HttpError(400, `Password must be ${min}-72 characters and contain at least one letter and one number.`);
  return p;
}
export function cleanDate(s: unknown, label: string, optional = false): string | null {
  const v = String(s ?? '').trim();
  if (!v) { if (optional) return null; throw new HttpError(400, `${label} is required.`); }
  const d = new Date(v + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v)
    throw new HttpError(400, `${label} must be a valid date.`);
  return v;
}
export function checkDateOrder(from: string | null, until: string | null) {
  if (from && until && until < from) throw new HttpError(400, 'Expiry date cannot be before the start date.');
}
export function randomPassword(len = 14): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let out = Array.from(bytes, (b) => chars[b % chars.length]).join('');
  return out.slice(0, len - 2) + (bytes[0] % 8 + 2) + (bytes[1] % 8 + 2); // guarantee digits
}
export const todayIST = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** Mirrors public.company_state() in SQL. */
export function companyState(c: any): string {
  const t = todayIST();
  if (!c.is_active) return 'suspended';
  if (!c.website_enabled) return 'disabled';
  if (c.valid_from > t) return 'not_started';
  if (c.valid_until && c.valid_until < t) return 'expired';
  return 'active';
}
export function dbError(e: { code?: string; message: string }, fallback: string): HttpError {
  if (e.code === '23505') {
    if (e.message.includes('companies_slug_key')) return new HttpError(409, 'That public link ID is already used by another company.');
    if (e.message.includes('one_company_per_user')) return new HttpError(409, 'That owner login is already assigned to a company.');
    return new HttpError(409, 'A duplicate record already exists.');
  }
  if (e.code === '23514') return new HttpError(400, 'One of the values is not allowed (check dates and link ID).');
  return new HttpError(400, `${fallback}: ${e.message}`);
}
export function siteUrl(req: Request): string {
  const o = req.headers.get('Origin') || Deno.env.get('SITE_URL') || '';
  return o.replace(/\/+$/, '');
}
