const BOARD_SIZE = 9;
const MINE_COUNT = 10;
const LONG_PRESS_DURATION = 500;
const BEST_KEY = 'minesweeper.best-time';
const HISTORY_KEY = 'minesweeper.score-history';
const HISTORY_LIMIT = 200;
const CHART_MAX_BUCKETS = 16;
const CHART_MAX_TICKS = 7;
const MIN_BUCKET_SECONDS = 1;

let board = [];
let gameOver = false;
let firstClick = true;
let timer = 0;
let timerInterval = null;
let cellTapState = [];
let bestTime = loadBestTime();
let scoreHistory = loadScoreHistory();

if (!scoreHistory.length && bestTime !== null) {
  // Preserve the known best result as the first point in the distribution.
  scoreHistory = [Math.round(bestTime)];
}

const boardEl = document.getElementById('board');
const minesLeftEl = document.getElementById('mines-left');
const timerEl = document.getElementById('timer');
const faceBtn = document.getElementById('face-btn');
const overlayEl = document.getElementById('overlay');
const finalScoreEl = document.getElementById('final-score');
const finalBestEl = document.getElementById('final-best');
const recordMessageEl = document.getElementById('record-message');
const scoreChartGamesEl = document.getElementById('score-chart-games');
const scoreChartPlotEl = document.getElementById('score-chart-plot');
const overlayNewGameBtn = document.getElementById('overlay-new-game');

function formatTime(seconds) {
  const totalSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function loadBestTime() {
  try {
    const saved = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(saved) && saved > 0 ? saved : null;
  } catch (error) {
    return null;
  }
}

function saveBestTime(seconds) {
  try {
    localStorage.setItem(BEST_KEY, String(seconds));
  } catch (error) {
    // Storage can be unavailable; the game still works for this session.
  }
}

function loadScoreHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value) => Number.isFinite(value) && value >= 0)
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
    // Storage can be unavailable; the game still works for this session.
  }
}

function recordScore(score) {
  scoreHistory.push(Math.round(score));
  if (scoreHistory.length > HISTORY_LIMIT) {
    scoreHistory = scoreHistory.slice(-HISTORY_LIMIT);
  }
  saveScoreHistory();
}

function init() {
  board = [];
  gameOver = false;
  firstClick = true;
  timer = 0;
  
  clearInterval(timerInterval);
  timerInterval = null;
  timerEl.textContent = '000';
  minesLeftEl.textContent = MINE_COUNT.toString().padStart(3, '0');
  faceBtn.textContent = '🙂';
  overlayEl.hidden = true;
  recordMessageEl.hidden = true;
  removeConfetti();
  
  // Create empty board
  for (let i = 0; i < BOARD_SIZE; i++) {
    board[i] = [];
    for (let j = 0; j < BOARD_SIZE; j++) {
      board[i][j] = { mine: false, revealed: false, flagged: false, count: 0 };
    }
  }
  
  // Track which cells have been flagged once (first tap) and are ready to be revealed (second tap)
  // This is separate from the board state so renderBoard doesn't destroy it
  cellTapState = [];
  for (let i = 0; i < BOARD_SIZE; i++) {
    cellTapState[i] = [];
    for (let j = 0; j < BOARD_SIZE; j++) {
      cellTapState[i][j] = 0; // 0 = no taps, 1 = flagged (waiting for reveal tap)
    }
  }
  
  renderBoard();
  updateMineCount();
  updateStatus();
}

