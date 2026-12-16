'use strict';

/* ============================================================
   Bubble Blaster — a hex-bubble shooter
   Plain HTML, CSS and JavaScript. No dependencies.
   ============================================================ */

const COLORS = [
  { label: 'B', base: '#3b82f6', light: '#dbeafe', dark: '#1e40af', glow: 'rgba(59, 130, 246, 0.55)' },
  { label: 'P', base: '#9333ea', light: '#f3e8ff', dark: '#6b21a8', glow: 'rgba(147, 51, 234, 0.55)' },
  { label: 'R', base: '#e11d48', light: '#ffe4e6', dark: '#9f1239', glow: 'rgba(225, 29, 72, 0.55)' },
  { label: 'Y', base: '#ffd93d', light: '#fff8c9', dark: '#9d7100', glow: 'rgba(255, 217, 61, 0.5)' },
  { label: 'G', base: '#22c55e', light: '#dcfce7', dark: '#15803d', glow: 'rgba(34, 197, 94, 0.5)' },
  { label: 'O', base: '#f97316', light: '#ffedd5', dark: '#9a3412', glow: 'rgba(249, 115, 22, 0.55)' }
];

const STATE = Object.freeze({
  READY: 'ready',
  AIMING: 'aiming',
  SHOOTING: 'shooting',
  RESOLVING: 'resolving',
  DROPPING: 'dropping',
  CASCADE: 'cascade',
  OVER: 'over'
});

const COLUMNS = 10;
const START_ROWS = 5;
const MIN_VISIBLE_ROWS = 13;
const BOTTOM_PAD = 6;
const SHOOTER_LIFT = 0.8;
const DANGER_GAP = 2.45;
const MAX_PLAY_WIDTH = 620;
const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1;
const MIN_AIM = 0.26;
const BUBBLE_HIT_FACTOR = 1.82;
const GLANCING_CLEARANCE = 1.02;
const RESOLVE_DELAY = 0.55;
const ROW_DROP_TIME = 0.34;
const SHOTS_PER_ROW = 2;
const HISTORY_LIMIT = 200;
const BEST_KEY = 'bubble-blaster-best';
const HISTORY_KEY = 'bubble-blaster-score-history';
const CHART_MAX_BUCKETS = 8;
const CHART_MIN_BAR_WIDTH = 24;
const CHART_BAR_GAP = 3;
const CONFETTI_COLORS = [
  '#3b82f6',
  '#9333ea',
  '#e11d48',
  '#ffd93d',
  '#22c55e',
  '#f97316',
  '#ffffff'
];

/* ------------------------------------------------------------
   DOM
   ------------------------------------------------------------ */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const scoreEl = document.getElementById('score');

const startOverlay = document.getElementById('start-overlay');
const gameoverOverlay = document.getElementById('gameover-overlay');
const startBtn = document.getElementById('start-btn');
const playAgainBtn = document.getElementById('play-again');
const overEyebrowEl = document.getElementById('over-eyebrow');
const overScoreEl = document.getElementById('over-score');
const overBestEl = document.getElementById('over-best');
const scoreChartGamesEl = document.getElementById('score-chart-games');
const scoreChartPlotEl = document.getElementById('score-chart-plot');
const liveRegion = document.getElementById('live-region');

/* ------------------------------------------------------------
   State
   ------------------------------------------------------------ */

let gameState = STATE.READY;
let rows = [];
let score = 0;
let best = 0;
let scoreHistory = [];
let currentColor = 0;
let nextColor = 0;
let projectile = null;
let aimAngle = -Math.PI / 2;
let aimDirty = true;
let aimPath = null;
let rowDrop = 0;
let dropTimer = 0;
let resolveTimer = 0;
let shotsSinceRow = 0;
let scorePulse = 0;
let pointerId = null;
let lastTime = 0;
let accumulator = 0;
let cascadeRow = 0;
let cascadeTimer = 0;

let poppedBubbles = [];
let fallingBubbles = [];
let sparks = [];
let shocks = [];
let ambientBubbles = [];
let bubbleSprites = [];

const keys = { left: false, right: false };

const layout = {
  width: 0,
  height: 0,
  dpr: 1,
  playX: 0,
  playW: 0,
  cellW: 0,
  radius: 0,
  hexRadius: 0,
  rowH: 0,
  fieldTop: 0,
  topCenter: 0,
  shooterX: 0,
  muzzleY: 0,
  dangerY: 0,
  speed: 900,
  bgGradient: null,
  fieldGradient: null,
  glowTop: null,
  glowBottom: null
};

/* ------------------------------------------------------------
   Small helpers
   ------------------------------------------------------------ */

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function randomColorIndex() {
  return Math.floor(Math.random() * COLORS.length);
}

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function easeOutCubic(t) {
  return 1 - (1 - t) ** 3;
}

function hexPath(target, x, y, radius) {
  target.beginPath();
  for (let index = 0; index < 6; index += 1) {
    const angle = -Math.PI / 2 + (index * Math.PI) / 3;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (index === 0) target.moveTo(px, py);
    else target.lineTo(px, py);
  }
  target.closePath();
}

function roundedHexPath(target, x, y, radius) {
  const points = [];
  for (let index = 0; index < 6; index += 1) {
    const angle = -Math.PI / 2 + (index * Math.PI) / 3;
    points.push({
      x: x + Math.cos(angle) * radius,
      y: y + Math.sin(angle) * radius
    });
  }

  // Start halfway along the last edge so every corner reads as a soft curve.
  const startX = (points[5].x + points[0].x) / 2;
  const startY = (points[5].y + points[0].y) / 2;
  const cornerRadius = radius * 0.32;

  target.beginPath();
  target.moveTo(startX, startY);
  for (let index = 0; index < 6; index += 1) {
    const point = points[index];
    const next = points[(index + 1) % 6];
    target.arcTo(point.x, point.y, next.x, next.y, cornerRadius);
  }
  target.closePath();
}

function announce(message) {
  liveRegion.textContent = message;
}

/* ------------------------------------------------------------
   Storage
   ------------------------------------------------------------ */

function readStoredInt(key) {
  try {
    const stored = window.localStorage.getItem(key) || '0';
    const value = Number.parseInt(stored, 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch (error) {
    return 0;
  }
}

function saveStoredInt(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch (error) {
    /* Storage may be unavailable in private mode or file:// contexts. */
  }
}

function readStoredScores() {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value) => Number.isFinite(value) && value >= 0)
      .map((value) => Math.floor(value))
      .slice(-HISTORY_LIMIT);
  } catch (error) {
    return [];
  }
}

