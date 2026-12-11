'use strict';
{
/* ---------- 공통 ---------- */
const $ = id => document.getElementById(id);
const p2 = n => String(n).padStart(2, '0');
const ds = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const hm = d => p2(d.getHours()) + ':' + p2(d.getMinutes());
const DT = (s, t) => { const [y, m, d] = s.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, d, h, mi) };
const addD = (s, n) => { const d = DT(s, '00:00'); d.setDate(d.getDate() + n); return ds(d) };
const kd = s => { const d = DT(s, '00:00'); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + '일월화수목금토'[d.getDay()] + ')' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const roomOf = (L, d) => { const cx = d.x + d.w / 2, cy = d.y + d.h / 2; return L.rooms.find(r => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) || null };
const OPEN = { id: '', no: '', name: '공용 구역' };
const rname = r => (r.no ? r.no + '호 ' : '') + r.name;
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let tt; const toast = m => { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600) };
const isMobile = () => matchMedia('(max-width:900px)').matches;

/* ---------- 서버 통신 ---------- */
let TOKEN = localStorage.getItem('deskshare.token') || '';
let skew = 0; // 서버 시계 - 내 시계
const NOW = () => new Date(Date.now() + skew);
async function api(path, opt = {}) {
  const h = { ...(opt.headers || {}) }; if (TOKEN) h.authorization = 'Bearer ' + TOKEN;
  let body = opt.body; if (body && !(body instanceof Blob)) { body = JSON.stringify(body); h['content-type'] = 'application/json' }
  let r; try { r = await fetch(path, { method: opt.method || 'GET', headers: h, body }) } catch (e) { setOffline(true); throw new Error('서버에 연결할 수 없어요. 네트워크를 확인해 주세요.') }
  setOffline(false);
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { TOKEN = ''; localStorage.removeItem('deskshare.token'); showLogin(); }
  if (!r.ok) { const e = new Error(j.error || '요청을 처리하지 못했어요.'); e.status = r.status; throw e }
  if (j.now) skew = j.now - Date.now();
  return j;
}
const setOffline = o => { $('offline').hidden = !o };

/* ---------- 상태 ---------- */
const S = { me: null, sites: [], reg: '', b: 0, f: 0, r: '', q: '', only: false, sel: null, view: 'find', L: null, res: [], mine: [], eb: 0, ef: 0, EL: null, es: null };
const BLD = () => S.sites;
const REGS = () => [...new Set(S.sites.map(b => b.reg))];
const bOf = id => S.sites.find(b => b.id == id);
const fOf = id => { for (const b of S.sites) { const f = b.floors.find(f => f.id == id); if (f) return { b, f } } return null };
let DESKS = {};
function rebuild() { DESKS = {}; const o = fOf(S.f); if (!S.L || !o) return; S.L.desks.forEach(d => { DESKS[d.id] = { id: d.id, label: d.label, b: o.b, f: o.f, r: roomOf(S.L, d) || OPEN, g: d } }) }
const isMe = r => S.me && r.uid === S.me.id;

function rstate(r) { const now = NOW(); if (DT(r.d2, r.t2) <= now) return 'done'; const t = ds(now), c = hm(now);
  return (t >= r.d1 && t <= r.d2 && c >= r.t1 && c < r.t2) ? 'live' : 'next' }
function busy(r, d1, d2, t1, t2) { const a = r.d1 > d1 ? r.d1 : d1, b = r.d2 < d2 ? r.d2 : d2; if (a > b) return false;
  const s = r.t1 > t1 ? r.t1 : t1, e = r.t2 < t2 ? r.t2 : t2; if (s >= e) return false; const now = NOW();
  for (let d = a, i = 0; d <= b && i < 400; d = addD(d, 1), i++) if (DT(d, e) > now) return true; return false }
const W = () => ({ d1: $('fd1').value, d2: $('fd2').value, t1: $('ft1').value, t2: $('ft2').value });
function deskStat(id) { const w = W(); const rs = S.res.filter(r => r.desk === id && busy(r, w.d1, w.d2, w.t1, w.t2));
  if (!rs.length) return { k: 'free' }; const live = rs.find(r => rstate(r) === 'live'); const r = live || rs[0];
  return { k: isMe(r) ? 'mine' : live ? 'live' : 'busy', r, live: !!live } }

function initFilters() { const now = NOW(), t = ds(now); let m = now.getHours() * 60 + (now.getMinutes() >= 30 ? 30 : 0);
  const t1 = p2(Math.floor(m / 60)) + ':' + p2(m % 60); const e = Math.max(18 * 60, m + 60); const t2 = e >= 24 * 60 ? '23:59' : p2(Math.floor(e / 60)) + ':' + p2(e % 60);
  $('fd1').value = t; $('fd2').value = t; $('ft1').value = t1; $('ft2').value = t2 }

/* ---------- 데이터 불러오기 ---------- */
async function loadSites() { const j = await api('/api/sites'); S.sites = j.sites; localStorage.setItem('deskshare.sites', JSON.stringify(j.sites)) }
let floorReq = 0;
async function loadFloor() { if (!S.f) { S.L = null; S.res = []; rebuild(); return } const n = ++floorReq;
  const j = await api('/api/floors/' + S.f); if (n !== floorReq) return; S.L = j.layout; S.res = j.res; rebuild() }
async function loadMine() { const j = await api('/api/my'); S.mine = j.res }
const remember = () => localStorage.setItem('deskshare.pos', JSON.stringify({ reg: S.reg, b: S.b, f: S.f }));

