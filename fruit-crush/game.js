'use strict';

/* ============================================================
   Fruit Crush — fruit match game
   ============================================================ */

const COLS = 6;
const ROWS = 7;
const CELL_COUNT = COLS * ROWS;

const FRUIT_POOL = [
  { emoji: '🍌', name: 'banana' },
  { emoji: '🍎', name: 'apple' },
  { emoji: '🍋', name: 'lemon' },
  { emoji: '🍇', name: 'grape' },
  { emoji: '🍉', name: 'watermelon' },
  { emoji: '🥝', name: 'kiwi' },
  { emoji: '🍓', name: 'strawberry' },
  { emoji: '🫐', name: 'blueberry' },
  { emoji: '🍍', name: 'pineapple' },
  { emoji: '🍊', name: 'orange' },
  { emoji: '🍐', name: 'pear' },
  { emoji: '🥥', name: 'coconut' },
  { emoji: '🥭', name: 'mango' },
];

const FRUITS_PER_GAME = 8;

let FRUITS = FRUIT_POOL.slice(0, FRUITS_PER_GAME);

const SWAP_MS = 200;
const MATCH_MS = 320;
const CLEAR_MS = 180;
const FALL_MS = 340;

const HIGH_SCORE_KEY = 'fruit-crush-high-score';
const GAMES_PLAYED_KEY = 'fruit-crush-games-played';
const SCORE_HISTORY_KEY = 'fruit-crush-score-history';

const LEGACY_STORAGE_KEYS = [
  ['candy-crush-high-score', HIGH_SCORE_KEY],
  ['candy-crush-games-played', GAMES_PLAYED_KEY],
  ['candy-crush-score-history', SCORE_HISTORY_KEY],
];
const SCORE_HISTORY_LIMIT = 200;
const SCORE_CHART_MAX_BUCKETS = 8;
const SCORE_CHART_MIN_BAR_WIDTH = 24;
const SCORE_CHART_BAR_GAP = 3;

const CONFETTI_COLORS = [
  '#ff2d67',
  '#ff8fab',
  '#facc15',
  '#34d399',
  '#a78bfa',
  '#fb923c',
  '#ffffff',
];

const state = {
  board: [],
  score: 0,
  highScore: 0,
  gamesPlayed: 0,
  scoreHistory: [],
  busy: false,
  gameOver: false,
  selected: null,
  drag: null,
  dropTarget: null,
  suppressClick: false,
};

/* ------------------------------------------------------------
   DOM references
   ------------------------------------------------------------ */

const appEl = document.getElementById('app');
const scoreEl = document.getElementById('score');
const boardEl = document.getElementById('board');
const overlay = document.getElementById('overlay');
const overlayEyebrow = document.getElementById('overlay-eyebrow');
const finalScoreEl = document.getElementById('final-score');
const finalHighScoreEl = document.getElementById('final-high-score');
const scoreChartGamesEl = document.getElementById('score-chart-games');
const scoreChartPlotEl = document.getElementById('score-chart-plot');
const playAgainBtn = document.getElementById('play-again');
const liveRegion = document.getElementById('live-region');

const cells = [];

/* ------------------------------------------------------------
   Boot
   ------------------------------------------------------------ */

function init() {
  migrateLegacyStorage();

  state.highScore = readStoredInt(HIGH_SCORE_KEY);
  state.gamesPlayed = readStoredInt(GAMES_PLAYED_KEY);
  state.scoreHistory = readStoredScores();

  buildBoard();

  boardEl.addEventListener('pointerdown', onPointerDown);
  boardEl.addEventListener('click', onClick);
  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', onPointerUp);
  document.addEventListener('pointercancel', cancelDrag);
  window.addEventListener('blur', cancelDrag);

  playAgainBtn.addEventListener('click', newGame);

  newGame();
}

/* ------------------------------------------------------------
   Game lifecycle
   ------------------------------------------------------------ */

function pickGameFruits() {
  const pool = FRUIT_POOL.slice();

  // Fisher–Yates shuffle, then take a fresh set for this game.
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swapWith = Math.floor(Math.random() * (index + 1));
    [pool[index], pool[swapWith]] = [pool[swapWith], pool[index]];
  }

  return pool.slice(0, FRUITS_PER_GAME);
}

