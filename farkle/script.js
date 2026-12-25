'use strict';

/* ============================================================
   Farkle — one-player game logic
   Goal: reach 10,000 points in as few turns as possible.
   ============================================================ */

const DICE_COUNT = 6;
const GOAL = 10000;
const ROLL_ANIMATION_MS = 620;
const FACE_TICK_MS = 80;

const HIGH_SCORE_KEY = 'farkle-high-score';
const GAMES_PLAYED_KEY = 'farkle-games-played';
const SCORE_HISTORY_KEY = 'farkle-score-history';
const SCORE_HISTORY_LIMIT = 200;
const SCORE_CHART_MAX_BUCKETS = 8;
const SCORE_CHART_MIN_BAR_WIDTH = 24;
const SCORE_CHART_BAR_GAP = 3;

const PIP_POSITIONS = {
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

const CONFETTI_COLORS = [
  '#7c3aed',
  '#a78bfa',
  '#d9a441',
  '#f6d98e',
  '#c084fc',
  '#4ade80',
  '#fffdf7',
];

const state = {
  dice: Array(DICE_COUNT).fill(0),
  kept: Array(DICE_COUNT).fill(false),
  selected: Array(DICE_COUNT).fill(false),
  turnScore: 0,
  total: 0,
  turn: 1,
  phase: 'ready',
  highScore: 0,
  gamesPlayed: 0,
  scoreHistory: [],
  isRolling: false,
  rollTimer: null,
  faceTimer: null,
  pendingFarkleLoss: 0,
  messageText: 'Roll all six dice to begin.',
  messageTone: 'normal',
};

/* ------------------------------------------------------------
   DOM references
   ------------------------------------------------------------ */

const appEl = document.getElementById('app');
const scoreEl = document.getElementById('score');
const turnEl = document.getElementById('turn');
const highScoreEl = document.getElementById('high-score');
const diceLeftEl = document.getElementById('dice-left');
const diceTray = document.getElementById('dice-tray');
const hintEl = document.getElementById('hint');
const heldScoreEl = document.getElementById('held-score');
const selectedScoreEl = document.getElementById('selected-score');
const turnTotalEl = document.getElementById('turn-total');
const progressFillEl = document.getElementById('progress-fill');
const progressScoreEl = document.getElementById('progress-score');
const rollBtn = document.getElementById('roll-btn');
const bankBtn = document.getElementById('bank-btn');
const overlay = document.getElementById('overlay');
const overlayEyebrow = document.getElementById('overlay-eyebrow');
const finalTurnsEl = document.getElementById('final-turns');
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

  rollBtn.addEventListener('click', () => {
    if (state.phase === 'ready') {
      rollDice();
    } else if (state.phase === 'awaiting-keep') {
      rollAgain();
    } else if (state.phase === 'farkled') {
      nextTurn();
    }
  });
  bankBtn.addEventListener('click', bankPoints);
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
  state.selected = Array(DICE_COUNT).fill(false);
  state.turnScore = 0;
  state.total = 0;
  state.turn = 1;
  state.phase = 'ready';
  state.isRolling = false;
  state.pendingFarkleLoss = 0;
  setMessage('Roll all six dice to begin.', 'normal');

  overlay.classList.add('hidden');
  appEl.inert = false;
  overlayEyebrow.textContent = 'Game complete';

  clearConfetti();
  updateUI();
  rollBtn.focus({ preventScroll: true });
  announce('New game. Roll six dice to begin.');
}

function prepareNextTurn() {
  cancelPendingRoll();

  state.dice = Array(DICE_COUNT).fill(0);
  state.kept = Array(DICE_COUNT).fill(false);
  state.selected = Array(DICE_COUNT).fill(false);
  state.turnScore = 0;
  state.phase = 'ready';
  state.isRolling = false;
  state.pendingFarkleLoss = 0;
}