function fixSel() {
  const regs = REGS(); if (!regs.includes(S.reg)) S.reg = regs[0] || '';
  const bs = BLD().filter(b => b.reg === S.reg); if (!bs.find(b => b.id == S.b)) S.b = bs[0]?.id || 0;
  const b = bOf(S.b); if (!b || !b.floors.find(f => f.id == S.f)) S.f = b?.floors[0]?.id || 0;
}
function renderSel() {
  fixSel();
  $('regions').innerHTML = REGS().map(g => `<button class="chip" aria-pressed="${g === S.reg}" data-reg="${esc(g)}">${esc(g)}<small>${BLD().filter(b => b.reg === g).length}곳</small></button>`).join('');
  const bs = BLD().filter(b => b.reg === S.reg);
  $('fb').innerHTML = bs.map(b => `<option value="${b.id}"${b.id == S.b ? ' selected' : ''}>${esc(b.name)}</option>`).join('') || '<option value="">건물 없음</option>';
  const b = bOf(S.b);
  $('ff').innerHTML = (b?.floors || []).map(f => `<option value="${f.id}"${f.id == S.f ? ' selected' : ''}>${esc(f.name)}</option>`).join('') || '<option value="">층 없음</option>';
  const L = S.L; if (S.r && !(L && L.rooms.find(r => r.id === S.r))) S.r = '';
  $('fr').innerHTML = '<option value="">전체 실</option>' + (L ? L.rooms.map(r => `<option value="${esc(r.id)}"${r.id === S.r ? ' selected' : ''}>${esc(rname(r))}</option>`).join('') : '') }

async function goFloor() { fixSel(); remember(); S.sel = null; renderSel(); render();
  try { await loadFloor() } catch (e) { toast(e.message) } renderSel(); render() }

/* ---------- 배치도 ---------- */
const pos = (o, H) => `left:${o.x / 10}%;top:${o.y / H * 100}%;width:${o.w / 10}%;height:${o.h / H * 100}%`;
function canvasHTML(L, mode, deskHTML) { const H = L.h;
  return (L.bg ? `<img class="bg" alt="" src="${esc(L.bg)}" style="opacity:${L.op / 100}">` : '') +
   L.rooms.map(r => { const ds_ = L.desks.filter(d => roomOf(L, d) === r); const fr = mode === 'find' ? ds_.filter(d => deskStat(d.id).k === 'free').length : 0;
     return `<div class="rm${mode === 'find' && S.r && S.r !== r.id ? ' off' : ''}${mode === 'edit' && S.es && S.es.id === r.id ? ' esel' : ''}" data-rm="${esc(r.id)}" style="${pos(r, H)}"><div class="rh" ${mode === 'edit' ? `data-drag="${esc(r.id)}"` : ''}>${esc(rname(r))}<span>${mode === 'find' ? `빈자리 ${fr}/${ds_.length}` : `${ds_.length}석`}</span></div>${mode === 'edit' ? `<i class="rz" data-rz="${esc(r.id)}"></i>` : ''}</div>` }).join('') +
   L.desks.map(d => deskHTML(d, `position:absolute;${pos(d, H)}`)).join('') }
function renderPlan() {
  const o = fOf(S.f), L = S.L, cv = $('plan');
  if (!o || !L) { cv.style.aspectRatio = '1000/300'; cv.innerHTML = `<p class="empty" style="padding:24px">${S.sites.length ? '불러오는 중…' : '등록된 사무실이 없어요. 관리자가 배치 편집에서 건물을 추가해 주세요.'}</p>`; $('where').textContent = o ? o.b.name + ' ' + o.f.name : ''; $('count').innerHTML = ''; return }
  let free = 0, tot = 0; const q = S.q.trim().toLowerCase(); cv.style.aspectRatio = '1000/' + L.h;
  cv.innerHTML = canvasHTML(L, 'find', (g, st_) => { const d = DESKS[g.id], st = deskStat(g.id); tot++; if (st.k === 'free') free++;
    const dim = (q && !d.label.toLowerCase().includes(q)) || (S.only && st.k !== 'free') || (S.r && d.r.id !== S.r);
    const who = st.k === 'free' ? '' : st.k === 'mine' ? '내 자리' : st.r.who; const n = d.label.includes('-') ? d.label.split('-').pop() : d.label;
    return `<button class="desk ${st.k}${dim ? ' dim' : ''}${S.sel === d.id ? ' sel' : ''}" data-d="${esc(d.id)}" style="${st_}" aria-label="${esc(d.label)} ${st.k === 'free' ? '빈자리' : esc(who)}"><span class="n">${esc(n)}</span>${who ? `<span class="w">${esc(who)}</span>` : ''}</button>` });
  $('where').textContent = o.b.name + ' ' + o.f.name;
  $('count').innerHTML = `빈자리 <b>${free}</b> / ${tot}석` }

function tlBlocks(id, day) { const now = NOW(); const pct = t => { const [h, m] = t.split(':').map(Number); return Math.min(100, Math.max(0, ((h + m / 60) - 6) / 18 * 100)) };
  const rs = S.res.filter(r => r.desk === id && r.d1 <= day && r.d2 >= day && DT(day, r.t2) > now);
  let h = rs.map(r => `<div class="blk${isMe(r) ? ' me' : ''}" style="left:${pct(r.t1)}%;width:${pct(r.t2) - pct(r.t1)}%" title="${esc(r.who)} ${r.t1}–${r.t2}"></div>`).join('');
  const w = W(); h += `<div class="want" style="left:${pct(w.t1)}%;width:${Math.max(0, pct(w.t2) - pct(w.t1))}%"></div>`;
  if (day === ds(now)) h += `<div class="now" style="left:${pct(hm(now))}%"></div>`;
  return { h, rs } }