function newGame() {
  if (state.busy) return;

  cancelDrag();
  clearConfetti();

  FRUITS = pickGameFruits();
  state.board = createInitialBoard();
  state.score = 0;
  state.busy = false;
  state.gameOver = false;
  state.selected = null;
  state.suppressClick = false;

  overlay.classList.add('hidden');
  appEl.inert = false;

  updateHud();
  updateControls();
  renderBoard();
  announce('New game. Swap neighbouring fruits to line up three or more.');
}

function isAdjacent(a, b) {
  const rowA = Math.floor(a / COLS);
  const colA = a % COLS;
  const rowB = Math.floor(b / COLS);
  const colB = b % COLS;

  return Math.abs(rowA - rowB) + Math.abs(colA - colB) === 1;
}

async function attemptSwap(a, b) {
  if (state.busy || state.gameOver || a === b) return;

  const fruitA = state.board[a];
  const fruitB = state.board[b];

  if (fruitA === null || fruitB === null) return;
  if (!isAdjacent(a, b)) {
    announce('Swaps only work between neighbouring fruits.');
    return;
  }
  if (fruitA === fruitB) {
    invalidSwap(a, b);
    return;
  }

  swapBoardValues(a, b);

  if (findMatches(state.board).size === 0) {
    swapBoardValues(a, b);
    invalidSwap(a, b);
    return;
  }

  state.selected = null;
  state.busy = true;
  updateControls();
  renderBoard({ swap: [a, b] });

  announce(`Swapped ${FRUITS[state.board[b]].name} and ${FRUITS[state.board[a]].name}.`);

  await sleep(motionTime(SWAP_MS));

  const gained = await resolveMatches();

  if (state.gameOver) return;

  state.busy = false;
  updateControls();

  if (!hasAnyMove(state.board)) {
    endGame();
    return;
  }

  if (gained > 0) {
    announce(`${gained} points scored. Keep swapping.`);
  }
}

function endGame() {
  cancelDrag();

  state.gameOver = true;
  state.busy = false;
  state.selected = null;
  state.suppressClick = false;

  updateControls();
  paintSelection();

  const finalScore = state.score;
  const firstGame = state.gamesPlayed === 0 && state.highScore === 0;
  const beatHigh = finalScore > state.highScore;

  if (beatHigh) {
    state.highScore = finalScore;
    saveStoredInt(HIGH_SCORE_KEY, state.highScore);
  }

  state.gamesPlayed += 1;
  saveStoredInt(GAMES_PLAYED_KEY, state.gamesPlayed);

  state.scoreHistory.push(finalScore);
  if (state.scoreHistory.length > SCORE_HISTORY_LIMIT) {
    state.scoreHistory = state.scoreHistory.slice(-SCORE_HISTORY_LIMIT);
  }
  saveStoredScores(state.scoreHistory);

  finalScoreEl.textContent = String(finalScore);
  finalHighScoreEl.textContent = String(state.highScore);

  clearConfetti();

  if (firstGame) {
    overlayEyebrow.textContent = 'First game complete';
  } else if (beatHigh) {
    overlayEyebrow.textContent = 'High score set';
    launchConfetti();
  } else {
    overlayEyebrow.textContent = 'No more possible moves';
  }

  updateHud();
  overlay.classList.remove('hidden');
  renderScoreDistribution(finalScore);
  appEl.inert = true;
  playAgainBtn.focus({ preventScroll: true });
  announce(`Game over. Final score ${finalScore}. High score ${state.highScore}.`);
}

/* ------------------------------------------------------------
   Board state
   ------------------------------------------------------------ */

function generateBoardWithoutMatches() {
  const board = new Array(CELL_COUNT);

  for (let index = 0; index < CELL_COUNT; index += 1) {
    const row = Math.floor(index / COLS);
    const col = index % COLS;
    const options = [];

    for (let fruit = 0; fruit < FRUITS.length; fruit += 1) {
      if (col >= 2 && board[index - 1] === fruit && board[index - 2] === fruit) continue;
      if (row >= 2 && board[index - COLS] === fruit && board[index - 2 * COLS] === fruit) continue;
      options.push(fruit);
    }

    board[index] = options[Math.floor(Math.random() * options.length)];
  }

  return board;
}

