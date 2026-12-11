// 데스크셰어 서버: Node.js 22.13+ 내장 모듈만 사용 (외부 패키지 없음)
process.env.TZ = process.env.TZ || 'Asia/Seoul';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const UP = path.join(DATA, 'uploads');
fs.mkdirSync(UP, { recursive: true });
const PORT = +process.env.PORT || 8080;

let ADMIN_PIN = process.env.ADMIN_PIN;
if (!ADMIN_PIN) {
  const f = path.join(DATA, 'admin-pin.txt');
  if (fs.existsSync(f)) ADMIN_PIN = fs.readFileSync(f, 'utf8').trim();
  else { ADMIN_PIN = String(crypto.randomInt(100000, 999999)); fs.writeFileSync(f, ADMIN_PIN); }
  console.log(`[deskshare] 관리자 PIN: ${ADMIN_PIN} (ADMIN_PIN 환경변수로 바꿀 수 있어요)`);
}

/* ---------- DB ---------- */
const db = new DatabaseSync(path.join(DATA, 'deskshare.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, team TEXT DEFAULT '', token TEXT UNIQUE NOT NULL, is_admin INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS buildings(id INTEGER PRIMARY KEY, reg TEXT NOT NULL, name TEXT NOT NULL, addr TEXT DEFAULT '', sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS floors(id INTEGER PRIMARY KEY, building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE, name TEXT NOT NULL, sort INTEGER DEFAULT 0,
  layout TEXT NOT NULL, ver INTEGER DEFAULT 1, bg TEXT);
CREATE TABLE IF NOT EXISTS reservations(id INTEGER PRIMARY KEY, floor_id INTEGER NOT NULL REFERENCES floors(id) ON DELETE CASCADE, desk_id TEXT NOT NULL, desk_label TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id), d1 TEXT NOT NULL, d2 TEXT NOT NULL, t1 TEXT NOT NULL, t2 TEXT NOT NULL, ended INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS r_floor ON reservations(floor_id, d2);
CREATE INDEX IF NOT EXISTS r_user ON reservations(user_id, d2);
`);
const q = sql => db.prepare(sql);
const tx = fn => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e } };

/* ---------- 날짜 유틸 (서버 시간대 = Asia/Seoul) ---------- */
const p2 = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const hm = d => p2(d.getHours()) + ':' + p2(d.getMinutes());
const DT = (s, t) => { const [y, m, d] = s.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, d, h, mi) };
const addD = (s, n) => { const d = DT(s, '00:00'); d.setDate(d.getDate() + n); return ds(d) };
const kd = s => { const d = DT(s, '00:00'); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일' };
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
// 같은 책상/사람에 대해 두 예약이 아직 끝나지 않은 시간대에서 겹치는지
function busy(r, d1, d2, t1, t2, now = new Date()) {
  const a = r.d1 > d1 ? r.d1 : d1, b = r.d2 < d2 ? r.d2 : d2; if (a > b) return false;
  const s = r.t1 > t1 ? r.t1 : t1, e = r.t2 < t2 ? r.t2 : t2; if (s >= e) return false;
  for (let d = a, i = 0; d <= b && i < 400; d = addD(d, 1), i++) if (DT(d, e) > now) return true;
  return false;
}
const roomOf = (L, d) => { const cx = d.x + d.w / 2, cy = d.y + d.h / 2; return L.rooms.find(r => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) || null };

/* ---------- 첫 실행 시 샘플 사무실 구조 ---------- */
function genLayout(rooms) {
  const L = { h: 400, op: 60, rooms: [], desks: [] }; let x = 20, y = 20, rh = 0;
  rooms.forEach(([no, name, rows, cols], ri) => {
    const w = cols * 80 + 20, h = rows * 62 + 48; if (x + w > 980) { x = 20; y += rh + 24; rh = 0 }
    const rid = 'r' + crypto.randomBytes(4).toString('hex'); L.rooms.push({ id: rid, no, name, x, y, w, h });
    for (let n = 1; n <= rows * cols; n++) { const c = (n - 1) % cols, rr = Math.floor((n - 1) / cols); L.desks.push({ id: 'd' + crypto.randomBytes(5).toString('hex'), label: no + '-' + p2(n), x: x + 10 + c * 80, y: y + 40 + rr * 62, w: 70, h: 52 }) }
    x += w + 24; rh = Math.max(rh, h);
  });
  L.h = Math.max(300, y + rh + 20); return L;
}
if (!q('SELECT COUNT(*) n FROM buildings').get().n && process.env.SEED !== '0') {
  const SITES = [
    ['서울', '강남 타워', '서울 강남구 테헤란로', [['12층', [['1201', '개발실', 3, 6], ['1202', '기획실', 2, 4], ['1203', '집중업무실', 1, 4]]], ['13층', [['1301', '영업실', 3, 5], ['1302', '라운지석', 2, 3]]]]],
    ['서울', '여의도 센터', '서울 영등포구 국제금융로', [['8층', [['801', '재무실', 2, 6], ['802', '공용석', 2, 4]]]]],
    ['경기', '판교 오피스', '경기 성남시 분당구 판교역로', [['3층', [['301', '연구실', 3, 6], ['302', '협업석', 1, 4]]], ['4층', [['401', '디자인실', 2, 5]]]]],
    ['경기', '수원 지점', '경기 수원시 팔달구', [['2층', [['201', '업무실', 2, 5]]]]],
  ];
  tx(() => SITES.forEach(([reg, name, addr, floors], bi) => {
    const b = q('INSERT INTO buildings(reg,name,addr,sort) VALUES(?,?,?,?)').run(reg, name, addr, bi).lastInsertRowid;
    floors.forEach(([fn, rooms], fi) => q('INSERT INTO floors(building_id,name,sort,layout) VALUES(?,?,?,?)').run(b, fn, fi, JSON.stringify(genLayout(rooms))));
  }));
  console.log('[deskshare] 샘플 사무실 구조를 만들었어요.');
}

/* ---------- 실시간 알림 (SSE) ---------- */
const clients = new Set();
const notify = (type, data = {}) => { const s = `data: ${JSON.stringify({ type, ...data })}\n\n`; for (const c of clients) c.write(s) };
setInterval(() => { for (const c of clients) c.write(': ping\n\n') }, 25000);
// 매 분마다 알려 화면이 끝난 예약을 바로 빈칸으로 바꾸게 함
let lastMin = hm(new Date());
setInterval(() => { const m = hm(new Date()); if (m !== lastMin) { lastMin = m; notify('tick') } }, 5000);

/* ---------- HTTP ---------- */
class E extends Error { constructor(s, m) { super(m); this.s = s } }
const send = (res, s, obj, h = {}) => { const b = JSON.stringify(obj); res.writeHead(s, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h }); res.end(b) };
const body = (req, max = 1e6) => new Promise((ok, no) => { const ch = []; let n = 0;
  req.on('data', c => { n += c.length; if (n > max) { no(new E(413, '파일이 너무 커요.')); req.destroy() } else ch.push(c) });
  req.on('end', () => ok(Buffer.concat(ch))); req.on('error', no) });
const json = async req => { const b = await body(req); try { return b.length ? JSON.parse(b) : {} } catch { throw new E(400, '잘못된 요청이에요.') } };
const auth = req => { const t = (req.headers.authorization || '').replace(/^Bearer /, ''); return t ? q('SELECT * FROM users WHERE token=?').get(t) : null };
const need = req => { const u = auth(req); if (!u) throw new E(401, '로그인이 필요해요.'); return u };
const admin = req => { const u = need(req); if (!u.is_admin) throw new E(403, '관리자만 할 수 있어요.'); return u };
const str = (v, max, def) => { v = typeof v === 'string' ? v.trim().slice(0, max) : ''; if (!v && def === undefined) throw new E(400, '값을 입력해 주세요.'); return v || def };
const userOut = u => ({ id: u.id, name: u.name, team: u.team, admin: !!u.is_admin });
const floorRow = id => { const f = q('SELECT * FROM floors WHERE id=?').get(+id); if (!f) throw new E(404, '층을 찾을 수 없어요.'); return f };
const resOut = r => ({ id: r.id, floor: r.floor_id, desk: r.desk_id, label: r.desk_label, uid: r.user_id, who: r.who, team: r.team, d1: r.d1, d2: r.d2, t1: r.t1, t2: r.t2, ended: !!r.ended });
const sites = () => {
  const bs = q('SELECT * FROM buildings ORDER BY sort, id').all();
  const fs_ = q('SELECT id, building_id, name, sort, ver, bg FROM floors ORDER BY sort, id').all();
  return bs.map(b => ({ id: b.id, reg: b.reg, name: b.name, addr: b.addr, floors: fs_.filter(f => f.building_id === b.id).map(f => ({ id: f.id, name: f.name })) }));
};
const validLayout = L => {
  if (!L || !Array.isArray(L.rooms) || !Array.isArray(L.desks)) throw new E(400, '배치 데이터가 올바르지 않아요.');
  const n = v => Number.isFinite(+v) ? Math.round(+v) : 0;
  const ids = new Set(), labels = new Set();
  const out = { h: Math.min(3000, Math.max(300, n(L.h))), op: Math.min(100, Math.max(10, n(L.op) || 60)),
    rooms: L.rooms.slice(0, 500).map(r => ({ id: str(r.id, 40), no: str(r.no, 10, ''), name: str(r.name, 20, '이름 없는 실'), x: n(r.x), y: n(r.y), w: n(r.w), h: n(r.h) })),
    desks: L.desks.slice(0, 3000).map(d => ({ id: str(d.id, 40), label: str(d.label, 20), x: n(d.x), y: n(d.y), w: n(d.w), h: n(d.h) })) };
  for (const d of out.desks) { if (ids.has(d.id)) throw new E(400, '책상 ID가 중복돼요.'); ids.add(d.id); if (labels.has(d.label)) throw new E(400, `${d.label} 번호가 이 층에 두 번 있어요.`); labels.add(d.label) }
  return out;
};

const routes = [];
const on = (m, p, fn) => routes.push([m, new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn]);

on('GET', '/api/now', () => ({ now: Date.now() }));
on('POST', '/api/login', async req => {
  const b = await json(req); const name = str(b.name, 20), team = str(b.team, 30, '');
  const token = crypto.randomBytes(24).toString('base64url');
  const id = q('INSERT INTO users(name,team,token) VALUES(?,?,?)').run(name, team, token).lastInsertRowid;
  return { token, user: userOut(q('SELECT * FROM users WHERE id=?').get(id)) };
});
on('GET', '/api/me', req => ({ user: userOut(need(req)), now: Date.now() }));
on('PATCH', '/api/me', async req => { const u = need(req), b = await json(req);
  q('UPDATE users SET name=?, team=? WHERE id=?').run(str(b.name, 20), str(b.team, 30, ''), u.id); notify('res'); return { user: userOut(q('SELECT * FROM users WHERE id=?').get(u.id)) } });
on('POST', '/api/admin', async req => { const u = need(req), b = await json(req);
  if (String(b.pin || '') !== ADMIN_PIN) { await new Promise(r => setTimeout(r, 800)); throw new E(403, 'PIN이 맞지 않아요.') }
  q('UPDATE users SET is_admin=1 WHERE id=?').run(u.id); return { user: userOut({ ...u, is_admin: 1 }) } });

on('GET', '/api/sites', req => { need(req); return { sites: sites() } });
on('GET', '/api/floors/:id', (req, { id }) => { need(req); const f = floorRow(id);
  const today = ds(new Date());
  const res = q(`SELECT r.*, u.name who, u.team FROM reservations r JOIN users u ON u.id=r.user_id WHERE r.floor_id=? AND r.d2>=? ORDER BY r.d1, r.t1`).all(f.id, addD(today, -1));
  return { layout: { ...JSON.parse(f.layout), bg: f.bg ? `/uploads/${f.bg}` : null, ver: f.ver }, res: res.map(resOut), now: Date.now() } });
on('GET', '/api/my', req => { const u = need(req);
  const rs = q(`SELECT r.*, u.name who, u.team, f.name fname, f.layout, b.name bname, b.reg, b.id bid FROM reservations r JOIN users u ON u.id=r.user_id JOIN floors f ON f.id=r.floor_id JOIN buildings b ON b.id=f.building_id
    WHERE r.user_id=? AND r.d2>=? ORDER BY r.d1, r.t1`).all(u.id, addD(ds(new Date()), -30));
  const lay = {};
  return { res: rs.map(r => { const L = lay[r.floor_id] ||= JSON.parse(r.layout); const d = L.desks.find(x => x.id === r.desk_id); const rm = d && roomOf(L, d);
    return { ...resOut(r), reg: r.reg, bname: r.bname, fname: r.fname, room: rm ? { no: rm.no, name: rm.name } : { no: '', name: '공용 구역' }, bid: r.bid } }), now: Date.now() } });

on('POST', '/api/reservations', async req => { const u = need(req), b = await json(req);
  const { d1, d2, t1, t2 } = b;
  if (![d1, d2].every(isDate) || ![t1, t2].every(isTime)) throw new E(400, '날짜와 시간을 모두 입력해 주세요.');
  if (d2 < d1) throw new E(400, '종료일이 시작일보다 빠를 수 없어요.');
  if (t2 <= t1) throw new E(400, '종료 시간은 시작 시간보다 늦어야 해요.');
  if (addD(d1, 90) < d2) throw new E(400, '한 번에 최대 90일까지 예약할 수 있어요.');
  const now = new Date();
  if (DT(d2, t2) <= now) throw new E(400, '이미 지난 시간은 예약할 수 없어요.');
  return tx(() => {
    const f = floorRow(b.floor); const L = JSON.parse(f.layout); const d = L.desks.find(x => x.id === b.desk);
    if (!d) throw new E(404, '책상을 찾을 수 없어요. 배치가 바뀌었을 수 있어요.');
    const live = q(`SELECT r.*, u.name who FROM reservations r JOIN users u ON u.id=r.user_id WHERE r.d2>=? AND (r.desk_id=? AND r.floor_id=? OR r.user_id=?)`).all(ds(now), d.id, f.id, u.id);
    const c = live.find(r => r.desk_id === d.id && r.floor_id === f.id && busy(r, d1, d2, t1, t2, now));
    if (c) throw new E(409, `${c.user_id === u.id ? '이미 내가' : c.who + ' 님이'} ${c.d1 === c.d2 ? kd(c.d1) : kd(c.d1) + '부터 ' + kd(c.d2) + '까지'} ${c.t1}–${c.t2}에 예약했어요. 다른 시간을 골라 주세요.`);
    const o = live.find(r => r.user_id === u.id && busy(r, d1, d2, t1, t2, now));
    if (o) throw new E(409, `같은 시간에 이미 ${o.desk_label} 자리를 예약했어요.`);
    const id = q('INSERT INTO reservations(floor_id,desk_id,desk_label,user_id,d1,d2,t1,t2) VALUES(?,?,?,?,?,?,?,?)').run(f.id, d.id, d.label, u.id, d1, d2, t1, t2).lastInsertRowid;
    notify('res', { floor: f.id }); return { id };
  }) });
const myRes = (req, id) => { const u = need(req); const r = q('SELECT * FROM reservations WHERE id=?').get(+id);
  if (!r) throw new E(404, '예약을 찾을 수 없어요.'); if (r.user_id !== u.id && !u.is_admin) throw new E(403, '내 예약만 바꿀 수 있어요.'); return r };
// 사용 종료: 오늘 사용 중인 예약을 지금 시각에 끝냄 → 바로 빈자리
on('POST', '/api/reservations/:id/end', (req, { id }) => { const r = myRes(req, id); const now = new Date(), t = ds(now), c = hm(now);
  if (DT(r.d2, r.t2) <= now) throw new E(400, '이미 끝난 예약이에요.');
  tx(() => {
    const live = t >= r.d1 && t <= r.d2 && c >= r.t1 && c < r.t2;
    if (!live) { // 사용 시간 사이(밤 등)에 종료: 남은 날짜만 정리
      const last = c < r.t1 ? addD(t, -1) : t;
      if (last < r.d1) q('DELETE FROM reservations WHERE id=?').run(r.id); else q('UPDATE reservations SET d2=?, ended=1 WHERE id=?').run(last, r.id);
      return }
    if (c === r.t1) { // 시작하자마자 종료
      if (t === r.d1) q('DELETE FROM reservations WHERE id=?').run(r.id); else q('UPDATE reservations SET d2=?, ended=1 WHERE id=?').run(addD(t, -1), r.id);
      return }
    if (t > r.d1) { // 여러 날 예약: 어제까지는 그대로, 오늘은 지금까지만 남김
      q('UPDATE reservations SET d2=? WHERE id=?').run(addD(t, -1), r.id);
      q('INSERT INTO reservations(floor_id,desk_id,desk_label,user_id,d1,d2,t1,t2,ended) VALUES(?,?,?,?,?,?,?,?,1)').run(r.floor_id, r.desk_id, r.desk_label, r.user_id, t, t, r.t1, c);
    } else q('UPDATE reservations SET d2=?, t2=?, ended=1 WHERE id=?').run(t, c, r.id);
  });
  notify('res', { floor: r.floor_id }); return { ok: true } });
on('DELETE', '/api/reservations/:id', (req, { id }) => { const r = myRes(req, id);
  if (DT(r.d1, r.t1) <= new Date()) throw new E(400, '이미 시작한 예약은 사용 종료를 눌러 주세요.');
  q('DELETE FROM reservations WHERE id=?').run(r.id); notify('res', { floor: r.floor_id }); return { ok: true } });

/* ---- 관리자: 건물/층/배치 ---- */
on('POST', '/api/buildings', async req => { admin(req); const b = await json(req);
  const id = q('INSERT INTO buildings(reg,name,addr,sort) VALUES(?,?,?,(SELECT IFNULL(MAX(sort),0)+1 FROM buildings))').run(str(b.reg, 20), str(b.name, 40), str(b.addr, 100, '')).lastInsertRowid;
  notify('sites'); return { id } });
on('PATCH', '/api/buildings/:id', async (req, { id }) => { admin(req); const b = await json(req);
  q('UPDATE buildings SET reg=?, name=?, addr=? WHERE id=?').run(str(b.reg, 20), str(b.name, 40), str(b.addr, 100, ''), +id); notify('sites'); return { ok: true } });
on('DELETE', '/api/buildings/:id', (req, { id }) => { admin(req);
  q('SELECT bg FROM floors WHERE building_id=? AND bg IS NOT NULL').all(+id).forEach(f => fs.rm(path.join(UP, f.bg), () => {}));
  q('DELETE FROM buildings WHERE id=?').run(+id); notify('sites'); return { ok: true } });
on('POST', '/api/buildings/:id/floors', async (req, { id }) => { admin(req); const b = await json(req);
  if (!q('SELECT id FROM buildings WHERE id=?').get(+id)) throw new E(404, '건물을 찾을 수 없어요.');
  const fid = q('INSERT INTO floors(building_id,name,sort,layout) VALUES(?,?,(SELECT IFNULL(MAX(sort),0)+1 FROM floors WHERE building_id=?),?)').run(+id, str(b.name, 20), +id, JSON.stringify({ h: 400, op: 60, rooms: [], desks: [] })).lastInsertRowid;
  notify('sites'); return { id: fid } });
on('PATCH', '/api/floors/:id', async (req, { id }) => { admin(req); const b = await json(req); floorRow(id);
  q('UPDATE floors SET name=? WHERE id=?').run(str(b.name, 20), +id); notify('sites'); return { ok: true } });
on('DELETE', '/api/floors/:id', (req, { id }) => { admin(req); const f = floorRow(id); if (f.bg) fs.rm(path.join(UP, f.bg), () => {});
  q('DELETE FROM floors WHERE id=?').run(f.id); notify('sites'); return { ok: true } });
on('PUT', '/api/floors/:id/layout', async (req, { id }) => { admin(req); const b = await json(req, 2e6);
  const L = validLayout(b.layout);
  return tx(() => { const f = floorRow(id);
    if (b.ver && +b.ver !== f.ver) throw new E(409, '다른 관리자가 이 층을 먼저 바꿨어요. 새로 불러올게요.');
    const keep = new Map(L.desks.map(d => [d.id, d.label]));
    const gone = q('SELECT id, desk_id FROM reservations WHERE floor_id=?').all(f.id).filter(r => !keep.has(r.desk_id));
    const now = new Date(); let removed = 0;
    for (const r of gone) { const full = q('SELECT * FROM reservations WHERE id=?').get(r.id); if (DT(full.d2, full.t2) > now) { q('DELETE FROM reservations WHERE id=?').run(r.id); removed++ } }
    for (const [did, lab] of keep) q('UPDATE reservations SET desk_label=? WHERE floor_id=? AND desk_id=?').run(lab, f.id, did);
    q('UPDATE floors SET layout=?, ver=ver+1 WHERE id=?').run(JSON.stringify(L), f.id);
    notify('layout', { floor: f.id }); return { ver: f.ver + 1, removed };
  }) });
on('POST', '/api/floors/:id/bg', async (req, { id }) => { admin(req); const f = floorRow(id);
  const ct = req.headers['content-type'] || ''; const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[ct];
  if (!ext) throw new E(415, 'PNG, JPG, WEBP 이미지만 올릴 수 있어요.');
  const buf = await body(req, 8e6); const name = `floor${f.id}-${Date.now().toString(36)}.${ext}`;
  fs.writeFileSync(path.join(UP, name), buf);
  if (f.bg) fs.rm(path.join(UP, f.bg), () => {});
  q('UPDATE floors SET bg=? WHERE id=?').run(name, f.id); notify('layout', { floor: f.id }); return { bg: `/uploads/${name}` } });
on('DELETE', '/api/floors/:id/bg', (req, { id }) => { admin(req); const f = floorRow(id); if (f.bg) fs.rm(path.join(UP, f.bg), () => {});
  q('UPDATE floors SET bg=NULL WHERE id=?').run(f.id); notify('layout', { floor: f.id }); return { ok: true } });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };
function serveFile(res, base, rel) {
  const p = path.normalize(path.join(base, rel)); if (!p.startsWith(base)) return false;
  let st; try { st = fs.statSync(p) } catch { return false } if (!st.isFile()) return false;
  const ext = path.extname(p);
  res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'content-length': st.size,
    'cache-control': base === UP ? 'public, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff' });
  fs.createReadStream(p).pipe(res); return true;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const p = decodeURIComponent(url.pathname);
  try {
    if (p === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      res.write('retry: 3000\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    if (p.startsWith('/api/')) {
      for (const [m, re, fn] of routes) { const mt = m === req.method && re.exec(p); if (mt) return send(res, 200, await fn(req, mt.groups || {}, url)) }
      throw new E(404, '없는 주소예요.');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new E(405, '허용되지 않는 요청이에요.');
    if (p.startsWith('/uploads/') && serveFile(res, UP, p.slice(9))) return;
    if (serveFile(res, PUB, p === '/' ? 'index.html' : p)) return;
    serveFile(res, PUB, 'index.html'); // 앱 내부 경로는 index.html로
  } catch (e) {
    if (!(e instanceof E)) console.error(e);
    send(res, e.s || 500, { error: e instanceof E ? e.message : '서버 오류가 났어요. 잠시 후 다시 시도해 주세요.' });
  }
}).listen(PORT, () => console.log(`[deskshare] http://localhost:${PORT}`));
