// Classical Academy — book-proxy (Cloudflare Worker)
// Streams a PRIVATE Google Drive PDF to a signed-in student who is allowed to read it. The student never gets a Drive link.
// Settings (Worker → Settings → Variables and Secrets):
//   SUPABASE_URL       e.g. https://wjkajjwcohtgrzpfmoxy.supabase.co
//   SUPABASE_ANON_KEY  the public anon key
//   ALLOWED_ORIGIN     e.g. https://classical-academy.durjoy9095.workers.dev
//   GOOGLE_SA_KEY      (Secret) the whole service-account JSON key
let cached = { token: null, exp: 0 };
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRIVE_ID = /^[A-Za-z0-9_-]{10,100}$/;

async function googleToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (cached.token && cached.exp - 60 > now) return cached.token;
  const sa = JSON.parse(env.GOOGLE_SA_KEY);
  const head = enc({ alg: 'RS256', typ: 'JWT' });
  const claim = enc({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/drive.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const pem = sa.private_key.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`)));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }) });
  if (!r.ok) throw new Error('google token');
  const j = await r.json(); cached = { token: j.access_token, exp: now + (j.expires_in || 3600) };
  return cached.token;
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const okOrigin = origin === env.ALLOWED_ORIGIN;
    const cors = okOrigin ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length' } : { 'Vary': 'Origin' };
    const send = (status, text) => new Response(text, { status, headers: { ...cors, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: okOrigin ? { ...cors, 'Access-Control-Allow-Headers': 'Authorization, Range', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400' } : {} });
    if (req.method !== 'GET') return send(405, 'method');
    if (!okOrigin) return send(403, 'origin');
    const url = new URL(req.url), kind = url.searchParams.get('k'), id = url.searchParams.get('id') || '';
    if (!['book', 'product'].includes(kind) || !UUID.test(id)) return send(400, 'bad request');
    const auth = req.headers.get('Authorization') || '';
    if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return send(401, 'login required');

    // 1) may THIS user read this book? (decided by the database, with the user's own token)
    let driveId;
    try {
      const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/book_drive_id`, { method: 'POST', headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify({ p_kind: kind, p_id: id }) });
      if (r.status === 401) return send(401, 'login required');
      if (!r.ok) return send(502, 'check failed');
      driveId = await r.json();
    } catch { return send(502, 'check failed'); }
    if (!driveId || typeof driveId !== 'string' || !DRIVE_ID.test(driveId)) return send(403, 'not allowed');

    // 2) stream it from Drive (Range requests pass through, so big books load page by page)
    let token;
    try { token = await googleToken(env); } catch { return send(502, 'drive auth failed'); }
    const h = { Authorization: `Bearer ${token}` }; const range = req.headers.get('Range'); if (range && /^bytes=\d*-\d*$/.test(range)) h.Range = range;
    const d = await fetch(`https://www.googleapis.com/drive/v3/files/${driveId}?alt=media&supportsAllDrives=true`, { headers: h });
    if (!d.ok && d.status !== 206) return send(d.status === 404 ? 404 : 502, d.status === 404 ? 'file not found (share it with the service account)' : 'drive error');
    const out = { ...cors, 'content-type': 'application/pdf', 'content-disposition': 'inline', 'cache-control': 'private, no-store', 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff' };
    for (const k of ['content-range', 'content-length']) { const v = d.headers.get(k); if (v) out[k] = v; }
    return new Response(d.body, { status: d.status, headers: out });
  },
};