function saveStoredScores(scores) {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(scores));
  } catch (error) {
    /* Storage may be unavailable; the game still works for this session. */
  }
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

  const oldPlayX = layout.playX;
  const oldPlayW = layout.playW;
  const oldHeight = layout.height;

  const fieldTop = Math.max(20, Math.min(64, height * 0.055));

  // The current bubble sits right at the bottom of the screen. Size the hexes
  // from both axes so the play field still fits the minimum number of rows
  // between the ceiling and the danger line.
  const maxCellByWidth = Math.min(width, MAX_PLAY_WIDTH) / COLUMNS;
  const maxCellByHeight =
    (2 * (height - fieldTop - BOTTOM_PAD)) /
    (MIN_VISIBLE_ROWS * Math.sqrt(3) + 1 + DANGER_GAP + SHOOTER_LIFT + 2 / Math.sqrt(3));
  const cellW = Math.max(22, Math.min(maxCellByWidth, maxCellByHeight));

  const playW = Math.min(width, cellW * COLUMNS);
  const playX = (width - playW) / 2;
  const radius = cellW / 2;
  const hexRadius = cellW / Math.sqrt(3);
  const rowH = (cellW * Math.sqrt(3)) / 2;

  layout.width = width;
  layout.height = height;
  layout.dpr = dpr;
  layout.playX = playX;
  layout.playW = playW;
  layout.cellW = cellW;
  layout.radius = radius;
  layout.hexRadius = hexRadius;
  layout.rowH = rowH;
  layout.fieldTop = fieldTop;
  layout.topCenter = fieldTop + hexRadius;
  layout.shooterX = playX + playW / 2;
  layout.muzzleY = height - BOTTOM_PAD - radius * (1 + SHOOTER_LIFT);
  layout.dangerY = layout.muzzleY - radius * DANGER_GAP;
  layout.speed = clamp(playW * 1.9, 760, 1250);

  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#1b1140');
  bg.addColorStop(0.48, '#0d1131');
  bg.addColorStop(1, '#070a1a');
  layout.bgGradient = bg;

  const field = ctx.createLinearGradient(0, fieldTop - 10, 0, height);
  field.addColorStop(0, 'rgba(216, 198, 255, 0.055)');
  field.addColorStop(0.68, 'rgba(180, 160, 255, 0.022)');
  field.addColorStop(1, 'rgba(120, 210, 255, 0.008)');
  layout.fieldGradient = field;

  const glowTop = ctx.createRadialGradient(
    width / 2,
    height * 0.12,
    0,
    width / 2,
    height * 0.12,
    Math.max(width, height) * 0.58
  );
  glowTop.addColorStop(0, 'rgba(118, 78, 230, 0.2)');
  glowTop.addColorStop(1, 'rgba(118, 78, 230, 0)');
  layout.glowTop = glowTop;

  const glowBottom = ctx.createRadialGradient(
    width / 2,
    height * 0.95,
    0,
    width / 2,
    height * 0.95,
    Math.max(width, height) * 0.42
  );
  glowBottom.addColorStop(0, 'rgba(255, 95, 143, 0.09)');
  glowBottom.addColorStop(1, 'rgba(255, 95, 143, 0)');
  layout.glowBottom = glowBottom;

  if (projectile && oldPlayW > 0 && oldHeight > 0) {
    const relativeX = (projectile.x - oldPlayX) / oldPlayW;
    const relativeY = projectile.y / oldHeight;
    projectile.x = playX + clamp(relativeX, 0, 1) * playW;
    projectile.y = clamp(relativeY, 0.05, 1) * height;
    projectile.r = radius * 0.92;
  }

  aimDirty = true;
  buildBubbleSprites();
}

/* ------------------------------------------------------------
   Bubble sprites
   ------------------------------------------------------------ */