function createInitialBoard() {
  // Keep generating until the opening board both is stable (no free matches)
  // and has at least one legal swap available.
  while (true) {
    const board = generateBoardWithoutMatches();
    if (hasAnyMove(board)) return board;
  }
}

function swapBoardValues(a, b) {
  const temp = state.board[a];
  state.board[a] = state.board[b];
  state.board[b] = temp;
}

function randomFruit() {
  return Math.floor(Math.random() * FRUITS.length);
}

function findMatches(board) {
  const matched = new Set();

  // Horizontal runs.
  for (let row = 0; row < ROWS; row += 1) {
    let col = 0;

    while (col < COLS) {
      const value = board[row * COLS + col];
      let end = col + 1;

      while (
        end < COLS &&
        value !== null &&
        board[row * COLS + end] === value
      ) {
        end += 1;
      }

      if (value !== null && end - col >= 3) {
        for (let index = col; index < end; index += 1) {
          matched.add(row * COLS + index);
        }
      }

      col = end;
    }
  }

  // Vertical runs.
  for (let col = 0; col < COLS; col += 1) {
    let row = 0;

    while (row < ROWS) {
      const value = board[row * COLS + col];
      let end = row + 1;

      while (
        end < ROWS &&
        value !== null &&
        board[end * COLS + col] === value
      ) {
        end += 1;
      }

      if (value !== null && end - row >= 3) {
        for (let index = row; index < end; index += 1) {
          matched.add(index * COLS + col);
        }
      }

      row = end;
    }
  }

  return matched;
}

function hasAnyMove(board) {
  for (let index = 0; index < CELL_COUNT; index += 1) {
    const row = Math.floor(index / COLS);
    const col = index % COLS;
    const neighbours = [];

    if (col + 1 < COLS) neighbours.push(index + 1);
    if (row + 1 < ROWS) neighbours.push(index + COLS);

    for (const neighbour of neighbours) {
      if (board[index] === board[neighbour]) continue;

      [board[index], board[neighbour]] = [board[neighbour], board[index]];
      const createsMatch = findMatches(board).size > 0;
      [board[index], board[neighbour]] = [board[neighbour], board[index]];

      if (createsMatch) return true;
    }
  }

  return false;
}

function collapseAndRefill() {
  const newTiles = new Set();

  for (let col = 0; col < COLS; col += 1) {
    const survivors = [];

    // Collect from the bottom up so survivors keep their order as they fall.
    for (let row = ROWS - 1; row >= 0; row -= 1) {
      const value = state.board[row * COLS + col];
      if (value !== null) survivors.push(value);
    }

    let slot = 0;

    for (let row = ROWS - 1; row >= 0; row -= 1) {
      if (slot < survivors.length) {
        state.board[row * COLS + col] = survivors[slot];
        slot += 1;
      } else {
        state.board[row * COLS + col] = randomFruit();
        newTiles.add(row * COLS + col);
      }
    }
  }

  return newTiles;
}

/* ------------------------------------------------------------
   Match resolution
   ------------------------------------------------------------ */

async function resolveMatches() {
  let total = 0;

  while (true) {
    const matches = findMatches(state.board);
    if (matches.size === 0) break;

    total += matches.size;
    state.score += matches.size;
    updateHud(true);
    markMatches(matches);

    const label = `${matches.size} point${matches.size === 1 ? '' : 's'}`;
    announce(`Match cleared for ${label}.`);

    await sleep(motionTime(MATCH_MS));

    markClearing(matches);
    await sleep(motionTime(CLEAR_MS));

    for (const index of matches) {
      state.board[index] = null;
    }

    const newTiles = collapseAndRefill();
    renderBoard({ falling: newTiles });
    await sleep(motionTime(FALL_MS));
  }

  return total;
}

/* ------------------------------------------------------------
   Rendering
   ------------------------------------------------------------ */

