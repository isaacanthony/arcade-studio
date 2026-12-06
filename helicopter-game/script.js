'use strict';

/* ============================================================
   Helicopter Game - vanilla HTML5 canvas
   All gameplay tuning lives in CONFIG.
   ============================================================ */

const CONFIG = {
  W: 960,
  H: 720,
  HELI_X: 192,
  HELI_SCALE: 0.72,
  HELI_HIT_W: 45,
  HELI_HIT_H: 22,

  SPACING: 200,
  START_GAP: 594,
  MIN_GAP: 396,
  GAP_MARGIN: 26,

  BASE_SPEED: 340,
  MAX_SPEED: 900,
  SPEED_RAMP: 0.04,

  GRAVITY: 1500,
  THRUST: 3300,
  MAX_UP: 520,
  MAX_DOWN: 720,
  START_BOOST: 437,

  SCORE_DIV: 16,

  WALL_STEP: 16,
  BLADE_HIT_PAD: 2,
  OBSTACLE_WIDTH: 43,
  OBSTACLE_SPAWN_MIN: 850,
  OBSTACLE_SPAWN_MAX: 1500,
  OBSTACLE_CLEARANCE: 80,
};

const STATE = { READY: 'ready', PLAYING: 'playing', OVER: 'over' };

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const bestEl = document.getElementById('best');
const startOverlay = document.getElementById('start-overlay');
const gameoverOverlay = document.getElementById('gameover-overlay');
const finalScoreEl = document.getElementById('final-score');
const finalBestEl = document.getElementById('final-best');
const restartBtn = document.getElementById('restart-btn');

const view = { dpr: 1, cssW: 0, cssH: 0, scale: 1, offsetX: 0, offsetY: 0 };

let state = STATE.READY;
let isThrusting = false;
let lastTime = 0;

let score = 0;
let highScore = 0;
let distance = 0;
let speed = CONFIG.BASE_SPEED;
let rotorAngle = 0;

let heli = { y: CONFIG.H / 2, vy: 0, tilt: 0 };
let segments = [];

let obstacles = [];
let obstacleTravel = 0;
let nextObstacleAt = CONFIG.OBSTACLE_SPAWN_MIN;
let puffs = [];
let puffTimer = 0;

let lastScoreShown = -1;
let lastBestShown = -1;

/* ------------------------------------------------------------
   Setup / sizing
   ------------------------------------------------------------ */

function resize() {
  const dpr = window.devicePixelRatio || 1;
  const cssW = Math.max(1, window.innerWidth);
  const cssH = Math.max(1, window.innerHeight);

  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);

  /* Fill the viewport vertically. The world height is fixed, so the
     world width adapts to the viewport aspect, keeping square pixels
     and no letterboxing (the map is full screen). */
  const scale = cssH / CONFIG.H;
  const worldW = cssW / scale;

  view.dpr = dpr;
  view.cssW = cssW;
  view.cssH = cssH;
  view.scale = scale;
  view.offsetX = 0;
  view.offsetY = 0;

  CONFIG.W = worldW;
  CONFIG.HELI_X = Math.max(115, worldW * 0.2 - 5);

  if (state === STATE.READY) {
    buildInitialSegments();
  } else if (segments.length > 1) {
    while (segments.length > 2 && segments[1].x <= 0) segments.shift();
    while (segments[segments.length - 1].x < CONFIG.W + CONFIG.SPACING) {
      const last = segments[segments.length - 1];
      segments.push(makeSegment(last.x + CONFIG.SPACING, last.gapCenter, gapHeightForDifficulty()));
    }
  }
}

function loadHighScore() {
  try {
    const saved = parseInt(localStorage.getItem('helicopter-high-score') || '0', 10);
    highScore = Number.isFinite(saved) && saved > 0 ? saved : 0;
  } catch (e) {
    highScore = 0;
  }
}

