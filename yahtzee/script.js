'use strict';

/* ============================================================
   Yahtzee — one-player game logic
   ============================================================ */

const DICE_COUNT = 5;
const MAX_ROLLS = 3;
const UPPER_BONUS = 35;
const UPPER_TARGET = 63;
const YAHTZEE_BONUS = 100;
const ROLL_ANIMATION_MS = 620;
const FACE_TICK_MS = 80;

const HIGH_SCORE_KEY = 'yahtzee-high-score';
const GAMES_PLAYED_KEY = 'yahtzee-games-played';
const SCORE_HISTORY_KEY = 'yahtzee-score-history';
const SCORE_HISTORY_LIMIT = 200;
const SCORE_CHART_MAX_BUCKETS = 8;
const SCORE_CHART_MIN_BAR_WIDTH = 24;
const SCORE_CHART_BAR_GAP = 3;

const CATEGORIES = [
  { id: 'ones', label: 'Ones', section: 'upper' },
  { id: 'twos', label: 'Twos', section: 'upper' },
  { id: 'threes', label: 'Threes', section: 'upper' },
  { id: 'fours', label: 'Fours', section: 'upper' },
  { id: 'fives', label: 'Fives', section: 'upper' },
  { id: 'sixes', label: 'Sixes', section: 'upper' },
  { id: 'threeKind', label: 'Three of a Kind', section: 'lower' },
  { id: 'fourKind', label: 'Four of a Kind', section: 'lower' },
  { id: 'fullHouse', label: 'Full House', section: 'lower' },
  { id: 'smallStraight', label: 'Small Straight', section: 'lower' },
  { id: 'largeStraight', label: 'Large Straight', section: 'lower' },
  { id: 'yahtzee', label: 'Yahtzee', section: 'lower' },
  { id: 'chance', label: 'Chance', section: 'lower' },
];

