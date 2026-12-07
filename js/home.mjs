// Thin render layer for the homepage. Data + shaping live in home-data.mjs / home-model.mjs.
import { loadHomeData } from './home-data.mjs';
import { buildHome } from './home-model.mjs';
import { createCoachPortrait } from './coach-portrait.mjs';
import { watchTables } from './realtime.mjs';

const $ = (sel) => document.querySelector(sel);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// ---------- Sections ----------
function renderCoaches(coaches) {
  const deck = $('#coach-deck');
  const single = coaches.length === 1;
  const dots = single ? '' : `<div class="coach-dots" aria-hidden="true">${coaches.map((_, j) => `<i data-dot="${j}"></i>`).join('')}</div>`;
  deck.innerHTML = coaches
    .map(
      (c, i) => `
    <figure class="coach-card" data-i="${i}" aria-hidden="${i === 0 ? 'false' : 'true'}">
      <figcaption><strong>${esc(c.name)}</strong><span>${esc(c.specialty || 'Huấn luyện viên')}</span></figcaption>
      ${dots}
    </figure>`,
    )
    .join('');
  deck.querySelectorAll('.coach-card').forEach((card, index) => {
    card.prepend(createCoachPortrait(coaches[index]));
  });
  document.querySelectorAll('[data-coach]').forEach((b) => (b.hidden = single));

  let cur = 0;
  const show = (n) => {
    cur = (n + coaches.length) % coaches.length;
    deck.querySelectorAll('.coach-card').forEach((card, i) => {
      card.setAttribute('aria-hidden', String(i !== cur));
      card.querySelectorAll('[data-dot]').forEach((d) => d.classList.toggle('on', +d.dataset.dot === cur));
    });
  };
  document.querySelectorAll('[data-coach]').forEach((b) => (b.onclick = () => show(cur + Number(b.dataset.coach))));
  show(0);
}

function renderSchedule(days) {
  const pills = $('#days');
  const rows = $('#rows');
  pills.innerHTML = days
    .map(
      (d, i) =>
        `<button class="day${d.rows.length ? '' : ' day--off'}" type="button" data-day="${i}" aria-pressed="false">${esc(d.label)}${d.isToday ? '<small>Hôm nay</small>' : ''}${d.rows.length ? '' : '<span class="sr-only"> (nghỉ)</span>'}</button>`,
    )
    .join('');

  const select = (i) => {
    pills.querySelectorAll('.day').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.day === i)));
    const day = days[i];
    if (!day.rows.length) {
      // jump target: the next day (cyclic) that has classes
      const next = [1, 2, 3, 4, 5, 6].map((k) => (i + k) % 7).find((k) => days[k].rows.length);
      rows.innerHTML = `
        <div class="rows__empty">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4.5 8.5 5 5m0-5-5 5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"/></svg>
          <p class="rows__empty-title">Hôm nay nghỉ, xem ngày khác</p>
          <p>${day.isToday ? 'Không có lớp nào hôm nay.' : `Không có lớp nào vào ${esc(day.label)}.`} Sàn tập vẫn mở 5:30–22:00 để bạn tự tập.</p>
          ${next !== undefined ? `<button class="btn btn--ink" type="button" data-goto="${next}">Xem lịch ${esc(days[next].label)}</button>` : ''}
        </div>`;
      const go = rows.querySelector('[data-goto]');
      if (go) go.onclick = () => { select(+go.dataset.goto); pills.querySelector(`[data-day="${go.dataset.goto}"]`).focus(); };
      return;
    }
    rows.innerHTML = day.rows
      .map((r) => {
        const spots = r.spotsLeft == null ? '' : r.spotsLeft === 0 ? 'Hết chỗ' : `Còn ${r.spotsLeft} chỗ`;
        return `
      <div class="row">
        <p class="row__time">${esc(r.time)}</p>
        <p class="row__title"><strong>${esc(r.title)}</strong><span>${esc(r.room || '')}</span></p>
        <p class="row__coach">${esc(r.coach || '')}</p>
        <p class="row__spots${r.spotsLeft != null && r.spotsLeft <= 3 ? ' low' : ''}">${spots}</p>
        <a class="btn btn--line" href="auth.html" aria-label="Đặt chỗ lớp ${esc(r.title)} lúc ${esc(r.time)}">Đặt chỗ</a>
      </div>`;
      })
      .join('');
  };
  pills.onclick = (e) => {
    const b = e.target.closest('[data-day]');
    if (b) select(+b.dataset.day);
  };
  const today = days.findIndex((d) => d.isToday);
  select(today < 0 ? 0 : today);
}

function renderPlans(plans) {
  $('#plans').innerHTML = plans
    .map(
      (p) => `
    <article class="plan${p.featured ? ' plan--featured' : ''}" data-reveal>
      ${p.featured ? '<span class="plan__badge">Phổ biến nhất</span>' : ''}
      <p class="plan__level">${esc(p.level)}</p>
      <h3 class="plan__name">${esc(p.name)}</h3>
      <p class="plan__price">${esc(p.price)}</p>
      <p class="plan__per">Trọn gói ${esc(p.weeks)} tuần</p>
      <ul>
        <li>${CHECK}${esc(p.weeks)} tuần tập có HLV kèm</li>
        <li>${CHECK}Lộ trình theo cấp độ ${esc(String(p.level).toLowerCase())}</li>
        <li>${CHECK}Đo chỉ số và theo dõi tiến độ</li>
      </ul>
      <div class="plan__actions">
        <button class="btn btn--line" type="button" data-roadmap="${esc(p.id)}" data-name="${esc(p.name)}">Xem lộ trình</button>
        <a class="btn ${p.featured ? 'btn--white' : 'btn--ink'}" href="auth.html">Đăng ký</a>
      </div>
    </article>`,
    )
    .join('');
}