function saveHighScore() {
  try {
    localStorage.setItem('helicopter-high-score', String(highScore));
  } catch (e) {
    /* localStorage may be unavailable (private mode / file://) */
  }
}

/* ------------------------------------------------------------
   Cave generation
   ------------------------------------------------------------ */

function currentDifficulty() {
  return Math.max(0, Math.min(1, (speed - CONFIG.BASE_SPEED) / (CONFIG.MAX_SPEED - CONFIG.BASE_SPEED)));
}

function gapHeightForDifficulty() {
  const diff = currentDifficulty();
  return CONFIG.START_GAP + (CONFIG.MIN_GAP - CONFIG.START_GAP) * diff;
}

function makeSegment(prevX, prevCenter, height) {
  const gap = typeof height === 'number' ? height : gapHeightForDifficulty();
  const half = gap / 2;
  const minCenter = half + CONFIG.GAP_MARGIN;
  const maxCenter = CONFIG.H - half - CONFIG.GAP_MARGIN;

  let center = CONFIG.H / 2;
  if (prevCenter !== null) {
    const maxDelta = Math.min(150, gap * 0.62);
    center = prevCenter + (Math.random() * 2 - 1) * maxDelta;
  }
  if (center < minCenter) center = minCenter;
  if (center > maxCenter) center = maxCenter;

  return {
    x: prevX,
    gapCenter: center,
    gapHeight: gap,
  };
}

function buildInitialSegments() {
  /* Start with a flat, centered tunnel; it only begins to vary once play starts. */
  segments = [];
  for (let x = -CONFIG.SPACING; x < CONFIG.W + CONFIG.SPACING; x += CONFIG.SPACING) {
    segments.push({ x, gapCenter: CONFIG.H / 2, gapHeight: CONFIG.START_GAP });
  }
}

function scrollSegments(dt) {
  const dx = speed * dt;
  for (const seg of segments) seg.x -= dx;

  while (segments.length > 2 && segments[1].x <= 0) {
    segments.shift();
  }

  while (segments[segments.length - 1].x < CONFIG.W + CONFIG.SPACING) {
    const last = segments[segments.length - 1];
    const next = makeSegment(last.x + CONFIG.SPACING, last.gapCenter, gapHeightForDifficulty());
    segments.push(next);
  }
}

function gapAt(x) {
  if (segments.length === 0) {
    return { top: 0, bottom: CONFIG.H, gapHeight: CONFIG.H };
  }
  if (x <= segments[0].x) {
    const s = segments[0];
    return { top: s.gapCenter - s.gapHeight / 2, bottom: s.gapCenter + s.gapHeight / 2, gapHeight: s.gapHeight };
  }
  const last = segments[segments.length - 1];
  if (x >= last.x) {
    return { top: last.gapCenter - last.gapHeight / 2, bottom: last.gapCenter + last.gapHeight / 2, gapHeight: last.gapHeight };
  }
  for (let i = 0; i < segments.length - 1; i++) {
    const a = segments[i];
    const b = segments[i + 1];
    if (x >= a.x && x <= b.x) {
      const t = (x - a.x) / (b.x - a.x || 1);
      const center = a.gapCenter + (b.gapCenter - a.gapCenter) * t;
      const h = a.gapHeight + (b.gapHeight - a.gapHeight) * t;
      return { top: center - h / 2, bottom: center + h / 2, gapHeight: h };
    }
  }
  return { top: 0, bottom: CONFIG.H, gapHeight: CONFIG.H };
}

function spawnObstacle() {
  const spawnX = CONFIG.W + 80;
  const gap = gapAt(spawnX);
  const clear = CONFIG.OBSTACLE_CLEARANCE;
  const allowed = gap.bottom - gap.top - clear * 2;
  if (allowed < 90) return;

  const h = Math.min(allowed, 100 + Math.random() * 75);
  const minY = gap.top + clear;
  const maxY = gap.bottom - clear - h;
  if (maxY < minY) return;

  obstacles.push({
    x: spawnX,
    y: minY + Math.random() * (maxY - minY),
    w: CONFIG.OBSTACLE_WIDTH,
    h: h,
  });
}

