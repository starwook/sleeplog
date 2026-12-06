// 수면 기록 앱
// 데이터: localStorage "sleeplog.v1" = { sessions: [{ id, start, end }], current: 시작ms | null }
// 하루 합계는 자정에서 나눈다 (23:00~03:00 → 전날 1h + 다음날 3h).

const STORAGE_KEY = 'sleeplog.v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 14;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// ---------- 저장소 ----------

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (data && Array.isArray(data.sessions)) return data;
  } catch (e) { /* 깨진 데이터는 빈 상태로 시작 */ }
  return { sessions: [], current: null };
}

let state = load();

function save() {
  state.sessions.sort((a, b) => a.start - b.start);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  render();
}

// ---------- 시간 계산 ----------

function startOfDay(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function addDays(dayStart, n) {
  const d = new Date(dayStart);
  d.setDate(d.getDate() + n); // 서머타임이 있어도 날짜 단위로 정확
  return d.getTime();
}

// 이 날(dayStart~다음날 0시)에 걸친 구간들: [{ session, from, to }]
function segmentsOfDay(dayStart, now) {
  const dayEnd = addDays(dayStart, 1);
  const all = [...state.sessions];
  if (state.current) all.push({ id: 'current', start: state.current, end: now, ongoing: true });
  return all
    .map(s => ({ session: s, from: Math.max(s.start, dayStart), to: Math.min(s.end, dayEnd) }))
    .filter(seg => seg.to > seg.from);
}

function totalOf(segments) {
  return segments.reduce((sum, seg) => sum + (seg.to - seg.from), 0);
}

function overlaps(start, end, exceptId) {
  return state.sessions.some(s => s.id !== exceptId && start < s.end && end > s.start);
}

// 버튼으로 잰 잠을 저장. 이미 있는 기록과 겹치면 같은 잠을 두 번 적은 것이므로 하나로 합친다.
function addMerged(start, end) {
  const overlapping = state.sessions.filter(s => start < s.end && end > s.start);
  overlapping.forEach(s => {
    start = Math.min(start, s.start);
    end = Math.max(end, s.end);
  });
  state.sessions = state.sessions.filter(s => !overlapping.includes(s));
  state.sessions.push({ id: crypto.randomUUID(), start, end });
}

// ---------- 표시 형식 ----------

const pad = n => String(n).padStart(2, '0');

function fmtDuration(ms) {
  const min = Math.round(ms / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}분`;
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

function fmtTime(ms) {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtDate(ms) {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} (${WEEKDAYS[d.getDay()]})`;
}

// date 입력값 (YYYY-MM-DD)
function toDateValue(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 날짜(YYYY-MM-DD) + 시각(HH:MM) → ms
function atTime(dateValue, timeValue) {
  const [y, mo, d] = dateValue.split('-').map(Number);
  const [h, mi] = timeValue.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
}

// ---------- 화면 그리기 ----------

const $ = id => document.getElementById(id);

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// 0~24시 막대. mini면 시간 눈금 없이 얇게.
function timelineHtml(dayStart, segments, mini) {
  const dayLen = addDays(dayStart, 1) - dayStart;
  const blocks = segments.map(seg => {
    const left = ((seg.from - dayStart) / dayLen) * 100;
    const width = ((seg.to - seg.from) / dayLen) * 100;
    const cls = seg.session.ongoing ? 'block ongoing' : 'block';
    return `<div class="${cls}" style="left:${left}%;width:${width}%"></div>`;
  }).join('');
  const ticks = mini ? '' : '<div class="ticks"><span>0시</span><span>6시</span><span>12시</span><span>18시</span><span>24시</span></div>';
  return `<div class="timeline${mini ? ' mini' : ''}">${blocks}</div>${ticks}`;
}

// 구간 목록. 자정을 넘긴 잠은 원래 시각과 함께 "전날부터/다음날까지"를 표시.
function sessionsHtml(segments) {
  if (segments.length === 0) return '<li class="empty">기록 없음</li>';
  return segments.map(seg => {
    const s = seg.session;
    const notes = [];
    if (s.start < seg.from) notes.push('전날부터');
    if (s.ongoing) notes.push('자는 중');
    else if (s.end > seg.to) notes.push('다음날까지');
    const note = notes.length ? `<span class="note">${notes.join(' · ')}</span>` : '';
    const end = s.ongoing ? '지금' : fmtTime(s.end);
    return `<li data-id="${escapeHtml(s.id)}">
      <span>${fmtTime(s.start)} – ${end}${note}</span>
      <span>${fmtDuration(seg.to - seg.from)}</span>
    </li>`;
  }).join('');
}

function renderSleepControl(now) {
  const box = $('sleep-control');
  if (state.current) {
    box.innerHTML = `
      <p class="sleeping-info muted">${fmtTime(state.current)}부터 자는 중
        <strong>${fmtDuration(now - state.current)}</strong></p>
      <button class="big wake" id="wake-btn">☀️ 지금 일어났어요</button>
      <button class="link cancel" id="finish-btn">일어난 시각 직접 입력</button>
      <button class="link cancel" id="cancel-btn">잘못 눌렀어요 (취소)</button>`;
  } else {
    box.innerHTML = `
      <button class="big sleep" id="sleep-btn">🌙 지금 잠들어요</button>
      <button class="big secondary" id="add-btn">✏️ 잔 시간 기록하기</button>`;
  }
}

function renderDays(today, now) {
  let weekSum = 0;
  let weekDays = 0;
  const items = [];
  for (let i = 0; i < HISTORY_DAYS; i++) {
    const day = addDays(today, -i);
    const segs = segmentsOfDay(day, now);
    const total = totalOf(segs);
    // 평균은 어제까지 7일 중 기록이 있는 날만 (오늘은 아직 진행 중, 기록 안 한 날은 0으로 치지 않음)
    if (i >= 1 && i <= 7 && total > 0) {
      weekSum += total;
      weekDays++;
    }
    items.push(`<li>
      <div class="head" data-day="${day}">
        <div class="row"><span>${i === 0 ? '오늘' : fmtDate(day)}</span><strong>${fmtDuration(total)}</strong></div>
        ${timelineHtml(day, segs, true)}
      </div>
      <ul class="sessions" hidden>${sessionsHtml(segs)}</ul>
    </li>`);
  }
  $('days').innerHTML = items.join('');
  $('avg').textContent = weekDays ? `지난 7일 평균 ${fmtDuration(weekSum / weekDays)}` : '';
}

function render() {
  const now = Date.now();
  const today = startOfDay(now);
  const segs = segmentsOfDay(today, now);

  $('today-date').textContent = fmtDate(today);
  $('today-total').textContent = fmtDuration(totalOf(segs));
  renderSleepControl(now);
  $('today-timeline').innerHTML = timelineHtml(today, segs, false);
  $('today-sessions').innerHTML = sessionsHtml(segs);

  // 펼쳐 둔 날짜는 다시 그려도 펼친 채로 유지
  const open = [...document.querySelectorAll('.days .head')]
    .filter(h => !h.nextElementSibling.hidden).map(h => h.dataset.day);
  renderDays(today, now);
  open.forEach(day => {
    const head = document.querySelector(`.days .head[data-day="${day}"]`);
    if (head) head.nextElementSibling.hidden = false;
  });
}

// ---------- 추가/수정 창 ----------

// 입력 창 모드: 'new'(사후 기록) / 'edit'(기존 기록 수정) / 'finish'(자는 중 → 일어난 시각 입력)
let editorMode = 'new';
let editingId = null;

function openEditor(mode, session) {
  editorMode = mode;
  editingId = session ? session.id : null;
  const now = Date.now();
  const titles = { new: '잔 시간 기록', edit: '기록 수정', finish: '일어난 시각 입력' };
  let start = now - 60 * 60 * 1000;
  let end = now;
  if (mode === 'edit') ({ start, end } = session);
  if (mode === 'finish') start = state.current;

  $('edit-title').textContent = titles[mode];
  $('edit-start').value = fmtTime(start);
  $('edit-end').value = fmtTime(end);
  $('edit-date').value = toDateValue(end);
  $('edit-start').disabled = mode === 'finish'; // 잠든 시각은 버튼 누른 시각 그대로
  $('edit-delete').hidden = mode !== 'edit';
  $('edit-error').textContent = '';
  updatePreview();
  $('edit-dialog').showModal();
}

// 입력값 → { start, end }. 잠든 시각이 일어난 시각보다 늦으면 전날 잠든 것.
function readEditor() {
  const date = $('edit-date').value;
  const startTime = $('edit-start').value;
  const endTime = $('edit-end').value;
  if (!date || !startTime || !endTime) return null;
  const end = atTime(date, endTime);
  if (editorMode === 'finish') return { start: state.current, end };
  let start = atTime(date, startTime);
  if (start >= end) start = atTime(toDateValue(addDays(startOfDay(end), -1)), startTime);
  return { start, end };
}

function updatePreview() {
  const r = readEditor();
  $('edit-preview').textContent = r && r.end > r.start
    ? `${fmtDate(r.start)} ${fmtTime(r.start)} → ${fmtDate(r.end)} ${fmtTime(r.end)} · ${fmtDuration(r.end - r.start)}`
    : '';
}

['edit-start', 'edit-end', 'edit-date'].forEach(id => $(id).addEventListener('input', updatePreview));

$('edit-form').addEventListener('submit', e => {
  const r = readEditor();
  let error = '';
  if (!r) error = '시각을 모두 넣어 주세요.';
  else if (!(r.end > r.start)) error = '일어난 시각이 잠든 시각보다 늦어야 해요.';
  else if (r.end - r.start > DAY_MS) error = '한 번에 24시간 넘게 잘 수는 없어요.';
  else if (r.end > Date.now() + 60000) error = '아직 안 온 시각이에요. 날짜를 확인해 주세요.';
  // 직접 입력·수정은 겹치면 막는다 (잘못 넣은 것일 수 있음). 자는 중 끝내기는 버튼과 같게 합친다.
  else if (editorMode !== 'finish' && overlaps(r.start, r.end, editingId)) error = '다른 기록과 시간이 겹쳐요.';
  if (error) {
    e.preventDefault();
    $('edit-error').textContent = error;
    return;
  }
  const { start, end } = r;
  if (editorMode === 'edit') {
    Object.assign(state.sessions.find(s => s.id === editingId), { start, end });
  } else if (editorMode === 'finish') {
    addMerged(start, end);
    state.current = null;
  } else {
    state.sessions.push({ id: crypto.randomUUID(), start, end });
  }
  save();
});

$('edit-cancel').addEventListener('click', () => $('edit-dialog').close());

$('edit-delete').addEventListener('click', () => {
  if (!confirm('이 기록을 삭제할까요?')) return;
  state.sessions = state.sessions.filter(s => s.id !== editingId);
  $('edit-dialog').close();
  save();
});

// ---------- 버튼 동작 ----------

document.addEventListener('click', e => {
  const target = e.target;

  if (target.closest('#sleep-btn')) {
    state.current = Date.now();
    save();
  } else if (target.closest('#wake-btn')) {
    const start = state.current;
    const end = Date.now();
    state.current = null;
    if (end - start >= 60000) addMerged(start, end);
    save();
  } else if (target.closest('#cancel-btn')) {
    if (confirm('지금 자는 중 기록을 취소할까요?')) {
      state.current = null;
      save();
    }
  } else if (target.closest('#add-btn')) {
    openEditor('new');
  } else if (target.closest('#finish-btn')) {
    openEditor('finish');
  } else if (target.closest('.days .head')) {
    const list = target.closest('.days .head').nextElementSibling;
    list.hidden = !list.hidden;
  } else if (target.closest('.sessions li[data-id]')) {
    const id = target.closest('li').dataset.id;
    if (id === 'current') return; // 자는 중인 구간은 "일어났어요"로 끝낸다
    openEditor('edit', state.sessions.find(s => s.id === id));
  }
});

// ---------- 백업 ----------

$('export-btn').addEventListener('click', async () => {
  const name = `sleeplog-${toDateValue(Date.now())}.json`;
  const file = new File([JSON.stringify(state, null, 2)], name, { type: 'application/json' });
  // 아이폰은 공유 시트(파일에 저장, 메시지 등)로, 안 되면 다운로드로
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { /* 사용자가 닫음 */ }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('import-input').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.sessions)) throw new Error('형식 오류');
    if (!confirm(`기록 ${data.sessions.length}개로 바꿀까요? 지금 기록은 사라져요.`)) return;
    state = { sessions: data.sessions, current: data.current ?? null };
    save();
  } catch (err) {
    alert('백업 파일을 읽지 못했어요.');
  }
});

// ---------- 시작 ----------

render();
setInterval(render, 30000); // 자는 중 경과 시간·날짜 바뀜 반영
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js');
}