const whoTxt = r => isMe(r) ? '나' : r.who + (r.team ? ` (${r.team})` : '');
function renderPanel() { const d = DESKS[S.sel]; if (!d) { S.sel = null; $('pinfo').innerHTML = '<p class="empty">배치도에서 책상을 눌러 예약 현황을 확인하세요.</p>'; $('bform').hidden = true; return }
  const st = deskStat(d.id); const lab = { free: '빈자리', busy: '예약됨', live: '사용중', mine: '내 자리' }[st.k];
  const day = $('fd1').value; const tl = tlBlocks(d.id, day);
  const myLive = S.res.find(r => r.desk === d.id && isMe(r) && rstate(r) === 'live');
  const up = S.res.filter(r => r.desk === d.id && rstate(r) !== 'done').sort((a, b) => (a.d1 + a.t1).localeCompare(b.d1 + b.t1)).slice(0, 5);
  $('pinfo').innerHTML = `<h2>${esc(d.label)}</h2><p class="path">${esc(d.b.reg)} · ${esc(d.b.name)} · ${esc(d.f.name)} · ${esc(rname(d.r))}</p>
   <span class="badge b-${st.k}">${lab}</span> ${st.k !== 'free' ? `<span class="path">${esc(isMe(st.r) ? '내 예약' : whoTxt(st.r))} · ${st.r.t1}–${st.r.t2}</span>` : '<span class="path">선택한 시간에 비어 있어요</span>'}
   <div class="tl"><div class="flabel">${kd(day)} 이용 현황 (06–24시, 빨간 테두리는 찾는 시간)</div><div class="tlbar">${tl.h}</div><div class="tlx"><span>06</span><span>12</span><span>18</span><span>24</span></div></div>
   ${up.length ? `<ul class="occ">${up.map(r => `<li><span>${esc(whoTxt(r))}${rstate(r) === 'live' ? ' · 사용중' : ''}</span><span>${r.d1 === r.d2 ? kd(r.d1) : kd(r.d1) + '–' + kd(r.d2).replace(/^\d+월 /, '')} ${r.t1}–${r.t2}</span></li>`).join('')}</ul>` : '<p class="path">예정된 예약이 없어요.</p>'}
   ${myLive ? `<button class="btn alt full" style="width:100%;margin-top:12px" data-end="${myLive.id}">사용 종료하고 자리 비우기</button>` : ''}`;
  $('bform').hidden = false }
function fillForm() { const w = W(); $('bd1').value = w.d1; $('bd2').value = w.d2; $('bt1').value = w.t1; $('bt2').value = w.t2; $('bmsg').textContent = '' }

/* ---------- 내 예약 ---------- */
function renderMine() { const mine = S.mine.map(r => ({ r, s: rstate(r) }));
  const n = mine.filter(x => x.s !== 'done').length; $('mycnt1').textContent = n; $('mycnt2').textContent = n;
  const grp = [['live', '지금 사용중'], ['next', '예정된 예약'], ['done', '지난 예약']];
  $('mylist').innerHTML = grp.map(([k, t]) => { const xs = mine.filter(x => x.s === k).sort((a, b) => (a.r.d1 + a.r.t1).localeCompare(b.r.d1 + b.r.t1)); if (k === 'done') xs.reverse();
    if (!xs.length) return k === 'done' ? '' : `<h2>${t}</h2><p class="path">${k === 'live' ? '지금 사용 중인 자리가 없어요.' : '예정된 예약이 없어요.'}</p>`;
    return `<h2>${t}</h2><div class="list">${xs.slice(0, k === 'done' ? 6 : 99).map(({ r, s }) => {
      const started = DT(r.d1, r.t1) <= NOW();
      return `<div class="rc ${s}"><div class="t"><b>${esc(r.label)}</b><span class="badge ${s === 'live' ? 'b-mine' : s === 'next' ? 'b-busy' : 'b-done'}">${s === 'live' ? '사용중' : s === 'next' ? '예약됨' : r.ended ? '사용 종료' : '완료'}</span></div>
       <div class="p">${esc(r.bname)} ${esc(r.fname)} · ${esc(rname(r.room))}</div>
       <div class="when">${r.d1 === r.d2 ? kd(r.d1) : kd(r.d1) + ' – ' + kd(r.d2)} · ${r.t1}–${r.t2}</div>
       ${s !== 'done' ? `<div class="acts">${s === 'live' || started ? `<button class="btn alt" data-end="${r.id}">사용 종료</button>` : `<button class="btn ghost" data-cancel="${r.id}">예약 취소</button>`}<button class="btn ghost" data-go="${r.floor}|${esc(r.desk)}|${r.id}">자리 보기</button></div>` : ''}</div>` }).join('')}</div>` }).join('');
  if (S.me) $('prof').innerHTML = `<h2>내 정보</h2><p class="path">${esc(S.me.name)}${S.me.team ? ' · ' + esc(S.me.team) : ''}${S.me.admin ? ' · 관리자' : ''}</p>
    <div class="acts"><button class="btn ghost" data-pa="edit">이름·소속 바꾸기</button><button class="btn ghost" data-pa="out">이 기기에서 로그아웃</button></div>` }

function render() { renderPlan(); renderPanel(); renderMine() }