function updateObstacles(dt) {
  const dx = speed * dt;

  obstacleTravel += dx;
  if (obstacleTravel >= nextObstacleAt) {
    obstacleTravel = 0;
    nextObstacleAt = CONFIG.OBSTACLE_SPAWN_MIN + Math.random() * (CONFIG.OBSTACLE_SPAWN_MAX - CONFIG.OBSTACLE_SPAWN_MIN);
    spawnObstacle();
  }

  for (const o of obstacles) o.x -= dx;
  obstacles = obstacles.filter((o) => o.x + o.w > -40);
}

function updatePuffs(dt) {
  puffTimer -= dt;
  if (puffTimer <= 0) {
    puffTimer = 0.06;
    /* Spawn at the tail rotor (local -62, -13), following the heli's tilt. */
    const tailX = -62 * CONFIG.HELI_SCALE;
    const tailY = -13 * CONFIG.HELI_SCALE;
    const cos = Math.cos(heli.tilt);
    const sin = Math.sin(heli.tilt);
    puffs.push({
      x: CONFIG.HELI_X + tailX * cos - tailY * sin + (Math.random() * 6 - 3),
      y: heli.y + tailX * sin + tailY * cos + 4 + (Math.random() * 6 - 3),
      r: 3 + Math.random() * 3,
      life: 1.15,
      maxLife: 1.15,
      vy: (Math.random() * 2 - 1) * 12,
    });
    if (puffs.length > 90) puffs.shift();
  }

  const dx = speed * dt * 0.95;
  for (const p of puffs) {
    p.x -= dx;
    p.y += p.vy * dt;
    p.r += 8 * dt;
    p.life -= dt;
  }
  puffs = puffs.filter((p) => p.life > 0 && p.x > -60);
}

/* ------------------------------------------------------------
   Game state
   ------------------------------------------------------------ */

function resetGame() {
  score = 0;
  distance = 0;
  speed = CONFIG.BASE_SPEED;
  rotorAngle = 0;
  isThrusting = false;
  heli = { y: CONFIG.H / 2, vy: 0, tilt: 0 };
  obstacles = [];
  obstacleTravel = 0;
  nextObstacleAt = CONFIG.OBSTACLE_SPAWN_MIN;
  puffs = [];
  puffTimer = 0;
  buildInitialSegments();
  updateHud(true);
}

function returnToStart() {
  state = STATE.READY;
  resetGame();
  document.querySelectorAll('.confetti').forEach((el) => el.remove());
  gameoverOverlay.classList.add('hidden');
  startOverlay.classList.remove('hidden');
}

function startGame() {
  resetGame();
  state = STATE.PLAYING;
  /* Give the helicopter a one-time upward kick as play begins. */
  heli.vy = -CONFIG.START_BOOST;
  startOverlay.classList.add('hidden');
  gameoverOverlay.classList.add('hidden');
}

function endGame() {
  if (state === STATE.OVER) return;
  state = STATE.OVER;
  isThrusting = false;
  const isNewHighScore = highScore > 0 && score > highScore;
  if (score > highScore) {
    highScore = score;
    saveHighScore();
  }
  updateHud(true);
  finalScoreEl.textContent = String(score);
  finalBestEl.textContent = String(highScore);
  gameoverOverlay.classList.remove('hidden');
  if (isNewHighScore) launchConfetti();
}

function launchConfetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const colors = ['#c0392b', '#e74c3c', '#f39c12', '#f1c40f', '#27ae60', '#2ecc71', '#3498db', '#9b59b6', '#e91e63'];
  const confettiCount = 50;

  for (let i = 0; i < confettiCount; i++) {
    const confetti = document.createElement('div');
    confetti.className = 'confetti';
    confetti.style.left = `${Math.random() * 100}vw`;
    confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
    confetti.style.transform = `rotate(${Math.random() * 360}deg)`;
    confetti.style.animationDelay = `${Math.random() * 0.5}s`;
    confetti.style.animationDuration = `${2 + Math.random() * 2}s`;
    const size = 6 + Math.random() * 8;
    confetti.style.width = `${size}px`;
    confetti.style.height = confetti.style.width;
    confetti.style.borderRadius = Math.random() > 0.5 ? '50%' : '0';
    document.body.appendChild(confetti);

    setTimeout(() => confetti.remove(), 4000);
  }
}

function updateHud(force) {
  if (force || score !== lastScoreShown) {
    scoreEl.textContent = String(score);
    lastScoreShown = score;
  }
  if (force || highScore !== lastBestShown) {
    bestEl.textContent = String(highScore);
    lastBestShown = highScore;
  }
}

/* ------------------------------------------------------------
   Input
   ------------------------------------------------------------ */

function thrustOn() {
  if (state === STATE.PLAYING) isThrusting = true;
}

function thrustOff() {
  isThrusting = false;
}

function onKeyDown(e) {
  if (e.code !== 'Space' && e.code !== 'ArrowUp' && e.code !== 'KeyW') return;
  e.preventDefault();
  if (e.repeat) return;
  if (state === STATE.READY) {
    startGame();
  } else if (state === STATE.OVER) {
    returnToStart();
  } else {
    thrustOn();
  }
}

function onKeyUp(e) {
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    thrustOff();
  }
}

canvas.addEventListener('mousedown', function (e) {
  e.preventDefault();
  thrustOn();
});
window.addEventListener('mouseup', thrustOff);
canvas.addEventListener('mouseleave', thrustOff);
canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

let touchActive = false;
canvas.addEventListener('touchstart', function (e) {
  e.preventDefault();
  touchActive = true;
  thrustOn();
}, { passive: false });
window.addEventListener('touchend', function (e) {
  if (!touchActive) return;
  e.preventDefault();
  touchActive = false;
  thrustOff();
}, { passive: false });
window.addEventListener('touchcancel', function () {
  touchActive = false;
  thrustOff();
});
canvas.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', thrustOff);

startOverlay.addEventListener('click', function () {
  if (state === STATE.READY) startGame();
});
restartBtn.addEventListener('click', function () {
  returnToStart();
});

function preventDoubleTapZoom(e) {
  if (e.touches && e.touches.length > 1) e.preventDefault();
}
document.addEventListener('touchstart', preventDoubleTapZoom, { passive: false });

/* ------------------------------------------------------------
   Update
   ------------------------------------------------------------ */

function update(dt) {
  rotorAngle += dt * (state === STATE.OVER ? 9 : 34);

  if (state === STATE.READY) {
    heli.y = CONFIG.H / 2;
    heli.vy = 0;
    heli.tilt = 0;
    updateHud(false);
    return;
  }

  if (state === STATE.OVER) {
    updateHud(false);
    return;
  }

  /* playing */
  speed = Math.min(CONFIG.MAX_SPEED, CONFIG.BASE_SPEED + distance * CONFIG.SPEED_RAMP);

  if (isThrusting) {
    heli.vy -= CONFIG.THRUST * dt;
  } else {
    heli.vy += CONFIG.GRAVITY * dt;
  }

  if (heli.vy < -CONFIG.MAX_UP) heli.vy = -CONFIG.MAX_UP;
  if (heli.vy > CONFIG.MAX_DOWN) heli.vy = CONFIG.MAX_DOWN;

  heli.y += heli.vy * dt;
  heli.tilt = Math.max(-0.2, Math.min(0.28, heli.vy * 0.00035));

  distance += speed * dt;
  score = Math.floor(distance / CONFIG.SCORE_DIV);

  scrollSegments(dt);
  updateObstacles(dt);
  updatePuffs(dt);

  checkCollision();

  updateHud(false);
}

