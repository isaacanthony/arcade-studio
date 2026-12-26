(() => {
  "use strict";

  const SIZE = 4;
  const BEST_KEY = "2048.best-tile";
  const HISTORY_KEY = "2048.score-history";
  const PAUSED_KEY = "2048.paused";
  const PAUSED_STATE_KEY = "2048.paused-game";
  const HISTORY_LIMIT = 200;
  const CHART_COMPACT_AFTER = 9;
  const MOVE_MS = 110;
  const START_TILES = 2;
  const WIN_TILE = 2048;
  const GAME_OVER_DELAY_MS = 450;
  const WIN_BANNER_MS = 3200;

  const appEl = document.getElementById("app");
  const boardEl = document.getElementById("board");
  const gridBgEl = document.getElementById("grid-bg");
  const tilesEl = document.getElementById("tiles");
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const statusEl = document.getElementById("status");
  const overlayEl = document.getElementById("overlay");
  const overlayPanelEl = overlayEl.querySelector(".overlay-panel");
  const overlayEyebrowEl = document.getElementById("overlay-eyebrow");
  const overlayTitleEl = document.getElementById("overlay-title");
  const finalScoreEl = document.getElementById("final-score");
  const finalBestEl = document.getElementById("final-best");
  const recordMessageEl = document.getElementById("record-message");
  const scoreChartEl = document.getElementById("score-chart");
  const scoreChartGamesEl = document.getElementById("score-chart-games");
  const scoreChartPlotEl = document.getElementById("score-chart-plot");
  const overlayActionBtn = document.getElementById("overlay-action");
  const pauseBtn = document.getElementById("pause-button");
  const winBannerEl = document.getElementById("win-banner");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Lines are ordered from the edge tiles move toward to the far edge.
  const LINES = buildLines();

  let board = createEmptyBoard();
  let nextTileId = 1;
  let currentScore = 0;
  let bestTile = loadBestTile();
  let scoreHistory = loadScoreHistory();
  let gameStartBest = bestTile;
  let gameHadHistory = bestTile !== null || scoreHistory.length > 0;
  let isAnimating = false;
  let gameOver = false;
  let paused = false;
  let pauseRequested = false;
  let reached2048 = false;
  let moveTimer = 0;
  let winBannerTimer = 0;
  let gameOverTimer = 0;
  let pointerState = null;
  let queuedDirection = null;

  /* ----------------------------------------------------------
     State & persistence
     ---------------------------------------------------------- */

  function createEmptyBoard() {
    return Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
  }

  function buildLines() {
    const lines = { left: [], right: [], up: [], down: [] };
    for (let index = 0; index < SIZE; index += 1) {
      lines.left.push(
        Array.from({ length: SIZE }, (_, col) => ({ row: index, col })),
      );
      lines.right.push(
        Array.from({ length: SIZE }, (_, step) => ({
          row: index,
          col: SIZE - 1 - step,
        })),
      );
      lines.up.push(
        Array.from({ length: SIZE }, (_, row) => ({ row, col: index })),
      );
      lines.down.push(
        Array.from({ length: SIZE }, (_, step) => ({
          row: SIZE - 1 - step,
          col: index,
        })),
      );
    }
    return lines;
  }

  function isValidTile(value) {
    return (
      Number.isInteger(value) &&
      value >= 2 &&
      Number.isInteger(Math.log2(value))
    );
  }

  function loadBestTile() {
    try {
      const saved = Number(localStorage.getItem(BEST_KEY));
      return isValidTile(saved) ? saved : null;
    } catch (error) {
      return null;
    }
  }

  function saveBestTile(value) {
    try {
      localStorage.setItem(BEST_KEY, String(value));
    } catch (error) {
      // Storage can be unavailable; the game still works for this session.
    }
  }

  function syncBestTile(value) {
    if (bestTile === null || value > bestTile) {
      bestTile = value;
      saveBestTile(bestTile);
      return true;
    }
    return false;
  }

  function loadScoreHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((value) => isValidTile(value))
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

  function recordScore(value) {
    scoreHistory.push(value);
    if (scoreHistory.length > HISTORY_LIMIT) {
      scoreHistory = scoreHistory.slice(-HISTORY_LIMIT);
    }
    saveScoreHistory();
  }

  function clearPausedGame() {
    try {
      localStorage.removeItem(PAUSED_KEY);
      localStorage.removeItem(PAUSED_STATE_KEY);
    } catch (error) {
      // Storage can be unavailable; nothing else to clear.
    }
  }

  function savePausedGame() {
    const state = {
      board: board.map((row) => row.map((tile) => (tile ? tile.value : null))),
      score: currentScore,
      reached2048,
      gameStartBest,
      gameHadHistory,
    };
    try {
      localStorage.setItem(PAUSED_STATE_KEY, JSON.stringify(state));
      localStorage.setItem(PAUSED_KEY, "true");
    } catch (error) {
      // Pausing still works for this session if storage is unavailable.
    }
  }

  function isValidBoardSnapshot(value) {
    return (
      Array.isArray(value) &&
      value.length === SIZE &&
      value.every(
        (row) =>
          Array.isArray(row) &&
          row.length === SIZE &&
          row.every((cell) => cell === null || isValidTile(cell)),
      )
    );
  }

  function isValidPausedState(state) {
    return (
      state !== null &&
      typeof state === "object" &&
      isValidBoardSnapshot(state.board) &&
      isValidTile(state.score) &&
      typeof state.reached2048 === "boolean" &&
      (state.gameStartBest === null || isValidTile(state.gameStartBest)) &&
      typeof state.gameHadHistory === "boolean" &&
      state.board.some((row) => row.some((cell) => cell !== null))
    );
  }

  function loadPausedGame() {
    try {
      if (localStorage.getItem(PAUSED_KEY) !== "true") return null;
      const raw = localStorage.getItem(PAUSED_STATE_KEY);
      if (!raw) {
        clearPausedGame();
        return null;
      }
      const parsed = JSON.parse(raw);
      if (!isValidPausedState(parsed)) {
        clearPausedGame();
        return null;
      }
      return parsed;
    } catch (error) {
      clearPausedGame();
      return null;
    }
  }

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function formatScore(value) {
    return String(value);
  }

  function formatCompact(value) {
    if (value >= 1000000) {
      return `${(value / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
    }
    if (value >= 1000) {
      return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    }
    return String(value);
  }

  // Score is the highest tile currently on the board. Best is the highest
  // tile ever reached, saved to storage as soon as it improves on the record.
  function displayedBestTile() {
    return Math.max(bestTile === null ? 0 : bestTile, currentScore);
  }

  function updateScoreDisplay() {
    const text = formatScore(currentScore);
    if (scoreEl.textContent !== text) scoreEl.textContent = text;
  }

  function updateBestDisplay() {
    const best = displayedBestTile();
    const text = best > 0 ? formatScore(best) : "—";
    if (bestEl.textContent !== text) bestEl.textContent = text;
  }

  function highestTileValue() {
    let highest = 0;
    for (const row of board) {
      for (const tile of row) {
        if (tile && tile.value > highest) highest = tile.value;
      }
    }
    return highest;
  }

  function updateBoardLabel() {
    const highest = highestTileValue();
    boardEl.setAttribute(
      "aria-label",
      `2048 board. Score ${currentScore}. Best tile ${displayedBestTile() || "none"}. Highest tile ${highest || "none"}. Swipe or use arrow keys to move the tiles.`,
    );
  }

  /* ----------------------------------------------------------
     Layout
     ---------------------------------------------------------- */

  function updateCellSize() {
    const rect = tilesEl.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(gridBgEl).columnGap) || 0;
    const cell = Math.max(0, (rect.width - gap * (SIZE - 1)) / SIZE);
    if (cell > 0) tilesEl.style.setProperty("--cell", `${cell}px`);
  }

  /* ----------------------------------------------------------
     Tiles
     ---------------------------------------------------------- */

  function setTilePosition(tile) {
    tile.el.style.setProperty("--x", tile.col);
    tile.el.style.setProperty("--y", tile.row);
  }

  function addTile(value, row, col, animate) {
    const tile = { id: nextTileId, value, row, col, el: null };
    nextTileId += 1;

    const el = document.createElement("div");
    el.className = "tile";
    el.dataset.value = String(value);
    el.dataset.len = String(value).length;
    if (value > WIN_TILE) el.classList.add("tile-super");
    el.style.setProperty("--x", col);
    el.style.setProperty("--y", row);

    const inner = document.createElement("span");
    inner.className = "tile-inner";
    inner.textContent = String(value);
    el.appendChild(inner);
    tilesEl.appendChild(el);

    tile.el = el;
    board[row][col] = tile;

    if (animate && !reduceMotion.matches && typeof inner.animate === "function") {
      inner.animate(
        [
          { transform: "scale(0.2)", opacity: 0 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 150, easing: "ease-out" },
      );
    }

    return tile;
  }

  function updateTileFace(tile) {
    const value = String(tile.value);
    tile.el.dataset.value = value;
    tile.el.dataset.len = String(value.length);
    tile.el.classList.toggle("tile-super", tile.value > WIN_TILE);
    const inner = tile.el.querySelector(".tile-inner");
    if (inner) inner.textContent = value;
  }

  function popTile(tile) {
    if (reduceMotion.matches || !tile.el) return;
    const inner = tile.el.querySelector(".tile-inner");
    if (!inner || typeof inner.animate !== "function") return;
    inner.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.18)", offset: 0.45 },
        { transform: "scale(1)" },
      ],
      { duration: 180, easing: "ease-out" },
    );
  }

  function spawnRandomTile() {
    const empty = [];
    for (let row = 0; row < SIZE; row += 1) {
      for (let col = 0; col < SIZE; col += 1) {
        if (!board[row][col]) empty.push({ row, col });
      }
    }
    if (!empty.length) return null;
    const spot = empty[Math.floor(Math.random() * empty.length)];
    const value = Math.random() < 0.9 ? 2 : 4;
    return addTile(value, spot.row, spot.col, true);
  }

  /* ----------------------------------------------------------
     Move logic
     ---------------------------------------------------------- */

  function planMove(direction) {
    const newBoard = createEmptyBoard();
    const slides = [];
    const merges = [];
    let moved = false;

    for (const line of LINES[direction]) {
      const lineTiles = [];
      for (const pos of line) {
        const tile = board[pos.row][pos.col];
        if (tile) lineTiles.push(tile);
      }

      let targetIndex = 0;
      let index = 0;
      while (index < lineTiles.length) {
        const tile = lineTiles[index];
        const next = lineTiles[index + 1];
        const target = line[targetIndex];

        if (next && next.value === tile.value) {
          const mergedValue = tile.value * 2;
          tile.row = target.row;
          tile.col = target.col;
          tile.value = mergedValue;
          next.row = target.row;
          next.col = target.col;
          newBoard[target.row][target.col] = tile;
          slides.push(tile, next);
          merges.push({ tile, absorbed: next });
          moved = true;
          index += 2;
        } else {
          if (tile.row !== target.row || tile.col !== target.col) moved = true;
          tile.row = target.row;
          tile.col = target.col;
          newBoard[target.row][target.col] = tile;
          slides.push(tile);
          index += 1;
        }
        targetIndex += 1;
      }
    }

    return { newBoard, slides, merges, moved };
  }

  function hasMoves() {
    for (let row = 0; row < SIZE; row += 1) {
      for (let col = 0; col < SIZE; col += 1) {
        const tile = board[row][col];
        if (!tile) return true;
        const right = col + 1 < SIZE ? board[row][col + 1] : null;
        if (right && right.value === tile.value) return true;
        const down = row + 1 < SIZE ? board[row + 1][col] : null;
        if (down && down.value === tile.value) return true;
      }
    }
    return false;
  }

  function handleMove(direction) {
    if (paused || gameOver || !overlayEl.hidden) return;
    if (isAnimating) {
      // Keep rapid swipes responsive: replay the latest direction once the
      // current slide settles instead of dropping the gesture.
      queuedDirection = direction;
      return;
    }
    const plan = planMove(direction);
    if (!plan.moved) return;

    isAnimating = true;
    board = plan.newBoard;
    for (const tile of plan.slides) setTilePosition(tile);

    const delay = reduceMotion.matches ? 0 : MOVE_MS;
    moveTimer = window.setTimeout(() => {
      moveTimer = 0;
      finishMove(plan);
    }, delay);
  }

  function finishMove(plan) {
    for (const merge of plan.merges) {
      if (merge.absorbed.el) {
        merge.absorbed.el.remove();
        merge.absorbed.el = null;
      }
      if (merge.tile.el) {
        updateTileFace(merge.tile);
        popTile(merge.tile);
      }
    }

    spawnRandomTile();
    currentScore = highestTileValue();
    syncBestTile(currentScore);
    updateScoreDisplay();
    updateBestDisplay();
    updateBoardLabel();

    if (currentScore >= WIN_TILE && !reached2048) {
      reached2048 = true;
      showWinBanner();
    }

    isAnimating = false;

    if (!hasMoves()) {
      endGame();
      return;
    }

    if (pauseRequested) {
      pauseGame();
      return;
    }

    if (queuedDirection) {
      const nextDirection = queuedDirection;
      queuedDirection = null;
      handleMove(nextDirection);
    }
  }

  /* ----------------------------------------------------------
     2048 milestone banner
     ---------------------------------------------------------- */

  function showWinBanner() {
    if (winBannerTimer) {
      window.clearTimeout(winBannerTimer);
      winBannerTimer = 0;
    }
    winBannerEl.hidden = false;
    winBannerEl.classList.remove("is-visible");
    void winBannerEl.offsetWidth;
    winBannerEl.classList.add("is-visible");
    setStatus("You reached 2048! Keep going for a higher tile.");
    winBannerTimer = window.setTimeout(() => {
      winBannerTimer = 0;
      hideWinBanner();
    }, WIN_BANNER_MS);
  }

  function hideWinBanner() {
    if (winBannerTimer) {
      window.clearTimeout(winBannerTimer);
      winBannerTimer = 0;
    }
    winBannerEl.hidden = true;
    winBannerEl.classList.remove("is-visible");
  }

  /* ----------------------------------------------------------
     Score distribution & game over
     ---------------------------------------------------------- */

  function renderScoreDistribution(currentScore) {
    const scores = scoreHistory;
    scoreChartGamesEl.textContent = `${scores.length} game${scores.length === 1 ? "" : "s"}`;
    scoreChartPlotEl.innerHTML = "";

    if (!scores.length) {
      scoreChartPlotEl.setAttribute(
        "aria-label",
        "Score distribution. No games recorded yet.",
      );
      return;
    }

    // Recorded scores are all powers of two, so the distribution uses a
    // base-2 log scale: one bar per tile value (2, 4, 8, 16, ... 2048).
    const lowestExponent = Math.round(Math.log2(Math.min(...scores)));
    const highestExponent = Math.round(Math.log2(Math.max(...scores)));
    const columnTotal = highestExponent - lowestExponent + 1;
    const compact = columnTotal > CHART_COMPACT_AFTER;

    const counts = new Map();
    for (const value of scores) {
      counts.set(value, (counts.get(value) || 0) + 1);
    }

    const peak = Math.max(1, ...counts.values());
    const total = scores.length;
    const summary = [];
    scoreChartPlotEl.classList.toggle("is-dense", compact);

    for (
      let exponent = lowestExponent;
      exponent <= highestExponent;
      exponent += 1
    ) {
      const value = 2 ** exponent;
      const count = counts.get(value) || 0;
      const percent = Math.round((count / total) * 100);

      const column = document.createElement("div");
      column.className = "chart-col";
      if (value === currentScore) column.classList.add("current");

      const barArea = document.createElement("div");
      barArea.className = "chart-bar-area";
      barArea.title = `${formatScore(value)}: ${count} game${count === 1 ? "" : "s"} (${percent}%)`;

      if (count > 0) {
        const bar = document.createElement("div");
        bar.className = "chart-bar";
        bar.style.height = `${Math.max(4, (count / peak) * 100)}%`;

        const label = document.createElement("span");
        label.className = "chart-bar-label";
        label.textContent = `${percent}%`;
        bar.appendChild(label);

        barArea.appendChild(bar);
        summary.push(`${formatScore(value)}: ${count} (${percent}%)`);
      }

      column.appendChild(barArea);

      const tick = document.createElement("span");
      tick.className = "chart-tick";
      tick.textContent = compact ? formatCompact(value) : formatScore(value);
      column.appendChild(tick);

      scoreChartPlotEl.appendChild(column);
    }

    scoreChartPlotEl.setAttribute(
      "aria-label",
      `Score distribution across ${scores.length} game${scores.length === 1 ? "" : "s"}. ${summary.join(". ")}.`,
    );
  }

  function endGame() {
    if (gameOver) return;
    gameOver = true;
    pauseRequested = false;
    queuedDirection = null;
    hideWinBanner();

    const highest = highestTileValue();
    const hadHistory = gameHadHistory;
    const isNewBest =
      hadHistory && (gameStartBest === null || highest > gameStartBest);

    currentScore = highest;
    syncBestTile(highest);
    updateScoreDisplay();
    updateBestDisplay();

    recordScore(highest);
    renderScoreDistribution(highest);

    overlayEyebrowEl.hidden = false;
    overlayEyebrowEl.textContent = "No moves left";
    overlayTitleEl.textContent = "Game Over";
    finalScoreEl.textContent = formatScore(highest);
    finalBestEl.textContent = formatScore(displayedBestTile());
    recordMessageEl.textContent = isNewBest ? "New High Score" : "";
    recordMessageEl.hidden = !isNewBest;
    scoreChartEl.hidden = false;
    overlayPanelEl.classList.remove("is-paused");
    overlayActionBtn.textContent = "New Game";
    setStatus(
      `No moves left. Game over. Score ${highest}. Best tile ${displayedBestTile()}.`,
    );

    // A game only earns confetti when it beats a best that existed before it
    // started; a first-ever game establishes the baseline silently.
    const showConfetti = isNewBest && hadHistory;

    if (gameOverTimer) {
      window.clearTimeout(gameOverTimer);
      gameOverTimer = 0;
    }
    gameOverTimer = window.setTimeout(() => {
      gameOverTimer = 0;
      if (gameOver) showGameOver(showConfetti);
    }, reduceMotion.matches ? 0 : GAME_OVER_DELAY_MS);
  }

  function showGameOver(withConfetti) {
    overlayEl.hidden = false;
    document.documentElement.classList.add("game-over");
    appEl.inert = true;
    window.requestAnimationFrame(() =>
      overlayActionBtn.focus({ preventScroll: true }),
    );
    if (withConfetti) launchConfetti();
  }

  function launchConfetti() {
    if (reduceMotion.matches) return;

    const colors = [
      "#eee4da",
      "#ede0c8",
      "#f2b179",
      "#f59563",
      "#f67c5f",
      "#f65e3b",
      "#edcf72",
      "#edc22e",
    ];
    const confettiCount = 70;

    for (let i = 0; i < confettiCount; i += 1) {
      const confetti = document.createElement("div");
      confetti.className = "confetti";
      confetti.style.left = `${Math.random() * 100}vw`;
      confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
      confetti.style.transform = `rotate(${Math.random() * 360}deg)`;
      confetti.style.animationDelay = `${Math.random() * 0.5}s`;
      confetti.style.animationDuration = `${2 + Math.random() * 2}s`;
      const size = 6 + Math.random() * 8;
      confetti.style.width = `${size}px`;
      confetti.style.height = `${size}px`;
      confetti.style.borderRadius = Math.random() > 0.5 ? "50%" : "2px";
      document.body.appendChild(confetti);

      window.setTimeout(() => confetti.remove(), 4200);
    }
  }

  function removeConfetti() {
    document.querySelectorAll(".confetti").forEach((el) => el.remove());
  }

  /* ----------------------------------------------------------
     New game, pause & resume
     ---------------------------------------------------------- */

  function newGame() {
    if (moveTimer) {
      window.clearTimeout(moveTimer);
      moveTimer = 0;
    }
    if (gameOverTimer) {
      window.clearTimeout(gameOverTimer);
      gameOverTimer = 0;
    }
    hideWinBanner();
    removeConfetti();
    clearPausedGame();

    const wasOverlayOpen = !overlayEl.hidden;
    overlayEl.hidden = true;
    overlayPanelEl.classList.remove("is-paused");
    document.documentElement.classList.remove("game-over");
    appEl.inert = false;

    board = createEmptyBoard();
    nextTileId = 1;
    currentScore = 0;
    gameOver = false;
    paused = false;
    pauseRequested = false;
    isAnimating = false;
    reached2048 = false;
    pointerState = null;
    queuedDirection = null;
    tilesEl.innerHTML = "";
    gameStartBest = bestTile;
    gameHadHistory = bestTile !== null || scoreHistory.length > 0;

    for (let i = 0; i < START_TILES; i += 1) spawnRandomTile();
    currentScore = highestTileValue();
    syncBestTile(currentScore);
    updateScoreDisplay();
    updateBestDisplay();
    updateBoardLabel();
    setStatus("New game started.");

    if (wasOverlayOpen) boardEl.focus({ preventScroll: true });
  }

  function showPauseOverlay() {
    overlayPanelEl.classList.add("is-paused");
    overlayPanelEl.scrollTop = 0;
    overlayEyebrowEl.hidden = true;
    overlayTitleEl.textContent = "Paused";
    finalScoreEl.textContent = formatScore(currentScore);
    finalBestEl.textContent = formatScore(displayedBestTile());
    recordMessageEl.hidden = true;
    recordMessageEl.textContent = "";
    scoreChartEl.hidden = true;
    overlayActionBtn.textContent = "Resume";
    overlayEl.hidden = false;
    appEl.inert = true;
    window.requestAnimationFrame(() =>
      overlayActionBtn.focus({ preventScroll: true }),
    );
  }

  function pauseGame() {
    if (paused || gameOver || !overlayEl.hidden) return;
    if (isAnimating) {
      pauseRequested = true;
      return;
    }

    paused = true;
    pauseRequested = false;
    queuedDirection = null;
    pointerState = null;
    hideWinBanner();
    savePausedGame();
    showPauseOverlay();
    setStatus("Game paused.");
  }

  function resumeGame() {
    if (!paused) return;
    paused = false;
    pauseRequested = false;
    queuedDirection = null;
    pointerState = null;
    overlayEl.hidden = true;
    overlayPanelEl.classList.remove("is-paused");
    appEl.inert = false;
    clearPausedGame();
    boardEl.focus({ preventScroll: true });
    setStatus(`Game resumed. Score ${currentScore}.`);
  }

  function restorePausedGame(state) {
    if (moveTimer) {
      window.clearTimeout(moveTimer);
      moveTimer = 0;
    }
    if (gameOverTimer) {
      window.clearTimeout(gameOverTimer);
      gameOverTimer = 0;
    }
    hideWinBanner();
    removeConfetti();

    overlayEl.hidden = true;
    overlayPanelEl.classList.remove("is-paused");
    document.documentElement.classList.remove("game-over");
    appEl.inert = false;

    board = createEmptyBoard();
    nextTileId = 1;
    tilesEl.innerHTML = "";
    gameOver = false;
    paused = true;
    pauseRequested = false;
    isAnimating = false;
    reached2048 = state.reached2048;
    pointerState = null;
    queuedDirection = null;
    gameStartBest = state.gameStartBest;
    gameHadHistory = state.gameHadHistory;

    for (let row = 0; row < SIZE; row += 1) {
      for (let col = 0; col < SIZE; col += 1) {
        const value = state.board[row][col];
        if (value !== null) addTile(value, row, col, false);
      }
    }

    currentScore = highestTileValue();
    syncBestTile(currentScore);
    updateScoreDisplay();
    updateBestDisplay();
    updateBoardLabel();
    showPauseOverlay();
    setStatus("Game paused.");
  }

  function handleOverlayAction() {
    if (paused) {
      resumeGame();
    } else if (gameOver) {
      newGame();
    }
  }

  /* ----------------------------------------------------------
     Input: swipe, keyboard, zoom/highlight guards
     ---------------------------------------------------------- */

  function isInteractiveTarget(target) {
    return (
      target instanceof Element &&
      Boolean(
        target.closest(
          "button, a, input, textarea, select, [contenteditable='true']",
        ),
      )
    );
  }

  function onPointerDown(event) {
    if (pointerState) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (paused || gameOver || !overlayEl.hidden) return;
    if (isInteractiveTarget(event.target)) return;

    pointerState = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    if (event.pointerType !== "mouse") event.preventDefault();
    if (typeof document.documentElement.setPointerCapture === "function") {
      try {
        document.documentElement.setPointerCapture(event.pointerId);
      } catch (error) {
        // Pointer capture is a nice-to-have; swipes still work without it.
      }
    }
  }

  function onPointerUp(event) {
    if (!pointerState || event.pointerId !== pointerState.id) return;
    const start = pointerState;
    pointerState = null;
    if (typeof document.documentElement.releasePointerCapture === "function") {
      try {
        document.documentElement.releasePointerCapture(event.pointerId);
      } catch (error) {
        // Ignore if the pointer was already released.
      }
    }

    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const rect = boardEl.getBoundingClientRect();
    const threshold = Math.max(18, Math.min(rect.width, rect.height) * 0.06);
    if (Math.max(absX, absY) < threshold) return;

    if (absX > absY) {
      handleMove(dx < 0 ? "left" : "right");
    } else {
      handleMove(dy < 0 ? "up" : "down");
    }
  }

  function onPointerCancel(event) {
    if (pointerState && event.pointerId === pointerState.id) pointerState = null;
  }

  function onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
    ) {
      return;
    }

    let direction = null;
    switch (event.key.toLowerCase()) {
      case "arrowleft":
      case "a":
        direction = "left";
        break;
      case "arrowright":
      case "d":
        direction = "right";
        break;
      case "arrowup":
      case "w":
        direction = "up";
        break;
      case "arrowdown":
      case "s":
        direction = "down";
        break;
      default:
        return;
    }

    event.preventDefault();
    handleMove(direction);
  }

  document.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("pointerup", onPointerUp);
  document.addEventListener("pointercancel", onPointerCancel);
  document.addEventListener("lostpointercapture", onPointerCancel);
  document.addEventListener("contextmenu", (event) => event.preventDefault());

  document.addEventListener("keydown", onKeyDown);
  document.addEventListener(
    "dblclick",
    (event) => {
      if (overlayEl.hidden) event.preventDefault();
    },
    { passive: false },
  );
  document.addEventListener(
    "gesturestart",
    (event) => {
      if (overlayEl.hidden) event.preventDefault();
    },
    { passive: false },
  );

  overlayActionBtn.addEventListener("click", handleOverlayAction);
  pauseBtn.addEventListener("click", pauseGame);

  /* ----------------------------------------------------------
     Boot
     ---------------------------------------------------------- */

  window.addEventListener("resize", updateCellSize);
  window.addEventListener("orientationchange", updateCellSize);
  if ("ResizeObserver" in window) {
    const resizeObserver = new ResizeObserver(updateCellSize);
    resizeObserver.observe(tilesEl);
  }

  updateCellSize();
  updateBestDisplay();
  updateScoreDisplay();

  const pausedGame = loadPausedGame();
  if (pausedGame) {
    restorePausedGame(pausedGame);
  } else {
    newGame();
  }
})();
