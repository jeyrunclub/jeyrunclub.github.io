// Little moments: confetti and "+15 XP" when a session is ticked, a banner
// when a level or a badge is reached. Drawn straight into the page (no React)
// so any screen can call them, and gone after a couple of seconds.

const COLORS = ['#e00a2e', '#eda600', '#0d8f8b', '#1d3f77', '#ff99aa', '#4f9d5d'];

function reduced() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

export function confetti({ x = window.innerWidth / 2, y = window.innerHeight / 3, count = 90 } = {}) {
  if (reduced()) return;
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = window.innerWidth * dpr; c.height = window.innerHeight * dpr;
  Object.assign(c.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '80' });
  document.body.appendChild(c);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const parts = Array.from({ length: count }, () => ({
    x, y,
    vx: (Math.random() - 0.5) * 12,
    vy: -Math.random() * 11 - 4,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.4,
    w: 6 + Math.random() * 6, h: 4 + Math.random() * 4,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
  }));
  const start = performance.now();
  const tick = (t) => {
    const age = t - start;
    g.clearRect(0, 0, c.width, c.height);
    for (const p of parts) {
      p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r);
      g.globalAlpha = Math.max(0, 1 - age / 1800);
      g.fillStyle = p.color; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.restore();
    }
    if (age < 1800) requestAnimationFrame(tick); else c.remove();
  };
  requestAnimationFrame(tick);
}

// A pill that floats up from a point: "+15 XP".
export function floatText(text, { x = window.innerWidth / 2, y = window.innerHeight / 2 } = {}) {
  const el = document.createElement('div');
  el.textContent = text;
  el.dir = 'ltr';
  Object.assign(el.style, {
    position: 'fixed', left: `${x}px`, top: `${y}px`, transform: 'translate(-50%, 0)',
    zIndex: '81', pointerEvents: 'none', fontWeight: '800', fontSize: '1rem',
    padding: '0.35rem 0.8rem', borderRadius: '999px', color: '#fff',
    background: 'linear-gradient(180deg,#f5b400,#d98e00)', boxShadow: '0 6px 18px rgba(0,0,0,.18)',
    fontFamily: 'var(--font-figure), system-ui, sans-serif',
    transition: 'transform 1.1s cubic-bezier(.22,1,.36,1), opacity 1.1s ease',
  });
  document.body.appendChild(el);
  requestAnimationFrame(() => {
    el.style.transform = 'translate(-50%, -70px)';
    el.style.opacity = '0';
  });
  setTimeout(() => el.remove(), 1200);
}

// A banner across the top: level up, new badge, streak milestone.
export function banner({ icon = '🎉', title, body = '' }) {
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.dir = 'rtl';
  el.innerHTML = '';
  const i = document.createElement('span'); i.textContent = icon;
  Object.assign(i.style, { fontSize: '2rem', lineHeight: '1' });
  const t = document.createElement('div');
  const b1 = document.createElement('b'); b1.textContent = title;
  Object.assign(b1.style, { display: 'block', fontSize: '0.95rem' });
  const b2 = document.createElement('span'); b2.textContent = body;
  Object.assign(b2.style, { display: 'block', fontSize: '0.75rem', opacity: '0.85', marginTop: '2px' });
  t.append(b1, b2);
  el.append(i, t);
  Object.assign(el.style, {
    position: 'fixed', top: 'calc(env(safe-area-inset-top) + 12px)', left: '50%', zIndex: '82',
    transform: 'translate(-50%, -140%)', display: 'flex', gap: '0.75rem', alignItems: 'center',
    padding: '0.8rem 1.1rem', borderRadius: '1.1rem 1.1rem 1.1rem 0.3rem', minWidth: '260px', maxWidth: '92vw',
    color: '#fff', background: 'linear-gradient(135deg,#e00a2e,#8d051c)',
    boxShadow: '0 14px 40px rgba(141,5,28,.35)', fontFamily: 'inherit',
    transition: 'transform .5s cubic-bezier(.22,1,.36,1)',
  });
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.transform = 'translate(-50%, 0)'; });
  setTimeout(() => { el.style.transform = 'translate(-50%, -140%)'; }, 3400);
  setTimeout(() => el.remove(), 4000);
}
