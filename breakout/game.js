'use strict';

/* ------------------------------------------------------------
   Breakout — dark retro arcade game
   Plain HTML, CSS and JavaScript. No dependencies.
   ------------------------------------------------------------ */

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1;
const STORAGE_KEY = 'breakout-best-time';
const HISTORY_KEY = 'breakout-clear-history';
const HISTORY_LIMIT = 200;
const CHART_MAX_BUCKETS = 8;
const MIN_BUCKET_MS = 1000;
const PREFERS_REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

const STATE = Object.freeze({
  READY: 'ready',
  SERVE: 'serve',
  PLAYING: 'playing',
  PAUSED: 'paused',
  WON: 'won',
  GAME_OVER: 'gameover'
});

const COLS = 10;
const ROWS = 6;
const START_LIVES = 3;
const MAX_PLAY_WIDTH = 680;
const MAX_SPEED_MULTIPLIER = 1.6;

const BRICK_COLORS = [
  { base: '#ff3d9e', light: '#ff9bd0', dark: '#8f0b50' },
  { base: '#ff7a45', light: '#ffc2a6', dark: '#993308' },
  { base: '#ffe36e', light: '#fff3b8', dark: '#8f6b00' },
  { base: '#6dffb0', light: '#c1ffe0', dark: '#0d7a46' },
  { base: '#4cf3ff', light: '#c2fbff', dark: '#006d7e' },
  { base: '#b48cff', light: '#e0d1ff', dark: '#4d28a3' }
];

const DOUBLE_BRICK_COLOR = {
  base: '#1b1c2a',
  light: '#3c3f58',
  dark: '#090a11'
};

const CONFETTI_COLORS = [
  '#ff3d9e',
  '#ff7a45',
  '#ffe36e',
  '#6dffb0',
  '#4cf3ff',
  '#b48cff',
  '#ffffff'
];

/* ------------------------------------------------------------
   DOM
   ------------------------------------------------------------ */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const hud = document.getElementById('hud');
const scoreEl = document.getElementById('score');
const bestEl = document.getElementById('best');
const livesEl = document.getElementById('lives');
const lifePips = Array.from(document.querySelectorAll('.life-pip'));
const toastEl = document.getElementById('toast');

const startOverlay = document.getElementById('start-overlay');
const pauseOverlay = document.getElementById('pause-overlay');
const winOverlay = document.getElementById('win-overlay');
const gameoverOverlay = document.getElementById('gameover-overlay');

const startBestEl = document.getElementById('start-best');
const winTimeEl = document.getElementById('win-time');
const winBestEl = document.getElementById('win-best');
const winBadgeEl = document.getElementById('win-badge');
const overTimeEl = document.getElementById('over-time');
const overBestEl = document.getElementById('over-best');
const scoreChartGamesEl = document.getElementById('score-chart-games');
const scoreChartPlotEl = document.getElementById('score-chart-plot');

const startBtn = document.getElementById('start-btn');
const resumeBtn = document.getElementById('resume-btn');
const winAgainBtn = document.getElementById('win-again');
const overAgainBtn = document.getElementById('over-again');

/* ------------------------------------------------------------
   State
   ------------------------------------------------------------ */

let gameState = STATE.READY;
let timerRunning = false;
let elapsedMs = 0;
let bestTimeMs = null;
let hasBest = false;
let scoreHistory = [];
let lives = START_LIVES;
let speedMultiplier = 1;

let bricks = [];
let totalBricks = COLS * ROWS;
let brokenBricks = 0;
let particles = [];

let activePointerId = null;
let pointerDownX = 0;
let pointerDownY = 0;
let pointerAnchorX = 0;
let paddleAnchorX = 0;
let pointerMoved = false;
let serveAllowed = false;
let pausedFrom = null;
let keys = { left: false, right: false };

let shakeTime = 0;
let shakeMagnitude = 0;
let paddleFlash = 0;

let lastTime = 0;
let accumulator = 0;
let lastScoreText = '';
let lastBestText = '';
let toastTimer = 0;

const layout = {
  width: 0,
  height: 0,
  dpr: 1,
  playX: 0,
  playW: 0,
  fieldTop: 0,
  brickLeft: 0,
  brickTop: 0,
  brickW: 0,
  brickH: 0,
  brickSeam: 2,
  paddleY: 0,
  paddleW: 0,
  paddleH: 0,
  ballRadius: 7,
  baseSpeed: 380,
  bgGradient: null
};

const paddle = {
  x: 0,
  y: 0,
  w: 0,
  h: 0
};

let balls = [];

/* ------------------------------------------------------------
   Small helpers
   ------------------------------------------------------------ */

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function formatTime(ms) {
  const total = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const centis = Math.floor((total % 1000) / 10);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia(PREFERS_REDUCED_MOTION).matches
  );
}

function hideOverlay(overlay) {
  overlay.classList.add('hidden');
}

function showOverlay(overlay) {
  overlay.classList.remove('hidden');
}

function hideAllOverlays() {
  hideOverlay(startOverlay);
  hideOverlay(pauseOverlay);
  hideOverlay(winOverlay);
  hideOverlay(gameoverOverlay);
}

/* ------------------------------------------------------------
   Storage
   ------------------------------------------------------------ */