function nextTurn() {
  if (state.phase !== 'farkled') return;

  state.turn += 1;
  prepareNextTurn();
  setMessage(`Turn ${state.turn}: roll all six dice.`, 'normal');
  updateUI();
  rollBtn.focus({ preventScroll: true });
  announce(`Turn ${state.turn}. Roll all six dice.`);
}

function endGame() {
  cancelPendingRoll();

  state.phase = 'over';
  state.isRolling = false;
  state.selected.fill(false);

  const finalTurns = state.turn;
  const firstGame = state.gamesPlayed === 0 && state.highScore === 0;
  const beatHigh = state.highScore === 0 || finalTurns < state.highScore;

  if (beatHigh) {
    state.highScore = finalTurns;
    saveStoredInt(HIGH_SCORE_KEY, state.highScore);
  }

  state.gamesPlayed += 1;
  saveStoredInt(GAMES_PLAYED_KEY, state.gamesPlayed);

  state.scoreHistory.push(finalTurns);
  if (state.scoreHistory.length > SCORE_HISTORY_LIMIT) {
    state.scoreHistory = state.scoreHistory.slice(-SCORE_HISTORY_LIMIT);
  }
  saveStoredScores(state.scoreHistory);

  finalTurnsEl.textContent = String(finalTurns);
  finalHighScoreEl.textContent = String(state.highScore);

  if (firstGame) {
    overlayEyebrow.textContent = 'First game complete';
  } else if (beatHigh) {
    overlayEyebrow.textContent = 'New high score';
    launchConfetti();
  } else {
    overlayEyebrow.textContent = 'Game complete';
  }

  updateUI();
  overlay.classList.remove('hidden');
  renderScoreDistribution(finalTurns);
  appEl.inert = true;
  playAgainBtn.focus({ preventScroll: true });
  announce(`Game over. You reached 10,000 in ${finalTurns} turn${finalTurns === 1 ? '' : 's'}. High score ${state.highScore} turns.`);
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
  if (state.phase !== 'ready' || state.isRolling) return;

  performRoll(Array.from({ length: DICE_COUNT }, (_, index) => index), false);
}

function rollAgain() {
  if (state.phase !== 'awaiting-keep' || state.isRolling) return;

  const selection = selectionInfo();
  if (!selection.valid) return;

  state.turnScore += selection.score;
  state.selected.forEach((isSelected, index) => {
    if (isSelected) state.kept[index] = true;
  });
  state.selected.fill(false);

  // Hot dice: setting aside all six dice puts every die back in play while
  // keeping the points already earned this turn at risk.
  const hotDice = state.kept.every(Boolean);
  if (hotDice) {
    state.kept.fill(false);
  }

  const indices = state.dice
    .map((_, index) => index)
    .filter((index) => !state.kept[index]);

  performRoll(indices, hotDice);
}

function performRoll(indices, hotDice) {
  const finals = indices.map(() => randomDie());

  // Show tumbling faces immediately so the tray never flashes blank dice.
  indices.forEach((index) => {
    state.dice[index] = randomDie();
  });

  state.isRolling = true;
  state.phase = 'rolling';
  setMessage(hotDice ? 'Hot dice! Rolling all six again…' : 'Rolling…', 'normal');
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
    state.rollTimer = null;

    const rolledValues = indices.map((index) => state.dice[index]);
    const rollScored = hasScoringCombination(rolledValues);

    if (!rollScored) {
      const lost = state.turnScore;
      state.pendingFarkleLoss = lost;
      state.turnScore = 0;
      state.phase = 'farkled';
      setMessage(
        lost > 0
          ? `Farkle! You lose the ${formatPoints(lost)} points banked this turn.`
          : 'Farkle! Better luck next turn.',
        'warning'
      );
      updateUI();
      announce(
        lost > 0
          ? `Farkle! You lose ${lost} points from this turn. Press Next Turn.`
          : 'Farkle! Press Next Turn.'
      );
      return;
    }

    state.phase = 'awaiting-keep';
    if (hotDice) {
      setMessage('Hot dice! All six dice rolled — pick a scoring combination to set aside.', 'success');
    } else if (indices.length === 1) {
      setMessage('Last die! Pick it if it scores, or bank your points.', 'normal');
    } else {
      setMessage('Pick a scoring combination to set aside. Then roll again or bank.', 'normal');
    }
    updateUI();
    announce(`Rolled ${rolledValues.join(', ')}. Pick dice to set aside.`);
  }, ROLL_ANIMATION_MS);
}