export function renderHome(view) {
  const sections = { coaches: '#coaches', days: '#schedule', plans: '#pricing' };
  for (const [key, sel] of Object.entries(sections)) $(sel).hidden = !view[key];
  if (view.coaches) renderCoaches(view.coaches);
  if (view.days) renderSchedule(view.days);
  if (view.plans) renderPlans(view.plans);
  if (view.sessionsPerWeek != null) {
    $('#hero-sessions').innerHTML = `${esc(view.sessionsPerWeek)} buổi<br />mỗi tuần`;
    $('#sch-lede').textContent = `${view.sessionsPerWeek} buổi có HLV mỗi tuần, lớp nhỏ để mỗi lần tập đều có người để mắt.`;
  }
  observeReveal();
}

// ---------- Roadmap modal ----------
const modal = $('#roadmap-modal');
let lastFocus = null;

async function showRoadmap(courseId, courseName) {
  const loading = $('#roadmap-loading');
  const content = $('#roadmap-content');
  const empty = $('#roadmap-empty');
  lastFocus = document.activeElement;
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  $('#modal-course-title').textContent = `Lộ trình: ${courseName}`;
  loading.hidden = false;
  content.hidden = true;
  empty.hidden = true;
  modal.querySelector('[data-close]').focus();

  try {
    const { data: lessons, error } = await window.supabaseClient
      .from('course_lessons')
      .select('*')
      .eq('course_id', courseId)
      .order('lesson_order');
    if (error) throw error;
    loading.hidden = true;
    if (!lessons?.length) { empty.hidden = false; return; }
    content.innerHTML = lessons
      .map(
        (l) => `
      <li class="lesson">
        <span class="lesson__n">${esc(l.lesson_order)}</span>
        <div>
          <h4>${esc(l.title)}</h4>
          <p>${esc(l.content || '')}</p>
          ${l.objectives ? `<p class="lesson__obj"><b>Mục tiêu:</b> ${esc(l.objectives)}</p>` : ''}
        </div>
      </li>`,
      )
      .join('');
    content.hidden = false;
  } catch (err) {
    console.error('Error loading roadmap:', err);
    loading.hidden = true;
    empty.innerHTML = '<p>Không thể tải lộ trình học tập. Vui lòng thử lại sau.</p>';
    empty.hidden = false;
  }
}

function closeRoadmap() {
  if (modal.hidden) return;
  modal.hidden = true;
  document.body.style.overflow = '';
  lastFocus?.focus();
}

document.addEventListener('click', (e) => {
  const open = e.target.closest('[data-roadmap]');
  if (open) showRoadmap(open.dataset.roadmap, open.dataset.name);
  if (e.target === modal || e.target.closest('[data-close]')) closeRoadmap();
});
document.addEventListener('keydown', (e) => {
  if (modal.hidden) return;
  if (e.key === 'Escape') closeRoadmap();
  if (e.key === 'Tab') { e.preventDefault(); modal.querySelector('[data-close]').focus(); } // close is the dialog's only control: trap Tab on it
});

// ---------- Static UI: nav, facility strip ----------
const navToggle = $('.nav-toggle');
navToggle.addEventListener('click', () => {
  const open = $('#site-nav').classList.toggle('open');
  navToggle.setAttribute('aria-expanded', String(open));
  navToggle.setAttribute('aria-label', open ? 'Đóng menu' : 'Mở menu');
});
document.querySelectorAll('[data-strip]').forEach((b) =>
  b.addEventListener('click', () => {
    const strip = $('#fac-strip');
    strip.scrollBy({ left: Number(b.dataset.strip) * strip.querySelector('.tile').offsetWidth * 1.05, behavior: reduced ? 'auto' : 'smooth' });
  }),
);

// ---------- Motion ----------
let io;
function observeReveal() {
  if (reduced || !('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('reveal-on');
  io ??= new IntersectionObserver(
    (entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }),
    { rootMargin: '0px 0px -8% 0px' },
  );
  document.querySelectorAll('[data-reveal]:not(.in)').forEach((el) => io.observe(el));
}

function initTextFill() {
  const p = document.querySelector('[data-fill]');
  if (!p || reduced) return;
  p.innerHTML = p.textContent.trim().split(/\s+/).map((w) => `<span class="w">${esc(w)}</span>`).join(' ');
  const words = [...p.querySelectorAll('.w')];
  document.documentElement.classList.add('fill-on');
  let ticking = false;
  const update = () => {
    ticking = false;
    const r = p.getBoundingClientRect();
    const vh = innerHeight;
    // 0 when the paragraph top hits 85% of the viewport, 1 when its bottom reaches 45%
    const t = Math.min(1, Math.max(0, (vh * 0.85 - r.top) / (vh * 0.4 + r.height)));
    const n = Math.round(t * words.length);
    words.forEach((w, i) => w.classList.toggle('on', i < n));
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
}

observeReveal();
initTextFill();

// ---------- Bootstrap ----------
async function refreshHome() {
  const raw = await loadHomeData(window.supabaseClient);
  renderHome(buildHome(raw, { today: new Date().getDay() }));
}

try {
  await refreshHome();
  // khóa học / lịch đổi ở dashboard thì trang chủ tự cập nhật
  watchTables(window.supabaseClient, ['courses', 'schedules'], () => refreshHome().catch(console.error));
} catch (err) {
  console.error('Không tải được dữ liệu trang chủ:', err);
  ['#coaches', '#schedule', '#pricing'].forEach((s) => ($(s).hidden = true));
}