function loadBest() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      bestTimeMs = Math.round(parsed);
      hasBest = true;
    }
  } catch (error) {
    /* localStorage may be unavailable (private mode / file://) */
  }
}

function saveBest() {
  if (bestTimeMs === null) return;
  try {
    localStorage.setItem(STORAGE_KEY, String(bestTimeMs));
  } catch (error) {
    /* Keep the in-memory best if storage is unavailable. */
  }
}

function loadScoreHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value) => Number.isFinite(value) && value > 0)
      .map((value) => Math.round(value))
      .slice(-HISTORY_LIMIT);
  } catch (error) {
    return [];
  }
}

function saveScoreHistory() {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(scoreHistory));
  } catch (error) {
    /* Storage can be unavailable; the game still works for this session. */
  }
}

function recordScore(score) {
  scoreHistory.push(Math.max(1, Math.round(score)));
  if (scoreHistory.length > HISTORY_LIMIT) {
    scoreHistory = scoreHistory.slice(-HISTORY_LIMIT);
  }
  saveScoreHistory();
}

/* ------------------------------------------------------------
   Layout / resize
   ------------------------------------------------------------ */

function resize() {
  const width = Math.max(1, canvas.clientWidth || window.innerWidth);
  const height = Math.max(1, canvas.clientHeight || window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const backingW = Math.round(width * dpr);
  const backingH = Math.round(height * dpr);
  if (canvas.width !== backingW || canvas.height !== backingH) {
    canvas.width = backingW;
    canvas.height = backingH;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const oldWidth = layout.width;
  const oldHeight = layout.height;
  const oldPlayX = layout.playX;
  const oldPlayW = layout.playW;
  const oldFieldTop = layout.fieldTop;

  const playW = Math.min(width, MAX_PLAY_WIDTH);
  const playX = (width - playW) / 2;
  const hudBottom = hud.getBoundingClientRect().bottom;
  const fieldTop = Math.max(hudBottom + 8, 62);

  const sidePad = clamp(playW * 0.02, 8, 14);
  const seam = clamp(Math.round(playW * 0.004), 2, 3);
  const brickW = (playW - sidePad * 2 - seam * (COLS - 1)) / COLS;
  const brickTop = fieldTop + Math.max(28, height * 0.075);

  // Sit the paddle a little higher up the screen to leave more reaction room.
  const paddleY = height - Math.max(52, height * 0.1) - height * 0.1;
  const paddleW = clamp(playW * 0.22, 72, 132);
  const paddleH = clamp(playW * 0.024, 10, 14);

  const ballCell = clamp(Math.round(playW / 260), 2, 3);
  const ballRadius = ballCell * 3.5;
  const baseSpeed = clamp(playW * 0.8, 300, 470) * 1.188;

  const maxFieldBottom = paddleY - Math.max(110, height * 0.18);
  const availableH = Math.max(80, maxFieldBottom - brickTop);
  const brickH = clamp(
    Math.min(brickW * 0.42, (availableH - seam * (ROWS - 1)) / ROWS),
    10,
    30
  );

  layout.width = width;
  layout.height = height;
  layout.dpr = dpr;
  layout.playX = playX;
  layout.playW = playW;
  layout.fieldTop = fieldTop;
  layout.brickLeft = playX + sidePad;
  layout.brickTop = brickTop;
  layout.brickW = brickW;
  layout.brickH = brickH;
  layout.brickSeam = seam;
  layout.paddleY = paddleY;
  layout.paddleW = paddleW;
  layout.paddleH = paddleH;
  layout.ballRadius = ballRadius;
  layout.baseSpeed = baseSpeed;

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#080d1e');
  gradient.addColorStop(0.5, '#04060f');
  gradient.addColorStop(1, '#090816');
  layout.bgGradient = gradient;

  if (oldWidth > 0 && oldPlayW > 0) {
    const relativeX = (paddle.x - oldPlayX) / oldPlayW;
    paddle.x = playX + clamp(relativeX, 0, 1) * playW;
  } else {
    paddle.x = playX + playW / 2;
  }
  paddle.w = paddleW;
  paddle.h = paddleH;
  paddle.y = paddleY;

  const resumingPlay =
    gameState === STATE.PLAYING ||
    (gameState === STATE.PAUSED && pausedFrom === STATE.PLAYING);

  for (const currentBall of balls) {
    currentBall.r = ballRadius;

    if (!resumingPlay || oldWidth <= 0 || oldPlayW <= 0) continue;

    const relativeX = (currentBall.x - oldPlayX) / oldPlayW;
    const denom = Math.max(1, oldHeight - oldFieldTop);
    const relativeY = (currentBall.y - oldFieldTop) / denom;
    currentBall.x = playX + clamp(relativeX, 0, 1) * playW;
    currentBall.y =
      fieldTop + clamp(relativeY, 0, 1) * (height - fieldTop);
    currentBall.x = clamp(
      currentBall.x,
      playX + currentBall.r,
      playX + playW - currentBall.r
    );
    currentBall.y = clamp(
      currentBall.y,
      fieldTop + currentBall.r,
      height - currentBall.r
    );
    normalizeBallSpeed(currentBall);
  }

  clampPaddle();
  positionBricks();

  const serving =
    gameState === STATE.READY ||
    gameState === STATE.SERVE ||
    (gameState === STATE.PAUSED && pausedFrom === STATE.SERVE);

  if (serving) {
    attachBall();
  }

  updateHud(true);
}

function positionBricks() {
  for (const brick of bricks) {
    brick.x = layout.brickLeft + brick.col * (layout.brickW + layout.brickSeam);
    brick.y = layout.brickTop + brick.row * (layout.brickH + layout.brickSeam);
    brick.w = layout.brickW;
    brick.h = layout.brickH;
  }
}

function buildBricks() {
  bricks = [];
  totalBricks = COLS * ROWS;
  brokenBricks = 0;

  for (let row = 0; row < ROWS; row += 1) {
    for (let col = 0; col < COLS; col += 1) {
      bricks.push({
        col,
        row,
        alive: true,
        double: false,
        color: BRICK_COLORS[row % BRICK_COLORS.length],
        x: 0,
        y: 0,
        w: 0,
        h: 0
      });
    }
  }

  assignDoubleBricks();
  positionBricks();
}

function assignDoubleBricks() {
  const candidates = bricks.filter(
    (brick) => brick.row > 0 && brick.row < ROWS - 1
  );

  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    const temp = candidates[index];
    candidates[index] = candidates[swapIndex];
    candidates[swapIndex] = temp;
  }

  const doubleCount = Math.min(3, candidates.length);
  for (let index = 0; index < doubleCount; index += 1) {
    candidates[index].double = true;
    candidates[index].color = DOUBLE_BRICK_COLOR;
  }
}

function clampPaddle() {
  const half = paddle.w / 2;
  const minX = layout.playX + half + 1;
  const maxX = layout.playX + layout.playW - half - 1;
  paddle.x = clamp(paddle.x, minX, maxX);
  paddle.y = layout.paddleY;
}

function makeBall(x, y, vx, vy) {
  return {
    x,
    y,
    vx,
    vy,
    r: layout.ballRadius,
    dropped: false
  };
}

function attachBall() {
  const radius = layout.ballRadius;
  const restingY = paddle.y - radius - 1.5;

  if (balls.length !== 1 || balls[0].dropped) {
    balls = [makeBall(paddle.x, restingY, 0, 0)];
    return;
  }

  const currentBall = balls[0];
  currentBall.r = radius;
  currentBall.x = paddle.x;
  currentBall.y = restingY;
  currentBall.vx = 0;
  currentBall.vy = 0;
}

/* ------------------------------------------------------------
   HUD / lives / toasts
   ------------------------------------------------------------ */

function updateHud(force) {
  const scoreText = formatTime(elapsedMs);
  if (force || scoreText !== lastScoreText) {
    scoreEl.textContent = scoreText;
    lastScoreText = scoreText;
  }

  const bestText = bestTimeMs === null ? '--:--.--' : formatTime(bestTimeMs);
  if (force || bestText !== lastBestText) {
    bestEl.textContent = bestText;
    startBestEl.textContent = bestText;
    lastBestText = bestText;
  }
}

function updateLives() {
  lifePips.forEach((pip, index) => {
    pip.classList.toggle('spent', index >= lives);
  });
  livesEl.setAttribute(
    'aria-label',
    `${lives} ${lives === 1 ? 'life' : 'lives'} remaining`
  );
}

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('show');
  }, 1000);
}