function placeMines(excludeRow, excludeCol) {
  let placed = 0;
  let attempts = 0;
  
  while (placed < MINE_COUNT && attempts < 1000) {
    const row = Math.floor(Math.random() * BOARD_SIZE);
    const col = Math.floor(Math.random() * BOARD_SIZE);
    
    // Don't place on first click or adjacent
    if (Math.abs(row - excludeRow) <= 1 && Math.abs(col - excludeCol) <= 1) {
      attempts++;
      continue;
    }
    
    if (!board[row][col].mine) {
      board[row][col].mine = true;
      placed++;
    }
    attempts++;
  }
  
  // Fallback: if we couldn't place all mines, place them randomly
  if (placed < MINE_COUNT) {
    for (let i = 0; i < BOARD_SIZE && placed < MINE_COUNT; i++) {
      for (let j = 0; j < BOARD_SIZE && placed < MINE_COUNT; j++) {
        if (!board[i][j].mine && !(i === excludeRow && j === excludeCol)) {
          board[i][j].mine = true;
          placed++;
        }
      }
    }
  }
  
  // Calculate counts
  for (let i = 0; i < BOARD_SIZE; i++) {
    for (let j = 0; j < BOARD_SIZE; j++) {
      if (!board[i][j].mine) {
        let count = 0;
        for (let di = -1; di <= 1; di++) {
          for (let dj = -1; dj <= 1; dj++) {
            const ni = i + di;
            const nj = j + dj;
            if (ni >= 0 && ni < BOARD_SIZE && nj >= 0 && nj < BOARD_SIZE && board[ni][nj].mine) {
              count++;
            }
          }
        }
        board[i][j].count = count;
      }
    }
  }
}

function renderBoard() {
  boardEl.innerHTML = '';
  
  for (let i = 0; i < BOARD_SIZE; i++) {
    for (let j = 0; j < BOARD_SIZE; j++) {
      const cell = document.createElement('div');
      cell.className = 'cell' + (board[i][j].revealed ? ' revealed' : ' hidden');
      cell.dataset.row = i;
      cell.dataset.col = j;
      
      const content = document.createElement('div');
      content.className = 'cell-content';
      
      if (board[i][j].flagged) {
        content.textContent = '🚩';
      } else if (board[i][j].revealed) {
        if (board[i][j].mine) {
          cell.classList.add('mine');
          content.textContent = '💣';
        } else if (board[i][j].count > 0) {
          content.textContent = board[i][j].count;
          content.dataset.count = board[i][j].count;
        }
      }
      
      cell.appendChild(content);
      
      // Click handler: first tap flags, second tap reveals
      cell.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        
        if (board[i][j].revealed) return;
        if (gameOver) return;
        
        if (cellTapState[i][j] === 0) {
          // First tap - flag the cell
          toggleFlag(i, j);
          cellTapState[i][j] = 1;
        } else if (cellTapState[i][j] === 1) {
          // Second tap - unflag and reveal
          toggleFlag(i, j);
          cellTapState[i][j] = 0;
          handleClick(i, j);
        }
      });
      
      // Right click to flag (desktop alternative)
      cell.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!board[i][j].revealed) {
          cellTapState[i][j] = 1;
          toggleFlag(i, j);
        }
      });
      
      // Touch controls: first touch flags, second touch reveals
      let touchHandled = false;
      
      cell.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        touchHandled = true;
      }, { passive: false });
      
      cell.addEventListener('touchend', (e) => {
        e.preventDefault();
        e.stopPropagation();
        
        if (board[i][j].revealed || gameOver) return;
        
        if (cellTapState[i][j] === 0) {
          // First touch - flag the cell
          toggleFlag(i, j);
          cellTapState[i][j] = 1;
        } else if (cellTapState[i][j] === 1) {
          // Second touch - unflag and reveal
          toggleFlag(i, j);
          cellTapState[i][j] = 0;
          handleClick(i, j);
        }
      }, { passive: false });
      
      // Prevent scrolling
      cell.addEventListener('touchmove', (e) => {
        e.preventDefault();
      }, { passive: false });
      
      boardEl.appendChild(cell);
    }
  }
}

function toggleFlag(row, col) {
  if (gameOver || board[row][col].revealed) return;
  
  board[row][col].flagged = !board[row][col].flagged;
  
  // Update just this cell's appearance without full re-render
  const cell = boardEl.querySelector(`[data-row="${row}"][data-col="${col}"]`);
  if (cell) {
    const content = cell.querySelector('.cell-content');
    if (board[row][col].flagged) {
      content.textContent = '🚩';
    } else {
      content.textContent = '';
    }
  }
  
  updateMineCount();
  updateStatus();

  if (!gameOver && checkWin()) {
    winGame();
  }
}

