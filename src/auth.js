const crypto = require('node:crypto');

const SECRET = process.env.AUTH_SECRET || crypto.createHash('sha256').update('icast-2027-hyderabad-secret-v1').digest('hex');
const CHAIR_PASSCODE = process.env.CHAIR_PASSCODE || 'icast2027-chair';
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!data.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function issueChairToken(passcode) {
  if (String(passcode || '').trim() !== CHAIR_PASSCODE) {
    return null;
  }
  return signToken({
    role: 'chair',
    exp: Date.now() + TOKEN_TTL_MS
  });
}

function getChairSession(req) {
  const header = req.headers['authorization'] || '';
  if (!header.startsWith('Bearer ')) return null;
  return verifyToken(header.slice(7).trim());
}

module.exports = {
  CHAIR_PASSCODE,
  issueChairToken,
  getChairSession
};