function buildBoard() {
  boardEl.innerHTML = '';
  cells.length = 0;

  for (let index = 0; index < CELL_COUNT; index += 1) {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'cell';
    cell.dataset.index = String(index);
    cell.setAttribute('aria-pressed', 'false');

    const tile = document.createElement('span');
    tile.className = 'tile';
    tile.setAttribute('aria-hidden', 'true');
    cell.appendChild(tile);

    boardEl.appendChild(cell);
    cells.push({ cell, tile });
  }
}

function renderBoard(options = {}) {
  const swapSet = options.swap ? new Set(options.swap) : null;
  const fallingSet = options.falling ? new Set(options.falling) : null;

  for (let index = 0; index < CELL_COUNT; index += 1) {
    const { cell, tile } = cells[index];
    const value = state.board[index];
    const selected = state.selected === index;
    const row = Math.floor(index / COLS) + 1;
    const col = (index % COLS) + 1;

    cell.className = 'cell';
    tile.className = 'tile';
    tile.style.transform = '';
    tile.textContent = value === null ? '' : FRUITS[value].emoji;

    if (value === null) {
      cell.classList.add('empty');
      cell.disabled = true;
      cell.setAttribute('aria-label', `Empty cell, row ${row}, column ${col}`);
    } else {
      cell.disabled = false;
      cell.setAttribute(
        'aria-label',
        `${FRUITS[value].name}, row ${row}, column ${col}${selected ? ', selected' : ''}`
      );
    }

    if (selected) cell.classList.add('selected');
    if (swapSet && swapSet.has(index)) cell.classList.add('swapped');
    if (fallingSet && fallingSet.has(index)) cell.classList.add('falling');

    cell.setAttribute('aria-pressed', String(selected));
  }
}

function markMatches(matches) {
  for (const index of matches) {
    cells[index].cell.classList.add('matched');
  }
}

function markClearing(matches) {
  for (const index of matches) {
    const { cell } = cells[index];
    cell.classList.remove('matched');
    cell.classList.add('clearing');
  }
}

function paintSelection() {
  cells.forEach(({ cell }, index) => {
    const selected = state.selected === index;
    cell.classList.toggle('selected', selected);
    cell.setAttribute('aria-pressed', String(selected));
  });
}

function updateHud(bump = false) {
  scoreEl.textContent = String(state.score);

  if (bump) {
    scoreEl.classList.remove('bump');
    void scoreEl.offsetWidth;
    scoreEl.classList.add('bump');
  }
}

function updateControls() {
  boardEl.classList.toggle('locked', state.busy || state.gameOver);
}

/* ------------------------------------------------------------
   Selection, tapping, and dragging
   ------------------------------------------------------------ */

function onPointerDown(event) {
  if (state.busy || state.gameOver) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;

  const cell = event.target.closest('.cell');
  if (!cell || !boardEl.contains(cell)) return;

  const index = Number(cell.dataset.index);
  if (state.board[index] === null) return;

  state.drag = {
    index,
    startX: event.clientX,
    startY: event.clientY,
    pointerId: event.pointerId,
    moved: false,
    cell,
    tile: cell.querySelector('.tile'),
  };
}

function onPointerMove(event) {
  const drag = state.drag;
  if (!drag || event.pointerId !== drag.pointerId) return;

  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;

  if (!drag.moved) {
    if (Math.hypot(dx, dy) < 7) return;

    drag.moved = true;
    drag.cell.classList.add('dragging');
    document.body.classList.add('is-dragging');

    if (state.selected !== null) {
      state.selected = null;
      paintSelection();
    }
  }

  if (event.cancelable) event.preventDefault();

  drag.tile.style.transform = `translate(${dx}px, ${dy}px) scale(1.12)`;
  setDropTarget(dragTargetFor(drag.index, dx, dy), drag.index);
}

function onPointerUp(event) {
  const drag = state.drag;
  if (!drag || event.pointerId !== drag.pointerId) return;

  const moved = drag.moved;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  const target = moved
    ? dragTargetFor(drag.index, dx, dy) ?? dropIndexAt(event.clientX, event.clientY)
    : null;

  cleanupDrag(drag);
  state.drag = null;

  if (!moved) {
    // A tap is handled by the click listener, which also supports keyboards.
    return;
  }

  state.suppressClick = true;
  window.setTimeout(() => {
    state.suppressClick = false;
  }, 0);

  if (target !== null && isAdjacent(drag.index, target)) {
    attemptSwap(drag.index, target);
  }
}