function clearToast() {
  toastEl.classList.remove('show');
  toastEl.textContent = '';
  window.clearTimeout(toastTimer);
}

/* ------------------------------------------------------------
   Run reset
   ------------------------------------------------------------ */

function resetRun() {
  gameState = STATE.SERVE;
  timerRunning = false;
  elapsedMs = 0;
  lives = START_LIVES;
  speedMultiplier = 1;
  brokenBricks = 0;
  particles = [];
  activePointerId = null;
  pointerMoved = false;
  serveAllowed = false;
  pausedFrom = null;
  keys.left = false;
  keys.right = false;
  shakeTime = 0;
  shakeMagnitude = 0;
  paddleFlash = 0;
  accumulator = 0;
  lastTime = performance.now();

  buildBricks();
  paddle.x = layout.playX + layout.playW / 2;
  clampPaddle();
  attachBall();

  clearConfetti();
  clearToast();
  updateLives();
  updateHud(true);
}

function startRun() {
  hideAllOverlays();
  resetRun();
}

/* ------------------------------------------------------------
   Input — drag the paddle relative to the pointer's movement
   ------------------------------------------------------------ */

function dragPaddleToClientX(clientX) {
  const half = paddle.w / 2;
  const minX = layout.playX + half + 1;
  const maxX = layout.playX + layout.playW - half - 1;

  const target = paddleAnchorX + (clientX - pointerAnchorX);
  const clampedX = clamp(target, minX, maxX);

  if (clampedX !== target) {
    // Re-anchor at the edge so reversing direction responds immediately.
    paddleAnchorX = clampedX;
    pointerAnchorX = clientX;
  }

  paddle.x = clampedX;
  paddle.y = layout.paddleY;

  if (gameState === STATE.SERVE) {
    attachBall();
  }
}

