import { GameError } from './rooms.mjs';

const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const bytes = text => new TextEncoder().encode(text);
export const hashToken = async value => hex(await crypto.subtle.digest('SHA-256', bytes(value)));
const SESSION_AGE = 30 * 86400000;

async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, ['deriveBits']);
  const hash = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 100000, salt: bytes(salt) }, key, 256);
  return 'pbkdf2-sha256:100000:' + salt + ':' + hex(hash);
}
function equal(a, b) {
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return difference === 0;
}
const publicUser = row => ({ id: row.id, username: row.username, displayName: row.display_name });

export class AccountService {
  constructor(db, now = Date.now) { this.db = db; this.now = now; }
  async limit(key, maximum, age) {
    const now = this.now();
    const hashed = await hashToken(key);
    await this.db.prepare(`INSERT INTO auth_limits(key,attempts,expires_at) VALUES (?,1,?)
      ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END,
      expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END`).bind(hashed, now + age, now, now).run();
    const row = await this.db.prepare('SELECT attempts FROM auth_limits WHERE key=?').bind(hashed).first();
    if (row.attempts > maximum) throw new GameError('Bạn thử quá nhiều lần. Hãy đợi một lúc rồi thử lại.', 429, 'RATE_LIMITED');
  }
  async register(input, address) {
    await this.limit('register:' + address, 10, 3600000);
    const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
    const name = typeof input.displayName === 'string' ? input.displayName.trim() : '';
    if (!/^[a-z0-9_]{3,30}$/.test(username)) throw new GameError('Tên đăng nhập cần 3–30 chữ thường, số hoặc dấu gạch dưới.');
    if (!name || name.length > 50) throw new GameError('Tên hiển thị cần từ 1 đến 50 ký tự.');
    this.validatePassword(input.password);
    const id = crypto.randomUUID(), hash = await passwordHash(input.password, random());
    const result = await this.db.prepare('INSERT OR IGNORE INTO users(id,username,display_name,password_hash,created_at) VALUES (?,?,?,?,?)')
      .bind(id, username, name, hash, this.now()).run();
    if (!result.meta.changes) throw new GameError('Tên đăng nhập đã được sử dụng.', 409);
    return this.newSession({ id, username, display_name: name });
  }
  validatePassword(password) {
    if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw new GameError('Mật khẩu cần từ 12 đến 128 ký tự.');
  }
  async login(input, address) {
    const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
    if (!/^[a-z0-9_]{3,30}$/.test(username) || typeof input.password !== 'string' || input.password.length > 128) throw new GameError('Tên đăng nhập hoặc mật khẩu chưa đúng.', 401);
    await this.limit('login-ip:' + address, 50, 900000);
    await this.limit('login-user:' + username, 10, 900000);
    const user = await this.db.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
    // Derive even for an unknown user to avoid a fast timing shortcut.
    const salt = user ? user.password_hash.split(':')[2] : 'quizzo-unknown-user-fixed-salt';
    const derived = await passwordHash(input.password, salt);
    if (!user || !equal(derived, user.password_hash)) throw new GameError('Tên đăng nhập hoặc mật khẩu chưa đúng.', 401, 'INVALID_CREDENTIALS');
    await this.db.prepare('DELETE FROM auth_limits WHERE key=?').bind(await hashToken('login-user:' + username)).run();
    return this.newSession(user);
  }
  async newSession(user) {
    const token = random(), now = this.now();
    await this.db.batch([
      this.db.prepare('DELETE FROM sessions WHERE expires_at<=?').bind(now),
      this.db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)').bind(await hashToken(token), user.id, now + SESSION_AGE)
    ]);
    return { user: publicUser(user), token };
  }
  async current(token) {
    if (!/^[a-f0-9]{64}$/.test(token || '')) return null;
    const user = await this.db.prepare('SELECT users.* FROM users JOIN sessions ON sessions.user_id=users.id WHERE token_hash=? AND expires_at>?')
      .bind(await hashToken(token), this.now()).first();
    return user ? publicUser(user) : null;
  }
  async require(token) {
    const user = await this.current(token);
    if (!user) throw new GameError('Hãy đăng nhập để quản lý thư viện quiz.', 401, 'LOGIN_REQUIRED');
    return user;
  }
  async logout(token) { if (token) await this.db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await hashToken(token)).run(); }
}

export function sessionCookie(token, secure = true) {
  return `quizzo_session=${token || ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? SESSION_AGE / 1000 : 0}${secure ? '; Secure' : ''}`;
}
export function requestSession(request) {
  return request.headers.get('cookie')?.match(/(?:^|;\s*)quizzo_session=([A-Za-z0-9_-]{20,6000})(?:;|$)/)?.[1] || '';
}