const PIP_POSITIONS = {
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

const CONFETTI_COLORS = [
  '#c8102e',
  '#e63946',
  '#d9a441',
  '#f6d98e',
  '#16395f',
  '#2a9d8f',
  '#fffdf7',
];

const state = {
  dice: Array(DICE_COUNT).fill(0),
  kept: Array(DICE_COUNT).fill(false),
  rollsUsed: 0,
  turn: 1,
  scores: {},
  yahtzeeBonus: 0,
  phase: 'ready',
  highScore: 0,
  gamesPlayed: 0,
  scoreHistory: [],
  isRolling: false,
  rollTimer: null,
  faceTimer: null,
};

/* ------------------------------------------------------------
   DOM references
   ------------------------------------------------------------ */

const appEl = document.getElementById('app');
const scoreEl = document.getElementById('score');
const highScoreEl = document.getElementById('high-score');
const turnLabelEl = document.getElementById('turn-label');
const rollsLeftEl = document.getElementById('rolls-left');
const diceTray = document.getElementById('dice-tray');
const rollBtn = document.getElementById('roll-btn');
const upperRowsEl = document.getElementById('upper-rows');
const lowerRowsEl = document.getElementById('lower-rows');
const upperSubtotalEl = document.getElementById('upper-subtotal');
const upperBonusEl = document.getElementById('upper-bonus');
const yahtzeeBonusEl = document.getElementById('yahtzee-bonus');
const totalEl = document.getElementById('total');
const overlay = document.getElementById('overlay');
const overlayEyebrow = document.getElementById('overlay-eyebrow');
const finalScoreEl = document.getElementById('final-score');
const finalHighScoreEl = document.getElementById('final-high-score');
const scoreChartGamesEl = document.getElementById('score-chart-games');
const scoreChartPlotEl = document.getElementById('score-chart-plot');
const playAgainBtn = document.getElementById('play-again');
const liveRegion = document.getElementById('live-region');

/* ------------------------------------------------------------
   Boot
   ------------------------------------------------------------ */

function init() {
  state.highScore = readStoredInt(HIGH_SCORE_KEY);
  state.gamesPlayed = readStoredInt(GAMES_PLAYED_KEY);
  state.scoreHistory = readStoredScores();

  rollBtn.addEventListener('click', rollDice);
  playAgainBtn.addEventListener('click', resetGame);

  resetGame();
}

/* ------------------------------------------------------------
   Game lifecycle
   ------------------------------------------------------------ */

function resetGame() {
  cancelPendingRoll();

  state.dice = Array(DICE_COUNT).fill(0);
  state.kept = Array(DICE_COUNT).fill(false);
  state.rollsUsed = 0;
  state.turn = 1;
  state.scores = {};
  for (const category of CATEGORIES) {
    state.scores[category.id] = null;
  }
  state.yahtzeeBonus = 0;
  state.phase = 'ready';
  state.isRolling = false;

  overlay.classList.add('hidden');
  appEl.inert = false;
  overlayEyebrow.textContent = 'Game complete';

  clearConfetti();
  updateUI();
  rollBtn.focus({ preventScroll: true });
  announce('New game. Roll the dice to begin.');
}

function beginTurn() {
  cancelPendingRoll();

  state.dice = Array(DICE_COUNT).fill(0);
  state.kept = Array(DICE_COUNT).fill(false);
  state.rollsUsed = 0;
  state.phase = 'ready';
  state.isRolling = false;

  updateUI();
  rollBtn.focus({ preventScroll: true });
}

function endGame() {
  cancelPendingRoll();

  state.phase = 'over';
  state.isRolling = false;

  const finalTotal = grandTotal();
  const firstGame = state.gamesPlayed === 0 && state.highScore === 0;
  const beatHigh = finalTotal > state.highScore;

  if (beatHigh) {
    state.highScore = finalTotal;
    saveStoredInt(HIGH_SCORE_KEY, state.highScore);
  }

  state.gamesPlayed += 1;
  saveStoredInt(GAMES_PLAYED_KEY, state.gamesPlayed);

  state.scoreHistory.push(finalTotal);
  if (state.scoreHistory.length > SCORE_HISTORY_LIMIT) {
    state.scoreHistory = state.scoreHistory.slice(-SCORE_HISTORY_LIMIT);
  }
  saveStoredScores(state.scoreHistory);

  finalScoreEl.textContent = String(finalTotal);
  finalHighScoreEl.textContent = String(state.highScore);

  if (firstGame) {
    overlayEyebrow.textContent = 'First game complete';
  } else if (beatHigh) {
    overlayEyebrow.textContent = 'High score set';
    launchConfetti();
  } else {
    overlayEyebrow.textContent = 'Game complete';
  }

  updateUI();
  overlay.classList.remove('hidden');
  renderScoreDistribution(finalTotal);
  appEl.inert = true;
  playAgainBtn.focus({ preventScroll: true });
  announce(`Game over. Final score ${finalTotal}. High score ${state.highScore}.`);
}

function cancelPendingRoll() {
  stopFaceTicker();

  if (state.rollTimer !== null) {
    clearTimeout(state.rollTimer);
    state.rollTimer = null;
  }
}

function stopFaceTicker() {
  if (state.faceTimer !== null) {
    clearInterval(state.faceTimer);
    state.faceTimer = null;
  }
}

/* ------------------------------------------------------------
   Dice actions
   ------------------------------------------------------------ */

function rollDice() {
  if (state.phase === 'over' || state.phase === 'rolling' || state.isRolling) return;
  if (state.rollsUsed >= MAX_ROLLS) return;

  const indices = state.rollsUsed === 0
    ? Array.from({ length: DICE_COUNT }, (_, index) => index)
    : state.dice.map((_, index) => index).filter((index) => !state.kept[index]);

  if (indices.length === 0) return;

  const finals = indices.map(() => randomDie());

  // Put a face on every tumbling die right away so the tray never flashes
  // the blank "?" placeholder while the dice are rolling.
  indices.forEach((index) => {
    state.dice[index] = randomDie();
  });

  state.isRolling = true;
  state.phase = 'rolling';
  state.rollsUsed += 1;
  updateUI();

  if (!prefersReducedMotion()) {
    state.faceTimer = setInterval(() => {
      indices.forEach((index) => {
        state.dice[index] = randomDie();
      });
      updateRollingFaces(indices);
    }, FACE_TICK_MS);
  }

  state.rollTimer = setTimeout(() => {
    stopFaceTicker();

    indices.forEach((index, position) => {
      state.dice[index] = finals[position];
    });

    state.isRolling = false;
    state.phase = 'awaiting-score';
    state.rollTimer = null;

    updateUI();
    const left = MAX_ROLLS - state.rollsUsed;
    announce(`Rolled ${state.dice.join(', ')}. ${left} roll${left === 1 ? '' : 's'} left.`);
  }, ROLL_ANIMATION_MS);
}

function toggleKeep(index) {
  if (state.phase !== 'awaiting-score' || state.isRolling) return;
  if (state.rollsUsed === 0 || state.rollsUsed >= MAX_ROLLS) return;

  state.kept[index] = !state.kept[index];
  updateUI();

  const die = diceTray.children[index];
  if (die) die.focus({ preventScroll: true });

  announce(state.kept[index] ? `Die ${index + 1} kept.` : `Die ${index + 1} released.`);
}

function commitScore(categoryId) {
  if (state.phase !== 'awaiting-score' || state.isRolling) return;

  const category = CATEGORIES.find((item) => item.id === categoryId);
  if (!category || state.scores[categoryId] !== null) return;

  const isYahtzee = state.dice.every((die) => die === state.dice[0]);
  if (isYahtzee && state.scores.yahtzee === 50) {
    state.yahtzeeBonus += YAHTZEE_BONUS;
  }

  const points = scoreFor(categoryId, state.dice);
  state.scores[categoryId] = points;
  state.turn += 1;

  if (state.turn > CATEGORIES.length) {
    endGame();
    return;
  }

  beginTurn();
  announce(`Scored ${points} in ${category.label}. Round ${state.turn} of ${CATEGORIES.length}.`);
}

/* ------------------------------------------------------------
   Scoring
   ------------------------------------------------------------ */

function randomDie() {
  return 1 + Math.floor(Math.random() * 6);
}

function countFaces(dice) {
  const counts = Array(7).fill(0);
  for (const die of dice) {
    if (die >= 1 && die <= 6) counts[die] += 1;
  }
  return counts;
}

function isFullHouse(counts) {
  let hasThree = false;
  let hasTwo = false;

  for (let face = 1; face <= 6; face += 1) {
    if (counts[face] === 3) hasThree = true;
    else if (counts[face] === 2) hasTwo = true;
  }

  return hasThree && hasTwo;
}

function hasStraight(dice, length) {
  const unique = [...new Set(dice)].sort((a, b) => a - b);
  let run = 1;

  for (let index = 1; index < unique.length; index += 1) {
    if (unique[index] === unique[index - 1] + 1) {
      run += 1;
      if (run >= length) return true;
    } else {
      run = 1;
    }
  }

  return false;
}

function scoreFor(categoryId, dice) {
  const counts = countFaces(dice);
  const total = dice.reduce((sum, die) => sum + die, 0);

  switch (categoryId) {
    case 'ones': return counts[1];
    case 'twos': return counts[2] * 2;
    case 'threes': return counts[3] * 3;
    case 'fours': return counts[4] * 4;
    case 'fives': return counts[5] * 5;
    case 'sixes': return counts[6] * 6;
    case 'threeKind': return counts.some((count) => count >= 3) ? total : 0;
    case 'fourKind': return counts.some((count) => count >= 4) ? total : 0;
    case 'fullHouse': return isFullHouse(counts) ? 25 : 0;
    case 'smallStraight': return hasStraight(dice, 4) ? 30 : 0;
    case 'largeStraight': return hasStraight(dice, 5) ? 40 : 0;
    case 'yahtzee': return counts.some((count) => count === 5) ? 50 : 0;
    case 'chance': return total;
    default: return 0;
  }
}

function upperSubtotal() {
  return CATEGORIES
    .filter((category) => category.section === 'upper')
    .reduce((sum, category) => sum + (state.scores[category.id] || 0), 0);
}

function lowerSubtotal() {
  return CATEGORIES
    .filter((category) => category.section === 'lower')
    .reduce((sum, category) => sum + (state.scores[category.id] || 0), 0);
}

function upperBonus() {
  return upperSubtotal() >= UPPER_TARGET ? UPPER_BONUS : 0;
}

function grandTotal() {
  return upperSubtotal() + upperBonus() + lowerSubtotal() + state.yahtzeeBonus;
}

/* ------------------------------------------------------------
   Rendering
   ------------------------------------------------------------ */

function updateUI() {
  renderDice();
  renderScorecard();
  updateHud();
  updateControls();
}

function renderDice() {
  diceTray.innerHTML = '';

  const diceLocked = state.phase !== 'awaiting-score' || state.isRolling || state.rollsUsed >= MAX_ROLLS;

  state.dice.forEach((value, index) => {
    const die = document.createElement('button');
    die.type = 'button';
    die.className = 'die';

    if (value === 0) die.classList.add('blank');
    if (state.kept[index]) die.classList.add('kept');
    if (state.isRolling && !state.kept[index]) die.classList.add('rolling');

    die.disabled = diceLocked;
    die.setAttribute('aria-pressed', String(state.kept[index]));
    die.setAttribute('aria-label', describeDie(index, value));

    const pips = document.createElement('span');
    pips.className = 'pips';

    for (const position of PIP_POSITIONS[value] || []) {
      const pip = document.createElement('span');
      pip.className = `pip pos-${position}`;
      pips.appendChild(pip);
    }

    die.appendChild(pips);

    if (state.kept[index]) {
      const badge = document.createElement('span');
      badge.className = 'kept-badge';
      badge.textContent = 'KEPT';
      die.appendChild(badge);
    }

    die.addEventListener('click', () => toggleKeep(index));
    diceTray.appendChild(die);
  });
}

function describeDie(index, value) {
  const face = value === 0 ? 'not rolled' : `showing ${value}`;
  const kept = state.kept[index] ? ', kept' : '';
  return `Die ${index + 1}, ${face}${kept}`;
}

function updateRollingFaces(indices) {
  indices.forEach((index) => {
    const die = diceTray.children[index];
    if (!die) return;

    const pips = die.children[0];
    if (!pips) return;

    pips.innerHTML = '';
    for (const position of PIP_POSITIONS[state.dice[index]] || []) {
      const pip = document.createElement('span');
      pip.className = `pip pos-${position}`;
      pips.appendChild(pip);
    }

    die.setAttribute('aria-label', describeDie(index, state.dice[index]));
  });
}

function renderScorecard() {
  renderSection(upperRowsEl, 'upper');
  renderSection(lowerRowsEl, 'lower');

  upperSubtotalEl.textContent = String(upperSubtotal());
  upperBonusEl.textContent = String(upperBonus());
  yahtzeeBonusEl.textContent = String(state.yahtzeeBonus);
  totalEl.textContent = String(grandTotal());
}

function renderSection(container, section) {
  container.innerHTML = '';

  for (const category of CATEGORIES.filter((item) => item.section === section)) {
    const scored = state.scores[category.id];
    const canScore = state.phase === 'awaiting-score' && !state.isRolling && scored === null;
    const potential = canScore ? scoreFor(category.id, state.dice) : 0;

    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'score-row';
    row.disabled = !canScore;

    if (scored !== null) row.classList.add('filled');
    if (canScore) row.classList.add('available');

    const name = document.createElement('span');
    name.className = 'score-name';
    name.textContent = category.label;

    const value = document.createElement('span');
    value.className = 'score-value';

    if (scored !== null) {
      value.textContent = String(scored);
    } else if (canScore) {
      const preview = document.createElement('span');
      preview.className = 'potential';
      preview.textContent = String(potential);
      value.appendChild(preview);
    } else {
      value.textContent = '—';
      value.classList.add('empty');
    }

    row.append(name, value);
    row.setAttribute('aria-label', describeScoreRow(category, scored, canScore, potential));
    row.addEventListener('click', () => commitScore(category.id));
    container.appendChild(row);
  }
}

function describeScoreRow(category, scored, canScore, potential) {
  if (scored !== null) return `${category.label}, scored ${scored}`;
  if (canScore) return `${category.label}, would score ${potential}. Click to score.`;
  return `${category.label}, unavailable`;
}

function updateHud() {
  const current = grandTotal();
  const best = Math.max(state.highScore, current);

  scoreEl.textContent = String(current);
  highScoreEl.textContent = String(best);
  highScoreEl.classList.toggle('record', current > state.highScore);
}

function updateControls() {
  const rollsLeft = Math.max(0, MAX_ROLLS - state.rollsUsed);
  const allKept = state.kept.every(Boolean);
  const noRollsLeft = state.rollsUsed >= MAX_ROLLS;

  rollBtn.disabled =
    state.phase === 'over' ||
    state.phase === 'rolling' ||
    state.isRolling ||
    noRollsLeft ||
    (state.rollsUsed > 0 && allKept);

  if (state.phase === 'over') {
    rollBtn.textContent = 'Game Over';
  } else if (state.isRolling) {
    rollBtn.textContent = 'Rolling…';
  } else if (noRollsLeft) {
    rollBtn.textContent = 'Choose a Score';
  } else if (state.rollsUsed === 0) {
    rollBtn.textContent = 'Roll Dice';
  } else if (allKept) {
    rollBtn.textContent = 'All Dice Kept';
  } else {
    rollBtn.textContent = 'Roll Again';
  }

  turnLabelEl.textContent = `Round ${Math.min(state.turn, CATEGORIES.length)} of ${CATEGORIES.length}`;
  rollsLeftEl.textContent = `${rollsLeft} roll${rollsLeft === 1 ? '' : 's'} left`;
}

function bucketCountFor(min, max, step) {
  return Math.floor(max / step) - Math.floor(min / step) + 1;
}

// Fit the bucket count to the width of the plot so the bars always share the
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
   Confetti — adapted from helicopter-game
   ------------------------------------------------------------ */

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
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