function onPointerDown(event) {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (gameState !== STATE.SERVE && gameState !== STATE.PLAYING) return;
  if (activePointerId !== null) return;

  activePointerId = event.pointerId;
  pointerDownX = event.clientX;
  pointerDownY = event.clientY;
  pointerAnchorX = event.clientX;
  paddleAnchorX = paddle.x;
  pointerMoved = false;

  if (gameState === STATE.SERVE) {
    serveAllowed = true;
  }

  if (canvas.setPointerCapture) {
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (error) {
      /* pointer capture is best-effort */
    }
  }

  event.preventDefault();
}

function onPointerMove(event) {
  if (event.pointerId !== activePointerId) return;

  if (
    Math.abs(event.clientX - pointerDownX) > 8 ||
    Math.abs(event.clientY - pointerDownY) > 8
  ) {
    pointerMoved = true;
  }

  dragPaddleToClientX(event.clientX);
  event.preventDefault();
}

function onPointerUp(event) {
  if (event.pointerId !== activePointerId) return;

  const wasTap = !pointerMoved;
  activePointerId = null;
  pointerMoved = false;

  if (gameState === STATE.SERVE && serveAllowed) {
    serveAllowed = false;
    serveBall();
  } else if (wasTap && gameState === STATE.PLAYING) {
    pauseGame();
  }
}

function onPointerCancel(event) {
  if (event.pointerId !== activePointerId) return;
  activePointerId = null;
  pointerMoved = false;
  serveAllowed = false;
}

function onKeyDown(event) {
  const targetIsButton =
    event.target instanceof Element && event.target.closest('button');

  if (
    event.code === 'ArrowLeft' ||
    event.code === 'ArrowRight' ||
    event.code === 'KeyA' ||
    event.code === 'KeyD' ||
    event.code === 'Space'
  ) {
    if (!targetIsButton) event.preventDefault();
  }

  if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
    keys.left = true;
  } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
    keys.right = true;
  } else if (event.code === 'Space' && !event.repeat && !targetIsButton) {
    if (gameState === STATE.READY) {
      startRun();
    } else if (gameState === STATE.SERVE) {
      serveAllowed = false;
      serveBall();
    } else if (gameState === STATE.PAUSED) {
      resumeGame();
    }
  }
}

function onKeyUp(event) {
  if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
    keys.left = false;
  } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
    keys.right = false;
  }
}

function clearKeys() {
  keys.left = false;
  keys.right = false;
}

/* ------------------------------------------------------------
   Serve / physics
   ------------------------------------------------------------ */

function normalizeBallSpeed(targetBall) {
  const target = layout.baseSpeed * speedMultiplier;
  const current = Math.hypot(targetBall.vx, targetBall.vy);
  if (current > 0.0001) {
    const scale = target / current;
    targetBall.vx *= scale;
    targetBall.vy *= scale;
  } else {
    targetBall.vx = 0;
    targetBall.vy = -target;
  }
}

function serveBall() {
  if (gameState !== STATE.SERVE) return;

  const speed = layout.baseSpeed * speedMultiplier;
  const angle = (Math.random() * 2 - 1) * Math.PI * 0.22;
  const radius = layout.ballRadius;

  balls = [
    makeBall(
      paddle.x,
      paddle.y - radius - 2,
      Math.sin(angle) * speed,
      -Math.cos(angle) * speed
    )
  ];

  gameState = STATE.PLAYING;
  timerRunning = true;
  serveAllowed = false;
  paddleFlash = 0.14;
  updateHud(true);
}

function updateKeyboardPaddle(dt) {
  if (activePointerId !== null) return;

  const direction = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (direction === 0) return;

  paddle.x += direction * layout.playW * 1.15 * dt;
  clampPaddle();

  if (gameState === STATE.SERVE) {
    attachBall();
  }
}

function bounceOffWalls(targetBall) {
  const left = layout.playX + 1;
  const right = layout.playX + layout.playW - 1;
  const top = layout.fieldTop + 1;

  if (targetBall.x - targetBall.r < left) {
    targetBall.x = left + targetBall.r;
    targetBall.vx = Math.abs(targetBall.vx);
  } else if (targetBall.x + targetBall.r > right) {
    targetBall.x = right - targetBall.r;
    targetBall.vx = -Math.abs(targetBall.vx);
  }

  if (targetBall.y - targetBall.r < top) {
    targetBall.y = top + targetBall.r;
    targetBall.vy = Math.abs(targetBall.vy);
  }
}

function bounceOffPaddle(targetBall) {
  if (targetBall.vy <= 0) return;

  const half = paddle.w / 2;
  const left = paddle.x - half;
  const right = paddle.x + half;
  const top = paddle.y;
  const bottom = paddle.y + paddle.h;

  if (targetBall.x + targetBall.r < left || targetBall.x - targetBall.r > right) {
    return;
  }
  if (targetBall.y + targetBall.r < top || targetBall.y - targetBall.r > bottom) {
    return;
  }

  const speed = Math.hypot(targetBall.vx, targetBall.vy) || layout.baseSpeed;
  const offset = clamp((targetBall.x - paddle.x) / half, -1, 1);
  const angle = offset * (Math.PI / 3);

  targetBall.vx = Math.sin(angle) * speed;
  targetBall.vy = -Math.cos(angle) * speed;
  targetBall.y = top - targetBall.r - 0.5;
  paddleFlash = 0.16;
}