/* Blade collision shapes, in world space. Mirrors the rotor geometry used
   by drawHelicopter(), plus a small pad so grazing the edge counts. */
function bladeEllipses() {
  const scale = CONFIG.HELI_SCALE;
  const cos = Math.cos(heli.tilt);
  const sin = Math.sin(heli.tilt);

  function place(localX, localY, radiusX, radiusY, extraAngle) {
    const x = localX * scale;
    const y = localY * scale;
    return {
      x: CONFIG.HELI_X + x * cos - y * sin,
      y: heli.y + x * sin + y * cos,
      rx: radiusX * scale + CONFIG.BLADE_HIT_PAD,
      ry: radiusY * scale + CONFIG.BLADE_HIT_PAD,
      angle: heli.tilt + extraAngle,
    };
  }

  return [
    /* Main rotor disc (local 2,-27 with a -0.07 tilt) */
    place(2, -27, 66, 21, -0.07),
    /* Tail rotor swept disc (local -62,-13, max radius 10) */
    place(-62, -13, 10, 10, 0),
  ];
}

/* Vertical extent of a rotated ellipse at the given world x. */
function ellipseVerticalSpan(e, x) {
  const ca = Math.cos(e.angle);
  const sa = Math.sin(e.angle);
  const dx = x - e.x;
  const a2 = e.rx * e.rx;
  const b2 = e.ry * e.ry;

  const qa = (sa * sa) / a2 + (ca * ca) / b2;
  const qb = 2 * dx * sa * ca * (1 / a2 - 1 / b2);
  const qc = (dx * dx * ca * ca) / a2 + (dx * dx * sa * sa) / b2 - 1;

  let disc = qb * qb - 4 * qa * qc;
  if (disc < 0) {
    if (disc > -1e-9) disc = 0;
    else return null;
  }

  const root = Math.sqrt(disc);
  const y1 = (-qb - root) / (2 * qa);
  const y2 = (-qb + root) / (2 * qa);
  return { top: e.y + Math.min(y1, y2), bottom: e.y + Math.max(y1, y2) };
}

/* True if any part of the blade ellipse crosses the cave walls/floor/ceiling. */
function bladeHitsCave(e) {
  const ca = Math.cos(e.angle);
  const sa = Math.sin(e.angle);
  const a2 = e.rx * e.rx;
  const b2 = e.ry * e.ry;
  const extX = Math.sqrt(a2 * ca * ca + b2 * sa * sa);
  const extY = Math.sqrt(a2 * sa * sa + b2 * ca * ca);

  if (e.y - extY <= 0 || e.y + extY >= CONFIG.H) return true;

  const s = CONFIG.WALL_STEP;
  const xStart = e.x - extX;
  const xEnd = e.x + extX;

  /* World x of the ellipse's highest and lowest points. */
  const extremeX = extY > 0 ? (sa * ca * (a2 + b2)) / extY : 0;

  /* Check each drawn wall column the disc overlaps. The wall is constant per
     column, so only the interval ends and the disc's extreme points matter. */
  const first = Math.floor(xStart / s);
  const last = Math.floor(xEnd / s);
  for (let k = first; k <= last; k++) {
    const left = Math.max(xStart, k * s);
    const right = Math.min(xEnd, (k + 1) * s);
    if (left > right) continue;

    const wall = wallBoundsAt(k * s + s / 2);
    let minTop = Infinity;
    let maxBottom = -Infinity;

    const xs = [left, right];
    if (e.x - extremeX > left && e.x - extremeX < right) xs.push(e.x - extremeX);
    if (e.x + extremeX > left && e.x + extremeX < right) xs.push(e.x + extremeX);

    for (const x of xs) {
      const span = ellipseVerticalSpan(e, x);
      if (!span) continue;
      if (span.top < minTop) minTop = span.top;
      if (span.bottom > maxBottom) maxBottom = span.bottom;
    }

    if (minTop <= wall.top || maxBottom >= wall.bottom) return true;
  }
  return false;
}