/* ---------- 화면 전환 ---------- */
let scrim = null;
function openSheet(o) { const p = $('panel'); p.classList.toggle('open', o); if (o && isMobile() && !scrim) { scrim = document.createElement('div'); scrim.className = 'scrim'; scrim.onclick = () => openSheet(false); document.body.appendChild(scrim) }
  if (!o && scrim) { scrim.remove(); scrim = null } }
function setView(v) { if (S.view === 'edit' && v !== 'edit') flushSave();
  S.view = v; $('v-find').hidden = v !== 'find'; $('v-mine').hidden = v !== 'mine'; $('v-edit').hidden = v !== 'edit';
  if (v === 'edit') openEdit(); if (v === 'find') { renderSel(); render() } if (v === 'mine') loadMine().then(render).catch(e => toast(e.message));
  document.querySelectorAll('.tab').forEach(t => t.setAttribute('aria-selected', t.dataset.v === v)); if (v !== 'find') openSheet(false); window.scrollTo(0, 0);
  history.replaceState(null, '', v === 'find' ? '/' : '#' + v) }

async function refreshRes(msg) { try { await Promise.all([loadFloor(), loadMine()]) } catch (e) { } render(); if (msg) toast(msg) }
async function endUse(id) { try { await api(`/api/reservations/${id}/end`, { method: 'POST' }); await refreshRes('사용을 종료했어요. 자리가 비었어요.') } catch (e) { toast(e.message) } }

