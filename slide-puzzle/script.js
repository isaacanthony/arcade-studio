(function () {
  "use strict";

  var STORAGE_PREFIX = "slidePuzzle.best.";

  var boardEl = document.getElementById("board");
  var movesEl = document.getElementById("moves");
  var timerEl = document.getElementById("timer");
  var settingsBtn = document.getElementById("settings-btn");
  var settingsModal = document.getElementById("settings-modal");
  var closeSettingsBtn = document.getElementById("close-settings-btn");
  var sizeButtons = Array.prototype.slice.call(document.querySelectorAll(".size-btn"));
  var winOverlay = document.getElementById("win-overlay");
  var winTimeEl = document.getElementById("win-time");
  var winMovesEl = document.getElementById("win-moves");
  var winBestEl = document.getElementById("win-best");
  var winMessageEl = document.getElementById("win-message");
  var newGameBtn = document.getElementById("new-game-btn");
  var winSettingsBtn = document.getElementById("win-settings-btn");

  var state = {
    size: 3,
    board: [],
    blank: 0,
    moves: 0,
    running: false,
    won: false,
    startTime: 0,
    elapsed: 0,
    timerId: null
  };

  var tileEls = {};
  var lastTouchTime = 0;


  function countInversions(arr) {
    var tiles = arr.filter(function (v) {
      return v !== 0;
    });
    var inversions = 0;
    for (var i = 0; i < tiles.length; i++) {
      for (var j = i + 1; j < tiles.length; j++) {
        if (tiles[i] > tiles[j]) inversions++;
      }
    }
    return inversions;
  }

  function isSolvable(arr, n) {
    var inversions = countInversions(arr);
    if (n % 2 === 1) {
      return inversions % 2 === 0;
    }
    var blankIndex = arr.indexOf(0);
    var rowFromBottom = n - Math.floor(blankIndex / n);
    return (inversions + rowFromBottom) % 2 === 1;
  }

  function isSolved(arr) {
    for (var i = 0; i < arr.length - 1; i++) {
      if (arr[i] !== i + 1) return false;
    }
    return arr[arr.length - 1] === 0;
  }

  function shuffle(array) {
    for (var i = array.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = array[i];
      array[i] = array[j];
      array[j] = tmp;
    }
    return array;
  }

  function generateSolvable(n) {
    var total = n * n;
    var arr = [];
    for (var i = 1; i < total; i++) arr.push(i);
    arr.push(0);

    do {
      shuffle(arr);
    } while (!isSolvable(arr, n) || isSolved(arr));

    return arr;
  }


  function positionTile(el, index) {
    var col = index % state.size;
    var row = Math.floor(index / state.size);
    el.style.transform = "translate(" + col * 100 + "%, " + row * 100 + "%)";
  }

  function renderBoard() {
    boardEl.innerHTML = "";
    boardEl.style.setProperty("--n", String(state.size));
    boardEl.setAttribute("aria-label", state.size + " by " + state.size + " puzzle board");
    tileEls = {};

    for (var i = 0; i < state.board.length; i++) {
      var value = state.board[i];
      if (value === 0) continue;

      var tile = document.createElement("button");
      tile.type = "button";
      tile.className = "tile";
      tile.dataset.value = String(value);
      tile.setAttribute("aria-label", "Tile " + value);

      var face = document.createElement("span");
      face.className = "face";
      face.textContent = String(value);
      tile.appendChild(face);

      positionTile(tile, i);
      boardEl.appendChild(tile);
      tileEls[value] = tile;
    }
  }


  function formatTime(totalSeconds) {
    var seconds = Math.max(0, Math.floor(totalSeconds));
    var mins = Math.floor(seconds / 60);
    var secs = seconds % 60;
    return (mins < 10 ? "0" : "") + mins + ":" + (secs < 10 ? "0" : "") + secs;
  }

  function currentElapsed() {
    if (state.running) {
      return (performance.now() - state.startTime) / 1000;
    }
    return state.elapsed;
  }

  function updateTimerDisplay() {
    timerEl.textContent = formatTime(currentElapsed());
  }

  function startTimer() {
    if (state.running || state.won) return;
    state.running = true;
    state.startTime = performance.now() - state.elapsed * 1000;
    state.timerId = setInterval(updateTimerDisplay, 200);
  }

  function stopTimer() {
    if (state.running) {
      state.elapsed = (performance.now() - state.startTime) / 1000;
      state.running = false;
    }
    if (state.timerId !== null) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
    updateTimerDisplay();
  }

  function resetTimer() {
    if (state.timerId !== null) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
    state.running = false;
    state.won = false;
    state.startTime = 0;
    state.elapsed = 0;
    timerEl.textContent = "00:00";
  }


  function bestKey(size) {
    return STORAGE_PREFIX + size;
  }

  function getBest(size) {
    try {
      var raw = localStorage.getItem(bestKey(size));
      var value = raw === null ? NaN : parseFloat(raw);
      return isFinite(value) && value > 0 ? value : null;
    } catch (err) {
      return null;
    }
  }

  function setBest(size, seconds) {
    try {
      localStorage.setItem(bestKey(size), String(seconds));
    } catch (err) {
    }
  }


  function updateStats() {
    movesEl.textContent = String(state.moves);
  }


  function newGame(size) {
    state.size = size || state.size;
    state.board = generateSolvable(state.size);
    state.blank = state.board.indexOf(0);
    state.moves = 0;
    resetTimer();
    updateStats();
    updateTimerDisplay();
    winOverlay.classList.add("hidden");
    hideSettings();
    renderBoard();
    syncSizeButtons();
  }

  function isAdjacent(a, b) {
    var size = state.size;
    var ar = Math.floor(a / size);
    var ac = a % size;
    var br = Math.floor(b / size);
    var bc = b % size;
    return Math.abs(ar - br) + Math.abs(ac - bc) === 1;
  }

  function tryMove(index) {
    if (state.won || index < 0 || index >= state.board.length) return;
    if (state.board[index] === 0) return;
    if (!isAdjacent(index, state.blank)) return;

    startTimer();

    var value = state.board[index];
    var destination = state.blank;

    state.board[destination] = value;
    state.board[index] = 0;
    state.blank = index;

    var tile = tileEls[value];
    if (tile) positionTile(tile, destination);

    state.moves++;
    updateStats();

    if (isSolved(state.board)) {
      winGame();
    }
  }

  function activateTile(tile) {
    if (!tile) return;
    var value = parseInt(tile.dataset.value, 10);
    if (isNaN(value)) return;
    tryMove(state.board.indexOf(value));
  }

  function winGame() {
    state.won = true;
    stopTimer();

    var elapsed = state.elapsed;
    var previousBest = getBest(state.size);
    var isRecord = previousBest === null || elapsed < previousBest;

    if (isRecord) setBest(state.size, elapsed);

    winTimeEl.textContent = formatTime(elapsed);
    winMovesEl.textContent = String(state.moves);
    winBestEl.textContent = formatTime(isRecord ? elapsed : previousBest);
    winMessageEl.textContent = isRecord
      ? "New best time for " + state.size + " × " + state.size + "!"
      : "You beat the " + state.size + " × " + state.size + " board.";

    updateTimerDisplay();
    winOverlay.classList.remove("hidden");
    newGameBtn.focus();
  }


  function syncSizeButtons() {
    sizeButtons.forEach(function (btn) {
      var isActive = parseInt(btn.dataset.size, 10) === state.size;
      btn.setAttribute("aria-checked", isActive ? "true" : "false");
    });
  }

  function showSettings() {
    syncSizeButtons();
    settingsModal.classList.remove("hidden");
  }

  function hideSettings() {
    settingsModal.classList.add("hidden");
  }

  settingsBtn.addEventListener("click", showSettings);
  closeSettingsBtn.addEventListener("click", hideSettings);
  winSettingsBtn.addEventListener("click", function () {
    showSettings();
  });

  sizeButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var size = parseInt(btn.dataset.size, 10);
      if (size === state.size && !state.won) {
        hideSettings();
        return;
      }
      newGame(size);
    });
  });

  settingsModal.addEventListener("click", function (event) {
    if (event.target === settingsModal) hideSettings();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      hideSettings();
    }
  });


  boardEl.addEventListener("click", function (event) {
    if (Date.now() - lastTouchTime < 500) return;
    var tile = event.target.closest(".tile");
    if (tile) activateTile(tile);
  });

  boardEl.addEventListener(
    "touchstart",
    function (event) {
      var tile = event.target.closest(".tile");
      if (tile) tile.classList.add("pressed");
    },
    { passive: true }
  );

  boardEl.addEventListener(
    "touchend",
    function (event) {
      var tile = event.target.closest(".tile");
      if (!tile) return;
      event.preventDefault();
      lastTouchTime = Date.now();
      tile.classList.remove("pressed");
      activateTile(tile);
    },
    { passive: false }
  );

  boardEl.addEventListener("touchcancel", function (event) {
    var tile = event.target.closest(".tile");
    if (tile) tile.classList.remove("pressed");
  });


  newGameBtn.addEventListener("click", function () {
    newGame(state.size);
  });


  newGame(3);
})();