function toggleDie(index) {
  if (state.phase !== 'awaiting-keep' || state.isRolling) return;
  if (state.kept[index]) return;

  state.selected[index] = !state.selected[index];

  const selection = selectionInfo();
  if (selection.empty) {
    setMessage('Pick a scoring combination to set aside. Then roll again or bank.', 'normal');
  } else if (selection.valid) {
    setMessage(
      `Selected dice score ${formatPoints(selection.score)}. Roll again or bank your points.`,
      'normal'
    );
  } else {
    setMessage('That selection does not score. Choose only 1s, 5s, or valid combinations.', 'warning');
  }

  updateUI();

  const die = diceTray.children[index];
  if (die) die.focus({ preventScroll: true });

  announce(describeDie(index));
}

function bankPoints() {
  if (state.phase !== 'awaiting-keep' || state.isRolling) return;

  const selection = selectionInfo();
  if (!selection.empty && !selection.valid) return;

  const amount = state.turnScore + (selection.valid ? selection.score : 0);
  if (amount <= 0) return;

  state.total += amount;
  state.turnScore = 0;
  state.selected.fill(false);
  state.kept.fill(false);

  if (state.total >= GOAL) {
    setMessage(`Banked ${formatPoints(amount)} — you reached 10,000!`, 'success');
    endGame();
    return;
  }

  state.turn += 1;
  prepareNextTurn();
  setMessage(`Banked ${formatPoints(amount)}. Turn ${state.turn}: roll all six dice.`, 'success');
  updateUI();
  rollBtn.focus({ preventScroll: true });
  announce(`Banked ${amount} points. Total ${state.total}. Turn ${state.turn}.`);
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

function kindScore(face, count) {
  if (count === 3) return face === 1 ? 1000 : face * 100;
  if (count === 4) return 1000;
  if (count === 5) return 2000;
  if (count >= 6) return 3000;
  return 0;
}

// Returns the best total score for using ALL of the given dice as one or more
// scoring combinations, or 0 when the selection cannot be scored in full.
function scoreSelection(values) {
  if (values.length === 0) return 0;

  const counts = countFaces(values);
  const size = values.length;

  if (size === 6) {
    // Straight 1–6.
    if (counts.slice(1).every((count) => count === 1)) return 1500;

    const pairs = counts.filter((count) => count === 2).length;
    const triplets = counts.filter((count) => count === 3).length;

    if (pairs === 3) return 1500;
    if (triplets === 2) return 2500;
  }

  let total = 0;

  for (let face = 1; face <= 6; face += 1) {
    const count = counts[face];
    if (count === 0) continue;

    const options = [];

    if (count >= 3) options.push(kindScore(face, count));
    if (face === 1) options.push(count * 100);
    if (face === 5) options.push(count * 50);

    // This face's dice cannot all be accounted for in a scoring set.
    if (options.length === 0) return 0;

    total += Math.max(...options);
  }

  return total;
}

// A roll is safe (not a Farkle) when at least one non-empty subset of the
// rolled dice forms a valid scoring combination.
function hasScoringCombination(values) {
  const count = values.length;
  for (let mask = 1; mask < (1 << count); mask += 1) {
    const subset = [];
    for (let bit = 0; bit < count; bit += 1) {
      if (mask & (1 << bit)) subset.push(values[bit]);
    }
    if (scoreSelection(subset) > 0) return true;
  }
  return false;
}

function selectionInfo() {
  const values = [];
  let selectedCount = 0;

  state.selected.forEach((isSelected, index) => {
    if (isSelected && !state.kept[index]) {
      values.push(state.dice[index]);
      selectedCount += 1;
    }
  });

  if (selectedCount === 0) {
    return { empty: true, valid: false, score: 0 };
  }

  const score = scoreSelection(values);
  return { empty: false, valid: score > 0, score };
}

/* ------------------------------------------------------------
   Rendering
   ------------------------------------------------------------ */

function updateUI() {
  renderDice();
  renderHint();
  renderTurnStats();
  renderProgress();
  updateHud();
  updateControls();
}

function renderDice() {
  diceTray.innerHTML = '';

  const diceLocked = state.phase !== 'awaiting-keep' || state.isRolling;

  state.dice.forEach((value, index) => {
    const die = document.createElement('button');
    die.type = 'button';
    die.className = 'die';

    if (value === 0) die.classList.add('blank');
    if (state.kept[index]) die.classList.add('kept');
    if (state.selected[index] && !state.kept[index]) die.classList.add('selected');
    if (state.isRolling && !state.kept[index]) die.classList.add('rolling');

    die.disabled = diceLocked || state.kept[index];
    die.setAttribute('aria-pressed', String(Boolean(state.selected[index] && !state.kept[index])));
    die.setAttribute('aria-label', describeDie(index));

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
      badge.className = 'die-badge';
      badge.textContent = 'HELD';
      die.appendChild(badge);
    } else if (state.selected[index]) {
      const badge = document.createElement('span');
      badge.className = 'die-badge';
      badge.textContent = 'KEEP';
      die.appendChild(badge);
    }

    die.addEventListener('click', () => toggleDie(index));
    diceTray.appendChild(die);
  });
}