function spawnBrickParticles(brick) {
  const count = 7;

  for (let index = 0; index < count; index += 1) {
    if (particles.length >= 260) break;
    const life = 0.34 + Math.random() * 0.34;
    particles.push({
      x: brick.x + Math.random() * brick.w,
      y: brick.y + Math.random() * brick.h,
      vx: (Math.random() * 2 - 1) * 130,
      vy: (Math.random() * 2 - 1) * 90 - 28,
      size: 2 + Math.random() * 3,
      life,
      maxLife: life,
      color: Math.random() < 0.24 ? '#ffffff' : brick.color.light
    });
  }
}

function increaseSpeed() {
  speedMultiplier = Math.min(
    MAX_SPEED_MULTIPLIER,
    speedMultiplier + 0.014
  );

  for (const currentBall of balls) {
    normalizeBallSpeed(currentBall);
  }
}

function doubleBalls() {
  balls = balls.filter((currentBall) => !currentBall.dropped);

  const originals = balls.slice();
  const minX = layout.playX;
  const maxX = layout.playX + layout.playW;
  const minY = layout.fieldTop;
  const maxY = layout.height;

  for (let index = 0; index < originals.length; index += 1) {
    const source = originals[index];
    const spin = (index % 2 === 0 ? 1 : -1) * (0.28 + Math.random() * 0.3);
    const cos = Math.cos(spin);
    const sin = Math.sin(spin);

    balls.push(
      makeBall(
        clamp(
          source.x + (Math.random() * 2 - 1) * 6,
          minX + source.r,
          maxX - source.r
        ),
        clamp(source.y, minY + source.r, maxY - source.r),
        source.vx * cos - source.vy * sin,
        source.vx * sin + source.vy * cos
      )
    );
  }
}

function handleBrickHit(targetBall) {
  for (const brick of bricks) {
    if (!brick.alive) continue;

    const nearestX = clamp(targetBall.x, brick.x, brick.x + brick.w);
    const nearestY = clamp(targetBall.y, brick.y, brick.y + brick.h);
    const dx = targetBall.x - nearestX;
    const dy = targetBall.y - nearestY;

    if (dx * dx + dy * dy > targetBall.r * targetBall.r) continue;

    const overlapLeft = targetBall.x + targetBall.r - brick.x;
    const overlapRight = brick.x + brick.w - (targetBall.x - targetBall.r);
    const overlapTop = targetBall.y + targetBall.r - brick.y;
    const overlapBottom = brick.y + brick.h - (targetBall.y - targetBall.r);
    const minOverlap = Math.min(
      overlapLeft,
      overlapRight,
      overlapTop,
      overlapBottom
    );

    if (minOverlap === overlapLeft) {
      targetBall.x = brick.x - targetBall.r;
      targetBall.vx = -Math.abs(targetBall.vx);
    } else if (minOverlap === overlapRight) {
      targetBall.x = brick.x + brick.w + targetBall.r;
      targetBall.vx = Math.abs(targetBall.vx);
    } else if (minOverlap === overlapTop) {
      targetBall.y = brick.y - targetBall.r;
      targetBall.vy = -Math.abs(targetBall.vy);
    } else {
      targetBall.y = brick.y + brick.h + targetBall.r;
      targetBall.vy = Math.abs(targetBall.vy);
    }

    brick.alive = false;
    brokenBricks += 1;
    spawnBrickParticles(brick);
    increaseSpeed();

    if (brick.double) {
      doubleBalls();
    }

    return brick;
  }

  return null;
}

function updateBalls(dt) {
  const frameBalls = balls.slice();

  for (const currentBall of frameBalls) {
    if (currentBall.dropped) continue;

    const speed = Math.hypot(currentBall.vx, currentBall.vy);
    const travel = speed * dt;
    const maxStep = Math.max(2, currentBall.r * 0.7);
    const steps = Math.max(1, Math.ceil(travel / maxStep));
    const stepDt = dt / steps;

    for (let step = 0; step < steps; step += 1) {
      currentBall.x += currentBall.vx * stepDt;
      currentBall.y += currentBall.vy * stepDt;

      bounceOffWalls(currentBall);
      bounceOffPaddle(currentBall);

      if (handleBrickHit(currentBall)) {
        if (brokenBricks >= totalBricks) {
          winGame();
          return;
        }
      }

      if (currentBall.y - currentBall.r > layout.height + 4) {
        currentBall.dropped = true;
        break;
      }
    }
  }

  if (balls.some((currentBall) => currentBall.dropped)) {
    balls = balls.filter((currentBall) => !currentBall.dropped);

    if (balls.length === 0) {
      loseLife();
    }
  }
}

function loseLife() {
  if (gameState !== STATE.PLAYING) return;

  lives -= 1;
  updateLives();

  shakeTime = 0.28;
  shakeMagnitude = Math.min(10, layout.playW * 0.024);

  if (lives <= 0) {
    gameOver();
    return;
  }

  gameState = STATE.SERVE;
  serveAllowed = false;
  attachBall();
  showToast(lives === 1 ? '1 ball left' : `${lives} balls left`);
}

