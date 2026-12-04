import crypto from 'node:crypto';

// ============================================================================
// CONFIGURATION
// ============================================================================
const SESSION_COOKIE_NAME = 'cl_session';
const SESSION_TTL_DAYS = 14;
const SESSION_TTL_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;

// ============================================================================
// PASSWORD HASHING (SCRYPT + TIMING-SAFE COMPARE)
// ============================================================================
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

// ============================================================================
// SESSION MANAGEMENT & COOKIES
// ============================================================================
export async function createSession(supabase, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();

  const { error } = await supabase
    .from('sessions')
    .insert({ token, user_id: userId, expires_at: expires });
  if (error) throw error;

  return { token, expires };
}

export async function deleteSession(supabase, token) {
  if (!token) return;
  const { error } = await supabase.from('sessions').delete().eq('token', token);
  if (error) throw error;
}

export async function cleanupExpiredSessions(supabase) {
  const { error } = await supabase
    .from('sessions')
    .delete()
    .lt('expires_at', new Date().toISOString());
  if (error) throw error;
}

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    let val = part.slice(idx + 1).trim();
    try {
      val = decodeURIComponent(val);
    } catch {
      // Keep raw value if cookie contains malformed percent-encoding
    }
    cookies[key] = val;
  }
  return cookies;
}

export async function getAuthenticatedUser(supabase, req) {
  const token = parseCookies(req)[SESSION_COOKIE_NAME];
  if (!token) return null;

  const { data: sessionRow, error: sessErr } = await supabase
    .from('sessions')
    .select('token, user_id, expires_at')
    .eq('token', token)
    .maybeSingle();
  if (sessErr) throw sessErr;
  if (!sessionRow) return null;

  if (new Date(sessionRow.expires_at).getTime() < Date.now()) {
    await deleteSession(supabase, token);
    return null;
  }

  const { data: userRow, error: userErr } = await supabase
    .from('users')
    .select('id, full_name, email, avatar, google_id, currency, pay_frequency, savings_goal_pct, created_at')
    .eq('id', sessionRow.user_id)
    .maybeSingle();
  if (userErr) throw userErr;
  if (!userRow) return null;

  return {
    token,
    user: {
      id: userRow.id,
      full_name: userRow.full_name,
      email: userRow.email,
      avatar: userRow.avatar || 'mochi',
      google_linked: Boolean(userRow.google_id),
      currency: userRow.currency,
      pay_frequency: userRow.pay_frequency,
      savings_goal_pct: userRow.savings_goal_pct,
      created_at: userRow.created_at,
    },
  };
}

export function buildSessionCookie(token, maxAgeSeconds = SESSION_TTL_SECONDS) {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function buildClearSessionCookie() {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