/* Exact overlap test between a rotated ellipse and an axis-aligned rectangle. */
function ellipseIntersectsRect(e, rx, ry, rw, rh) {
  const ca = Math.cos(e.angle);
  const sa = Math.sin(e.angle);

  /* Map the rectangle into the ellipse's local space, then normalise so the
     ellipse becomes a unit circle. */
  const corners = [
    [rx, ry],
    [rx + rw, ry],
    [rx + rw, ry + rh],
    [rx, ry + rh],
  ];
  const poly = corners.map(function (corner) {
    const dx = corner[0] - e.x;
    const dy = corner[1] - e.y;
    return {
      x: (dx * ca + dy * sa) / e.rx,
      y: (-dx * sa + dy * ca) / e.ry,
    };
  });

  /* Circle centre inside the rectangle (ellipse swallows the obstacle). */
  if (pointInPolygon(0, 0, poly)) return true;

  /* A rectangle corner inside the ellipse. */
  for (const p of poly) {
    if (p.x * p.x + p.y * p.y <= 1) return true;
  }

  /* An ellipse edge crossing a rectangle edge. */
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const len2 = ex * ex + ey * ey;
    let t = len2 > 0 ? -(p.x * ex + p.y * ey) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = p.x + ex * t;
    const cy = p.y + ey * t;
    if (cx * cx + cy * cy <= 1) return true;
  }

  return false;
}

function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function checkCollision() {
  const hitHalfW = CONFIG.HELI_HIT_W / 2;
  const hitHalfH = CONFIG.HELI_HIT_H / 2;
  const left = CONFIG.HELI_X - hitHalfW;
  const right = CONFIG.HELI_X + hitHalfW;
  const top = heli.y - hitHalfH;
  const bottom = heli.y + hitHalfH;

  if (top < 0 || bottom > CONFIG.H) {
    endGame();
    return;
  }

  const a = wallBoundsAt(left);
  const b = wallBoundsAt(CONFIG.HELI_X);
  const c = wallBoundsAt(right);

  const wallTop = Math.max(a.top, b.top, c.top);
  const wallBottom = Math.min(a.bottom, b.bottom, c.bottom);

  if (top < wallTop || bottom > wallBottom) {
    endGame();
    return;
  }

  const blades = bladeEllipses();

  /* The blades count as part of the helicopter, so touching the cave or an
     obstacle with any of them ends the run. */
  for (const blade of blades) {
    if (bladeHitsCave(blade)) {
      endGame();
      return;
    }
  }

  for (const o of obstacles) {
    if (right > o.x && left < o.x + o.w && bottom > o.y && top < o.y + o.h) {
      endGame();
      return;
    }
    for (const blade of blades) {
      if (ellipseIntersectsRect(blade, o.x, o.y, o.w, o.h)) {
        endGame();
        return;
      }
    }
  }
}

/* ------------------------------------------------------------
   Rendering
   ------------------------------------------------------------ */

function render() {
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.clearRect(0, 0, view.cssW, view.cssH);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, view.cssW, view.cssH);

  ctx.save();
  ctx.translate(view.offsetX, view.offsetY);
  ctx.scale(view.scale, view.scale);
  ctx.beginPath();
  ctx.rect(0, 0, CONFIG.W, CONFIG.H);
  ctx.clip();

  drawBackground();
  drawCave();
  drawPuffs();
  drawObstacles();
  drawHelicopter();

  ctx.restore();
}

function drawBackground() {
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, CONFIG.W, CONFIG.H);
}

/* Quantize the tunnel edge to a blocky, pixel-art style. Boundaries are
   rounded outward so the visible wall never intrudes into the safe area. */