function describeDie(index) {
  const value = state.dice[index];
  const face = value === 0 ? 'not rolled' : `showing ${value}`;
  let extra = '';
  if (state.kept[index]) extra = ', held';
  else if (state.selected[index]) extra = ', selected';
  return `Die ${index + 1}, ${face}${extra}`;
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

    die.setAttribute('aria-label', describeDie(index));
  });
}

function setMessage(text, tone) {
  state.messageText = text;
  state.messageTone = tone || 'normal';
}

function renderHint() {
  hintEl.textContent = '';
  hintEl.className = 'hint';
  if (state.messageTone === 'warning') hintEl.classList.add('warning');
  if (state.messageTone === 'success') hintEl.classList.add('success');

  const sentences = state.messageText.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [state.messageText];
  sentences
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .forEach((sentence) => {
      const line = document.createElement('span');
      line.className = 'hint-line';
      line.textContent = sentence;
      hintEl.appendChild(line);
    });
}

function renderTurnStats() {
  const selection = selectionInfo();

  heldScoreEl.textContent = formatPoints(state.turnScore);

  if (selection.empty) {
    selectedScoreEl.textContent = '0';
    selectedScoreEl.classList.remove('invalid');
  } else if (selection.valid) {
    selectedScoreEl.textContent = formatPoints(selection.score);
    selectedScoreEl.classList.remove('invalid');
  } else {
    selectedScoreEl.textContent = '—';
    selectedScoreEl.classList.add('invalid');
  }

  const turnTotal = state.turnScore + (selection.valid ? selection.score : 0);
  turnTotalEl.textContent = formatPoints(turnTotal);
}

function renderProgress() {
  const percent = Math.min(100, (state.total / GOAL) * 100);
  progressFillEl.style.width = `${percent}%`;
  progressScoreEl.textContent = formatPoints(state.total);
}

function updateHud() {
  scoreEl.textContent = formatPoints(state.total);
  turnEl.textContent = String(state.turn);
  highScoreEl.textContent = state.highScore > 0 ? String(state.highScore) : '—';

  const remaining = state.dice
    .map((_, index) => index)
    .filter((index) => !state.kept[index]).length;
  diceLeftEl.textContent = `${remaining} of ${DICE_COUNT} dice in play`;
}