function updateEffects(dt) {
  if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
  if (paddleFlash > 0) paddleFlash = Math.max(0, paddleFlash - dt);

  for (const particle of particles) {
    particle.life -= dt;
    particle.vy += 820 * dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
  }
  particles = particles.filter((particle) => particle.life > 0);
}

function update(dt) {
  updateEffects(dt);

  if (timerRunning) {
    elapsedMs += dt * 1000;
  }

  if (gameState === STATE.SERVE) {
    updateKeyboardPaddle(dt);
    attachBall();
    updateHud(false);
    return;
  }

  if (gameState === STATE.PLAYING) {
    updateKeyboardPaddle(dt);
    updateBalls(dt);
    updateHud(false);
    return;
  }

  updateHud(false);
}

/* ------------------------------------------------------------
   Win / loss / confetti
   ------------------------------------------------------------ */

function bucketCountFor(min, max, step) {
  return Math.floor(max / step) - Math.floor(min / step) + 1;
}

function formatChartTime(ms) {
  const total = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function chooseBucketSize(min, max) {
  const span = Math.max(MIN_BUCKET_MS, max - min);
  const target = span / Math.max(1, CHART_MAX_BUCKETS - 1);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const candidates = [1, 2, 5, 10]
    .map((multiple) => Math.max(MIN_BUCKET_MS, multiple * magnitude))
    .filter((step, index, list) => list.indexOf(step) === index)
    .sort((a, b) => a - b);

  for (const step of candidates) {
    if (step >= target && bucketCountFor(min, max, step) <= CHART_MAX_BUCKETS) {
      return step;
    }
  }

  // Fall back to widening the largest candidate until the range fits.
  let step = candidates[candidates.length - 1];
  while (bucketCountFor(min, max, step) > CHART_MAX_BUCKETS) {
    step *= 2;
  }
  return step;
}

function renderScoreDistribution(currentScore) {
  const scores = scoreHistory;
  scoreChartGamesEl.textContent =
    `${scores.length} clear${scores.length === 1 ? '' : 's'}`;
  scoreChartPlotEl.innerHTML = '';

  if (!scores.length) {
    scoreChartPlotEl.setAttribute(
      'aria-label',
      'Score distribution. No successful clears recorded yet.'
    );
    return;
  }

  const lowest = Math.min(...scores);
  const highest = Math.max(...scores);
  const step = chooseBucketSize(lowest, highest);
  const first = Math.floor(lowest / step) * step;
  const last = Math.floor(highest / step) * step;
  const currentBucket = Number.isFinite(currentScore)
    ? Math.floor(currentScore / step) * step
    : null;

  const counts = new Map();
  for (const score of scores) {
    const bucket = Math.floor(score / step) * step;
    counts.set(bucket, (counts.get(bucket) || 0) + 1);
  }

  const peak = Math.max(1, ...counts.values());
  const total = scores.length;
  const summary = [];

  for (let bucket = first; bucket <= last; bucket += step) {
    const count = counts.get(bucket) || 0;
    const percent = Math.round((count / total) * 100);

    const column = document.createElement('div');
    column.className = 'chart-col';
    if (bucket === currentBucket) column.classList.add('current');

    const barArea = document.createElement('div');
    barArea.className = 'chart-bar-area';
    barArea.title = `${formatChartTime(bucket)}–${formatChartTime(bucket + step)}: ${count} clear${count === 1 ? '' : 's'} (${percent}%)`;

    if (count > 0) {
      const bar = document.createElement('div');
      bar.className = 'chart-bar';
      bar.style.height = `${Math.max(4, (count / peak) * 100)}%`;

      const label = document.createElement('span');
      label.className = 'chart-bar-label';
      label.textContent = `${percent}%`;
      bar.appendChild(label);

      barArea.appendChild(bar);
      summary.push(
        `${formatChartTime(bucket)} to ${formatChartTime(bucket + step)}: ${count} (${percent}%)`
      );
    }

    column.appendChild(barArea);

    const tick = document.createElement('span');
    tick.className = 'chart-tick';
    tick.textContent = formatChartTime(bucket);
    column.appendChild(tick);

    scoreChartPlotEl.appendChild(column);
  }

  scoreChartPlotEl.setAttribute(
    'aria-label',
    `Score distribution across ${scores.length} successful clear${scores.length === 1 ? '' : 's'}. ${summary.join('. ')}.`
  );
}

function winGame() {
  if (gameState !== STATE.PLAYING) return;

  gameState = STATE.WON;
  timerRunning = false;
  activePointerId = null;
  serveAllowed = false;
  clearKeys();
  for (const currentBall of balls) {
    currentBall.vx = 0;
    currentBall.vy = 0;
  }

  const previousBest = bestTimeMs;
  const isFirstClear = !hasBest;
  const isNewBest =
    hasBest && previousBest !== null && elapsedMs < previousBest;

  if (isFirstClear || isNewBest) {
    bestTimeMs = Math.max(1, Math.round(elapsedMs));
    hasBest = true;
    saveBest();
  }

  recordScore(elapsedMs);

  winTimeEl.textContent = formatTime(elapsedMs);
  winBestEl.textContent =
    bestTimeMs === null ? '--:--.--' : formatTime(bestTimeMs);

  if (isNewBest) {
    winBadgeEl.textContent = 'New Best';
    winBadgeEl.hidden = false;
  } else if (isFirstClear) {
    winBadgeEl.textContent = 'First Clear';
    winBadgeEl.hidden = false;
  } else {
    winBadgeEl.textContent = '';
    winBadgeEl.hidden = true;
  }

  updateHud(true);
  showOverlay(winOverlay);
  window.setTimeout(() => winAgainBtn.focus(), 0);

  if (isNewBest) {
    launchConfetti();
  }
}

function gameOver() {
  if (gameState === STATE.WON || gameState === STATE.GAME_OVER) return;

  gameState = STATE.GAME_OVER;
  timerRunning = false;
  activePointerId = null;
  serveAllowed = false;
  clearKeys();
  for (const currentBall of balls) {
    currentBall.vx = 0;
    currentBall.vy = 0;
  }

  const score = Math.max(1, Math.round(elapsedMs));
  renderScoreDistribution();

  overTimeEl.textContent = formatTime(score);
  overBestEl.textContent =
    bestTimeMs === null ? '--:--.--' : formatTime(bestTimeMs);

  updateHud(true);
  showOverlay(gameoverOverlay);
  window.setTimeout(() => overAgainBtn.focus(), 0);
}

function launchConfetti() {
  if (prefersReducedMotion()) return;

  clearConfetti();

  for (let index = 0; index < 60; index += 1) {
    const piece = document.createElement('div');
    piece.className = 'confetti';
    piece.style.left = `${Math.random() * 100}vw`;
    piece.style.backgroundColor =
      CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
    piece.style.transform = `rotate(${Math.random() * 360}deg)`;
    piece.style.animationDelay = `${Math.random() * 0.5}s`;
    piece.style.animationDuration = `${2.2 + Math.random() * 2.2}s`;

    const width = 6 + Math.random() * 8;
    const height =
      Math.random() > 0.5 ? width : width * (0.45 + Math.random() * 0.5);
    piece.style.width = `${width}px`;
    piece.style.height = `${height}px`;
    piece.style.borderRadius = Math.random() > 0.6 ? '50%' : '1px';

    document.body.appendChild(piece);
    window.setTimeout(() => piece.remove(), 5200);
  }
}

function clearConfetti() {
  document.querySelectorAll('.confetti').forEach((piece) => piece.remove());
}

/* ------------------------------------------------------------
   Pause
   ------------------------------------------------------------ */

function pauseGame() {
  if (gameState !== STATE.PLAYING && gameState !== STATE.SERVE) return;
  if (!timerRunning) return;

  pausedFrom = gameState;
  gameState = STATE.PAUSED;
  activePointerId = null;
  serveAllowed = false;
  clearKeys();
  accumulator = 0;
  lastTime = performance.now();
  showOverlay(pauseOverlay);
}

function resumeGame() {
  if (gameState !== STATE.PAUSED) return;

  hideOverlay(pauseOverlay);
  gameState = pausedFrom || STATE.PLAYING;
  pausedFrom = null;
  accumulator = 0;
  lastTime = performance.now();
}

/* ------------------------------------------------------------
   Rendering
   ------------------------------------------------------------ */

function drawBackground() {
  const width = layout.width;
  const height = layout.height;
  const playX = layout.playX;
  const playW = layout.playW;

  if (layout.bgGradient) {
    ctx.fillStyle = layout.bgGradient;
  } else {
    ctx.fillStyle = '#04060f';
  }
  ctx.fillRect(0, 0, width, height);

  const spacing = Math.max(28, Math.round(width / 26));
  ctx.strokeStyle = 'rgba(76, 243, 255, 0.032)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0.5; x < width; x += spacing) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = 0.5; y < height; y += spacing) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  if (playX > 1) {
    ctx.fillStyle = 'rgba(1, 3, 8, 0.55)';
    ctx.fillRect(0, 0, playX, height);
    ctx.fillRect(playX + playW, 0, width - playX - playW, height);
  }

  const top = layout.fieldTop;
  ctx.strokeStyle = 'rgba(76, 243, 255, 0.1)';
  ctx.beginPath();
  ctx.moveTo(playX, top + 0.5);
  ctx.lineTo(playX + playW, top + 0.5);
  ctx.moveTo(playX + 0.5, top);
  ctx.lineTo(playX + 0.5, height);
  ctx.moveTo(playX + playW - 0.5, top);
  ctx.lineTo(playX + playW - 0.5, height);
  ctx.stroke();
}