/* ---------- 간단한 입력창 ---------- */
function ask(title, fields, okText = '확인') { return new Promise(ok => { const d = $('dlg');
  $('dtitle').textContent = title; $('dmsg').textContent = ''; $('dok').textContent = okText;
  $('dfields').innerHTML = fields.map((f, i) => `<div class="f"><label for="dq${i}">${esc(f.label)}</label>${f.list ? `<input id="dq${i}" list="dl${i}" value="${esc(f.value || '')}" maxlength="${f.max || 40}"${f.req === false ? '' : ' required'}><datalist id="dl${i}">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : `<input id="dq${i}" value="${esc(f.value || '')}" maxlength="${f.max || 40}"${f.req === false ? '' : ' required'}>`}</div>`).join('');
  d.onclose = () => ok(d.returnValue === 'ok' ? fields.map((_, i) => $('dq' + i).value.trim()) : null);
  d.returnValue = ''; d.showModal(); $('dq0')?.focus() }) }

/* ---------- 클릭 ---------- */
document.addEventListener('click', async e => { const el = e.target.closest('button'); if (!el) return;
  if (el.dataset.reg) { S.reg = el.dataset.reg; S.b = 0; goFloor(); return }
  if (el.dataset.d) { S.sel = el.dataset.d; fillForm(); render(); openSheet(true); return }
  if (el.dataset.v) { setView(el.dataset.v); return }
  if (el.dataset.ea) { editAct(el.dataset.ea, el); return }
  if (el.dataset.sa) { siteAct(el.dataset.sa, el); return }
  if (el.dataset.end) { endUse(el.dataset.end); return }
  if (el.dataset.cancel) { try { await api('/api/reservations/' + el.dataset.cancel, { method: 'DELETE' }); await refreshRes('예약을 취소했어요.') } catch (x) { toast(x.message) } return }
  if (el.dataset.go) { const [fid, desk, rid] = el.dataset.go.split('|'); const o = fOf(fid); if (!o) { toast('이 층이 삭제됐어요.'); return }
    S.reg = o.b.reg; S.b = o.b.id; S.f = o.f.id; S.r = ''; const r = S.mine.find(x => x.id == rid);
    if (r && r.d2 >= ds(NOW())) { const t = ds(NOW()); $('fd1').value = r.d1 < t ? t : r.d1; $('fd2').value = r.d2; $('ft1').value = r.t1; $('ft2').value = r.t2 }
    setView('find'); await goFloor(); S.sel = desk; fillForm(); render(); openSheet(true); return }
  if (el.dataset.p) { const now = NOW(), t = ds(now); let v;
    if (el.dataset.p === 'now') { const c = hm(now); v = [t, t, c, c < '18:00' ? '18:00' : '23:59'] }
    else if (el.dataset.p === 'tmr') v = [addD(t, 1), addD(t, 1), '09:00', '18:00'];
    else { const wd = now.getDay(); const st = wd === 0 ? addD(t, 1) : wd === 6 ? addD(t, 2) : t; const fri = addD(st, 5 - DT(st, '00:00').getDay()); v = [st, fri, '09:00', '18:00'] }
    [$('bd1').value, $('bd2').value, $('bt1').value, $('bt2').value] = v; $('bmsg').textContent = ''; return }
  if (el.dataset.pa === 'edit') { const v = await ask('이름과 소속', [{ label: '이름', value: S.me.name, max: 20 }, { label: '소속 (선택)', value: S.me.team, max: 30, req: false }], '저장');
    if (v) try { S.me = (await api('/api/me', { method: 'PATCH', body: { name: v[0], team: v[1] } })).user; renderMine(); toast('바꿨어요.') } catch (x) { toast(x.message) } return }
  if (el.dataset.pa === 'out') { if (el.dataset.arm !== '1') { el.dataset.arm = '1'; el.textContent = '한 번 더 누르면 로그아웃'; setTimeout(() => { el.dataset.arm = ''; el.textContent = '이 기기에서 로그아웃' }, 3000); return }
    localStorage.removeItem('deskshare.token'); TOKEN = ''; location.reload(); return }
  if (el.id === 'close') { openSheet(false); return }
  if (el.id === 'install' && deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; el.hidden = true }
});
$('fb').onchange = e => { S.b = +e.target.value; S.f = 0; goFloor() };
$('ff').onchange = e => { S.f = +e.target.value; goFloor() };
$('fr').onchange = e => { S.r = e.target.value; render() };
$('fq').oninput = e => { S.q = e.target.value; renderPlan() };
$('fonly').onchange = e => { S.only = e.target.checked; renderPlan() };
['fd1', 'fd2', 'ft1', 'ft2'].forEach(k => $(k).onchange = () => { if ($('fd2').value < $('fd1').value) $('fd2').value = $('fd1').value; fillForm(); render() });

$('bform').onsubmit = async e => { e.preventDefault(); const d = DESKS[S.sel]; if (!d) return;
  const n = { d1: $('bd1').value, d2: $('bd2').value, t1: $('bt1').value, t2: $('bt2').value }; const m = $('bmsg');
  if (!n.d1 || !n.d2 || !n.t1 || !n.t2) { m.textContent = '날짜와 시간을 모두 입력해 주세요.'; return }
  if (n.d2 < n.d1) { m.textContent = '종료일이 시작일보다 빠를 수 없어요.'; return }
  if (n.t2 <= n.t1) { m.textContent = '종료 시간은 시작 시간보다 늦어야 해요.'; return }
  if (DT(n.d2, n.t2) <= NOW()) { m.textContent = '이미 지난 시간은 예약할 수 없어요.'; return }
  const btn = e.submitter; if (btn) btn.disabled = true;
  try { await api('/api/reservations', { method: 'POST', body: { floor: S.f, desk: d.id, ...n } });
    await refreshRes(`${d.label} 예약 완료 · ${n.d1 === n.d2 ? kd(n.d1) : kd(n.d1) + ' – ' + kd(n.d2)} ${n.t1}–${n.t2}`); if (isMobile()) setTimeout(() => openSheet(false), 600) }
  catch (x) { m.textContent = x.message; if (x.status === 409) refreshRes() }
  finally { if (btn) btn.disabled = false } };

/* ---------- 배치 편집 (관리자) ---------- */
const EL = () => S.EL;
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
let EDRES = [];
async function openEdit() { const admin = S.me?.admin; $('gate').hidden = !!admin; $('edbody').hidden = !admin; if (!admin) { $('gpin').focus(); return }
  if (!S.eb || !bOf(S.eb)) { S.eb = S.b; S.ef = S.f } S.es = null; await loadEdit() }
async function loadEdit() { const b = bOf(S.eb) || BLD()[0]; S.eb = b?.id || 0; if (b && !b.floors.find(f => f.id == S.ef)) S.ef = b.floors[0]?.id || 0;
  renderEditSel(); if (!S.ef) { S.EL = null; renderEditor(); return }
  try { const j = await api('/api/floors/' + S.ef); S.EL = j.layout; EDRES = j.res } catch (e) { toast(e.message) } renderEditor() }
function renderEditSel() {
  $('eb').innerHTML = BLD().map(b => `<option value="${b.id}"${b.id == S.eb ? ' selected' : ''}>${esc(b.reg + ' · ' + b.name)}</option>`).join('') || '<option value="">건물 없음</option>';
  const b = bOf(S.eb); $('ef').innerHTML = (b?.floors || []).map(f => `<option value="${f.id}"${f.id == S.ef ? ' selected' : ''}>${esc(f.name)}</option>`).join('') || '<option value="">층 없음</option>' }
function renderCanvas() { const L = EL(), cv = $('ecv'); if (!L) { cv.style.aspectRatio = '1000/300'; cv.innerHTML = '<p class="empty" style="padding:24px">오른쪽 아래 “건물과 층 관리”에서 건물과 층을 먼저 추가해 주세요.</p>'; return }
  cv.style.aspectRatio = '1000/' + L.h;
  cv.innerHTML = canvasHTML(L, 'edit', (d, st) => `<div class="desk${S.es && S.es.id === d.id ? ' sel' : ''}" data-ed="${esc(d.id)}" tabindex="0" style="${st}"><span class="n">${esc(d.label)}</span></div>`) }
function renderEditor() { const L = EL(), o = fOf(S.ef); renderCanvas();
  $('ewhere').textContent = o ? o.b.name + ' ' + o.f.name : ''; $('ecount').innerHTML = L ? `실 <b>${L.rooms.length}</b> · 책상 <b>${L.desks.length}</b>석` : '';
  if (!L) { $('esel').innerHTML = ''; return }
  $('eop').value = L.op; $('eh').value = L.h;
  const x = S.es && (S.es.t === 'desk' ? L.desks.find(d => d.id === S.es.id) : L.rooms.find(r => r.id === S.es.id));
  if (!x) { S.es = null; $('esel').innerHTML = '<p class="help">책상이나 실을 누르면 여기서 번호와 이름을 바꿀 수 있어요.</p>'; return }
  if (S.es.t === 'desk') { const r = roomOf(L, x); const n = EDRES.filter(q => q.desk === x.id && rstate(q) !== 'done').length;
    $('esel').innerHTML = `<h3>선택한 책상</h3><div class="f"><label for="elab">좌석 번호</label><input type="text" id="elab" value="${esc(x.label)}" maxlength="20"></div>
     <p class="help">${esc(r ? rname(r) : '공용 구역')}에 있어요${n ? ` · 남은 예약 ${n}건` : ''}</p><button class="btn sm warn" data-ea="del">책상 삭제${n ? ' (예약도 취소)' : ''}</button>`;
    $('elab').onchange = e => { const v = e.target.value.trim(); if (!v) { e.target.value = x.label; return }
      if (L.desks.some(d => d !== x && d.label === v)) { toast(`${v} 번호가 이 층에 이미 있어요.`); e.target.value = x.label; return } x.label = v; commit() } }
  else { $('esel').innerHTML = `<h3>선택한 실</h3><div class="row"><div class="f" style="flex:1"><label for="eno">호수</label><input type="text" id="eno" value="${esc(x.no)}" maxlength="10"></div>
     <div class="f" style="flex:2"><label for="ename">이름</label><input type="text" id="ename" value="${esc(x.name)}" maxlength="20"></div></div>
     <p class="help">실을 지워도 안의 책상은 남고 공용 구역이 돼요.</p><button class="btn sm warn" data-ea="delroom">실 삭제</button>`;
    $('eno').onchange = e => { x.no = e.target.value.trim(); commit() }; $('ename').onchange = e => { x.name = e.target.value.trim() || '이름 없는 실'; commit() } } }

// 자동 저장: 바뀐 뒤 0.8초 동안 조용하면 서버에 저장
let saveT = null, saving = null, dirty = false;
const saveMsg = t => { $('esave').textContent = t };
function commit() { renderEditor(); dirty = true; saveMsg('저장 중…'); clearTimeout(saveT); saveT = setTimeout(flushSave, 800) }
async function flushSave() { clearTimeout(saveT); if (!dirty || !S.EL) return; if (saving) { await saving; return flushSave() }
  dirty = false; const fid = S.ef, L = S.EL; const { bg, ver, ...layout } = L;
  saving = api(`/api/floors/${fid}/layout`, { method: 'PUT', body: { layout, ver } }).then(j => { if (S.EL === L) L.ver = j.ver; saveMsg('모든 변경 사항을 저장했어요.'); if (j.removed) toast(`지운 책상의 예약 ${j.removed}건이 취소됐어요.`); if (fid == S.f) loadFloor().then(render) })
    .catch(e => { saveMsg('저장하지 못했어요: ' + e.message); toast(e.message); if (e.status === 409 || e.status === 400) loadEdit() }).finally(() => saving = null);
  return saving }
function freeSpot(L, list, w, h, area) { const A = area || { x: 0, y: 0, w: 1000, h: L.h }, y0 = area ? A.y + 40 : 20, x0 = area ? A.x + 10 : 20;
  for (let y = y0; y + h <= A.y + A.h - 4; y += area ? 62 : 30) for (let x = x0; x + w <= A.x + A.w - 4; x += area ? 80 : 30) { const c = { x, y, w, h }; if (!list.some(o => hit(o, c))) return c }
  return null }
async function editAct(a, btn) { const L = EL(); if (!L) return;
  if (a === 'desk') { const cur = S.es && (S.es.t === 'room' ? L.rooms.find(r => r.id === S.es.id) : roomOf(L, L.desks.find(d => d.id === S.es.id) || { x: -999, y: -999, w: 0, h: 0 }));
    let c = null; for (const rm of [cur, ...L.rooms].filter(Boolean)) { c = freeSpot(L, L.desks, 70, 52, rm); if (c) break }
    c = c || freeSpot(L, [...L.desks, ...L.rooms], 70, 52, null); if (!c) { c = { x: 20, y: L.h, w: 70, h: 52 }; L.h += 72 }
    const d = { id: uid('d'), label: '', ...c }; const r = roomOf(L, d); const used = new Set(L.desks.map(o => o.label));
    const pre = r ? (r.no || 'A') : 'A'; let k = 1; while (used.has(pre + '-' + p2(k))) k++; d.label = pre + '-' + p2(k);
    L.desks.push(d); S.es = { t: 'desk', id: d.id }; commit(); toast(d.label + ' 책상을 추가했어요. 끌어서 자리를 잡아 주세요.'); return }
  if (a === 'room') { let c = freeSpot(L, [...L.rooms, ...L.desks], 340, 170, null); if (!c) { c = { x: 20, y: L.h, w: 340, h: 170 }; L.h += 190 }
    const nos = L.rooms.map(r => parseInt(r.no, 10)).filter(n => !isNaN(n)); const r = { id: uid('r'), no: nos.length ? String(Math.max(...nos) + 1) : '1', name: '새 실', ...c };
    L.rooms.push(r); S.es = { t: 'room', id: r.id }; commit(); return }
  if (a === 'number') { const by = (p, q) => Math.round(p.y / 30) - Math.round(q.y / 30) || p.x - q.x;
    L.desks.forEach((d, i) => d.label = '\u0000' + i); // 번호 충돌 없이 다시 매기기
    [...L.rooms].sort((p, q) => p.no.localeCompare(q.no, 'ko', { numeric: true })).forEach(r => L.desks.filter(d => roomOf(L, d) === r).sort(by).forEach((d, i) => d.label = (r.no || 'A') + '-' + p2(i + 1)));
    L.desks.filter(d => !roomOf(L, d)).sort(by).forEach((d, i) => d.label = 'A-' + p2(i + 1));
    const seen = new Set(); L.desks.forEach(d => { let l = d.label, k = 2; while (seen.has(l)) l = d.label + '_' + k++; d.label = l; seen.add(l) });
    commit(); toast('좌석 번호를 다시 매겼어요. 예약은 그대로예요.'); return }
  if (a === 'del' && S.es) { L.desks = L.desks.filter(d => d.id !== S.es.id); S.es = null; commit(); return }
  if (a === 'delroom' && S.es) { L.rooms = L.rooms.filter(r => r.id !== S.es.id); S.es = null; commit(); return }
  if (a === 'nobg') { try { await api(`/api/floors/${S.ef}/bg`, { method: 'DELETE' }); L.bg = null; renderEditor(); toast('도면을 지웠어요.') } catch (e) { toast(e.message) } return } }

async function siteAct(a, btn) { const b = bOf(S.eb), f = fOf(S.ef)?.f;
  const arm = (label) => { if (btn.dataset.arm === '1') return true; const t = btn.textContent; btn.dataset.arm = '1'; btn.textContent = label; setTimeout(() => { btn.dataset.arm = ''; btn.textContent = t }, 3000); return false };
  try {
    if (a === 'addb') { const v = await ask('새 건물', [{ label: '지역 (예: 서울, 경기)', list: REGS(), max: 20 }, { label: '건물 이름', max: 40 }, { label: '주소 (선택)', max: 100, req: false }], '추가');
      if (!v) return; const j = await api('/api/buildings', { method: 'POST', body: { reg: v[0], name: v[1], addr: v[2] } }); S.eb = j.id; S.ef = 0; await loadSites(); toast('건물을 추가했어요. 이제 층을 추가해 주세요.') }
    else if (a === 'editb' && b) { const v = await ask('건물 수정', [{ label: '지역', value: b.reg, list: REGS(), max: 20 }, { label: '건물 이름', value: b.name, max: 40 }, { label: '주소 (선택)', value: b.addr, max: 100, req: false }], '저장');
      if (!v) return; await api('/api/buildings/' + b.id, { method: 'PATCH', body: { reg: v[0], name: v[1], addr: v[2] } }); await loadSites() }
    else if (a === 'addf' && b) { const v = await ask(b.name + '에 층 추가', [{ label: '층 이름 (예: 12층, B1)', max: 20 }], '추가');
      if (!v) return; const j = await api(`/api/buildings/${b.id}/floors`, { method: 'POST', body: { name: v[0] } }); S.ef = j.id; await loadSites(); toast('층을 추가했어요. + 실, + 책상으로 배치를 만들어 주세요.') }
    else if (a === 'editf' && f) { const v = await ask('층 이름 바꾸기', [{ label: '층 이름', value: f.name, max: 20 }], '저장');
      if (!v) return; await api('/api/floors/' + f.id, { method: 'PATCH', body: { name: v[0] } }); await loadSites() }
    else if (a === 'delf' && f) { if (!arm('한 번 더 누르면 층과 예약 모두 삭제')) return; await api('/api/floors/' + f.id, { method: 'DELETE' }); S.ef = 0; await loadSites(); toast('층을 삭제했어요.') }
    else if (a === 'delb' && b) { if (!arm('한 번 더 누르면 건물 전체 삭제')) return; await api('/api/buildings/' + b.id, { method: 'DELETE' }); S.eb = 0; S.ef = 0; await loadSites(); toast('건물을 삭제했어요.') }
    else return;
    await loadEdit();
  } catch (e) { toast(e.message) } }

let drag = null; const ecv = $('ecv');
ecv.addEventListener('pointerdown', e => { const L = EL(); if (!L) return; const t = e.target; let k, id, el;
  if (el = t.closest('[data-rz]')) { k = 'rz'; id = el.dataset.rz } else if (el = t.closest('[data-ed]')) { k = 'desk'; id = el.dataset.ed }
  else if (el = t.closest('[data-drag]')) { k = 'room'; id = el.dataset.drag }
  else { const rm = t.closest('[data-rm]'); S.es = rm ? { t: 'room', id: rm.dataset.rm } : null; renderEditor(); return }
  e.preventDefault(); const o = k === 'desk' ? L.desks.find(d => d.id === id) : L.rooms.find(r => r.id === id);
  drag = { k, o, kids: k === 'room' ? L.desks.filter(d => roomOf(L, d) === o).map(d => [d, d.x, d.y]) : [], sx: e.clientX, sy: e.clientY, ox: o.x, oy: o.y, ow: o.w, oh: o.h, moved: false };
  S.es = { t: k === 'desk' ? 'desk' : 'room', id }; try { ecv.setPointerCapture(e.pointerId) } catch (_) { } renderCanvas() });
ecv.addEventListener('pointermove', e => { if (!drag) return; const L = EL(), sc = 1000 / ecv.clientWidth, dx = (e.clientX - drag.sx) * sc, dy = (e.clientY - drag.sy) * sc;
  const sn = v => Math.round(v / 5) * 5, cl = (v, a, b) => Math.max(a, Math.min(b, v)), o = drag.o; drag.moved = true;
  if (drag.k === 'rz') { o.w = cl(sn(drag.ow + dx), 80, 1000 - o.x); o.h = cl(sn(drag.oh + dy), 60, L.h - o.y) }
  else { o.x = cl(sn(drag.ox + dx), 0, 1000 - o.w); o.y = cl(sn(drag.oy + dy), 0, L.h - o.h); const mx = o.x - drag.ox, my = o.y - drag.oy;
    drag.kids.forEach(([d, x, y]) => { d.x = cl(x + mx, 0, 1000 - d.w); d.y = cl(y + my, 0, L.h - d.h) }) }
  renderCanvas() });
const endDrag = () => { if (!drag) return; const m = drag.moved; drag = null; if (m) commit(); else renderEditor() };
ecv.addEventListener('pointerup', endDrag); ecv.addEventListener('pointercancel', endDrag);
ecv.addEventListener('keydown', e => { const m = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key]; if (!m || !S.es) return; e.preventDefault();
  const L = EL(), o = S.es.t === 'desk' ? L.desks.find(d => d.id === S.es.id) : L.rooms.find(r => r.id === S.es.id); if (!o) return;
  const kids = S.es.t === 'room' ? L.desks.filter(d => roomOf(L, d) === o) : []; const nx = Math.max(0, Math.min(1000 - o.w, o.x + m[0])), ny = Math.max(0, Math.min(L.h - o.h, o.y + m[1]));
  kids.forEach(d => { d.x += nx - o.x; d.y += ny - o.y }); o.x = nx; o.y = ny; commit(); ecv.querySelector(`[data-ed="${CSS.escape(S.es.id)}"]`)?.focus() });
$('eb').onchange = async e => { await flushSave(); S.eb = +e.target.value; S.ef = 0; S.es = null; loadEdit() };
$('ef').onchange = async e => { await flushSave(); S.ef = +e.target.value; S.es = null; loadEdit() };
$('eop').oninput = e => { if (!EL()) return; EL().op = +e.target.value; renderCanvas() }; $('eop').onchange = () => commit();
$('eh').oninput = e => { const L = EL(); if (!L) return; const need = Math.max(0, ...L.rooms.map(r => r.y + r.h), ...L.desks.map(d => d.y + d.h)); L.h = Math.max(+e.target.value, need); renderCanvas() };
$('eh').onchange = () => commit();
$('ebg').onchange = e => { const f = e.target.files[0]; if (!f || !EL()) return; const url = URL.createObjectURL(f); const im = new Image();
  im.onload = async () => { URL.revokeObjectURL(url); const k = Math.min(1, 2000 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85)); const fid = S.ef;
    try { saveMsg('도면 올리는 중…'); const j = await api(`/api/floors/${fid}/bg`, { method: 'POST', body: blob, headers: { 'content-type': 'image/jpeg' } });
      const L = EL(); if (S.ef !== fid) return; L.bg = j.bg; const need = Math.max(0, ...L.rooms.map(r => r.y + r.h), ...L.desks.map(d => d.y + d.h)); L.h = Math.max(need, Math.min(1400, Math.round(1000 * im.height / im.width)));
      commit(); toast('도면을 깔았어요. 실과 책상을 도면에 맞춰 옮겨 주세요.') } catch (x) { saveMsg(x.message); toast(x.message) } e.target.value = '' };
  im.onerror = () => { URL.revokeObjectURL(url); toast('이미지를 읽지 못했어요. PNG나 JPG 파일을 올려 주세요.') }; im.src = url };
$('gate').onsubmit = async e => { e.preventDefault(); try { S.me = (await api('/api/admin', { method: 'POST', body: { pin: $('gpin').value } })).user; $('gpin').value = ''; $('gmsg').textContent = ''; openEdit(); renderMine() } catch (x) { $('gmsg').textContent = x.message } };

/* ---------- 로그인 ---------- */
function showLogin() { $('login').hidden = false; $('lname').focus() }
$('lform').onsubmit = async e => { e.preventDefault(); try { const j = await api('/api/login', { method: 'POST', body: { name: $('lname').value, team: $('lteam').value } });
  TOKEN = j.token; localStorage.setItem('deskshare.token', TOKEN); S.me = j.user; $('login').hidden = true; start() } catch (x) { $('lmsg').textContent = x.message } };

/* ---------- 실시간 ---------- */
let es = null, resT = null;
function listen() { if (es) es.close(); es = new EventSource('/api/events');
  es.onmessage = ev => { let m; try { m = JSON.parse(ev.data) } catch { return }
    if (m.type === 'tick') { render(); return }
    if (m.type === 'sites') { loadSites().then(() => { renderSel(); if (S.view === 'edit') renderEditSel() }); return }
    clearTimeout(resT); resT = setTimeout(() => { if (!m.floor || m.floor == S.f) loadFloor().then(render).catch(() => { }); loadMine().then(renderMine).catch(() => { }) }, 150) };
  es.onopen = () => setOffline(false); es.onerror = () => setOffline(!navigator.onLine) }

/* ---------- 시작 ---------- */
async function start() {
  try { const pos = JSON.parse(localStorage.getItem('deskshare.pos') || '{}'); Object.assign(S, { reg: pos.reg || '', b: pos.b || 0, f: pos.f || 0 }) } catch { }
  try { S.sites = JSON.parse(localStorage.getItem('deskshare.sites') || '[]') } catch { }
  initFilters(); renderSel(); render();
  try { if (!S.me) S.me = (await api('/api/me')).user; await loadSites() } catch (e) { if (e.status !== 401) toast(e.message); if (!TOKEN) return }
  fixSel(); try { await Promise.all([loadFloor(), loadMine()]) } catch (e) { toast(e.message) }
  renderSel(); render(); listen();
  const v = location.hash.slice(1); if (['mine', 'edit'].includes(v)) setView(v);
}
setInterval(() => { if (!document.hidden && S.view !== 'edit') render() }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && TOKEN) refreshRes() });
window.addEventListener('online', () => { setOffline(false); if (TOKEN) { refreshRes(); listen() } });
window.addEventListener('offline', () => setOffline(true));
window.addEventListener('beforeunload', () => { if (dirty) flushSave() });

/* ---------- PWA ---------- */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; $('install').hidden = false });
window.addEventListener('appinstalled', () => { $('install').hidden = true; toast('홈 화면에 설치했어요.') });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { });

if (TOKEN) start(); else { initFilters(); showLogin() }
}