function updateControls() {
  const selection = selectionInfo();
  const canRollAgain = state.phase === 'awaiting-keep' && !state.isRolling && selection.valid;
  const canBankSelection = selection.valid || (selection.empty && state.turnScore > 0);
  const canBank = state.phase === 'awaiting-keep' && !state.isRolling && canBankSelection;

  rollBtn.disabled = true;
  bankBtn.disabled = true;

  switch (state.phase) {
    case 'ready':
      rollBtn.textContent = 'Roll Dice';
      rollBtn.disabled = false;
      break;
    case 'rolling':
      rollBtn.textContent = 'Rolling…';
      break;
    case 'awaiting-keep':
      rollBtn.textContent = 'Roll Again';
      rollBtn.disabled = !canRollAgain;
      bankBtn.disabled = !canBank;
      break;
    case 'farkled':
      rollBtn.textContent = 'Next Turn';
      rollBtn.disabled = false;
      break;
    case 'over':
      rollBtn.textContent = 'Game Over';
      break;
    default:
      break;
  }
}

/* ------------------------------------------------------------
   Score distribution (turns to reach 10,000)
   ------------------------------------------------------------ */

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
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(target, 1)));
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

function renderScoreDistribution(currentTurns) {
  const scores = state.scoreHistory;
  const lowest = Math.min(currentTurns, ...scores);
  const highest = Math.max(currentTurns, ...scores);
  const bucketSize = chooseScoreBucketSize(lowest, highest, maxScoreChartBuckets());
  const counts = new Map();

  for (const turns of scores) {
    const bucket = Math.floor(turns / bucketSize) * bucketSize;
    counts.set(bucket, (counts.get(bucket) || 0) + 1);
  }

  const currentBucket = Math.floor(currentTurns / bucketSize) * bucketSize;
  const first = Math.floor(lowest / bucketSize) * bucketSize;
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
    const rangeLabel = bucketSize === 1 ? `${bucket} turn${bucket === 1 ? '' : 's'}` : `${bucket}–${rangeEnd} turns`;

    const column = document.createElement('div');
    column.className = 'chart-col';
    if (isCurrent) column.classList.add('current');

    const barArea = document.createElement('div');
    barArea.className = 'chart-bar-area';
    barArea.title = `${rangeLabel}: ${count} game${count === 1 ? '' : 's'} (${percent}%)`;

    if (count > 0) {
      const bar = document.createElement('div');
      bar.className = 'chart-bar';
      bar.style.height = `${Math.max(4, (count / peak) * 100)}%`;

      const label = document.createElement('span');
      label.className = 'chart-bar-label';
      label.textContent = `${percent}%`;
      bar.appendChild(label);

      barArea.appendChild(bar);
      summary.push(`${rangeLabel}: ${count} (${percent}%)`);
    }

    column.appendChild(barArea);

    const tick = document.createElement('span');
    tick.className = 'chart-tick';
    tick.textContent = String(bucket);
    column.appendChild(tick);

    scoreChartPlotEl.appendChild(column);
  }

  const currentLabel = `This game: ${currentTurns} turn${currentTurns === 1 ? '' : 's'}.`;
  scoreChartPlotEl.setAttribute(
    'aria-label',
    summary.length
      ? `Score distribution by turns to reach 10,000 across ${scores.length} game${scores.length === 1 ? '' : 's'}. ${summary.join('. ')}. ${currentLabel}`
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
      .filter((value) => Number.isFinite(value) && value >= 1)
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
   Formatting & motion helpers
   ------------------------------------------------------------ */

function formatPoints(value) {
  return Number(value).toLocaleString('en-US');
}

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/* ------------------------------------------------------------
   Confetti — adapted from helicopter-game
   ------------------------------------------------------------ */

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