function buildBubbleSprites() {
  const dpr = layout.dpr;
  const s = layout.hexRadius;
  const pad = Math.max(7, s * 0.62);
  const size = Math.ceil(s * 2 + pad * 2);

  bubbleSprites = COLORS.map((color, index) => {
    const sprite = document.createElement('canvas');
    sprite.width = Math.ceil(size * dpr);
    sprite.height = Math.ceil(size * dpr);

    const g = sprite.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;

    g.save();
    g.shadowColor = color.glow;
    g.shadowBlur = s * 0.62;
    roundedHexPath(g, cx, cy, s);
    const gradient = g.createRadialGradient(
      cx - s * 0.3,
      cy - s * 0.36,
      s * 0.12,
      cx,
      cy,
      s
    );
    gradient.addColorStop(0, color.light);
    gradient.addColorStop(0.46, color.base);
    gradient.addColorStop(1, color.dark);
    g.fillStyle = gradient;
    g.fill();
    g.restore();

    roundedHexPath(g, cx, cy, s);
    g.lineWidth = Math.max(1, s * 0.085);
    g.strokeStyle = 'rgba(255, 255, 255, 0.36)';
    g.stroke();

    g.save();
    g.beginPath();
    g.ellipse(
      cx - s * 0.2,
      cy - s * 0.38,
      s * 0.3,
      s * 0.13,
      -0.5,
      0,
      Math.PI * 2
    );
    g.fillStyle = 'rgba(255, 255, 255, 0.62)';
    g.fill();
    g.restore();

    g.beginPath();
    g.ellipse(cx + s * 0.18, cy + s * 0.34, s * 0.16, s * 0.075, -0.45, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255, 255, 255, 0.16)';
    g.fill();

    const tilt = [-0.055, 0.05, -0.04, 0.055, -0.05, 0.04][index] || 0;
    const labelSize = Math.max(11, Math.round(s * 0.92));

    g.save();
    g.translate(cx, cy + s * 0.02);
    g.rotate(tilt);
    g.font = `700 ${labelSize}px Fredoka, ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.lineWidth = Math.max(2, s * 0.18);
    g.strokeStyle = 'rgba(26, 12, 52, 0.55)';
    g.strokeText(color.label, 0, 0);
    g.fillStyle = '#ffffff';
    g.fillText(color.label, 0, 0);
    g.restore();

    return { canvas: sprite, size };
  });
}

function refreshLabelFont() {
  if (!document.fonts || typeof document.fonts.load !== 'function') return;

  document.fonts
    .load('700 24px Fredoka')
    .then(() => {
      buildBubbleSprites();
      aimDirty = true;
    })
    .catch(() => {
      /* Keep the fallback font if the label font cannot load. */
    });
}

function drawBubbleSprite(x, y, colorIndex, scale = 1, alpha = 1) {
  const sprite = bubbleSprites[colorIndex];
  if (!sprite) return;

  const size = sprite.size * scale;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(sprite.canvas, x - size / 2, y - size / 2, size, size);
  ctx.restore();
}

/* ------------------------------------------------------------
   Board helpers
   ------------------------------------------------------------ */

function colsForOffset(offset) {
  return offset === 0 ? COLUMNS : COLUMNS - 1;
}

function rowOffsetAt(index) {
  if (index < 0) return 0;
  if (index < rows.length) return rows[index].offset;
  if (!rows.length) return index % 2;
  const lastIndex = rows.length - 1;
  const last = rows[lastIndex].offset;
  return (index - lastIndex) % 2 === 0 ? last : 1 - last;
}

function ensureRow(index) {
  while (rows.length <= index) {
    const offset = rows.length ? 1 - rows[rows.length - 1].offset : 0;
    rows.push({ offset, cells: new Array(colsForOffset(offset)).fill(null) });
  }
}

function cellX(rowIndex, col) {
  const offset = rowOffsetAt(rowIndex);
  return layout.playX + layout.radius + (offset ? layout.cellW / 2 : 0) + col * layout.cellW;
}

function cellY(rowIndex, includeDrop = true) {
  return layout.topCenter + rowIndex * layout.rowH + (includeDrop ? rowDrop : 0);
}

function cellColor(rowIndex, col) {
  if (rowIndex < 0 || rowIndex >= rows.length) return null;
  const row = rows[rowIndex];
  if (col < 0 || col >= row.cells.length) return null;
  return row.cells[col];
}

function inGrid(rowIndex, col) {
  return cellColor(rowIndex, col) !== null;
}

function neighborCoords(rowIndex, col) {
  const offset = rowOffsetAt(rowIndex);
  const count = colsForOffset(offset);
  const out = [];

  if (col > 0) out.push([rowIndex, col - 1]);
  if (col + 1 < count) out.push([rowIndex, col + 1]);

  const diagonalCols = offset === 0 ? [col - 1, col] : [col, col + 1];
  for (const nr of [rowIndex - 1, rowIndex + 1]) {
    const neighborCount = colsForOffset(rowOffsetAt(nr));
    for (const nc of diagonalCols) {
      if (nc >= 0 && nc < neighborCount) out.push([nr, nc]);
    }
  }

  return out;
}

function isSupported(rowIndex, col) {
  if (rowIndex === 0) return true;
  return neighborCoords(rowIndex, col).some(([nr, nc]) => inGrid(nr, nc));
}

function upperNeighborCols(offset, col) {
  return offset === 0 ? [col - 1, col] : [col, col + 1];
}

function randomSubset(items, amount) {
  const pool = items.slice();
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [pool[index], pool[swap]] = [pool[swap], pool[index]];
  }
  return new Set(pool.slice(0, Math.max(0, amount)));
}

function fillRowColors(offset, selected) {
  const count = colsForOffset(offset);
  const cells = new Array(count).fill(null);

  for (let col = 0; col < count; col += 1) {
    if (!selected.has(col)) continue;
    const left = cells[col - 1];
    cells[col] =
      left !== null && left !== undefined && Math.random() < 0.36
        ? left
        : randomColorIndex();
  }

  return { offset, cells };
}

function makeRow(offset, rowAbove) {
  const count = colsForOffset(offset);
  const target = Math.ceil(count / 2);
  let selected;

  if (rowAbove) {
    const supported = [];
    for (let col = 0; col < count; col += 1) {
      const parents = upperNeighborCols(offset, col);
      const hasParent = parents.some(
        (parentCol) =>
          parentCol >= 0 &&
          parentCol < rowAbove.cells.length &&
          rowAbove.cells[parentCol] !== null
      );
      if (hasParent) supported.push(col);
    }
    selected = randomSubset(supported, target);
  } else {
    selected = randomSubset(
      Array.from({ length: count }, (_, index) => index),
      target
    );
  }

  // Safety net for unusual boards: still fill exactly half the row.
  if (selected.size < target) {
    const remaining = [];
    for (let col = 0; col < count; col += 1) {
      if (!selected.has(col)) remaining.push(col);
    }
    for (const col of randomSubset(remaining, target - selected.size)) {
      selected.add(col);
    }
  }

  return fillRowColors(offset, selected);
}

function makeTopRow(offset, rowBelow) {
  const count = colsForOffset(offset);
  const target = Math.ceil(count / 2);
  const selected = new Set();

  if (rowBelow) {
    const belowCols = [];
    for (let col = 0; col < rowBelow.cells.length; col += 1) {
      if (rowBelow.cells[col] !== null) belowCols.push(col);
    }

    for (const belowCol of randomSubset(belowCols, belowCols.length)) {
      const parents = upperNeighborCols(rowBelow.offset, belowCol)
        .filter((parentCol) => parentCol >= 0 && parentCol < count);

      if (parents.length === 0) continue;
      if (parents.some((parentCol) => selected.has(parentCol))) continue;

      const parent = parents[Math.floor(Math.random() * parents.length)];
      selected.add(parent);
    }
  }

  if (selected.size < target) {
    const remaining = [];
    for (let col = 0; col < count; col += 1) {
      if (!selected.has(col)) remaining.push(col);
    }
    for (const col of randomSubset(remaining, target - selected.size)) {
      selected.add(col);
    }
  }

  return fillRowColors(offset, selected);
}

function buildBoard() {
  rows = [];
  for (let row = 0; row < START_ROWS; row += 1) {
    const offset = row % 2;
    const rowAbove = rows[rows.length - 1] || null;
    rows.push(makeRow(offset, rowAbove));
  }
}

function addNewRow() {
  const offset = rows.length ? 1 - rows[0].offset : 0;
  const rowBelow = rows.length ? rows[0] : null;
  rows.unshift(makeTopRow(offset, rowBelow));

  rowDrop = -layout.rowH;
  dropTimer = ROW_DROP_TIME;
  aimDirty = true;
  gameState = STATE.DROPPING;

  if (checkGameOver()) return;
}

function findColorGroup(startRow, startCol) {
  const target = cellColor(startRow, startCol);
  if (target === null) return [];

  const stack = [[startRow, startCol]];
  const seen = new Set([`${startRow},${startCol}`]);
  const group = [];

  while (stack.length) {
    const [row, col] = stack.pop();
    group.push([row, col]);

    for (const [nr, nc] of neighborCoords(row, col)) {
      const key = `${nr},${nc}`;
      if (seen.has(key)) continue;
      if (cellColor(nr, nc) !== target) continue;
      seen.add(key);
      stack.push([nr, nc]);
    }
  }

  return group;
}

function findFloatingBubbles() {
  if (!rows.length) return [];

  const anchored = new Set();
  const stack = [];

  for (let col = 0; col < rows[0].cells.length; col += 1) {
    if (rows[0].cells[col] !== null) {
      const key = `0,${col}`;
      anchored.add(key);
      stack.push([0, col]);
    }
  }

  while (stack.length) {
    const [row, col] = stack.pop();
    for (const [nr, nc] of neighborCoords(row, col)) {
      const key = `${nr},${nc}`;
      if (anchored.has(key)) continue;
      if (cellColor(nr, nc) === null) continue;
      anchored.add(key);
      stack.push([nr, nc]);
    }
  }

  const floating = [];
  for (let row = 0; row < rows.length; row += 1) {
    for (let col = 0; col < rows[row].cells.length; col += 1) {
      if (rows[row].cells[col] === null) continue;
      if (!anchored.has(`${row},${col}`)) floating.push([row, col]);
    }
  }

  return floating;
}

function snapshotCell(row, col) {
  return {
    x: cellX(row, col),
    y: cellY(row, false),
    color: cellColor(row, col)
  };
}

function removeCells(group) {
  const snapshots = [];
  for (const [row, col] of group) {
    if (cellColor(row, col) === null) continue;
    snapshots.push(snapshotCell(row, col));
    rows[row].cells[col] = null;
  }
  return snapshots;
}

function findDropCell(px, py) {
  const approxRow = Math.max(
    0,
    Math.round((py - layout.topCenter) / layout.rowH)
  );

  let closest = null;
  const minRow = Math.max(0, approxRow - 3);
  const maxRow = Math.min(rows.length + 2, approxRow + 3);

  for (let row = minRow; row <= maxRow; row += 1) {
    const count = colsForOffset(rowOffsetAt(row));
    for (let col = 0; col < count; col += 1) {
      if (inGrid(row, col)) continue;
      if (!isSupported(row, col)) continue;
      const x = cellX(row, col);
      const y = cellY(row, false);
      const distance = (x - px) ** 2 + (y - py) ** 2;
      if (!closest || distance < closest.distance) {
        closest = { row, col, distance };
      }
    }
  }

  // Extremely rare safety net: search a little further before giving up.
  if (!closest) {
    for (let row = 0; row <= rows.length + 3; row += 1) {
      const count = colsForOffset(rowOffsetAt(row));
      for (let col = 0; col < count; col += 1) {
        if (inGrid(row, col)) continue;
        if (!isSupported(row, col)) continue;
        const x = cellX(row, col);
        const y = cellY(row, false);
        const distance = (x - px) ** 2 + (y - py) ** 2;
        if (!closest || distance < closest.distance) {
          closest = { row, col, distance };
        }
      }
    }
  }

  if (!closest) {
    // Last resort: put it in the nearest empty cell of the top row.
    let topCol = 0;
    let topDistance = Infinity;
    const count = colsForOffset(rowOffsetAt(0));
    for (let col = 0; col < count; col += 1) {
      if (inGrid(0, col)) continue;
      const distance = (cellX(0, col) - px) ** 2;
      if (distance < topDistance) {
        topDistance = distance;
        topCol = col;
      }
    }
    return { row: 0, col: topCol };
  }

  return closest;
}

/* ------------------------------------------------------------
   Shooting
   ------------------------------------------------------------ */

function setAimAngle(angle) {
  let next = angle;

  if (next > -MIN_AIM) {
    next = next <= Math.PI / 2 ? -MIN_AIM : -Math.PI + MIN_AIM;
  } else if (next < -Math.PI + MIN_AIM) {
    next = -Math.PI + MIN_AIM;
  }

  if (next !== aimAngle) {
    aimAngle = next;
    aimDirty = true;
  }
}

function updateAimFromPointer(event) {
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * (layout.width / Math.max(1, rect.width));
  const y = (event.clientY - rect.top) * (layout.height / Math.max(1, rect.height));

  const dx = x - layout.shooterX;
  const dy = y - layout.muzzleY;
  if (dx === 0 && dy === 0) return;

  setAimAngle(Math.atan2(dy, dx));
}

function collectBubbleContacts(x, y) {
  const hitDistance = layout.radius * BUBBLE_HIT_FACTOR;
  const hitDistance2 = hitDistance * hitDistance;
  const contacts = [];

  for (let row = 0; row < rows.length; row += 1) {
    const centerY = cellY(row, false);
    if (Math.abs(centerY - y) > layout.rowH + layout.hexRadius) continue;

    const currentRow = rows[row];
    for (let col = 0; col < currentRow.cells.length; col += 1) {
      if (currentRow.cells[col] === null) continue;
      const dx = x - cellX(row, col);
      const dy = y - centerY;
      if (dx * dx + dy * dy <= hitDistance2) {
        contacts.push({ x: cellX(row, col), y: centerY });
      }
    }
  }

  return contacts;
}

// A bubble only stops the shot when the trajectory actually runs through it.
// Bubbles that are merely grazed at the side let the shot continue straight,
// which also lets it slide between two bubbles flanking a narrow alley.
function projectileHitsBubble(x, y, dx, dy) {
  const contacts = collectBubbleContacts(x, y);
  if (!contacts.length) return false;

  const speed = Math.hypot(dx, dy);
  if (speed <= 0) return true;

  const ux = dx / speed;
  const uy = dy / speed;
  const minLateral = layout.radius * GLANCING_CLEARANCE;

  for (const contact of contacts) {
    const lateral = ux * (contact.y - y) - uy * (contact.x - x);
    if (Math.abs(lateral) < minLateral) return true;
  }

  return false;
}

function fire() {
  if (gameState !== STATE.AIMING || projectile) return;

  const color = currentColor;
  score += 1;
  shotsSinceRow += 1;
  updateHud(true);

  projectile = {
    x: layout.shooterX,
    y: layout.muzzleY,
    dx: Math.cos(aimAngle),
    dy: Math.sin(aimAngle),
    color,
    r: layout.radius * 0.92,
    trail: []
  };

  currentColor = nextColor;
  nextColor = randomColorIndex();

  gameState = STATE.SHOOTING;
  aimDirty = true;

  spawnSparks(layout.shooterX, layout.muzzleY, COLORS[color].light, 5, 50);
  announce(`Shot ${score}. Score ${score}.`);
}

function updateProjectile(dt) {
  const shot = projectile;
  if (!shot) return;

  let remaining = layout.speed * dt;
  const maxStep = Math.max(2.5, layout.radius * 0.32);
  const left = layout.playX + shot.r;
  const right = layout.playX + layout.playW - shot.r;

  while (remaining > 0.0001 && projectile === shot) {
    const step = Math.min(remaining, maxStep);
    remaining -= step;

    shot.x += shot.dx * step;
    shot.y += shot.dy * step;

    if (shot.x < left) {
      shot.x = left;
      shot.dx = Math.abs(shot.dx);
    } else if (shot.x > right) {
      shot.x = right;
      shot.dx = -Math.abs(shot.dx);
    }

    if (shot.y <= layout.topCenter) {
      shot.y = layout.topCenter;
      attachProjectile();
      return;
    }

    if (projectileHitsBubble(shot.x, shot.y, shot.dx, shot.dy)) {
      attachProjectile();
      return;
    }
  }

  shot.trail.push({ x: shot.x, y: shot.y });
  if (shot.trail.length > 9) shot.trail.shift();
}

function attachProjectile() {
  const shot = projectile;
  if (!shot) return;

  projectile = null;
  const cell = findDropCell(shot.x, shot.y);
  ensureRow(cell.row);
  rows[cell.row].cells[cell.col] = shot.color;

  aimDirty = true;
  gameState = STATE.RESOLVING;
  resolveTimer = RESOLVE_DELAY;

  spawnSparks(shot.x, shot.y, COLORS[shot.color].light, 6, 90);

  const group = findColorGroup(cell.row, cell.col);

  if (group.length >= 3) {
    const popped = removeCells(group);
    popBubbles(popped);

    const floating = removeCells(findFloatingBubbles());
    dropBubbles(floating);

    const total = popped.length + floating.length;
    addShockwave(
      cellX(cell.row, cell.col),
      cellY(cell.row, false),
      COLORS[shot.color].light,
      layout.radius * 2.4
    );

    announce(`Popped ${total} bubble${total === 1 ? '' : 's'}.`);
  }

  if (!checkGameOver() && shotsSinceRow >= SHOTS_PER_ROW && reachesDanger(1)) {
    shotsSinceRow = 0;
    aimDirty = true;
    addNewRow();
  }
}

/* ------------------------------------------------------------
   Aim preview
   ------------------------------------------------------------ */

function computeAimPath() {
  const points = [{ x: layout.shooterX, y: layout.muzzleY }];
  let x = layout.shooterX;
  let y = layout.muzzleY;
  let dx = Math.cos(aimAngle);
  let dy = Math.sin(aimAngle);

  const left = layout.playX + layout.radius;
  const right = layout.playX + layout.playW - layout.radius;
  const step = Math.max(4, layout.radius * 0.28);
  let bounces = 0;

  for (let index = 0; index < 900; index += 1) {
    x += dx * step;
    y += dy * step;

    if (x <= left) {
      x = left;
      dx = Math.abs(dx);
      bounces += 1;
      points.push({ x, y });
      if (bounces > 7) break;
    } else if (x >= right) {
      x = right;
      dx = -Math.abs(dx);
      bounces += 1;
      points.push({ x, y });
      if (bounces > 7) break;
    }

    if (y <= layout.topCenter) {
      points.push({ x, y });
      break;
    }

    if (projectileHitsBubble(x, y, dx, dy)) {
      points.push({ x, y });
      break;
    }

    if (index === 899) points.push({ x, y });
  }

  return points;
}

function getAimPath() {
  if (aimDirty || !aimPath) {
    aimPath = computeAimPath();
    aimDirty = false;
  }
  return aimPath;
}

/* ------------------------------------------------------------
   Effects
   ------------------------------------------------------------ */

function spawnSparks(x, y, color, count, speed) {
  const amount = prefersReducedMotion() ? Math.min(2, count) : count;

  for (let index = 0; index < amount; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const force = speed * (0.35 + Math.random() * 0.85);
    const life = 0.35 + Math.random() * 0.3;
    sparks.push({
      x,
      y,
      vx: Math.cos(angle) * force,
      vy: Math.sin(angle) * force,
      life,
      maxLife: life,
      size: Math.max(1.5, layout.radius * (0.09 + Math.random() * 0.12)),
      color
    });
  }
}

function addShockwave(x, y, color, radius) {
  if (prefersReducedMotion()) return;
  shocks.push({
    x,
    y,
    color,
    radius,
    age: 0,
    duration: 0.42
  });
}

function popBubbles(bubbles) {
  for (const bubble of bubbles) {
    poppedBubbles.push({
      ...bubble,
      age: -Math.random() * 0.06,
      duration: 0.38
    });
    spawnSparks(bubble.x, bubble.y, COLORS[bubble.color].light, 4, 100);
  }
}

function dropBubbles(bubbles) {
  for (const bubble of bubbles) {
    fallingBubbles.push({
      ...bubble,
      vx: (Math.random() * 2 - 1) * 55,
      vy: -30 - Math.random() * 55,
      rotation: 0,
      spin: (Math.random() * 2 - 1) * 2.8,
      age: 0,
      duration: 1.35
    });
  }
}

function updateEffects(dt) {
  for (const bubble of poppedBubbles) bubble.age += dt;
  poppedBubbles = poppedBubbles.filter(
    (bubble) => bubble.age < bubble.duration
  );

  for (const bubble of fallingBubbles) {
    bubble.age += dt;
    bubble.vy += 980 * dt;
    bubble.x += bubble.vx * dt;
    bubble.y += bubble.vy * dt;
    bubble.rotation += bubble.spin * dt;
  }
  fallingBubbles = fallingBubbles.filter(
    (bubble) => bubble.age < bubble.duration && bubble.y < layout.height + 80
  );

  for (const spark of sparks) {
    spark.life -= dt;
    spark.vy += 200 * dt;
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
  }
  sparks = sparks.filter((spark) => spark.life > 0);

  for (const shock of shocks) shock.age += dt;
  shocks = shocks.filter((shock) => shock.age < shock.duration);
}

function updateAmbient(dt) {
  if (prefersReducedMotion()) return;

  for (const bubble of ambientBubbles) {
    bubble.ny -= bubble.speed * dt;
    bubble.spin += bubble.spinSpeed * dt;
    if (bubble.ny < -0.12) {
      bubble.ny = 1.12;
      bubble.nx = Math.random();
      bubble.size = 0.012 + Math.random() * 0.03;
      bubble.alpha = 0.035 + Math.random() * 0.07;
      bubble.color = randomColorIndex();
    }
  }
}

function buildAmbientBubbles() {
  ambientBubbles = [];
  for (let index = 0; index < 18; index += 1) {
    ambientBubbles.push({
      nx: Math.random(),
      ny: Math.random(),
      size: 0.012 + Math.random() * 0.03,
      alpha: 0.035 + Math.random() * 0.07,
      speed: 0.008 + Math.random() * 0.018,
      color: randomColorIndex(),
      spin: Math.random() * Math.PI,
      spinSpeed: (Math.random() * 2 - 1) * 0.3
    });
  }
}

/* ------------------------------------------------------------
   Game over / lifecycle
   ------------------------------------------------------------ */

function reachesDanger(rowShift = 0) {
  for (let row = 0; row < rows.length; row += 1) {
    for (let col = 0; col < rows[row].cells.length; col += 1) {
      if (rows[row].cells[col] === null) continue;
      if (cellY(row + rowShift, false) + layout.hexRadius >= layout.dangerY) {
        return true;
      }
    }
  }
  return false;
}

function checkGameOver() {
  if (gameState === STATE.OVER || gameState === STATE.READY || gameState === STATE.CASCADE) return false;

  if (reachesDanger()) {
    startCascade();
    return true;
  }

  return false;
}

function startCascade() {
  gameState = STATE.CASCADE;
  cascadeRow = rows.length - 1;
  cascadeTimer = 0;
  rowDrop = 0;
  dropTimer = 0;
  pointerId = null;
  keys.left = false;
  keys.right = false;
  projectile = null;
}

function updateCascade(dt) {
  cascadeTimer -= dt;

  if (cascadeTimer <= 0) {
    // Drop all bubbles in the current row
    const row = rows[cascadeRow];
    if (row) {
      const bubbles = [];
      for (let col = 0; col < row.cells.length; col += 1) {
        if (row.cells[col] !== null) {
          bubbles.push({
            x: cellX(cascadeRow, col),
            y: cellY(cascadeRow, false),
            color: row.cells[col]
          });
          row.cells[col] = null;
        }
      }
      if (bubbles.length > 0) {
        dropBubbles(bubbles);
      }
    }

    // Move to the next row up
    cascadeRow -= 1;
    cascadeTimer = 0.03; // Time between each row dropping

    // If we've processed all rows, end the game
    if (cascadeRow < 0) {
      // Wait a moment for the last bubbles to fall, then show game over
      if (fallingBubbles.length === 0) {
        endGame();
      }
    }
  }
}

function updateHud(animate) {
  const scoreText = String(score);
  if (scoreEl.textContent !== scoreText) {
    scoreEl.textContent = scoreText;
    if (animate) {
      scoreEl.classList.remove('bump');
      void scoreEl.offsetWidth;
      scoreEl.classList.add('bump');
      scorePulse = 1;
    }
  }
}

function startRun() {
  clearConfetti();

  startOverlay.classList.add('hidden');
  gameoverOverlay.classList.add('hidden');

  score = 0;
  projectile = null;
  poppedBubbles = [];
  fallingBubbles = [];
  sparks = [];
  shocks = [];
  rowDrop = 0;
  dropTimer = 0;
  resolveTimer = 0;
  shotsSinceRow = 0;
  scorePulse = 0;
  pointerId = null;
  cascadeRow = 0;
  cascadeTimer = 0;
  keys.left = false;
  keys.right = false;
  aimAngle = -Math.PI / 2;
  aimDirty = true;

  buildBoard();

  currentColor = randomColorIndex();
  nextColor = randomColorIndex();

  gameState = STATE.AIMING;
  accumulator = 0;
  lastTime = performance.now();

  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }

  updateHud(false);
  announce('New game. Drag to aim, release to fire. Match three or more bubbles.');
}

function endGame() {
  if (gameState === STATE.OVER) return;

  gameState = STATE.OVER;
  pointerId = null;
  keys.left = false;
  keys.right = false;
  projectile = null;

  scoreHistory.push(score);
  if (scoreHistory.length > HISTORY_LIMIT) {
    scoreHistory = scoreHistory.slice(-HISTORY_LIMIT);
  }
  saveStoredScores(scoreHistory);

  const beatBest = score > best;
  if (beatBest) {
    best = score;
    saveStoredInt(BEST_KEY, best);
  }

  updateHud(false);
  overScoreEl.textContent = String(score);
  overBestEl.textContent = String(best);

  if (beatBest) {
    overEyebrowEl.textContent = 'New best score';
    launchConfetti();
  } else {
    overEyebrowEl.textContent = 'The bubbles broke through';
  }

  gameoverOverlay.classList.remove('hidden');
  renderScoreDistribution(score);
  playAgainBtn.focus({ preventScroll: true });
  announce(`Game over. Final score ${score}. Best score ${best}.`);
}

/* ------------------------------------------------------------
   Score distribution chart
   ------------------------------------------------------------ */

function bucketCountFor(min, max, step) {
  return Math.floor(max / step) - Math.floor(min / step) + 1;
}

function maxScoreChartBuckets() {
  const plotWidth = scoreChartPlotEl.clientWidth;
  if (!plotWidth) return CHART_MAX_BUCKETS;

  const availableWidth = Math.max(0, plotWidth - 12);
  const fit = Math.floor(
    (availableWidth + CHART_BAR_GAP) / (CHART_MIN_BAR_WIDTH + CHART_BAR_GAP)
  );
  return Math.max(2, Math.min(CHART_MAX_BUCKETS, fit));
}

function chooseScoreBucketSize(min, max, maxBuckets = CHART_MAX_BUCKETS) {
  const span = Math.max(1, max - min);
  const target = span / Math.max(1, maxBuckets - 1);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const candidates = [1, 2, 3, 4, 5, 6, 8, 10]
    .map((multiple) => Math.max(1, Math.round(multiple * magnitude)))
    .filter((step, index, list) => list.indexOf(step) === index)
    .sort((a, b) => a - b);

  for (const step of candidates) {
    if (bucketCountFor(min, max, step) <= maxBuckets) return step;
  }

  let step = candidates[candidates.length - 1];
  while (bucketCountFor(min, max, step) > maxBuckets) step *= 2;
  return step;
}

function renderScoreDistribution(currentScore) {
  const scores = scoreHistory;
  const lowest = Math.min(currentScore, ...scores);
  const highest = Math.max(currentScore, ...scores);
  const bucketSize = chooseScoreBucketSize(lowest, highest, maxScoreChartBuckets());
  const counts = new Map();

  for (const value of scores) {
    const bucket = Math.floor(value / bucketSize) * bucketSize;
    counts.set(bucket, (counts.get(bucket) || 0) + 1);
  }

  const currentBucket = Math.floor(currentScore / bucketSize) * bucketSize;
  const first = Math.max(0, Math.floor(lowest / bucketSize) * bucketSize);
  const last = Math.floor(highest / bucketSize) * bucketSize;
  const peak = Math.max(1, ...counts.values());
  const total = Math.max(1, scores.length);

  scoreChartGamesEl.textContent = `${scores.length} game${scores.length === 1 ? '' : 's'}`;
  scoreChartPlotEl.innerHTML = '';

  const summary = [];

  for (let bucket = first; bucket <= last; bucket += bucketSize) {
    const count = counts.get(bucket) || 0;
    const isCurrent = bucket === currentBucket;
    const rangeEnd = bucket + bucketSize - 1;
    const percent = Math.round((count / total) * 100);

    const column = document.createElement('div');
    column.className = 'chart-col';
    if (isCurrent) column.classList.add('current');

    const barArea = document.createElement('div');
    barArea.className = 'chart-bar-area';
    barArea.title = `${bucket}–${rangeEnd}: ${count} game${count === 1 ? '' : 's'} (${percent}%)`;

    if (count > 0) {
      const bar = document.createElement('div');
      bar.className = 'chart-bar';
      bar.style.height = `${Math.max(4, (count / peak) * 100)}%`;

      const label = document.createElement('span');
      label.className = 'chart-bar-label';
      label.textContent = `${percent}%`;
      bar.appendChild(label);

      barArea.appendChild(bar);
      summary.push(`${bucket} to ${rangeEnd}: ${count} (${percent}%)`);
    }

    column.appendChild(barArea);

    const tick = document.createElement('span');
    tick.className = 'chart-tick';
    tick.textContent = String(bucket);
    column.appendChild(tick);

    scoreChartPlotEl.appendChild(column);
  }

  const currentLabel = `This game: ${currentBucket} to ${currentBucket + bucketSize - 1}.`;
  scoreChartPlotEl.setAttribute(
    'aria-label',
    summary.length
      ? `Score distribution across ${scores.length} game${scores.length === 1 ? '' : 's'}. ${summary.join('. ')}. ${currentLabel}`
      : `Score distribution. No games recorded yet. ${currentLabel}`
  );
}

/* ------------------------------------------------------------
   Confetti
   ------------------------------------------------------------ */

function clearConfetti() {
  document.querySelectorAll('.confetti').forEach((piece) => piece.remove());
}

function launchConfetti() {
  if (prefersReducedMotion()) return;

  clearConfetti();

  for (let index = 0; index < 48; index += 1) {
    const piece = document.createElement('div');
    piece.className = 'confetti';
    piece.style.left = `${Math.random() * 100}vw`;
    piece.style.backgroundColor =
      CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
    piece.style.transform = `rotate(${Math.random() * 360}deg)`;
    piece.style.animationDelay = `${Math.random() * 0.55}s`;
    piece.style.animationDuration = `${2.2 + Math.random() * 2.2}s`;

    const width = 6 + Math.random() * 8;
    const height =
      Math.random() > 0.5 ? width : width * (0.45 + Math.random() * 0.5);
    piece.style.width = `${width}px`;
    piece.style.height = `${height}px`;
    piece.style.borderRadius = Math.random() > 0.6 ? '50%' : '1px';

    document.body.appendChild(piece);
    window.setTimeout(() => piece.remove(), 5400);
  }
}

/* ------------------------------------------------------------
   Update
   ------------------------------------------------------------ */

function update(dt) {
  updateAmbient(dt);
  updateEffects(dt);

  if (scorePulse > 0) {
    scorePulse = Math.max(0, scorePulse - dt * 3.4);
  }

  if (gameState === STATE.AIMING) {
    const direction = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (direction !== 0) {
      setAimAngle(aimAngle + direction * 1.75 * dt);
    }
    return;
  }

  if (gameState === STATE.SHOOTING) {
    updateProjectile(dt);
    return;
  }

  if (gameState === STATE.RESOLVING) {
    resolveTimer -= dt;

    if (resolveTimer <= 0) {
      if (shotsSinceRow >= SHOTS_PER_ROW) {
        shotsSinceRow = 0;
        aimDirty = true;
        addNewRow();
      } else {
        aimDirty = true;
        gameState = STATE.AIMING;
      }
    }

    return;
  }

  if (gameState === STATE.DROPPING) {
    dropTimer -= dt;

    if (dropTimer <= 0) {
      dropTimer = 0;
      rowDrop = 0;
      aimDirty = true;

      if (!checkGameOver()) {
        gameState = STATE.AIMING;
      }
      return;
    }

    const progress = 1 - dropTimer / ROW_DROP_TIME;
    rowDrop = -layout.rowH * (1 - easeOutCubic(progress));
    return;
  }

  if (gameState === STATE.CASCADE) {
    updateCascade(dt);
    return;
  }
}

/* ------------------------------------------------------------
   Rendering
   ------------------------------------------------------------ */

function drawBackground() {
  if (layout.bgGradient) {
    ctx.fillStyle = layout.bgGradient;
  } else {
    ctx.fillStyle = '#080512';
  }
  ctx.fillRect(0, 0, layout.width, layout.height);

  if (layout.glowTop) {
    ctx.fillStyle = layout.glowTop;
    ctx.fillRect(0, 0, layout.width, layout.height);
  }
  if (layout.glowBottom) {
    ctx.fillStyle = layout.glowBottom;
    ctx.fillRect(0, 0, layout.width, layout.height);
  }
}

function drawAmbient() {
  const minSide = Math.min(layout.width, layout.height);

  for (const bubble of ambientBubbles) {
    const x = bubble.nx * layout.width;
    const y = bubble.ny * layout.height;
    const radius = bubble.size * minSide;

    ctx.save();
    ctx.globalAlpha = bubble.alpha;
    ctx.translate(x, y);
    ctx.rotate(bubble.spin);
    hexPath(ctx, 0, 0, radius);
    ctx.fillStyle = COLORS[bubble.color].base;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.stroke();
    ctx.restore();
  }
}

function drawField() {
  if (layout.fieldGradient) {
    ctx.fillStyle = layout.fieldGradient;
    ctx.fillRect(
      layout.playX - 12,
      layout.fieldTop - 12,
      layout.playW + 24,
      layout.height - layout.fieldTop + 12
    );
  }
}

function drawBottomZone() {
  const top = layout.dangerY;
  const height = layout.height - top;
  if (height <= 0) return;

  // A subtle dark band below the danger line (including the shooter,
  // NEXT bubble and score) marks the bottom of the board without a line.
  const gradient = ctx.createLinearGradient(0, top, 0, layout.height);
  gradient.addColorStop(0, 'rgba(2, 1, 8, 0.12)');
  gradient.addColorStop(0.22, 'rgba(2, 1, 8, 0.2)');
  gradient.addColorStop(1, 'rgba(2, 1, 8, 0.28)');

  ctx.save();
  ctx.fillStyle = gradient;
  ctx.fillRect(layout.playX, top, layout.playW, height);
  ctx.restore();
}

function drawDangerMarkers() {
  const y = layout.dangerY;
  const r = layout.radius;
  const lineColor = 'rgba(206, 193, 255, 0.25)';
  const lineWidth = Math.max(1.6, r * 0.1);

  // Two lines on either side that don't connect — a gap in the middle.
  const leftEnd = layout.playX + layout.playW * 0.27;
  const rightStart = layout.playX + layout.playW * 0.73;

  ctx.save();
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(206, 193, 255, 0.4)';
  ctx.shadowBlur = 6;

  ctx.beginPath();
  ctx.moveTo(layout.playX, y);
  ctx.lineTo(leftEnd, y);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(rightStart, y);
  ctx.lineTo(layout.playX + layout.playW, y);
  ctx.stroke();

  ctx.restore();
}

function drawGrid() {
  for (let row = 0; row < rows.length; row += 1) {
    const y = cellY(row);
    if (y < layout.fieldTop - layout.rowH || y > layout.height + layout.rowH) {
      continue;
    }

    for (let col = 0; col < rows[row].cells.length; col += 1) {
      const color = rows[row].cells[col];
      if (color === null) continue;
      drawBubbleSprite(cellX(row, col), y, color);
    }
  }
}

function drawAimPath() {
  if (gameState !== STATE.AIMING) return;

  const path = getAimPath();
  if (path.length < 2) return;

  const time = performance.now() / 1000;
  const radius = layout.radius;
  const dash = Math.max(4, radius * 0.36);
  const gap = Math.max(6, radius * 0.52);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([dash, gap]);
  ctx.lineDashOffset = -((time * 42) % (dash + gap));
  ctx.strokeStyle = 'rgba(223, 250, 255, 0.62)';
  ctx.lineWidth = Math.max(1.6, radius * 0.1);
  ctx.shadowColor = 'rgba(34, 211, 238, 0.7)';
  ctx.shadowBlur = 9;

  ctx.beginPath();
  ctx.moveTo(path[0].x, path[0].y);
  for (let index = 1; index < path.length; index += 1) {
    ctx.lineTo(path[index].x, path[index].y);
  }
  ctx.stroke();

  ctx.setLineDash([]);
  const end = path[path.length - 1];
  ctx.shadowBlur = 7;
  ctx.beginPath();
  ctx.arc(end.x, end.y, radius * 0.68, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.lineWidth = Math.max(1.2, radius * 0.07);
  ctx.stroke();

  ctx.restore();
}

function drawProjectile() {
  if (!projectile) return;

  const shot = projectile;
  for (let index = 0; index < shot.trail.length; index += 1) {
    const point = shot.trail[index];
    const progress = (index + 1) / (shot.trail.length + 1);
    drawBubbleSprite(
      point.x,
      point.y,
      shot.color,
      0.52 + progress * 0.24,
      progress * 0.22
    );
  }

  drawBubbleSprite(shot.x, shot.y, shot.color, 0.94);
}

function drawBlaster() {
  drawBubbleSprite(layout.shooterX, layout.muzzleY, currentColor, 1);
}

function drawHud() {
  const r = layout.radius;
  const bubbleScale = 0.72;
  const bubbleH = layout.hexRadius * 2 * bubbleScale;
  const bubbleW = layout.cellW * bubbleScale;
  const centerY = layout.muzzleY;
  const inset = Math.max(14, r * 0.7);
  const labelSize = Math.round(clamp(r * 0.62, 10, 18));
  const labelFont = `700 ${labelSize}px Fredoka, ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`;
  const valueFont = (size) =>
    `500 ${size}px Fredoka, ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`;
  const scoreX = layout.playX + inset;
  const nextX = layout.playX + layout.playW - inset - bubbleW / 2;
  const labelY = centerY - bubbleH / 2 - r * 0.58;
  const labelColor = 'rgba(206, 193, 255, 0.8)';

  drawBubbleSprite(nextX, centerY, nextColor, bubbleScale, 0.96);

  // Smaller, lighter score digits, still centered with the next bubble.
  const scoreText = String(score);
  const valueHeight = bubbleH * 0.68;
  const baseSize = Math.max(18, valueHeight * 1.8);
  ctx.save();
  ctx.font = valueFont(baseSize);
  const probe = ctx.measureText('0');
  const probeH = (probe.actualBoundingBoxAscent || baseSize * 0.72) +
    (probe.actualBoundingBoxDescent || 0);
  const valueSize = probeH > 0 ? (baseSize * valueHeight) / probeH : baseSize;
  ctx.font = valueFont(valueSize);
  const metrics = ctx.measureText(scoreText);
  const ascent = metrics.actualBoundingBoxAscent || valueSize * 0.72;
  const descent = metrics.actualBoundingBoxDescent || 0;
  const pulse = 1 + scorePulse * 0.16;

  ctx.translate(scoreX + metrics.width / 2, centerY);
  ctx.scale(pulse, pulse);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const baseline = (ascent - descent) / 2;
  ctx.fillStyle = 'rgba(10, 4, 26, 0.45)';
  ctx.fillText(scoreText, 0, baseline + valueSize * 0.045);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.shadowColor = 'rgba(167, 139, 250, 0.35)';
  ctx.shadowBlur = valueSize * 0.12;
  ctx.fillText(scoreText, 0, baseline);
  ctx.restore();

  ctx.save();
  ctx.font = labelFont;
  ctx.fillStyle = labelColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText('SCORE', scoreX, labelY);
  ctx.textAlign = 'center';
  ctx.fillText('NEXT', nextX, labelY);
  ctx.restore();
}

function drawEffects() {
  for (const bubble of poppedBubbles) {
    const progress = clamp(bubble.age / bubble.duration, 0, 1);
    const scale = 1 + Math.sin(progress * Math.PI) * 0.38;
    drawBubbleSprite(bubble.x, bubble.y, bubble.color, scale, 1 - progress);
  }

  for (const bubble of fallingBubbles) {
    const progress = clamp(bubble.age / bubble.duration, 0, 1);
    const sprite = bubbleSprites[bubble.color];
    if (!sprite) continue;

    const size = sprite.size;
    ctx.save();
    ctx.globalAlpha = 1 - progress * progress;
    ctx.translate(bubble.x, bubble.y);
    ctx.rotate(bubble.rotation);
    ctx.drawImage(sprite.canvas, -size / 2, -size / 2, size, size);
    ctx.restore();
  }

  for (const shock of shocks) {
    const progress = clamp(shock.age / shock.duration, 0, 1);
    ctx.save();
    ctx.globalAlpha = (1 - progress) * 0.7;
    ctx.beginPath();
    ctx.arc(shock.x, shock.y, shock.radius * (0.4 + progress), 0, Math.PI * 2);
    ctx.strokeStyle = shock.color;
    ctx.lineWidth = Math.max(1.5, layout.radius * 0.12 * (1 - progress));
    ctx.stroke();
    ctx.restore();
  }

  for (const spark of sparks) {
    const alpha = clamp(spark.life / spark.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = spark.color;
    ctx.beginPath();
    ctx.arc(spark.x, spark.y, spark.size * (0.5 + alpha * 0.7), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function render() {
  if (!layout.width || !layout.height) return;

  ctx.clearRect(0, 0, layout.width, layout.height);
  drawBackground();
  drawAmbient();
  drawField();
  drawBottomZone();
  drawDangerMarkers();
  drawAimPath();
  drawEffects();
  drawProjectile();
  drawGrid();
  drawBlaster();
  drawHud();
}

/* ------------------------------------------------------------
   Main loop
   ------------------------------------------------------------ */

function frame(now) {
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Math.min(Math.max(rawDt, 0), MAX_FRAME_DT);

  accumulator += dt;
  let steps = 0;
  while (accumulator >= FIXED_DT && steps < 6) {
    update(FIXED_DT);
    accumulator -= FIXED_DT;
    steps += 1;
  }
  if (steps >= 6) accumulator = 0;

  render();
  window.requestAnimationFrame(frame);
}

/* ------------------------------------------------------------
   Input
   ------------------------------------------------------------ */

function onPointerDown(event) {
  if (gameState !== STATE.AIMING) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;

  pointerId = event.pointerId;
  updateAimFromPointer(event);

  if (canvas.setPointerCapture) {
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (error) {
      /* Pointer capture is best-effort. */
    }
  }

  event.preventDefault();
}

function onPointerMove(event) {
  if (gameState !== STATE.AIMING) return;
  if (event.pointerType === 'mouse' || event.pointerId === pointerId) {
    updateAimFromPointer(event);
    event.preventDefault();
  }
}

function onPointerUp(event) {
  if (event.pointerId !== pointerId) return;

  pointerId = null;
  updateAimFromPointer(event);

  if (gameState === STATE.AIMING) {
    fire();
  }

  event.preventDefault();
}

function onPointerCancel(event) {
  if (event.pointerId !== pointerId) return;
  pointerId = null;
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
    } else if (gameState === STATE.AIMING) {
      fire();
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
   Init / events
   ------------------------------------------------------------ */

canvas.addEventListener('pointerdown', onPointerDown);
canvas.addEventListener('pointermove', onPointerMove);
canvas.addEventListener('pointerup', onPointerUp);
canvas.addEventListener('pointercancel', onPointerCancel);
canvas.addEventListener('contextmenu', (event) => event.preventDefault());

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', clearKeys);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearKeys();
    pointerId = null;
  }
});

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => {
  window.setTimeout(resize, 120);
});
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', resize);
}

startBtn.addEventListener('click', startRun);
playAgainBtn.addEventListener('click', () => {
  startRun();
});

document.addEventListener('gesturestart', (event) => event.preventDefault());

function init() {
  best = readStoredInt(BEST_KEY);
  scoreHistory = readStoredScores();

  buildAmbientBubbles();
  resize();
  refreshLabelFont();

  buildBoard();
  currentColor = randomColorIndex();
  nextColor = randomColorIndex();

  updateHud(false);
  lastTime = performance.now();
  window.requestAnimationFrame(frame);
}

init();