function wallBoundsAt(x) {
  const s = CONFIG.WALL_STEP;

  /* drawWall() renders each column using the gap sampled at the column's
     centre. Sampling the same point here keeps the hitbox flush with the
     wall that is actually drawn; using the raw x could be up to one wall
     step more permissive. */
  const sampleX = Math.floor(x / s) * s + s / 2;
  const g = gapAt(sampleX);
  return {
    top: Math.floor(g.top / s) * s,
    bottom: Math.ceil(g.bottom / s) * s,
  };
}

function drawWall(isTop) {
  const step = CONFIG.WALL_STEP;
  const startX = -step;
  const endX = Math.ceil((CONFIG.W + step) / step) * step;

  ctx.beginPath();
  if (isTop) ctx.moveTo(startX, -2);
  else ctx.moveTo(startX, CONFIG.H + 2);

  let y = isTop
    ? wallBoundsAt(startX + step / 2).top
    : wallBoundsAt(startX + step / 2).bottom;
  ctx.lineTo(startX, y);

  for (let x = startX; x < endX; x += step) {
    const b = wallBoundsAt(x + step * 1.5);
    const nextY = isTop ? b.top : b.bottom;
    ctx.lineTo(x + step, y);
    ctx.lineTo(x + step, nextY);
    y = nextY;
  }

  if (isTop) ctx.lineTo(endX, -2);
  else ctx.lineTo(endX, CONFIG.H + 2);
  ctx.closePath();
  ctx.fill();
}

function drawCave() {
  if (segments.length < 2) return;
  ctx.fillStyle = '#66ff55';
  drawWall(true);
  drawWall(false);
}

function drawObstacles() {
  ctx.fillStyle = '#66ff55';
  for (const o of obstacles) {
    ctx.fillRect(Math.round(o.x), Math.round(o.y), Math.round(o.w), Math.round(o.h));
  }
}

