(function () {
  "use strict";

  var STORAGE_KEY = "rushHour.best";
  var HISTORY_KEY = "rushHour.history";
  var HISTORY_LIMIT = 200;
  var CHART_MAX_BUCKETS = 8;
  var CHART_MIN_BAR_WIDTH = 24;
  var CHART_BAR_GAP = 3;
  var SIZE = 6;
  var EXIT_ROW = 2;

  // Curated puzzle database (Fogleman's 6x6 boards, filtered to 15-45 move
  // solutions). Each line is "<optimal moves> <36-cell layout>".
  var PUZZLE_FILE = "puzzles.txt";
  // Twenty painted tones spanning pale blue to bluish black, ordered so
  // consecutive cars sit at different points on the light/dark spectrum.
  // Each board starts at a layout-derived offset so games show varied mixes.
  var CAR_SHADES = [
    "tone-1", "tone-8", "tone-15", "tone-2", "tone-9", "tone-16",
    "tone-3", "tone-10", "tone-17", "tone-4", "tone-11", "tone-18",
    "tone-5", "tone-12", "tone-19", "tone-6", "tone-13", "tone-20",
    "tone-7", "tone-14"
  ];

  var boardEl = document.getElementById("board");
  var movesEl = document.getElementById("moves");
  var newGameBtn = document.getElementById("new-game-btn");
  var resetBtn = document.getElementById("reset-btn");
  var winOverlay = document.getElementById("win-overlay");
  var winMovesEl = document.getElementById("win-moves");
  var winBestEl = document.getElementById("win-best");
  var chartGamesEl = document.getElementById("score-chart-games");
  var chartPlotEl = document.getElementById("score-chart-plot");
  var playAgainBtn = document.getElementById("play-again-btn");

  var state = {
    cars: [],
    moves: 0,
    won: false,
    startPositions: []
  };

  var carEls = {};

  // Puzzle pool loaded from puzzles.txt, plus the last layout handed out so
  // New Game never repeats the board the player is looking at.
  var puzzlePool = [];
  var lastLayout = null;

  // Active drag session, or null. Only one car can be dragged at a time.
  var drag = null;

  // Set as soon as the player touches the controls or the board, so a late
  // puzzle-file load never replaces a board they already started.
  var boardTouched = false;

  // Completed-game move counts, newest last, used by the distribution chart.
  var moveHistory = readHistory();

  function getBest() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var value = raw === null ? NaN : parseFloat(raw);
      return isFinite(value) && value > 0 ? value : null;
    } catch (err) {
      return null;
    }
  }

  function setBest(moves) {
    try {
      localStorage.setItem(STORAGE_KEY, String(moves));
    } catch (err) {
    }
  }

  function readHistory() {
    try {
      var raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      var scores = [];
      for (var i = 0; i < parsed.length; i++) {
        var value = parsed[i];
        if (typeof value === "number" && isFinite(value) && value > 0) {
          scores.push(Math.floor(value));
        }
      }
      return scores;
    } catch (err) {
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(moveHistory));
    } catch (err) {
    }
  }

  function updateStats() {
    movesEl.textContent = String(state.moves);
  }

  /* ------------------------------------------------------------
     Score distribution chart
     ------------------------------------------------------------ */

  function bucketCountFor(min, max, step) {
    return Math.floor(max / step) - Math.floor(min / step) + 1;
  }

  // Fit the bucket count to the plot width so bars never overflow.
  function maxChartBuckets() {
    var plotWidth = chartPlotEl.clientWidth;
    if (!plotWidth) return CHART_MAX_BUCKETS;
    var availableWidth = Math.max(0, plotWidth - 12);
    var fit = Math.floor(
      (availableWidth + CHART_BAR_GAP) / (CHART_MIN_BAR_WIDTH + CHART_BAR_GAP)
    );
    return Math.max(2, Math.min(CHART_MAX_BUCKETS, fit));
  }

  function chooseBucketSize(min, max, maxBuckets) {
    var span = Math.max(1, max - min);
    var target = span / Math.max(1, maxBuckets - 1);
    var magnitude = Math.pow(10, Math.floor(Math.log(target) / Math.LN10));
    var multiples = [1, 2, 3, 4, 5, 6, 8, 10];
    var candidates = [];

    for (var i = 0; i < multiples.length; i++) {
      var step = Math.max(1, Math.round(multiples[i] * magnitude));
      if (candidates.indexOf(step) === -1) candidates.push(step);
    }
    candidates.sort(function (a, b) { return a - b; });

    // Use the finest step that still keeps every bucket on screen.
    for (var j = 0; j < candidates.length; j++) {
      if (bucketCountFor(min, max, candidates[j]) <= maxBuckets) {
        return candidates[j];
      }
    }

    var fallback = candidates[candidates.length - 1];
    while (bucketCountFor(min, max, fallback) > maxBuckets) fallback *= 2;
    return fallback;
  }

  function renderScoreChart(currentMoves) {
    var scores = moveHistory;
    if (!scores.length) {
      chartGamesEl.textContent = "0 games";
      chartPlotEl.innerHTML = "";
      return;
    }

    var lowest = Math.min.apply(null, scores);
    var highest = Math.max.apply(null, scores);
    var bucketSize = chooseBucketSize(lowest, highest, maxChartBuckets());
    var counts = {};
    var i;

    for (i = 0; i < scores.length; i++) {
      var bucketKey = Math.floor(scores[i] / bucketSize) * bucketSize;
      counts[bucketKey] = (counts[bucketKey] || 0) + 1;
    }

    var currentBucket = Math.floor(currentMoves / bucketSize) * bucketSize;
    var first = Math.max(0, Math.floor(lowest / bucketSize) * bucketSize);
    var last = Math.floor(highest / bucketSize) * bucketSize;
    var peak = 1;
    for (var key in counts) {
      if (Object.prototype.hasOwnProperty.call(counts, key) && counts[key] > peak) {
        peak = counts[key];
      }
    }

    var total = scores.length;
    chartGamesEl.textContent = total + (total === 1 ? " game" : " games");
    chartPlotEl.innerHTML = "";

    var summary = [];

    for (var bucket = first; bucket <= last; bucket += bucketSize) {
      var count = counts[bucket] || 0;
      var isCurrent = bucket === currentBucket;
      var rangeEnd = bucket + bucketSize - 1;
      var percent = Math.round((count / total) * 100);

      var column = document.createElement("div");
      column.className = "chart-col" + (isCurrent ? " current" : "");

      var barArea = document.createElement("div");
      barArea.className = "chart-bar-area";
      barArea.title = bucket + "–" + rangeEnd + ": " + count +
        (count === 1 ? " game" : " games") + " (" + percent + "%)";

      if (count > 0) {
        var bar = document.createElement("div");
        bar.className = "chart-bar";
        bar.style.height = Math.max(4, (count / peak) * 100) + "%";

        var label = document.createElement("span");
        label.className = "chart-bar-label";
        label.textContent = percent + "%";
        bar.appendChild(label);
        barArea.appendChild(bar);

        summary.push(bucket + " to " + rangeEnd + ": " + count + " (" + percent + "%)");
      }

      column.appendChild(barArea);

      var tick = document.createElement("span");
      tick.className = "chart-tick";
      tick.textContent = String(bucket);
      column.appendChild(tick);

      chartPlotEl.appendChild(column);
    }

    var currentLabel = "This game: " + currentMoves +
      (currentMoves === 1 ? " move." : " moves.");
    chartPlotEl.setAttribute(
      "aria-label",
      "Move-count distribution across " + total + (total === 1 ? " game" : " games") +
        ". " + summary.join(". ") + ". " + currentLabel
    );
  }

  function recordWin(moves) {
    moveHistory.push(moves);
    if (moveHistory.length > HISTORY_LIMIT) {
      moveHistory = moveHistory.slice(-HISTORY_LIMIT);
    }
    saveHistory();
    renderScoreChart(moves);
  }

  function randInt(n) {
    return Math.floor(Math.random() * n);
  }

  /* ------------------------------------------------------------
     Puzzle database
     ------------------------------------------------------------ */

  // Built-in subset used when puzzles.txt cannot be fetched (for example when
  // the folder is opened straight from disk). The served site replaces this
  // pool with the 500-board database as soon as the file arrives.
  var FALLBACK_PUZZLES = [
    "15 BBBCCMDDDooMJAAooMJKEEFFJKLoGGHHLIII",
    "16 BBBCCLHDDooLHAAoKoEEEoKoIJFFGGIJoooo",
    "17 BBBFGHooDFGHAADooIooEooIooEoCCoooooo",
    "18 BBBJLoooIJLoAAIKooHCCKDDHoEEoMFFGGGM",
    "19 BBBCCoDDHoJoAAHIJoGoHIooGEEIoooFFooo",
    "20 BBBHooooGHCCAAGooJFoGDDJFEEEIJooooIo",
    "21 BBBCCKooDDoKoAAIJLEEEIJLooHIFFooHoGG",
    "22 BBBCCoooHoooAAHoooGDDEEoGFFIJooooIJo"
  ];

  // Parse one "<moves> <36-cell layout>" line into fresh car objects.
  // Layouts use one letter per vehicle, "o" for empty cells and "A" for the
  // red target car.
  function parsePuzzleLine(line) {
    var parts = line.trim().split(/\s+/);
    if (parts.length !== 2) return null;

    var score = parseInt(parts[0], 10);
    var layout = parts[1];
    if (!isFinite(score) || layout.length !== SIZE * SIZE) return null;

    var byLetter = {};
    for (var i = 0; i < layout.length; i++) {
      var letter = layout.charAt(i);
      if (letter === "o" || letter === "x") continue;
      if (!byLetter[letter]) byLetter[letter] = [];
      byLetter[letter].push(i);
    }

    // Pick a palette offset from the layout so each board starts at a
    // different point in the colour cycle.
    var colorOffset = 0;
    for (var h = 0; h < layout.length; h++) {
      colorOffset = (colorOffset * 31 + layout.charCodeAt(h)) % CAR_SHADES.length;
    }

    var cars = [];
    for (var key in byLetter) {
      if (!Object.prototype.hasOwnProperty.call(byLetter, key)) continue;

      var cells = byLetter[key];
      if (cells.length < 2 || cells.length > 3) return null;

      var first = cells[0];
      var row = Math.floor(first / SIZE);
      var col = first % SIZE;
      var axis = cells[1] === first + 1 ? "h" : "v";

      // Every cell of a vehicle must be a contiguous, straight run.
      for (var c = 0; c < cells.length; c++) {
        var want = axis === "h" ? first + c : first + c * SIZE;
        if (cells[c] !== want) return null;
      }
      if (axis === "h" ? col + cells.length > SIZE : row + cells.length > SIZE) {
        return null;
      }

      cars.push({
        id: 0,
        row: row,
        col: col,
        len: cells.length,
        axis: axis,
        color: key === "A" ? "red" : CAR_SHADES[(colorOffset + cars.length) % CAR_SHADES.length]
      });
    }

    // The target car must be the 2-cell horizontal "A" on the exit row.
    var redIndex = -1;
    for (var r = 0; r < cars.length; r++) {
      if (cars[r].color === "red") {
        redIndex = r;
        break;
      }
    }
    if (redIndex === -1) return null;
    var red = cars[redIndex];
    if (red.axis !== "h" || red.row !== EXIT_ROW || red.len !== 2) return null;

    // Keep the target car first so the rest of the game has one simple rule.
    cars.splice(redIndex, 1);
    cars.unshift(red);
    for (var k = 0; k < cars.length; k++) cars[k].id = k + 1;

    return { score: score, layout: layout, cars: cars };
  }

  function parsePuzzleText(text) {
    var lines = text.split(/\r?\n/);
    var pool = [];
    var seen = {};

    for (var i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      var entry = parsePuzzleLine(lines[i]);
      if (!entry || seen[entry.layout]) continue;
      seen[entry.layout] = true;
      pool.push(entry);
    }

    return pool;
  }

  function loadPuzzlePool() {
    // A page opened straight from disk cannot fetch a sibling file; the
    // built-in subset keeps the game playable there.
    if (typeof fetch !== "function" || typeof location === "undefined" ||
        location.protocol === "file:") {
      return Promise.resolve(false);
    }

    return fetch(PUZZLE_FILE, { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("puzzles.txt: " + response.status);
        return response.text();
      })
      .then(function (text) {
        var pool = parsePuzzleText(text);
        if (!pool.length) throw new Error("puzzles.txt: no usable boards");
        puzzlePool = pool;
        return true;
      })
      .catch(function () {
        return false;
      });
  }

  // Random board from the pool, cloned so dragging never mutates the pool.
  // Consecutive New Game clicks never repeat the board on screen.
  function nextPuzzle() {
    if (!puzzlePool.length) return null;

    var index = randInt(puzzlePool.length);
    if (puzzlePool.length > 1 && puzzlePool[index].layout === lastLayout) {
      index = (index + 1) % puzzlePool.length;
    }

    var entry = puzzlePool[index];
    lastLayout = entry.layout;

    var cars = [];
    for (var i = 0; i < entry.cars.length; i++) {
      var car = entry.cars[i];
      cars.push({
        id: car.id,
        row: car.row,
        col: car.col,
        len: car.len,
        axis: car.axis,
        color: car.color
      });
    }
    return cars;
  }

  function positionCar(car) {
    var el = carEls[car.id];
    if (!el) return;

    var row = car.row;
    var col = car.col;
    var len = car.len;
    var axis = car.axis;

    var cellSize = 100 / SIZE;
    var x = col * cellSize;
    var y = row * cellSize;
    var w = axis === "h" ? len * cellSize : cellSize;
    var h = axis === "v" ? len * cellSize : cellSize;

    el.style.left = x + "%";
    el.style.top = y + "%";
    el.style.width = w + "%";
    el.style.height = h + "%";
  }

  // Top-down painted-wood toy vehicle art. Each body is drawn in a horizontal
  // coordinate system, then rotated into place for vertical cars, so a sedan
  // (2 cells) and a truck (3 cells) keep the same details in either axis.
  function sedanArt() {
    return [
      // Chunky wooden wheel pegs under the block.
      '<g fill="#3a2b1e">',
      '<rect x="32" y="-1" width="20" height="11" rx="5"/>',
      '<rect x="32" y="90" width="20" height="11" rx="5"/>',
      '<rect x="148" y="-1" width="20" height="11" rx="5"/>',
      '<rect x="148" y="90" width="20" height="11" rx="5"/>',
      "</g>",
      // Painted wooden body: a rounded block with a warm, brushed outline.
      '<rect x="4" y="3" width="192" height="94" rx="16" fill="var(--c2)" stroke="#2a1d13" stroke-opacity="0.8" stroke-width="2.5"/>',
      // Faint grain showing through the paint.
      '<g stroke="#33241a" stroke-opacity="0.13" stroke-width="1.5" fill="none" stroke-linecap="round">',
      '<path d="M10 34 C 42 30, 74 38, 104 34 S 164 30, 192 36"/>',
      '<path d="M10 52 C 44 48, 78 56, 110 52 S 168 48, 192 54"/>',
      '<path d="M10 70 C 42 66, 74 74, 104 70 S 164 66, 192 72"/>',
      "</g>",
      // Painted bevels: lit top edge, shaded bottom edge.
      '<rect x="8" y="7" width="184" height="14" rx="8" fill="var(--c1)"/>',
      '<rect x="8" y="79" width="184" height="14" rx="8" fill="var(--c3)" opacity="0.5"/>',
      // Raised cabin block.
      '<rect x="40" y="17" width="120" height="66" rx="14" fill="var(--c2)" stroke="#2a1d13" stroke-opacity="0.6" stroke-width="2"/>',
      // Painted windows: flat, matte, no glass shine. Rear pane a touch darker.
      // The front pane is 20% wider, growing inward so its outer edge stays put.
      '<rect x="42.1" y="22" width="41.8" height="56" rx="9" fill="#b9cdd7" stroke="#2a1d13" stroke-opacity="0.55" stroke-width="1.5"/>',
      '<rect x="107.74" y="22" width="50.16" height="56" rx="9" fill="#cfe0e7" stroke="#2a1d13" stroke-opacity="0.55" stroke-width="1.5"/>',
      // Painted front grille/plate, muted 10% + 10%, and wooden side mirrors.
      '<rect x="188" y="36" width="6" height="28" rx="2" fill="#ccc2a9"/>',
      '<rect x="126" y="2" width="18" height="7" rx="3.5" fill="var(--c3)"/>',
      '<rect x="126" y="91" width="18" height="7" rx="3.5" fill="var(--c3)"/>'
    ].join("");
  }

  function truckArt() {
    return [
      // Six wooden wheel pegs under the block.
      '<g fill="#3a2b1e">',
      '<rect x="40" y="-1" width="22" height="11" rx="5"/>',
      '<rect x="40" y="90" width="22" height="11" rx="5"/>',
      '<rect x="110" y="-1" width="22" height="11" rx="5"/>',
      '<rect x="110" y="90" width="22" height="11" rx="5"/>',
      '<rect x="230" y="-1" width="22" height="11" rx="5"/>',
      '<rect x="230" y="90" width="22" height="11" rx="5"/>',
      "</g>",
      // Painted wooden body.
      '<rect x="4" y="3" width="292" height="94" rx="18" fill="var(--c2)" stroke="#2a1d13" stroke-opacity="0.8" stroke-width="2.5"/>',
      // Faint grain in the paint.
      '<g stroke="#33241a" stroke-opacity="0.13" stroke-width="1.5" fill="none" stroke-linecap="round">',
      '<path d="M10 34 C 56 30, 100 38, 146 34 S 240 30, 292 36"/>',
      '<path d="M10 66 C 56 62, 100 70, 146 66 S 240 62, 292 68"/>',
      "</g>",
      // Painted bevels.
      '<rect x="8" y="7" width="284" height="14" rx="8" fill="var(--c1)"/>',
      '<rect x="8" y="79" width="284" height="14" rx="8" fill="var(--c3)" opacity="0.5"/>',
      // Stacked cargo block: dark painted frame, lighter panel, plank seams.
      '<rect x="16" y="12" width="176" height="76" rx="10" fill="var(--c3)"/>',
      '<rect x="22" y="18" width="164" height="64" rx="7" fill="var(--c2)"/>',
      '<g stroke="#2a1d13" stroke-opacity="0.3" stroke-width="2">',
      '<line x1="64" y1="20" x2="64" y2="80"/>',
      '<line x1="108" y1="20" x2="108" y2="80"/>',
      '<line x1="152" y1="20" x2="152" y2="80"/>',
      "</g>",
      // Painted groove between cargo and cab.
      '<rect x="194" y="14" width="8" height="72" rx="4" fill="#2a1f16" opacity="0.5"/>',
      // Cab block: raised roof at the rear, windshield set back from the nose.
      '<rect x="208" y="10" width="78" height="80" rx="14" fill="var(--c3)" stroke="#2a1d13" stroke-opacity="0.6" stroke-width="2"/>',
      '<rect x="214" y="16" width="21" height="68" rx="8" fill="var(--c2)"/>',
      '<rect x="237" y="17.5" width="33" height="65" rx="8" fill="#cfe0e7" stroke="#2a1d13" stroke-opacity="0.55" stroke-width="1.5"/>',
      // Front grille/plate muted 10% + 10%, matching the sedans.
      '<rect x="288" y="34" width="6" height="32" rx="2" fill="#ccc2a9"/>',
      // Painted cab roof marker lights.
      '<g fill="#f2e3b3">',
      '<rect x="214" y="12" width="6" height="3" rx="1.5"/>',
      '<rect x="222" y="12" width="6" height="3" rx="1.5"/>',
      '<rect x="230" y="12" width="6" height="3" rx="1.5"/>',
      "</g>",
      // Wooden side mirrors.
      '<rect x="252" y="2" width="16" height="7" rx="3.5" fill="var(--c3)"/>',
      '<rect x="252" y="91" width="16" height="7" rx="3.5" fill="var(--c3)"/>'
    ].join("");
  }

  function carArtSvg(car) {
    var vertical = car.axis === "v";
    var long = car.len * 100;
    var viewBox = vertical ? "0 0 100 " + long : "0 0 " + long + " 100";
    var transform = vertical ? ' transform="translate(100 0) rotate(90)"' : "";
    var art = car.len === 2 ? sedanArt() : truckArt();

    return '<svg class="car-svg" viewBox="' + viewBox + '" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
      "<g" + transform + ">" + art + "</g></svg>";
  }

  function renderBoard() {
    boardEl.innerHTML = "";
    carEls = {};

    for (var i = 0; i < state.cars.length; i++) {
      var car = state.cars[i];
      var el = document.createElement("button");
      el.type = "button";
      el.className = "car " + car.axis + " " + car.color + " " + (car.len === 2 ? "sedan" : "truck");
      el.dataset.id = String(car.id);
      el.innerHTML = carArtSvg(car);

      carEls[car.id] = el;
      positionCar(car);
      boardEl.appendChild(el);
    }

    var exit = document.createElement("div");
    exit.className = "exit";
    exit.style.top = (EXIT_ROW * 100 / SIZE) + "%";
    exit.style.height = (100 / SIZE) + "%";
    exit.style.right = "-8%";
    exit.style.width = "8%";

    var arrow = document.createElement("div");
    arrow.className = "exit-arrow";
    exit.appendChild(arrow);

    boardEl.appendChild(exit);
  }

  function carAtIn(list, row, col) {
    for (var i = 0; i < list.length; i++) {
      var car = list[i];
      if (car.axis === "h") {
        if (row === car.row && col >= car.col && col < car.col + car.len) {
          return car;
        }
      } else {
        if (col === car.col && row >= car.row && row < car.row + car.len) {
          return car;
        }
      }
    }
    return null;
  }

  function findCarAt(row, col) {
    return carAtIn(state.cars, row, col);
  }

  function updateCarPosition(car, newRow, newCol) {
    car.row = newRow;
    car.col = newCol;
  }

  function doMove(car, targetRow, targetCol) {
    updateCarPosition(car, targetRow, targetCol);
    state.moves++;
    movesEl.textContent = String(state.moves);
  }

  function checkWin(car) {
    // Only the red target car can win; other cars passing through the exit
    // cell (row 2, rightmost column) must not end the game.
    return car.color === "red" &&
      car.row === EXIT_ROW &&
      car.col === SIZE - car.len;
  }

  function winGame() {
    state.won = true;
    var moves = state.moves;
    var previousBest = getBest();
    var isRecord = previousBest === null || moves < previousBest;

    if (isRecord) setBest(moves);

    winMovesEl.textContent = String(moves);
    winBestEl.textContent = String(isRecord ? moves : previousBest);

    // Show the overlay first so the chart can measure its width.
    winOverlay.classList.remove("hidden");
    recordWin(moves);
    playAgainBtn.focus();
  }

  function startNewGame() {
    var cars = nextPuzzle();
    if (!cars) return;

    state.cars = cars;
    state.moves = 0;
    drag = null;
    state.won = false;

    // Remember the starting layout so Reset can restore this exact board.
    state.startPositions = [];
    for (var i = 0; i < state.cars.length; i++) {
      state.startPositions.push({
        row: state.cars[i].row,
        col: state.cars[i].col
      });
    }

    winOverlay.classList.add("hidden");
    renderBoard();
    updateStats();
  }

  // Put every car back where it started and zero the move counter, keeping
  // the same puzzle (unlike New Game, which loads a fresh board).
  function resetBoard() {
    var cars = state.cars;
    if (!cars.length) return;

    for (var i = 0; i < cars.length; i++) {
      var start = state.startPositions[i];
      if (!start) continue;
      cars[i].row = start.row;
      cars[i].col = start.col;
    }

    state.moves = 0;
    state.won = false;
    drag = null;

    winOverlay.classList.add("hidden");
    renderBoard();
    updateStats();
  }

  // Pixel geometry of the board's playfield. Absolute cars are positioned
  // against the padding box, so percentages are measured from there.
  function boardMetrics() {
    var rect = boardEl.getBoundingClientRect();
    var innerW = boardEl.clientWidth || rect.width;
    var innerH = boardEl.clientHeight || rect.height;
    return {
      left: rect.left + (rect.width - innerW) / 2,
      top: rect.top + (rect.height - innerH) / 2,
      cellW: innerW / SIZE,
      cellH: innerH / SIZE
    };
  }

  // Every legal destination (top-left cell) for a car, in both directions.
  // The whole car always stays inside the grid.
  function reachableMoves(car, list) {
    var moves = [];
    var c, r;

    if (car.axis === "h") {
      for (c = car.col - 1; c >= 0 && !carAtIn(list, car.row, c); c--) {
        moves.push({ row: car.row, col: c });
      }
      for (var lead = car.col + car.len; lead < SIZE && !carAtIn(list, car.row, lead); lead++) {
        moves.push({ row: car.row, col: lead - car.len + 1 });
      }
    } else {
      for (r = car.row - 1; r >= 0 && !carAtIn(list, r, car.col); r--) {
        moves.push({ row: r, col: car.col });
      }
      for (var drop = car.row + car.len; drop < SIZE && !carAtIn(list, drop, car.col); drop++) {
        moves.push({ row: drop - car.len + 1, col: car.col });
      }
    }

    return moves;
  }

  // How far (in cells) a car can slide from where it is now, along its own
  // axis. Negative is up/left, positive is down/right.
  function dragRange(car) {
    var options = reachableMoves(car, state.cars);
    var min = 0;
    var max = 0;
    for (var i = 0; i < options.length; i++) {
      var delta = car.axis === "h"
        ? options[i].col - car.col
        : options[i].row - car.row;
      if (delta < min) min = delta;
      if (delta > max) max = delta;
    }
    return { min: min, max: max };
  }

  function carCellAt(clientX, clientY) {
    var m = boardMetrics();
    var col = Math.floor((clientX - m.left) / m.cellW);
    var row = Math.floor((clientY - m.top) / m.cellH);
    if (col < 0 || col >= SIZE || row < 0 || row >= SIZE) return null;
    return { row: row, col: col };
  }

  function paintDrag(d) {
    if (d.car.axis === "h") {
      d.el.style.left = (d.startCol + d.cells) * 100 / SIZE + "%";
      d.el.style.top = d.startRow * 100 / SIZE + "%";
    } else {
      d.el.style.top = (d.startRow + d.cells) * 100 / SIZE + "%";
      d.el.style.left = d.startCol * 100 / SIZE + "%";
    }
  }

  function finishDrag(canceled) {
    if (!drag) return;
    var d = drag;
    drag = null;

    var steps = canceled ? 0 : Math.round(d.cells);
    if (steps < d.min) steps = d.min;
    if (steps > d.max) steps = d.max;

    // Restore normal styling first so the car settles into its cell smoothly.
    d.el.classList.remove("dragging");

    if (steps !== 0) {
      var row = d.startRow + (d.car.axis === "v" ? steps : 0);
      var col = d.startCol + (d.car.axis === "h" ? steps : 0);
      doMove(d.car, row, col);
      if (checkWin(d.car)) winGame();
    }

    positionCar(d.car);

    if (boardEl.releasePointerCapture && d.pointerId !== undefined) {
      try { boardEl.releasePointerCapture(d.pointerId); } catch (err) {}
    }
  }

  boardEl.addEventListener("pointerdown", function (event) {
    if (state.won || drag) return;
    boardTouched = true;
    if (event.pointerType !== "touch" && event.button !== undefined && event.button !== 0) return;

    var cell = carCellAt(event.clientX, event.clientY);
    if (!cell) return;

    var car = findCarAt(cell.row, cell.col);
    if (!car) return;

    var el = carEls[car.id];
    if (!el) return;

    var range = dragRange(car);
    drag = {
      car: car,
      el: el,
      pointerId: event.pointerId,
      startRow: car.row,
      startCol: car.col,
      startX: event.clientX,
      startY: event.clientY,
      min: range.min,
      max: range.max,
      cells: 0
    };

    el.classList.add("dragging");

    if (boardEl.setPointerCapture && event.pointerId !== undefined) {
      try { boardEl.setPointerCapture(event.pointerId); } catch (err) {}
    }

    if (event.preventDefault) event.preventDefault();
  });

  boardEl.addEventListener("pointermove", function (event) {
    if (!drag) return;
    if (drag.pointerId !== undefined && event.pointerId !== undefined && event.pointerId !== drag.pointerId) return;

    var m = boardMetrics();
    var cells = drag.car.axis === "h"
      ? (event.clientX - drag.startX) / m.cellW
      : (event.clientY - drag.startY) / m.cellH;

    if (cells < drag.min) cells = drag.min;
    if (cells > drag.max) cells = drag.max;

    drag.cells = cells;
    paintDrag(drag);

    if (event.preventDefault) event.preventDefault();
  });

  boardEl.addEventListener("pointerup", function (event) {
    if (!drag) return;
    if (drag.pointerId !== undefined && event.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
    finishDrag(false);
    if (event.preventDefault) event.preventDefault();
  });

  boardEl.addEventListener("pointercancel", function (event) {
    if (!drag) return;
    if (drag.pointerId !== undefined && event.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
    finishDrag(true);
  });

  // Firefox for Android does not let pointerdown's preventDefault suppress the
  // touch default action, so a long press while sliding can turn into a text
  // selection and pop up its "Search with Firefox" bar. Cancelling touchstart
  // on the board blocks that; pointer events still drive the drag.
  boardEl.addEventListener("touchstart", function (event) {
    if (event.cancelable) event.preventDefault();
  }, { passive: false });

  // Extra guard for engines that emit selectstart, and for mouse drags.
  document.addEventListener("selectstart", function (event) {
    if (event.cancelable) event.preventDefault();
  });

  newGameBtn.addEventListener("click", function () {
    boardTouched = true;
    startNewGame();
  });

  resetBtn.addEventListener("click", function () {
    boardTouched = true;
    resetBoard();
  });

  playAgainBtn.addEventListener("click", function () {
    boardTouched = true;
    startNewGame();
  });

  // The built-in board subset is available synchronously so the first screen
  // is never blank; the fetched database takes over as soon as it arrives.
  puzzlePool = parsePuzzleText(FALLBACK_PUZZLES.join("\n"));
  var puzzleLoad = loadPuzzlePool();

  startNewGame();
  updateStats();

  puzzleLoad.then(function (loaded) {
    // Swap the placeholder for a database board only while the player has not
    // started yet.
    if (loaded && !boardTouched && state.moves === 0 && !state.won && !drag) {
      startNewGame();
    }
  });
})();