function updateMineCount() {
  const flags = board.flat().filter(c => c.flagged).length;
  minesLeftEl.textContent = (MINE_COUNT - flags).toString().padStart(3, '0');
  updateStatus();
}

function startTimer() {
  if (timerInterval) return;
  timerInterval = setInterval(() => {
    timer++;
    timerEl.textContent = timer.toString().padStart(3, '0');
    updateStatus();
  }, 1000);
}

function updateStatus() {
  const instructions = document.getElementById('instructions-text');
  if (!instructions) return;
  
  if (gameOver) {
    instructions.innerHTML = '<strong>Tap</strong> the smiley to play again.';
  } else {
    instructions.innerHTML = '<strong>Tap</strong> to flag. <strong>Double tap</strong> to reveal.';
  }
}

function handleClick(row, col) {
  if (gameOver || board[row][col].revealed || board[row][col].flagged) return;
  
  if (firstClick) {
    placeMines(row, col);
    firstClick = false;
    startTimer();
  }
  
  if (board[row][col].mine) {
    gameOver = true;
    clearInterval(timerInterval);
    timerInterval = null;
    revealAll();
    faceBtn.textContent = '😵';
    updateStatus();
    return;
  }
  
  revealCell(row, col);
  renderBoard();
  updateStatus();
  
  if (checkWin()) {
    winGame();
  }
}

function winGame() {
  gameOver = true;
  faceBtn.textContent = '😎';
  clearInterval(timerInterval);
  timerInterval = null;
  updateStatus();
  finishGame();
}

function bucketCountFor(min, max, step) {
  return Math.floor(max / step) - Math.floor(min / step) + 1;
}

function chooseBucketSize(min, max) {
  const span = Math.max(MIN_BUCKET_SECONDS, max - min);
  const target = span / Math.max(1, CHART_MAX_BUCKETS - 1);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const candidates = [1, 2, 5, 10]
    .map((multiple) => Math.max(MIN_BUCKET_SECONDS, multiple * magnitude))
    .filter((step, index, list) => list.indexOf(step) === index)
    .sort((a, b) => a - b);

  for (const step of candidates) {
    if (step >= target && bucketCountFor(min, max, step) <= CHART_MAX_BUCKETS) {
      return step;
    }
  }

  let step = candidates[candidates.length - 1];
  while (bucketCountFor(min, max, step) > CHART_MAX_BUCKETS) {
    step *= 2;
  }
  return step;
}

function renderScoreDistribution(currentScore) {
  const scores = scoreHistory;
  scoreChartGamesEl.textContent = `${scores.length} game${scores.length === 1 ? '' : 's'}`;
  scoreChartPlotEl.innerHTML = '';

  if (!scores.length) {
    scoreChartPlotEl.setAttribute(
      'aria-label',
      'Score distribution. No games recorded yet.'
    );
    return;
  }

  const lowest = Math.min(...scores);
  const highest = Math.max(...scores);
  const step = chooseBucketSize(lowest, highest);
  const first = Math.floor(lowest / step) * step;
  const last = Math.floor(highest / step) * step;
  const currentBucket = Math.floor(currentScore / step) * step;

  const counts = new Map();
  for (const score of scores) {
    const bucket = Math.floor(score / step) * step;
    counts.set(bucket, (counts.get(bucket) || 0) + 1);
  }

  const peak = Math.max(1, ...counts.values());
  const total = scores.length;
  const summary = [];
  const bucketTotal = Math.round((last - first) / step) + 1;
  const tickStride = Math.ceil(bucketTotal / CHART_MAX_TICKS);
  let bucketIndex = 0;
  scoreChartPlotEl.classList.toggle('is-dense', bucketTotal > 10);

  for (let bucket = first; bucket <= last; bucket += step) {
    const count = counts.get(bucket) || 0;
    const percent = Math.round((count / total) * 100);

    const column = document.createElement('div');
    column.className = 'chart-col';
    if (bucket === currentBucket) column.classList.add('current');

    const barArea = document.createElement('div');
    barArea.className = 'chart-bar-area';
    barArea.title = `${formatTime(bucket)}–${formatTime(bucket + step)}: ${count} game${count === 1 ? '' : 's'} (${percent}%)`;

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
        `${formatTime(bucket)} to ${formatTime(bucket + step)}: ${count} (${percent}%)`
      );
    }

    column.appendChild(barArea);

    const isLast = bucketIndex === bucketTotal - 1;
    const showTick =
      bucketIndex === 0 ||
      isLast ||
      (tickStride === 1
        ? true
        : bucketIndex % tickStride === 0 &&
          bucketTotal - 1 - bucketIndex >= tickStride);
    if (showTick) {
      const tick = document.createElement('span');
      tick.className = 'chart-tick';
      tick.textContent = formatTime(bucket);
      column.appendChild(tick);
    }

    scoreChartPlotEl.appendChild(column);
    bucketIndex += 1;
  }

  scoreChartPlotEl.setAttribute(
    'aria-label',
    `Score distribution across ${scores.length} game${scores.length === 1 ? '' : 's'}. ${summary.join('. ')}.`
  );
}

