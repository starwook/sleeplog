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

// datetime-local 입력값 <-> ms
function toInputValue(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${fmtTime(ms)}`;
}

const fromInputValue = value => new Date(value).getTime();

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
      <button class="big wake" id="wake-btn">☀️ 일어났어요</button>
      <button class="link cancel" id="cancel-btn">잘못 눌렀어요 (취소)</button>`;
  } else {
    box.innerHTML = '<button class="big sleep" id="sleep-btn">🌙 잠들어요</button>';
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

let editingId = null;

function openEditor(session) {
  editingId = session ? session.id : null;
  const now = Date.now();
  $('edit-title').textContent = session ? '기록 수정' : '직접 입력';
  $('edit-start').value = toInputValue(session ? session.start : now - 60 * 60 * 1000);
  $('edit-end').value = toInputValue(session ? session.end : now);
  $('edit-delete').hidden = !session;
  $('edit-error').textContent = '';
  $('edit-dialog').showModal();
}

$('edit-form').addEventListener('submit', e => {
  const start = fromInputValue($('edit-start').value);
  const end = fromInputValue($('edit-end').value);
  let error = '';
  if (!(end > start)) error = '일어난 시각이 잠든 시각보다 늦어야 해요.';
  else if (end - start > DAY_MS) error = '한 번에 24시간 넘게 잘 수는 없어요.';
  else if (end > Date.now() + 60000) error = '미래 시각은 넣을 수 없어요.';
  else if (overlaps(start, end, editingId)) error = '다른 기록과 시간이 겹쳐요.';
  if (error) {
    e.preventDefault();
    $('edit-error').textContent = error;
    return;
  }
  if (editingId) {
    Object.assign(state.sessions.find(s => s.id === editingId), { start, end });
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
    if (end - start >= 60000) state.sessions.push({ id: crypto.randomUUID(), start, end });
    save();
  } else if (target.closest('#cancel-btn')) {
    if (confirm('지금 자는 중 기록을 취소할까요?')) {
      state.current = null;
      save();
    }
  } else if (target.closest('#add-btn')) {
    openEditor(null);
  } else if (target.closest('.days .head')) {
    const list = target.closest('.days .head').nextElementSibling;
    list.hidden = !list.hidden;
  } else if (target.closest('.sessions li[data-id]')) {
    const id = target.closest('li').dataset.id;
    if (id === 'current') return; // 자는 중인 구간은 "일어났어요"로 끝낸다
    openEditor(state.sessions.find(s => s.id === id));
  }
});

// ---------- 백업 ----------

$('export-btn').addEventListener('click', async () => {
  const name = `sleeplog-${toInputValue(Date.now()).slice(0, 10)}.json`;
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