function drawPuffs() {
  for (const p of puffs) {
    const a = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = a * 0.6;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawHelicopter() {
  const x = CONFIG.HELI_X;
  const y = heli.y;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heli.tilt);
  ctx.scale(CONFIG.HELI_SCALE, CONFIG.HELI_SCALE);

  /* Main rotor: large translucent blue disc with a spinning blade pattern,
     drawn behind the body like the classic sprite. */
  const rotorX = 2;
  const rotorY = -27;
  const rotorRX = 66;
  const rotorRY = 21;

  ctx.save();
  ctx.translate(rotorX, rotorY);
  ctx.rotate(-0.07);

  const discGrad = ctx.createRadialGradient(-6, -2, 4, 0, 0, rotorRX);
  discGrad.addColorStop(0, 'rgba(125, 185, 240, 0.42)');
  discGrad.addColorStop(0.6, 'rgba(60, 125, 200, 0.5)');
  discGrad.addColorStop(1, 'rgba(25, 70, 140, 0.62)');
  ctx.fillStyle = discGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, rotorRX, rotorRY, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, rotorRX - 2, rotorRY - 2, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.rotate(rotorAngle * 0.9);
  ctx.fillStyle = 'rgba(18, 50, 110, 0.55)';
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / 3);
    ctx.beginPath();
    ctx.ellipse(rotorRX * 0.5, 0, rotorRX * 0.5, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  /* Disc sheen */
  ctx.fillStyle = 'rgba(210, 235, 255, 0.16)';
  ctx.beginPath();
  ctx.ellipse(-rotorRX * 0.28, -rotorRY * 0.28, rotorRX * 0.45, rotorRY * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  /* Tail boom */
  ctx.fillStyle = '#2f6fd0';
  ctx.beginPath();
  ctx.moveTo(-16, -7);
  ctx.lineTo(-58, -9);
  ctx.lineTo(-58, -2);
  ctx.lineTo(-14, 9);
  ctx.closePath();
  ctx.fill();

  /* Tail fin */
  ctx.fillStyle = '#1c4d9c';
  ctx.beginPath();
  ctx.moveTo(-56, -9);
  ctx.lineTo(-64, -21);
  ctx.lineTo(-50, -12);
  ctx.closePath();
  ctx.fill();

  /* Tail rotor - translucent blue disc */
  ctx.save();
  ctx.translate(-62, -13);
  ctx.rotate(rotorAngle * 1.9);
  ctx.fillStyle = 'rgba(80, 150, 230, 0.55)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 8, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(30, 80, 160, 0.8)';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(0, 9);
  ctx.stroke();
  ctx.fillStyle = '#eaf5ff';
  ctx.beginPath();
  ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  /* Rotor mast (partly hidden by the body) */
  ctx.strokeStyle = '#b9c9da';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(rotorX, rotorY);
  ctx.stroke();

  /* Body */
  const bodyGrad = ctx.createLinearGradient(0, -21, 0, 21);
  bodyGrad.addColorStop(0, '#5aa2f2');
  bodyGrad.addColorStop(0.5, '#3d84e6');
  bodyGrad.addColorStop(0.68, '#2f6fd0');
  bodyGrad.addColorStop(1, '#c4e0ff');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-24, -12);
  ctx.bezierCurveTo(-10, -20, 14, -20, 25, -8);
  ctx.bezierCurveTo(31, -2, 31, 2, 25, 8);
  ctx.bezierCurveTo(14, 20, -10, 20, -24, 12);
  ctx.closePath();
  ctx.fill();

  /* Light belly */
  ctx.fillStyle = 'rgba(214, 236, 255, 0.85)';
  ctx.beginPath();
  ctx.ellipse(-1, 10, 19, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  /* Cockpit window */
  const winGrad = ctx.createLinearGradient(2, -12, 22, 8);
  winGrad.addColorStop(0, '#4a86b8');
  winGrad.addColorStop(1, '#1d4870');
  ctx.fillStyle = winGrad;
  ctx.beginPath();
  ctx.moveTo(1, -7);
  ctx.bezierCurveTo(9, -13, 20, -10, 22, -1);
  ctx.bezierCurveTo(23, 3, 17, 7, 9, 7);
  ctx.quadraticCurveTo(3, 7, 1, 4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#2a5a86';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  /* Window glint */
  ctx.fillStyle = 'rgba(230, 245, 255, 0.8)';
  ctx.beginPath();
  ctx.ellipse(8, -6, 4, 2.5, -0.4, 0, Math.PI * 2);
  ctx.fill();

  /* Door line */
  ctx.strokeStyle = 'rgba(40, 95, 160, 0.7)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -15);
  ctx.lineTo(0, 15);
  ctx.stroke();

  /* Skids */
  ctx.strokeStyle = '#dfe9f5';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-10, 18);
  ctx.lineTo(-10, 25);
  ctx.moveTo(10, 18);
  ctx.lineTo(10, 25);
  ctx.moveTo(-30, 22);
  ctx.quadraticCurveTo(-29, 26, -22, 26);
  ctx.lineTo(18, 26);
  ctx.quadraticCurveTo(25, 26, 26, 22);
  ctx.stroke();

  /* Rotor hub */
  ctx.fillStyle = '#dbe6f2';
  ctx.beginPath();
  ctx.arc(rotorX, rotorY, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/* ------------------------------------------------------------
   Main loop
   ------------------------------------------------------------ */

function loop(timestamp) {
  if (!lastTime) lastTime = timestamp;
  const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
  lastTime = timestamp;

  update(dt);
  render();

  requestAnimationFrame(loop);
}

/* ------------------------------------------------------------
   Boot
   ------------------------------------------------------------ */

resize();
loadHighScore();
resetGame();
updateHud(true);

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);

requestAnimationFrame(loop);