function finishGame() {
  const score = timer;
  const previousBest = bestTime;
  const isNewBest = previousBest === null || score < previousBest;

  if (isNewBest) {
    bestTime = score;
    saveBestTime(score);
  }

  recordScore(score);
  renderScoreDistribution(score);

  finalScoreEl.textContent = formatTime(score);
  finalBestEl.textContent = formatTime(bestTime === null ? score : bestTime);
  const showConfetti = isNewBest && previousBest !== null;
  recordMessageEl.hidden = !showConfetti;

  overlayEl.hidden = false;
  window.requestAnimationFrame(() => overlayNewGameBtn.focus());
  if (showConfetti) launchConfetti();
}

function launchConfetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const colors = ['#e8c77a', '#f7e2ad', '#c0392b', '#27ae60', '#3b82f6', '#e91e63', '#f39c12'];
  const confettiCount = 70;

  for (let i = 0; i < confettiCount; i += 1) {
    const confetti = document.createElement('div');
    confetti.className = 'confetti';
    confetti.style.left = `${Math.random() * 100}vw`;
    confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
    confetti.style.transform = `rotate(${Math.random() * 360}deg)`;
    confetti.style.animationDelay = `${Math.random() * 0.5}s`;
    confetti.style.animationDuration = `${2 + Math.random() * 2}s`;
    const size = 6 + Math.random() * 8;
    confetti.style.width = `${size}px`;
    confetti.style.height = `${size}px`;
    confetti.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
    document.body.appendChild(confetti);

    window.setTimeout(() => confetti.remove(), 4200);
  }
}

function removeConfetti() {
  document.querySelectorAll('.confetti').forEach((el) => el.remove());
}

function revealCell(row, col) {
  if (row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) return;
  if (board[row][col].revealed || board[row][col].flagged) return;
  
  board[row][col].revealed = true;
  
  if (board[row][col].count === 0) {
    // Reveal all adjacent empty cells
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        if (di !== 0 || dj !== 0) {
          revealCell(row + di, col + dj);
        }
      }
    }
  }
}

function revealAll() {
  for (let i = 0; i < BOARD_SIZE; i++) {
    for (let j = 0; j < BOARD_SIZE; j++) {
      if (board[i][j].mine) {
        board[i][j].revealed = true;
      }
    }
  }
  renderBoard();
  updateStatus();
}

function checkWin() {
  for (let i = 0; i < BOARD_SIZE; i++) {
    for (let j = 0; j < BOARD_SIZE; j++) {
      const cell = board[i][j];
      if (cell.mine ? !cell.flagged : !cell.revealed) {
        return false;
      }
    }
  }
  return true;
}

faceBtn.addEventListener('click', init);
overlayNewGameBtn.addEventListener('click', init);

init();