function onClick(event) {
  if (state.suppressClick) {
    state.suppressClick = false;
    return;
  }

  if (state.busy || state.gameOver) return;

  const cell = event.target.closest('.cell');
  if (!cell || !boardEl.contains(cell)) return;

  const index = Number(cell.dataset.index);
  if (state.board[index] === null) return;

  if (state.selected === null) {
    selectCell(index);
    return;
  }

  if (state.selected === index) {
    clearSelection();
    return;
  }

  if (!isAdjacent(state.selected, index)) {
    selectCell(index);
    return;
  }

  const first = state.selected;
  state.selected = null;
  paintSelection();
  attemptSwap(first, index);
}

function selectCell(index) {
  state.selected = index;
  paintSelection();

  const name = FRUITS[state.board[index]].name;
  announce(`Selected ${name}. Choose a neighbouring fruit to swap with it.`);
}

function clearSelection() {
  if (state.selected === null) return;

  state.selected = null;
  paintSelection();
  announce('Selection cleared.');
}

function invalidSwap(a, b) {
  state.selected = null;
  paintSelection();

  for (const index of [a, b]) {
    const { cell } = cells[index];
    cell.classList.remove('shake');
    void cell.offsetWidth;
    cell.classList.add('shake');

    window.setTimeout(() => {
      cell.classList.remove('shake');
    }, 460);
  }

  announce('No match. A swap must create a line of three or more matching fruits.');
}

function setDropTarget(index, sourceIndex) {
  const next =
    index === null || index === sourceIndex || !isAdjacent(sourceIndex, index)
      ? null
      : index;
  if (next === state.dropTarget) return;

  if (state.dropTarget !== null) {
    cells[state.dropTarget].cell.classList.remove('drop-target');
  }

  state.dropTarget = next;

  if (state.dropTarget !== null) {
    cells[state.dropTarget].cell.classList.add('drop-target');
  }
}

function dragTargetFor(sourceIndex, dx, dy) {
  const rect = boardEl.getBoundingClientRect();
  const stepX = rect.width / COLS;
  const stepY = rect.height / ROWS;
  // A short pull toward a neighbour is enough to commit to that direction.
  const threshold = Math.max(8, Math.min(stepX, stepY) * 0.25);
  const row = Math.floor(sourceIndex / COLS);
  const col = sourceIndex % COLS;

  let target = null;
  let strongest = threshold;

  if (col < COLS - 1 && dx > strongest) {
    strongest = dx;
    target = sourceIndex + 1;
  }
  if (col > 0 && -dx > strongest) {
    strongest = -dx;
    target = sourceIndex - 1;
  }
  if (row < ROWS - 1 && dy > strongest) {
    strongest = dy;
    target = sourceIndex + COLS;
  }
  if (row > 0 && -dy > strongest) {
    target = sourceIndex - COLS;
  }

  return target;
}

function dropIndexAt(clientX, clientY) {
  const rect = boardEl.getBoundingClientRect();
  if (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  ) {
    return null;
  }

  const col = Math.min(COLS - 1, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * COLS)));
  const row = Math.min(ROWS - 1, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * ROWS)));

  return row * COLS + col;
}

function cleanupDrag(drag) {
  drag.cell.classList.remove('dragging');
  drag.tile.style.transform = '';
  document.body.classList.remove('is-dragging');

  if (state.dropTarget !== null) {
    cells[state.dropTarget].cell.classList.remove('drop-target');
  }

  state.dropTarget = null;
}

function cancelDrag() {
  if (!state.drag) return;

  cleanupDrag(state.drag);
  state.drag = null;
}

/* ------------------------------------------------------------
   Game-over score chart
   ------------------------------------------------------------ */

function bucketCountFor(min, max, step) {
  return Math.floor(max / step) - Math.floor(min / step) + 1;
}