function drawBricks() {
  const highlight = Math.max(1, Math.min(2, Math.round(layout.brickH * 0.14)));
  const starSize = Math.max(9, Math.min(18, Math.round(layout.brickH * 0.7)));

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${starSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

  const starMetrics = ctx.measureText('\u2B50');
  const starAscent = starMetrics.actualBoundingBoxAscent;
  const starDescent = starMetrics.actualBoundingBoxDescent;
  const starOffsetY =
    Number.isFinite(starAscent) && Number.isFinite(starDescent)
      ? (starAscent - starDescent) / 2
      : 0;

  for (const brick of bricks) {
    if (!brick.alive) continue;

    const x = Math.round(brick.x);
    const y = Math.round(brick.y);
    const w = Math.round(brick.w);
    const h = Math.round(brick.h);

    ctx.fillStyle = brick.color.base;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = brick.color.light;
    ctx.fillRect(x, y, w, highlight);

    ctx.fillStyle = brick.color.dark;
    ctx.fillRect(x, y + h - 2, w, 2);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.fillRect(x + w - 2, y + 1, 2, Math.max(0, h - 1));

    if (brick.double) {
      ctx.fillStyle = '#ffd75e';
      ctx.fillText('\u2B50', x + w / 2, y + h / 2 + starOffsetY);
    }
  }

  ctx.restore();
}

function drawParticles() {
  ctx.save();
  for (const particle of particles) {
    const alpha = Math.max(0, particle.life / particle.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    const size = Math.max(1, Math.round(particle.size));
    ctx.fillRect(Math.round(particle.x), Math.round(particle.y), size, size);
  }
  ctx.restore();
}

function drawPaddle() {
  const x = Math.round(paddle.x - paddle.w / 2);
  const y = Math.round(paddle.y);
  const w = Math.round(paddle.w);
  const h = Math.round(paddle.h);

  ctx.save();
  ctx.shadowColor = 'rgba(76, 243, 255, 0.75)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = paddleFlash > 0 ? '#ffffff' : '#4cf3ff';
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  ctx.fillStyle = '#d8feff';
  ctx.fillRect(x + 2, y + 2, Math.max(0, w - 4), 3);

  ctx.fillStyle = '#087e99';
  ctx.fillRect(x, y + h - 3, w, 3);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.fillRect(x + 3, y - 2, 4, 2);
  ctx.fillRect(x + w - 7, y - 2, 4, 2);
}

function drawBall(targetBall) {
  const radius = targetBall.r || layout.ballRadius;

  ctx.save();
  ctx.shadowColor = 'rgba(155, 250, 255, 0.85)';
  ctx.shadowBlur = 10;

  const gradient = ctx.createRadialGradient(
    targetBall.x - radius * 0.35,
    targetBall.y - radius * 0.4,
    radius * 0.15,
    targetBall.x,
    targetBall.y,
    radius
  );
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(0.4, '#e9feff');
  gradient.addColorStop(1, '#8ef1ff');

  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(targetBall.x, targetBall.y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.lineWidth = Math.max(1, radius * 0.1);
  ctx.stroke();

  ctx.restore();
}

function drawServeHint() {
  if (gameState !== STATE.SERVE) return;

  const label = timerRunning
    ? 'RELEASE TO SERVE'
    : 'SLIDE ANYWHERE \u2022 RELEASE TO SERVE';

  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.max(10, Math.round(layout.playW * 0.024))}px "Courier New", ui-monospace, monospace`;
  ctx.fillStyle = 'rgba(185, 244, 255, 0.62)';
  ctx.fillText(label, paddle.x, paddle.y - 40);
  ctx.restore();
}

function render() {
  if (!layout.width || !layout.height) return;

  ctx.clearRect(0, 0, layout.width, layout.height);
  drawBackground();

  ctx.save();
  if (shakeTime > 0) {
    const strength = shakeMagnitude * (shakeTime / 0.28);
    ctx.translate(
      (Math.random() * 2 - 1) * strength,
      (Math.random() * 2 - 1) * strength
    );
  }

  drawBricks();
  drawParticles();
  drawPaddle();
  for (const currentBall of balls) {
    drawBall(currentBall);
  }
  drawServeHint();

  ctx.restore();
}

/* ------------------------------------------------------------
   Main loop
   ------------------------------------------------------------ */

function frame(now) {
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Math.min(Math.max(rawDt, 0), MAX_FRAME_DT);

  if (gameState === STATE.PAUSED) {
    accumulator = 0;
  } else {
    accumulator += dt;
    let steps = 0;

    while (accumulator >= FIXED_DT && steps < 6) {
      update(FIXED_DT);
      accumulator -= FIXED_DT;
      steps += 1;

      if (gameState === STATE.PAUSED) {
        accumulator = 0;
        break;
      }
    }

    if (steps >= 6) accumulator = 0;
  }

  render();
  window.requestAnimationFrame(frame);
}

/* ------------------------------------------------------------
   Events / init
   ------------------------------------------------------------ */

canvas.addEventListener('pointerdown', onPointerDown);
canvas.addEventListener('pointermove', onPointerMove);
canvas.addEventListener('pointerup', onPointerUp);
canvas.addEventListener('pointercancel', onPointerCancel);
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerCancel);

canvas.addEventListener('contextmenu', (event) => event.preventDefault());

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', () => {
  clearKeys();
  pauseGame();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
});

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => {
  window.setTimeout(resize, 120);
});
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', resize);
}

startBtn.addEventListener('click', startRun);
winAgainBtn.addEventListener('click', startRun);
overAgainBtn.addEventListener('click', startRun);
resumeBtn.addEventListener('click', resumeGame);

document.addEventListener('gesturestart', (event) => event.preventDefault());

function init() {
  loadBest();
  scoreHistory = loadScoreHistory();
  if (!scoreHistory.length && bestTimeMs !== null) {
    // Preserve the known best result as the first point in the distribution.
    scoreHistory = [Math.round(bestTimeMs)];
  }
  resize();
  buildBricks();
  updateLives();
  updateHud(true);
  lastTime = performance.now();
  window.requestAnimationFrame(frame);
}

init();
