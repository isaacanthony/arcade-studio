(() => {
  "use strict";

  const STORAGE_KEY = "codeBreaker.bestTime";
  const HISTORY_KEY = "codeBreaker.timeHistory";
  const HISTORY_LIMIT = 200;
  const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const QUOTE_FILE = "quotes.txt";
  const CHART_MAX_BUCKETS = 8;
  const CHART_MIN_BAR_WIDTH = 24;
  const CHART_BAR_GAP = 3;

  // QWERTY keyboard rows based on ./wordle's layout, with Backspace kept and
  // the Enter/upload key removed.
  const KEYBOARD_ROWS = [
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    ["Z", "X", "C", "V", "B", "N", "M", "BACKSPACE"]
  ];
  const BACKSPACE_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true" style="pointer-events: none;"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"></path><line x1="18" y1="9" x2="12" y2="15"></line><line x1="12" y1="9" x2="18" y2="15"></line></svg>`;
  // Bucket sizes in tenths of a second: 1s, 2s, 5s, 10s, 20s, 30s, 1m ...
  const CHART_STEPS = [
    10, 20, 50, 100, 200, 300, 600, 900, 1200, 1800, 3600, 6000, 9000,
    18000, 36000, 72000, 180000, 360000
  ];

  // Built-in subset used when quotes.txt cannot be fetched (for example when
  // the folder is opened straight from disk). The served site swaps in the
  // full 500-quote database as soon as the text file arrives.
  const FALLBACK_QUOTES = [
    "Be yourself; everyone else is already taken.|Oscar Wilde",
    "Two things are infinite: the universe and human stupidity; and I'm not sure about the universe.|Albert Einstein",
    "If you tell the truth, you don't have to remember anything.|Mark Twain",
    "Be the change that you wish to see in the world.|Mahatma Gandhi",
    "There is no greater agony than bearing an untold story inside you.|Maya Angelou",
    "Darkness cannot drive out darkness: only light can do that. Hate cannot drive out hate: only love can do that.|Martin Luther King Jr.",
    "If you want to know what a man's like, take a good look at how he treats his inferiors, not his equals.|J.K. Rowling",
    "You can never get a cup of tea large enough or a book long enough to suit me.|C.S. Lewis",
    "You know you're in love when you can't fall asleep because reality is finally better than your dreams.|Dr. Seuss",
    "The fool doth think he is wise, but the wise man knows himself to be a fool.|William Shakespeare",
    "The person, be it gentleman or lady, who has not pleasure in a good novel, must be intolerably stupid.|Jane Austen",
    "To be yourself in a world that is constantly trying to make you something else is the greatest accomplishment.|Ralph Waldo Emerson",
    "Education is the most powerful weapon which you can use to change the world.|Nelson Mandela",
    "Knowing yourself is the beginning of all wisdom.|Aristotle",
    "The only true wisdom is in knowing you know nothing.|Socrates",
    "Be kind, for everyone you meet is fighting a harder battle.|Plato",
    "Everyone thinks of changing the world, but no one thinks of changing himself.|Leo Tolstoy",
    "Life isn't about finding yourself. Life is about creating yourself.|George Bernard Shaw",
    "I would rather walk with a friend in the dark, than alone in the light.|Helen Keller",
    "How wonderful it is that nobody need wait a single moment before starting to improve the world.|Anne Frank",
    "Yesterday is history, tomorrow is a mystery, today is a gift of God, which is why we call it the present.|Bill Keane",
    "One good thing about music, when it hits you, you feel no pain.|Bob Marley",
    "And, when you want something, all the universe conspires in helping you to achieve it.|Paulo Coelho",
    "I love you as certain dark things are to be loved, in secret, between the shadow and the soul.|Pablo Neruda"
  ];

  const appEl = document.getElementById("app");
  const timeStatEl = document.getElementById("time-stat");
  const timeEl = document.getElementById("time");
  const bestEl = document.getElementById("best");
  const hintBtn = document.getElementById("hint-btn");
  const newGameBtn = document.getElementById("new-game-btn");
  const quoteEl = document.getElementById("quote");
  const keyboardEl = document.getElementById("keyboard");
  const overlayEl = document.getElementById("win-overlay");
  const winScoreEl = document.getElementById("win-score");
  const winBestEl = document.getElementById("win-best");
  const winAuthorEl = document.getElementById("win-author");
  const recordMessageEl = document.getElementById("record-message");
  const chartGamesEl = document.getElementById("score-chart-games");
  const chartPlotEl = document.getElementById("score-chart-plot");
  const playAgainBtn = document.getElementById("play-again-btn");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let state = createEmptyState();
  let quotePool = [];
  let lastQuoteKey = null;
  let tileEls = {};
  let cellCiphers = [];
  let keyEls = {};
  let backspaceKeyEl = null;
  let timerId = 0;
  let resizeTimer = 0;
  let playerTouched = false;

  // Completed-game times in tenths of a second, newest last, used by the
  // distribution chart. Best time is the smallest value ever recorded.
  let scoreHistory = loadHistory();
  let bestTime = loadBestTime();
  if (scoreHistory.length) {
    const historyBest = Math.min.apply(null, scoreHistory);
    if (bestTime === null || historyBest < bestTime) {
      bestTime = historyBest;
      saveBestTime(bestTime);
    }
  }

  /* ------------------------------------------------------------
     State, time and storage helpers
     ------------------------------------------------------------ */

  function createEmptyState() {
    return {
      text: "",
      author: "",
      plainToCipher: {},
      cipherToPlain: {},
      usedCiphers: [],
      entries: {},
      hinted: {},
      selected: null,
      selectedIndex: null,
      startedAt: null,
      elapsedTenths: 0,
      won: false
    };
  }

  function clockNow() {
    return window.performance && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  }

  function isValidTime(value) {
    return typeof value === "number" &&
      isFinite(value) &&
      value > 0 &&
      Math.floor(value) === value;
  }

  function loadBestTime() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) return null;
      const value = Number(raw);
      return isValidTime(value) ? value : null;
    } catch (error) {
      return null;
    }
  }

  function saveBestTime(value) {
    try {
      localStorage.setItem(STORAGE_KEY, String(value));
    } catch (error) {
      // Storage can be unavailable; the game still works for this session.
    }
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((value) => isValidTime(value))
        .slice(-HISTORY_LIMIT);
    } catch (error) {
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(scoreHistory));
    } catch (error) {
      // Storage can be unavailable; the game still works for this session.
    }
  }

  function formatTime(tenths) {
    const safe = Math.max(0, Math.floor(tenths || 0));
    const minutes = Math.floor(safe / 600);
    const seconds = Math.floor((safe % 600) / 10);
    const tenth = safe % 10;
    return `${minutes}:${seconds < 10 ? "0" : ""}${seconds}.${tenth}`;
  }

  function formatTick(tenths) {
    const totalSeconds = Math.floor(Math.max(0, tenths) / 10);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds < 10 ? "0" : ""}${seconds}`;
  }

  function updateBestDisplay() {
    bestEl.textContent = bestTime === null ? "—" : formatTime(bestTime);
  }

  function elapsedTenthsNow() {
    if (state.startedAt === null) return 0;
    return Math.max(0, Math.floor((clockNow() - state.startedAt) / 100));
  }

  function tickTimer() {
    if (state.startedAt === null) return;
    state.elapsedTenths = elapsedTenthsNow();
    timeEl.textContent = formatTime(state.elapsedTenths);
  }

  function startTimer() {
    if (state.startedAt !== null || state.won) return;
    state.startedAt = clockNow();
    state.elapsedTenths = 0;
    timeStatEl.classList.add("is-running");
    timeEl.textContent = formatTime(0);
    if (!timerId) {
      timerId = window.setInterval(tickTimer, 100);
    }
  }

  function stopTimer() {
    if (state.startedAt !== null) {
      state.elapsedTenths = Math.max(1, elapsedTenthsNow());
    }
    if (timerId) {
      window.clearInterval(timerId);
      timerId = 0;
    }
    timeStatEl.classList.remove("is-running");
    timeEl.textContent = formatTime(state.elapsedTenths);
  }

  /* ------------------------------------------------------------
     Quote database and cipher generation
     ------------------------------------------------------------ */

  function parseQuoteLine(line) {
    const trimmed = line.replace(/^\uFEFF/, "").trim();
    if (!trimmed) return null;

    const separator = trimmed.indexOf("|");
    if (separator === -1) return null;

    const text = trimmed.slice(0, separator).trim();
    const author = trimmed.slice(separator + 1).trim();
    if (text.length < 32 || !author) return null;
    if (!/[A-Za-z]/.test(text)) return null;

    return {
      text: text,
      author: author,
      key: text.toLowerCase()
    };
  }

  function parseQuotesText(rawText) {
    const lines = rawText.split(/\r?\n/);
    const pool = [];
    const seen = {};

    for (let i = 0; i < lines.length; i += 1) {
      const entry = parseQuoteLine(lines[i]);
      if (!entry || seen[entry.key]) continue;
      seen[entry.key] = true;
      pool.push(entry);
    }

    return pool;
  }

  function loadQuotePool() {
    // A page opened straight from disk cannot fetch a sibling file; the
    // built-in subset keeps the game playable there.
    if (typeof fetch !== "function" || typeof location === "undefined" ||
        location.protocol === "file:") {
      return Promise.resolve(false);
    }

    return fetch(QUOTE_FILE, { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("quotes.txt: " + response.status);
        return response.text();
      })
      .then((text) => {
        const pool = parseQuotesText(text);
        if (!pool.length) throw new Error("quotes.txt: no usable quotes");
        quotePool = pool;
        return true;
      })
      .catch(() => false);
  }

  // Random quote from the pool. The quote on screen is never handed out again
  // by the very next New Game.
  function nextQuote() {
    if (!quotePool.length) return null;

    let index = Math.floor(Math.random() * quotePool.length);
    if (quotePool.length > 1 && quotePool[index].key === lastQuoteKey) {
      index = (index + 1) % quotePool.length;
    }

    const entry = quotePool[index];
    lastQuoteKey = entry.key;
    return entry;
  }

  function shuffle(list) {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = list[i];
      list[i] = list[j];
      list[j] = temp;
    }
    return list;
  }

  // Build a fresh monoalphabetic substitution cipher for the quote. Every
  // real letter maps to a different cipher letter, and all copies of that
  // real letter share the same cipher symbol.
  function createCipher(text) {
    const plain = ALPHABET.split("");
    const perm = ALPHABET.split("");
    let tries = 0;

    do {
      shuffle(perm);
      tries += 1;
    } while (
      tries < 600 &&
      perm.some((letter, index) => letter === plain[index])
    );

    // Practically unreachable, but a rotation is a guaranteed derangement.
    if (perm.some((letter, index) => letter === plain[index])) {
      for (let i = 0; i < perm.length; i += 1) {
        perm[i] = plain[(i + 1) % plain.length];
      }
    }

    const plainToCipher = {};
    const cipherToPlain = {};
    for (let i = 0; i < plain.length; i += 1) {
      plainToCipher[plain[i]] = perm[i];
      cipherToPlain[perm[i]] = plain[i];
    }

    const used = {};
    for (const ch of text) {
      if (ch >= "A" && ch <= "Z") {
        used[plainToCipher[ch]] = true;
      }
    }

    return {
      plainToCipher: plainToCipher,
      cipherToPlain: cipherToPlain,
      usedCiphers: Object.keys(used).sort()
    };
  }

  /* ------------------------------------------------------------
     Quote cells and keyboard UI
     ------------------------------------------------------------ */

  function buildKeyboard() {
    keyboardEl.innerHTML = "";
    keyEls = {};
    backspaceKeyEl = null;

    KEYBOARD_ROWS.forEach((rowKeys, rowIndex) => {
      const rowDiv = document.createElement("div");
      rowDiv.className = "keyboard-row";
      rowDiv.dataset.row = String(rowIndex + 1);

      for (const key of rowKeys) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "key";
        btn.dataset.key = key;

        if (key === "BACKSPACE") {
          btn.classList.add("wide");
          btn.setAttribute("aria-label", "Backspace");
          btn.innerHTML = BACKSPACE_ICON;
          backspaceKeyEl = btn;
        } else {
          btn.textContent = key;
          btn.disabled = true;
          btn.setAttribute("aria-label", "Guess " + key);
          keyEls[key] = btn;
        }

        rowDiv.appendChild(btn);
      }

      keyboardEl.appendChild(rowDiv);
    });
  }

  function buildQuoteView() {
    quoteEl.innerHTML = "";
    tileEls = {};
    cellCiphers = [];

    const words = state.text.split(/\s+/).filter(Boolean);

    for (const word of words) {
      const wordEl = document.createElement("span");
      wordEl.className = "word";

      for (const ch of word) {
        if (ch >= "A" && ch <= "Z") {
          const cipher = state.plainToCipher[ch];
          const cellIndex = cellCiphers.length;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "tile";
          btn.dataset.cipher = cipher;
          btn.dataset.index = String(cellIndex);

          const slot = document.createElement("span");
          slot.className = "tile-slot";
          slot.setAttribute("aria-hidden", "true");

          const glyph = document.createElement("span");
          glyph.className = "tile-glyph";

          const code = document.createElement("span");
          code.className = "tile-code";
          code.textContent = cipher;
          code.setAttribute("aria-hidden", "true");

          slot.appendChild(glyph);
          btn.appendChild(slot);
          btn.appendChild(code);

          if (!tileEls[cipher]) tileEls[cipher] = [];
          tileEls[cipher].push({ btn: btn, glyph: glyph });
          cellCiphers.push(cipher);
          wordEl.appendChild(btn);
        } else {
          const punct = document.createElement("span");
          punct.className = "quote-punct" + (/[0-9]/.test(ch) ? " is-digit" : "");
          punct.textContent = ch;
          punct.setAttribute("aria-hidden", "true");
          wordEl.appendChild(punct);
        }
      }

      quoteEl.appendChild(wordEl);
    }
  }

  function isPuzzleDecoded() {
    if (!state.usedCiphers.length) return false;
    for (const cipher of state.usedCiphers) {
      if (state.entries[cipher] !== state.cipherToPlain[cipher]) return false;
    }
    return true;
  }

  function hasEntry(cipher) {
    return Object.prototype.hasOwnProperty.call(state.entries, cipher);
  }

  function isHinted(cipher) {
    return Object.prototype.hasOwnProperty.call(state.hinted, cipher);
  }

  // Map each real letter currently on the board to the cipher letter using it.
  // Guesses are unique, so each real letter has at most one owner.
  function plainLetterOwners() {
    const owners = {};
    for (const cipher of Object.keys(state.entries)) {
      const letter = state.entries[cipher];
      if (typeof letter === "string" && letter.length === 1) {
        owners[letter] = cipher;
      }
    }
    return owners;
  }

  // Find a cell by scanning right from the given cell position, checking the
  // current cell first and wrapping back to the start of the quote at the end.
  function scanCellsRight(fromIndex, wantFilled) {
    const total = cellCiphers.length;
    if (!total) return null;

    const start = typeof fromIndex === "number" &&
      fromIndex >= 0 && fromIndex < total ? fromIndex : 0;

    for (let offset = 0; offset < total; offset += 1) {
      const index = (start + offset) % total;
      const cipher = cellCiphers[index];
      const isFilled = hasEntry(cipher);
      // Hinted cells are locked, so Backspace only stops on editable guesses.
      const matches = wantFilled
        ? isFilled && !isHinted(cipher)
        : !isFilled;
      if (matches) return index;
    }
    return null;
  }

  // Next incomplete cell to the right, used after entering a guess.
  function findNextIncompleteCell(fromIndex) {
    return scanCellsRight(fromIndex, false);
  }

  // Find a cell by scanning left from the given cell position, checking the
  // current cell first and wrapping to the end of the quote when needed.
  function scanCellsLeft(fromIndex, wantFilled) {
    const total = cellCiphers.length;
    if (!total) return null;

    const start = typeof fromIndex === "number" &&
      fromIndex >= 0 && fromIndex < total ? fromIndex : 0;

    for (let offset = 0; offset < total; offset += 1) {
      const index = (start - offset + total) % total;
      const cipher = cellCiphers[index];
      const isFilled = hasEntry(cipher);
      // Hinted cells are locked, so Backspace only stops on editable guesses.
      const matches = wantFilled
        ? isFilled && !isHinted(cipher)
        : !isFilled;
      if (matches) return index;
    }
    return null;
  }

  // Previous editable filled-in cell to the left, used by Backspace presses.
  function findPreviousFilledCell(fromIndex) {
    return scanCellsLeft(fromIndex, true);
  }

  function updateTiles() {
    for (const cipher of Object.keys(tileEls)) {
      const entry = state.entries[cipher];
      const isFilled = typeof entry === "string" && entry.length === 1;
      const hinted = isHinted(cipher);
      const isSelected = !hinted && state.selected === cipher;

      let glyph = "";
      let label = "Empty cell. Coded letter " + cipher +
        ". Select it to enter a letter.";

      if (isFilled) {
        glyph = entry;
        label = "Coded letter " + cipher + ", entered as " + entry +
          ". Select to change it.";
      }

      if (hinted) {
        label = "Coded letter " + cipher + ", revealed by hint as " + entry +
          ". Locked.";
      } else if (isSelected) {
        label = isFilled
          ? "Coded letter " + cipher + ", entered as " + entry +
            ", selected. Enter a replacement letter."
          : "Coded letter " + cipher + ", selected. Enter a letter.";
      }

      for (const tile of tileEls[cipher]) {
        tile.btn.classList.toggle("is-filled", isFilled);
        tile.btn.classList.toggle("is-hinted", hinted);
        tile.btn.classList.toggle("is-selected", isSelected);
        tile.btn.disabled = hinted;
        tile.btn.setAttribute("aria-label", label);
        tile.btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
        tile.glyph.textContent = glyph;
      }
    }
  }

  function updateKeyboard() {
    const cipher = state.selected;
    const hasSelection = !state.won && cipher !== null;
    const owners = plainLetterOwners();

    for (const letter of ALPHABET) {
      const btn = keyEls[letter];
      const owner = owners[letter];
      const isUsed = Boolean(owner);

      // Used letters hide in place (visibility, not display) so the remaining
      // keys never shift around.
      btn.classList.toggle("is-used", isUsed);
      btn.disabled = !hasSelection || isUsed;

      let label;
      if (isUsed) {
        label = letter + " is already used for cipher " + owner;
      } else if (hasSelection) {
        label = "Enter " + letter + " for cipher " + cipher;
      } else {
        label = "Enter " + letter + " (select a coded cell first)";
      }
      btn.setAttribute("aria-label", label);
    }

    if (backspaceKeyEl) {
      const specialDisabled = !hasSelection;
      const hasCurrentEntry = hasSelection && hasEntry(cipher) && !isHinted(cipher);
      const previousFilledIndex = hasSelection && !hasCurrentEntry
        ? findPreviousFilledCell(state.selectedIndex)
        : null;

      backspaceKeyEl.disabled = specialDisabled ||
        (!hasCurrentEntry && previousFilledIndex === null);

      let backspaceLabel;
      if (specialDisabled) {
        backspaceLabel = "Backspace (select a coded cell first)";
      } else if (hasCurrentEntry) {
        backspaceLabel = "Backspace — clear letter for cipher " + cipher;
      } else if (previousFilledIndex !== null) {
        backspaceLabel = "Backspace — go to previous filled letter, cipher " +
          cellCiphers[previousFilledIndex];
      } else {
        backspaceLabel = "Backspace (no filled letters to clear)";
      }
      backspaceKeyEl.setAttribute("aria-label", backspaceLabel);
    }
  }

  function refreshGameUI() {
    updateTiles();
    updateKeyboard();
  }

  /* ------------------------------------------------------------
     Game actions
     ------------------------------------------------------------ */

  function deselectCipher() {
    if (state.selected === null) return;
    state.selected = null;
    state.selectedIndex = null;
    refreshGameUI();
  }

  function selectCipher(cipher, cellIndex) {
    if (state.won || !state.text || !cipher || isHinted(cipher)) return;
    if (typeof cellIndex !== "number" || cellIndex < 0 ||
        cellIndex >= cellCiphers.length || cellCiphers[cellIndex] !== cipher) {
      return;
    }
    playerTouched = true;

    if (state.selected === cipher && state.selectedIndex === cellIndex) {
      deselectCipher();
      return;
    }

    state.selected = cipher;
    state.selectedIndex = cellIndex;
    refreshGameUI();
  }

  // If the selected cell has a guess, clear it. Otherwise jump to the
  // previous filled-in cell to the left (wrapping around), mirroring how a
  // guess advances right to the next incomplete cell, ready for the next
  // Backspace press to clear it too.
  function handleBackspace() {
    if (state.won || state.selected === null) return;

    const cipher = state.selected;
    if (isHinted(cipher)) return;

    if (hasEntry(cipher)) {
      delete state.entries[cipher];
      refreshGameUI();
      return;
    }

    const previousIndex = findPreviousFilledCell(state.selectedIndex);
    if (previousIndex === null) return;

    state.selectedIndex = previousIndex;
    state.selected = cellCiphers[previousIndex];
    refreshGameUI();
  }

  function handleGuess(letter) {
    if (state.won || state.selected === null) return;
    if (!letter || letter.length !== 1) return;

    // Each real letter can be assigned to only one cipher letter at a time.
    // This also ignores re-entering the letter already in the selected cell.
    if (plainLetterOwners()[letter]) return;
    if (isHinted(state.selected)) return;

    const cipher = state.selected;
    playerTouched = true;
    startTimer();
    state.entries[cipher] = letter;

    if (isPuzzleDecoded()) {
      finishGame();
      return;
    }

    const nextIndex = findNextIncompleteCell(state.selectedIndex);
    if (nextIndex !== null) {
      state.selectedIndex = nextIndex;
      state.selected = cellCiphers[nextIndex];
    }

    refreshGameUI();
  }

  function startNewGame() {
    removeConfetti();
    overlayEl.classList.add("hidden");
    appEl.inert = false;

    const quote = nextQuote();
    if (!quote) return;

    if (timerId) {
      window.clearInterval(timerId);
      timerId = 0;
    }
    timeStatEl.classList.remove("is-running");
    timeEl.textContent = formatTime(0);

    const nextState = createEmptyState();
    nextState.text = quote.text.toUpperCase();
    nextState.author = quote.author;

    const cipher = createCipher(nextState.text);
    nextState.plainToCipher = cipher.plainToCipher;
    nextState.cipherToPlain = cipher.cipherToPlain;
    nextState.usedCiphers = cipher.usedCiphers;
    state = nextState;

    winAuthorEl.textContent = "";

    buildQuoteView();
    refreshGameUI();
    updateBestDisplay();
  }

  // Reveal one random letter that has not been decoded correctly yet. Every
  // cell for that cipher is filled with the real letter, the letter comes off
  // the keyboard, and any earlier wrong use of that real letter is cleared so
  // no two cipher letters share a decoded letter.
  function applyHint() {
    if (state.won || !state.text) return;

    const candidates = [];
    for (const cipher of state.usedCiphers) {
      if (!isHinted(cipher) &&
          state.entries[cipher] !== state.cipherToPlain[cipher]) {
        candidates.push(cipher);
      }
    }
    if (!candidates.length) return;

    const cipher = candidates[Math.floor(Math.random() * candidates.length)];
    const letter = state.cipherToPlain[cipher];
    const owner = plainLetterOwners()[letter];

    if (owner && owner !== cipher) {
      delete state.entries[owner];
    }
    state.entries[cipher] = letter;
    state.hinted[cipher] = true;

    playerTouched = true;
    startTimer();

    if (isPuzzleDecoded()) {
      finishGame();
      return;
    }

    // A hinted cell is locked. If it was highlighted, move the highlight on to
    // the next incomplete cell (or clear it when none remains).
    if (state.selected !== null && isHinted(state.selected)) {
      const nextIndex = findNextIncompleteCell(state.selectedIndex);
      if (nextIndex !== null) {
        state.selectedIndex = nextIndex;
        state.selected = cellCiphers[nextIndex];
      } else {
        state.selected = null;
        state.selectedIndex = null;
      }
    }

    refreshGameUI();
  }

  function finishGame() {
    if (state.won) return;

    playerTouched = true;
    state.won = true;
    state.selected = null;
    state.selectedIndex = null;
    stopTimer();

    const score = Math.max(1, state.elapsedTenths);
    state.elapsedTenths = score;

    const previousBest = bestTime;
    const hadPreviousGame = scoreHistory.length > 0;
    const isNewBest = previousBest === null || score < previousBest;
    const showRecordMessage = isNewBest && hadPreviousGame;
    const showConfetti = showRecordMessage;

    if (isNewBest) {
      bestTime = score;
      saveBestTime(score);
    }

    scoreHistory.push(score);
    if (scoreHistory.length > HISTORY_LIMIT) {
      scoreHistory = scoreHistory.slice(-HISTORY_LIMIT);
    }
    saveHistory();

    winScoreEl.textContent = formatTime(score);
    winBestEl.textContent = formatTime(bestTime);
    winAuthorEl.textContent = "— " + state.author;
    recordMessageEl.textContent = showRecordMessage ? "New best time!" : "";
    recordMessageEl.hidden = !showRecordMessage;
    updateBestDisplay();

    updateTiles();
    updateKeyboard();
    showWinOverlay(score, showConfetti);
  }

  function showWinOverlay(score, withConfetti) {
    if (!state.won) return;

    overlayEl.classList.remove("hidden");
    appEl.inert = true;
    renderScoreDistribution(score);

    window.requestAnimationFrame(() => {
      try {
        playAgainBtn.focus({ preventScroll: true });
      } catch (error) {
        playAgainBtn.focus();
      }
    });

    if (withConfetti) launchConfetti();
  }

  /* ------------------------------------------------------------
     Score distribution chart
     ------------------------------------------------------------ */

  function bucketCountFor(min, max, step) {
    return Math.floor(max / step) - Math.floor(min / step) + 1;
  }

  function maxChartBuckets() {
    const plotWidth = chartPlotEl.clientWidth;
    if (!plotWidth) return CHART_MAX_BUCKETS;
    const availableWidth = Math.max(0, plotWidth - 12);
    const fit = Math.floor(
      (availableWidth + CHART_BAR_GAP) / (CHART_MIN_BAR_WIDTH + CHART_BAR_GAP)
    );
    return Math.max(2, Math.min(CHART_MAX_BUCKETS, fit));
  }

  function chooseBucketSize(min, max, maxBuckets) {
    const span = Math.max(1, max - min);
    const target = span / Math.max(1, maxBuckets - 1);

    for (const step of CHART_STEPS) {
      if (step >= target && bucketCountFor(min, max, step) <= maxBuckets) {
        return step;
      }
    }

    let step = CHART_STEPS[CHART_STEPS.length - 1];
    while (bucketCountFor(min, max, step) > maxBuckets) step *= 2;
    return step;
  }

  function renderScoreDistribution(currentScore) {
    const scores = scoreHistory;
    chartPlotEl.innerHTML = "";
    chartGamesEl.textContent = `${scores.length} game${scores.length === 1 ? "" : "s"}`;

    if (!scores.length) {
      chartPlotEl.setAttribute(
        "aria-label",
        "Score distribution. No games recorded yet."
      );
      return;
    }

    const lowest = Math.min.apply(null, scores);
    const highest = Math.max.apply(null, scores);
    const step = chooseBucketSize(lowest, highest, maxChartBuckets());
    const first = Math.floor(lowest / step) * step;
    const last = Math.floor(highest / step) * step;
    const currentBucket = Math.floor(currentScore / step) * step;

    const counts = {};
    for (const score of scores) {
      const key = Math.floor(score / step) * step;
      counts[key] = (counts[key] || 0) + 1;
    }

    let peak = 1;
    for (const key in counts) {
      if (Object.prototype.hasOwnProperty.call(counts, key) && counts[key] > peak) {
        peak = counts[key];
      }
    }

    const total = scores.length;
    const summary = [];

    for (let bucket = first; bucket <= last; bucket += step) {
      const count = counts[bucket] || 0;
      const isCurrent = bucket === currentBucket;
      const rangeEnd = bucket + step - 1;
      const range = `${formatTime(bucket)}–${formatTime(rangeEnd)}`;
      const rounded = Math.round((count / total) * 100);
      const percentLabel = count > 0 && rounded === 0 ? "<1%" : `${rounded}%`;

      const column = document.createElement("div");
      column.className = "chart-col" + (isCurrent ? " current" : "");

      const barArea = document.createElement("div");
      barArea.className = "chart-bar-area";
      barArea.title = `${range}: ${count} game${count === 1 ? "" : "s"} (${percentLabel})`;

      if (count > 0) {
        const bar = document.createElement("div");
        bar.className = "chart-bar";
        bar.style.height = `${Math.max(4, (count / peak) * 100)}%`;

        const label = document.createElement("span");
        label.className = "chart-bar-label";
        label.textContent = percentLabel;
        bar.appendChild(label);
        barArea.appendChild(bar);

        summary.push(`${range}: ${count} (${percentLabel})`);
      }

      column.appendChild(barArea);

      const tick = document.createElement("span");
      tick.className = "chart-tick";
      tick.textContent = formatTick(bucket);
      column.appendChild(tick);

      chartPlotEl.appendChild(column);
    }

    chartPlotEl.setAttribute(
      "aria-label",
      "Score distribution across " + total + (total === 1 ? " game" : " games") +
        ". " + summary.join(". ") + ". This game: " + formatTime(currentScore) + "."
    );
  }

  /* ------------------------------------------------------------
     Confetti
     ------------------------------------------------------------ */

  function launchConfetti() {
    if (reduceMotion.matches) return;

    const colors = [
      "#5eead4", "#2dd4bf", "#f5c451", "#ffe4a3",
      "#93c5fd", "#fb7185", "#f8fafc", "#38bdf8"
    ];
    const confettiCount = 70;

    for (let i = 0; i < confettiCount; i += 1) {
      const piece = document.createElement("div");
      piece.className = "confetti";
      piece.style.left = `${Math.random() * 100}vw`;
      piece.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
      piece.style.setProperty("--drift", `${((Math.random() - 0.5) * 170).toFixed(0)}px`);
      piece.style.animationDelay = `${Math.random() * 0.5}s`;
      piece.style.animationDuration = `${2.1 + Math.random() * 1.8}s`;

      const size = 6 + Math.random() * 8;
      piece.style.width = `${size}px`;
      piece.style.height = `${size * (Math.random() > 0.5 ? 1 : 0.55)}px`;
      piece.style.borderRadius = Math.random() > 0.55 ? "50%" : "2px";

      document.body.appendChild(piece);
      window.setTimeout(() => piece.remove(), 4500);
    }
  }

  function removeConfetti() {
    document.querySelectorAll(".confetti").forEach((el) => el.remove());
  }

  /* ------------------------------------------------------------
     Events
     ------------------------------------------------------------ */

  quoteEl.addEventListener("click", (event) => {
    const tile = event.target.closest ? event.target.closest(".tile") : null;
    if (!tile) return;
    selectCipher(tile.dataset.cipher, Number(tile.dataset.index));
  });

  keyboardEl.addEventListener("click", (event) => {
    const btn = event.target.closest ? event.target.closest(".key") : null;
    if (!btn || btn.disabled) return;

    const key = btn.dataset.key;
    if (key === "BACKSPACE") {
      handleBackspace();
      return;
    }

    handleGuess(key);
  });

  document.addEventListener("keydown", (event) => {
    if (!overlayEl.classList.contains("hidden")) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (state.won) return;

    if (event.key === "Escape") {
      if (state.selected !== null) {
        event.preventDefault();
        deselectCipher();
      }
      return;
    }

    if (event.key === "Backspace") {
      event.preventDefault();
      if (!event.repeat) handleBackspace();
      return;
    }

    if (event.key.length !== 1) return;
    const letter = event.key.toUpperCase();
    if (letter < "A" || letter > "Z" || !ALPHABET.includes(letter)) return;

    if (state.selected === null) {
      return;
    }

    event.preventDefault();
    if (event.repeat) return;
    handleGuess(letter);
  });

  hintBtn.addEventListener("click", () => {
    playerTouched = true;
    applyHint();
  });

  newGameBtn.addEventListener("click", () => {
    playerTouched = true;
    startNewGame();
  });

  playAgainBtn.addEventListener("click", () => {
    playerTouched = true;
    startNewGame();
  });

  window.addEventListener("resize", () => {
    if (overlayEl.classList.contains("hidden")) return;
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      resizeTimer = 0;
      if (!overlayEl.classList.contains("hidden")) {
        renderScoreDistribution(state.elapsedTenths);
      }
    }, 140);
  });

  /* ------------------------------------------------------------
     Boot
     ------------------------------------------------------------ */

  buildKeyboard();
  quotePool = parseQuotesText(FALLBACK_QUOTES.join("\n"));
  updateBestDisplay();
  startNewGame();

  const quoteLoad = loadQuotePool();
  quoteLoad.then((loaded) => {
    // Swap the placeholder subset for the full database only while the player
    // has not started on the opening quote yet.
    if (loaded && !playerTouched && state.startedAt === null && !state.won) {
      startNewGame();
    }
  });
})();