// Fit the bucket count to the width of the plot so bars always share the
// available space instead of overflowing into a horizontal scroll area.
function maxScoreChartBuckets() {
  const plotWidth = scoreChartPlotEl.clientWidth;
  if (!plotWidth) return SCORE_CHART_MAX_BUCKETS;

  const availableWidth = Math.max(0, plotWidth - 12);
  const fit = Math.floor(
    (availableWidth + SCORE_CHART_BAR_GAP) /
      (SCORE_CHART_MIN_BAR_WIDTH + SCORE_CHART_BAR_GAP)
  );

  return Math.max(2, Math.min(SCORE_CHART_MAX_BUCKETS, fit));
}

function chooseScoreBucketSize(min, max, maxBuckets = SCORE_CHART_MAX_BUCKETS) {
  const span = Math.max(1, max - min);
  const target = span / Math.max(1, maxBuckets - 1);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const candidates = [1, 2, 3, 4, 5, 6, 8, 10]
    .map((multiple) => Math.max(1, Math.round(multiple * magnitude)))
    .filter((step, index, list) => list.indexOf(step) === index)
    .sort((a, b) => a - b);

  // Use the finest step that still keeps every bucket on screen.
  for (const step of candidates) {
    if (bucketCountFor(min, max, step) <= maxBuckets) {
      return step;
    }
  }

  // Fall back to widening the largest candidate until the range fits.
  let step = candidates[candidates.length - 1];
  while (bucketCountFor(min, max, step) > maxBuckets) {
    step *= 2;
  }
  return step;
}

function renderScoreDistribution(currentScore) {
  const scores = state.scoreHistory;
  const lowest = Math.min(currentScore, ...scores);
  const highest = Math.max(currentScore, ...scores);
  const bucketSize = chooseScoreBucketSize(lowest, highest, maxScoreChartBuckets());
  const counts = new Map();

  for (const score of scores) {
    const bucket = Math.floor(score / bucketSize) * bucketSize;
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

function announce(message) {
  liveRegion.textContent = message;
}

/* ------------------------------------------------------------
   Persistence
   ------------------------------------------------------------ */

// Earlier builds stored scores under the game's old name. Carry them over
// once so renaming the game doesn't wipe an existing best score.
function migrateLegacyStorage() {
  try {
    for (const [oldKey, newKey] of LEGACY_STORAGE_KEYS) {
      const oldValue = window.localStorage.getItem(oldKey);
      if (oldValue === null) continue;

      if (window.localStorage.getItem(newKey) === null) {
        window.localStorage.setItem(newKey, oldValue);
      }

      window.localStorage.removeItem(oldKey);
    }
  } catch (error) {
    /* Storage may be unavailable in private mode or file:// contexts. */
  }
}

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
    const raw = window.localStorage.getItem(SCORE_HISTORY_KEY);
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((value) => Number.isFinite(value) && value >= 0)
      .map((value) => Math.floor(value));
  } catch (error) {
    return [];
  }
}

function saveStoredScores(scores) {
  try {
    window.localStorage.setItem(SCORE_HISTORY_KEY, JSON.stringify(scores));
  } catch (error) {
    /* Storage may be unavailable in private mode or file:// contexts. */
  }
}

/* ------------------------------------------------------------
   Confetti
   ------------------------------------------------------------ */

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function motionTime(ms) {
  return prefersReducedMotion() ? 0 : ms;
}

function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function launchConfetti() {
  if (prefersReducedMotion()) {
    return;
  }

  const count = 60;

  for (let index = 0; index < count; index += 1) {
    const piece = document.createElement('div');
    piece.className = 'confetti';
    piece.style.left = `${Math.random() * 100}vw`;
    piece.style.backgroundColor = CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
    piece.style.transform = `rotate(${Math.random() * 360}deg)`;
    piece.style.animationDelay = `${Math.random() * 0.6}s`;
    piece.style.animationDuration = `${2.2 + Math.random() * 2.2}s`;

    const width = 6 + Math.random() * 8;
    const height = Math.random() > 0.5 ? width : width * (0.45 + Math.random() * 0.5);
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

init();
