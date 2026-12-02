(function () {
  'use strict';

  const WORD_LIST_SET = new Set(WORD_LIST);

  const STATE = {
    currentRow: 0,
    currentCol: 0,
    gameOver: false,
    won: false,
    hardMode: false,
    targetWord: '',
    guesses: [],
    revealedHints: { correct: {}, present: {}, absent: new Set() },
    isAnimating: false,
    stats: {
      played: 0,
      won: 0,
      currentStreak: 0,
      maxStreak: 0,
      guessDistribution: [0, 0, 0, 0, 0, 0]
    },
    settings: {
      hardMode: false,
      darkMode: false,
      highContrast: false,
      reduceMotion: false
    }
  };

  const DOM = {
    board: null,
    keyboard: null,
    messageArea: null,
    statsModal: null,
    settingsModal: null,
    toast: null,
    newGameBtn: null,
    settingsBtn: null,
    statsBtn: null,
    hardModeToggle: null,
    darkModeToggle: null,
    highContrastToggle: null,
    reduceMotionToggle: null,
    distributionChart: null,
    statPlayed: null,
    statWinPct: null,
    statCurrentStreak: null,
    statMaxStreak: null,
    modalCloses: null,
    lastFocusedElement: null
  };

  function initDOM() {
    DOM.board = document.getElementById('board');
    DOM.keyboard = document.getElementById('keyboard');
    DOM.messageArea = document.getElementById('message-area');
    DOM.statsModal = document.getElementById('stats-modal');
    DOM.settingsModal = document.getElementById('settings-modal');
    DOM.toast = document.getElementById('toast');
    DOM.newGameBtn = document.getElementById('new-game-btn');
    DOM.settingsBtn = document.getElementById('settings-btn');
    DOM.statsBtn = document.getElementById('stats-btn');
    DOM.hardModeToggle = document.getElementById('hard-mode-toggle');
    DOM.darkModeToggle = document.getElementById('dark-mode-toggle');
    DOM.highContrastToggle = document.getElementById('high-contrast-toggle');
    DOM.reduceMotionToggle = document.getElementById('reduce-motion-toggle');
    DOM.distributionChart = document.getElementById('distribution-chart');
    DOM.statPlayed = document.getElementById('stat-played');
    DOM.statWinPct = document.getElementById('stat-win-pct');
    DOM.statCurrentStreak = document.getElementById('stat-current-streak');
    DOM.statMaxStreak = document.getElementById('stat-max-streak');
    DOM.modalCloses = document.querySelectorAll('.modal-close');
  }

  function createBoard() {
    DOM.board.innerHTML = '';
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 5; col++) {
        const tile = document.createElement('div');
        tile.className = 'tile';
        tile.dataset.state = 'empty';
        tile.dataset.row = row;
        tile.dataset.col = col;
        tile.setAttribute('role', 'gridcell');
        tile.setAttribute('aria-label', `Row ${row + 1}, Column ${col + 1}, empty`);
        DOM.board.appendChild(tile);
      }
    }
  }

  function createKeyboard() {
    const rows = [
      ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
      ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
      ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACKSPACE']
    ];

    DOM.keyboard.innerHTML = '';
    rows.forEach((rowKeys, rowIndex) => {
      const rowDiv = document.createElement('div');
      rowDiv.className = 'keyboard-row';
      rowDiv.dataset.row = rowIndex + 1;
      rowKeys.forEach(key => {
        const btn = document.createElement('button');
        btn.className = 'key';
        btn.dataset.key = key;
        btn.setAttribute('role', 'button');
        btn.setAttribute('aria-label', key === 'ENTER' ? 'Enter' : key === 'BACKSPACE' ? 'Backspace' : key);
        if (key === 'ENTER' || key === 'BACKSPACE') {
          btn.classList.add('wide');
          btn.innerHTML = key === 'ENTER'
            ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true" style="pointer-events: none;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>'
            : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true" style="pointer-events: none;"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"></path><line x1="18" y1="9" x2="12" y2="15"></line><line x1="12" y1="9" x2="18" y2="15"></line></svg>';
        } else {
          btn.textContent = key;
        }
        rowDiv.appendChild(btn);
      });
      DOM.keyboard.appendChild(rowDiv);
    });
  }

  function getRandomWord() {
    const index = Math.floor(Math.random() * WORD_LIST.length);
    return WORD_LIST[index].toUpperCase();
  }

  function getDailyWord() {
    const today = new Date();
    const dateStr = today.toISOString().split('T')[0];
    let hash = 0;
    for (let i = 0; i < dateStr.length; i++) {
      hash = ((hash << 5) - hash) + dateStr.charCodeAt(i);
      hash |= 0;
    }
    const index = Math.abs(hash) % WORD_LIST.length;
    return WORD_LIST[index].toUpperCase();
  }

  function loadSettings() {
    try {
      const saved = localStorage.getItem('wordle_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        STATE.settings = { ...STATE.settings, ...parsed };
        applySettings();
      }
    } catch (e) {
      console.warn('Failed to load settings:', e);
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem('wordle_settings', JSON.stringify(STATE.settings));
    } catch (e) {
      console.warn('Failed to save settings:', e);
    }
  }

  function applySettings() {
    document.documentElement.dataset.theme = STATE.settings.darkMode ? 'dark' : 'light';
    document.documentElement.dataset.highContrast = STATE.settings.highContrast ? 'true' : 'false';
    document.documentElement.dataset.reduceMotion = STATE.settings.reduceMotion ? 'true' : 'false';

    DOM.hardModeToggle.checked = STATE.settings.hardMode;
    DOM.darkModeToggle.checked = STATE.settings.darkMode;
    DOM.highContrastToggle.checked = STATE.settings.highContrast;
    DOM.reduceMotionToggle.checked = STATE.settings.reduceMotion;

    STATE.hardMode = STATE.settings.hardMode;
  }

  function loadStats() {
    try {
      const saved = localStorage.getItem('wordle_stats');
      if (saved) {
        const parsed = JSON.parse(saved);
        STATE.stats = { ...STATE.stats, ...parsed };
      }
    } catch (e) {
      console.warn('Failed to load stats:', e);
    }
  }

  function saveStats() {
    try {
      localStorage.setItem('wordle_stats', JSON.stringify(STATE.stats));
    } catch (e) {
      console.warn('Failed to save stats:', e);
    }
  }

  function loadGameState() {
    try {
      const saved = localStorage.getItem('wordle_game_state');
      if (saved) {
        const parsed = JSON.parse(saved);
        const today = new Date().toISOString().split('T')[0];
        if (parsed.date === today) {
          STATE.currentRow = parsed.currentRow;
          STATE.currentCol = parsed.currentCol;
          STATE.gameOver = parsed.gameOver;
          STATE.won = parsed.won;
          STATE.guesses = parsed.guesses || [];
          STATE.revealedHints = parsed.revealedHints || { correct: {}, present: {}, absent: new Set() };
          STATE.targetWord = parsed.targetWord;
          STATE.isAnimating = false;

          restoreBoard();
          restoreKeyboard();

          if (STATE.gameOver) {
            showStatsModal();
          } else {
            DOM.keyboard.querySelectorAll('.key').forEach(key => {
              key.disabled = false;
            });
          }
          return true;
        }
      }
    } catch (e) {
      console.warn('Failed to load game state:', e);
    }
    return false;
  }

  function saveGameState() {
    if (STATE.gameOver) {
      localStorage.removeItem('wordle_game_state');
      return;
    }
    try {
      const today = new Date().toISOString().split('T')[0];
      const stateToSave = {
        date: today,
        currentRow: STATE.currentRow,
        currentCol: STATE.currentCol,
        gameOver: STATE.gameOver,
        won: STATE.won,
        guesses: STATE.guesses,
        revealedHints: {
          correct: STATE.revealedHints.correct,
          present: STATE.revealedHints.present,
          absent: Array.from(STATE.revealedHints.absent)
        },
        targetWord: STATE.targetWord
      };
      localStorage.setItem('wordle_game_state', JSON.stringify(stateToSave));
    } catch (e) {
      console.warn('Failed to save game state:', e);
    }
  }

  function restoreBoard() {
    const tiles = DOM.board.querySelectorAll('.tile');
    STATE.guesses.forEach((guess, rowIdx) => {
      const guessWord = guess.join('');
      const evaluation = evaluateGuess(guessWord, STATE.targetWord);
      guess.forEach((letter, colIdx) => {
        const tileIndex = rowIdx * 5 + colIdx;
        const tile = tiles[tileIndex];
        if (tile) {
          tile.textContent = letter;
          tile.dataset.state = evaluation[colIdx];
          tile.setAttribute('aria-label', `Row ${rowIdx + 1}, Column ${colIdx + 1}, ${evaluation[colIdx]}`);
        }
      });
    });
    if (STATE.currentRow < 6 && STATE.currentCol > 0) {
      const currentTileIndex = STATE.currentRow * 5 + STATE.currentCol - 1;
      const currentTile = tiles[currentTileIndex];
      if (currentTile) {
        currentTile.focus();
      }
    }
  }

  function restoreKeyboard() {
    const keyStates = {};
    STATE.guesses.forEach(guess => {
      const evaluation = evaluateGuess(guess.join(''), STATE.targetWord);
      guess.forEach((letter, idx) => {
        const state = evaluation[idx];
        if (!keyStates[letter] || priority(state) > priority(keyStates[letter])) {
          keyStates[letter] = state;
        }
      });
    });
    Object.entries(keyStates).forEach(([letter, state]) => {
      updateKeyState(letter, state);
    });
  }

  function priority(state) {
    if (state === 'correct') return 3;
    if (state === 'present') return 2;
    return 1;
  }

  function newGame() {
    STATE.currentRow = 0;
    STATE.currentCol = 0;
    STATE.gameOver = false;
    STATE.won = false;
    STATE.guesses = [];
    STATE.revealedHints = { correct: {}, present: {}, absent: new Set() };
    STATE.targetWord = getRandomWord();
    STATE.isAnimating = false;

    createBoard();
    resetKeyboard();
    clearMessage();
    saveGameState();
  }

  function resetKeyboard() {
    DOM.keyboard.querySelectorAll('.key').forEach(key => {
      key.dataset.state = '';
      key.disabled = false;
    });
  }

  function evaluateGuess(guess, target) {
    const result = new Array(5).fill('absent');
    const targetChars = target.split('');
    const guessChars = guess.split('');

    guessChars.forEach((char, i) => {
      if (char === targetChars[i]) {
        result[i] = 'correct';
        targetChars[i] = null;
      }
    });

    guessChars.forEach((char, i) => {
      if (result[i] === 'correct') return;
      const idx = targetChars.indexOf(char);
      if (idx !== -1) {
        result[i] = 'present';
        targetChars[idx] = null;
      }
    });

    return result;
  }

  function updateHints(guess, evaluation) {
    const letterCounts = {};

    guess.split('').forEach((letter, idx) => {
      const state = evaluation[idx];
      if (state === 'correct') {
        STATE.revealedHints.correct[idx] = letter;
        letterCounts[letter] = (letterCounts[letter] || 0) + 1;
      } else if (state === 'present') {
        letterCounts[letter] = (letterCounts[letter] || 0) + 1;
      }
    });

    Object.entries(letterCounts).forEach(([letter, count]) => {
      const currentMax = STATE.revealedHints.present[letter] || 0;
      if (count > currentMax) {
        STATE.revealedHints.present[letter] = count;
      }
    });
  }

  function checkHardMode(guess) {
    if (!STATE.hardMode) return true;

    const guessChars = guess.split('');

    for (const [pos, letter] of Object.entries(STATE.revealedHints.correct)) {
      if (guessChars[pos] !== letter) {
        showMessage(`Must use "${letter}" in position ${parseInt(pos) + 1}`);
        return false;
      }
    }

    for (const [letter, requiredCount] of Object.entries(STATE.revealedHints.present)) {
      const countInGuess = guessChars.filter(c => c === letter).length;
      if (countInGuess < requiredCount) {
        showMessage(`Must use "${letter}"`);
        return false;
      }
    }

    return true;
  }

  function updateKeyState(letter, state) {
    const key = DOM.keyboard.querySelector(`.key[data-key="${letter}"]`);
    if (key && !['ENTER', 'BACKSPACE'].includes(letter)) {
      const currentState = key.dataset.state;
      if (!currentState || priority(state) > priority(currentState)) {
        key.dataset.state = state;
      }
    }
  }

  function animateRow(rowIdx, evaluation, callback) {
    const tiles = DOM.board.querySelectorAll(`.tile[data-row="${rowIdx}"]`);
    STATE.isAnimating = true;

    const delays = evaluation.map((_, i) => i * 200);
    const totalDelay = Math.max(...delays) + 450;

    evaluation.forEach((state, colIdx) => {
      const tile = tiles[colIdx];
      setTimeout(() => {
        tile.dataset.state = state;
        tile.classList.add('flipping');
        tile.setAttribute('aria-label', `Row ${rowIdx + 1}, Column ${colIdx + 1}, ${state}`);
      }, delays[colIdx]);
    });

    setTimeout(() => {
      tiles.forEach(tile => tile.classList.remove('flipping'));
      evaluation.forEach((state, colIdx) => {
        const letter = tiles[colIdx].textContent;
        updateKeyState(letter, state);
      });
      STATE.isAnimating = false;
      if (callback) callback();
    }, totalDelay);
  }

  function shakeRow(rowIdx) {
    const board = DOM.board;
    board.classList.add('shaking');
    const tiles = board.querySelectorAll(`.tile[data-row="${rowIdx}"]`);
    tiles.forEach(tile => {
      if (tile.dataset.state === 'filled') {
        tile.dataset.state = 'filled';
      }
    });
    setTimeout(() => board.classList.remove('shaking'), 400);
  }

  function showMessage(text) {
    DOM.messageArea.textContent = text;
    DOM.messageArea.style.opacity = '1';
    setTimeout(() => {
      DOM.messageArea.style.opacity = '0';
    }, 2000);
  }

  function announceToScreenReader(text, priority = 'polite') {
    const announcer = document.createElement('div');
    announcer.setAttribute('role', 'status');
    announcer.setAttribute('aria-live', priority);
    announcer.setAttribute('aria-atomic', 'true');
    announcer.className = 'visually-hidden';
    announcer.textContent = text;
    document.body.appendChild(announcer);
    setTimeout(() => document.body.removeChild(announcer), 1000);
  }

  function clearMessage() {
    DOM.messageArea.textContent = '';
    DOM.messageArea.style.opacity = '0';
  }

  function showToast(text) {
    DOM.toast.textContent = text;
    DOM.toast.hidden = false;
    setTimeout(() => {
      DOM.toast.hidden = true;
    }, 2000);
  }

  function hapticFeedback(type) {
    if (navigator.vibrate && !STATE.settings.reduceMotion) {
      const patterns = {
        light: [10],
        medium: [20],
        heavy: [30],
        error: [10, 50, 10]
      };
      navigator.vibrate(patterns[type] || patterns.light);
    }
  }

  function handleKeyInput(key) {
    if (STATE.gameOver || STATE.isAnimating) return;

    if (key === 'ENTER') {
      submitGuess();
    } else if (key === 'BACKSPACE') {
      deleteLetter();
    } else if (/^[A-Z]$/.test(key)) {
      addLetter(key);
    }
  }

  function addLetter(letter) {
    if (STATE.currentCol >= 5) return;

    const tileIndex = STATE.currentRow * 5 + STATE.currentCol;
    const tiles = DOM.board.querySelectorAll('.tile');
    const tile = tiles[tileIndex];
    tile.textContent = letter;
    tile.dataset.state = 'filled';
    tile.setAttribute('aria-label', `Row ${STATE.currentRow + 1}, Column ${STATE.currentCol + 1}, ${letter}`);
    STATE.currentCol++;
    saveGameState();
  }

  function deleteLetter() {
    if (STATE.currentCol <= 0) return;

    STATE.currentCol--;
    const tileIndex = STATE.currentRow * 5 + STATE.currentCol;
    const tiles = DOM.board.querySelectorAll('.tile');
    const tile = tiles[tileIndex];
    tile.textContent = '';
    tile.dataset.state = 'empty';
    tile.setAttribute('aria-label', `Row ${STATE.currentRow + 1}, Column ${STATE.currentCol + 1}, empty`);
    saveGameState();
  }

  function submitGuess() {
    if (STATE.currentCol !== 5) {
      showMessage('Not enough letters');
      announceToScreenReader('Not enough letters', 'assertive');
      shakeRow(STATE.currentRow);
      hapticFeedback('error');
      return;
    }

    const tiles = DOM.board.querySelectorAll('.tile');
    const guess = Array.from(tiles)
      .slice(STATE.currentRow * 5, STATE.currentRow * 5 + 5)
      .map(t => t.textContent)
      .join('');

    if (!WORD_LIST_SET.has(guess.toLowerCase())) {
      showMessage('Not in word list');
      announceToScreenReader('Not in word list', 'assertive');
      shakeRow(STATE.currentRow);
      hapticFeedback('error');
      return;
    }

    if (!checkHardMode(guess)) {
      shakeRow(STATE.currentRow);
      hapticFeedback('error');
      return;
    }

    const evaluation = evaluateGuess(guess, STATE.targetWord);
    STATE.guesses.push(guess.split(''));
    updateHints(guess, evaluation);

    animateRow(STATE.currentRow, evaluation, () => {
      const allCorrect = evaluation.every(s => s === 'correct');

      if (allCorrect) {
        STATE.won = true;
        STATE.gameOver = true;
        handleWin(STATE.currentRow + 1);
      } else if (STATE.currentRow === 5) {
        STATE.gameOver = true;
        handleLoss();
      } else {
        STATE.currentRow++;
        STATE.currentCol = 0;
        saveGameState();
      }
    });
  }

  function handleWin(guessCount) {
    STATE.stats.played++;
    STATE.stats.won++;
    STATE.stats.currentStreak++;
    STATE.stats.maxStreak = Math.max(STATE.stats.maxStreak, STATE.stats.currentStreak);
    STATE.stats.guessDistribution[guessCount - 1]++;
    saveStats();
    saveGameState();
    announceToScreenReader(`You won in ${guessCount} guesses!`, 'assertive');
    hapticFeedback('medium');
    setTimeout(showStatsModal, 500);
  }

  function handleLoss() {
    STATE.stats.played++;
    STATE.stats.currentStreak = 0;
    saveStats();
    saveGameState();
    setTimeout(() => {
      showMessage(`The word was ${STATE.targetWord}`);
      announceToScreenReader(`Game over. The word was ${STATE.targetWord}`, 'assertive');
      hapticFeedback('heavy');
      setTimeout(showStatsModal, 2000);
    }, 500);
  }

  function showStatsModal() {
    updateStatsDisplay();
    DOM.lastFocusedElement = document.activeElement;
    DOM.statsModal.hidden = false;
    trapFocus(DOM.statsModal);
    DOM.newGameBtn.focus();
  }

  function hideStatsModal() {
    DOM.statsModal.hidden = true;
    if (DOM.lastFocusedElement) {
      DOM.lastFocusedElement.focus();
    }
  }

  function showSettingsModal() {
    DOM.lastFocusedElement = document.activeElement;
    DOM.settingsModal.hidden = false;
    trapFocus(DOM.settingsModal);
    DOM.hardModeToggle.focus();
  }

  function hideSettingsModal() {
    DOM.settingsModal.hidden = true;
    if (DOM.lastFocusedElement) {
      DOM.lastFocusedElement.focus();
    }
  }

  function trapFocus(modal) {
    const focusableElements = modal.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    modal.addEventListener('keydown', function handleTab(e) {
      if (e.key !== 'Tab') return;
      if (e.shiftKey) {
        if (document.activeElement === firstElement) {
          e.preventDefault();
          lastElement.focus();
        }
      } else {
        if (document.activeElement === lastElement) {
          e.preventDefault();
          firstElement.focus();
        }
      }
    });
  }

  function updateStatsDisplay() {
    DOM.statPlayed.textContent = STATE.stats.played;
    const winPct = STATE.stats.played > 0
      ? Math.round((STATE.stats.won / STATE.stats.played) * 100)
      : 0;
    DOM.statWinPct.textContent = `${winPct}%`;
    DOM.statCurrentStreak.textContent = STATE.stats.currentStreak;
    DOM.statMaxStreak.textContent = STATE.stats.maxStreak;

    DOM.distributionChart.innerHTML = '';
    const maxDist = Math.max(...STATE.stats.guessDistribution, 1);

    STATE.stats.guessDistribution.forEach((count, i) => {
      const row = document.createElement('div');
      row.className = 'distribution-row';
      const percentage = maxDist > 0 ? (count / maxDist) * 100 : 0;
      row.innerHTML = `
        <span class="distribution-label">${i + 1}</span>
        <div class="distribution-bar-container">
          <div class="distribution-bar" style="width: ${percentage}%"></div>
        </div>
        <span class="distribution-count">${count}</span>
      `;
      DOM.distributionChart.appendChild(row);
    });
  }

  function bindEvents() {
    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      const key = e.key.toUpperCase();
      if (key === 'ENTER' || key === 'BACKSPACE' || /^[A-Z]$/.test(key)) {
        e.preventDefault();
        handleKeyInput(key);
      }
    });

    let touchHandled = false;

    DOM.keyboard.addEventListener('click', (e) => {
      if (touchHandled) {
        touchHandled = false;
        return;
      }
      const keyBtn = e.target.closest('.key');
      if (!keyBtn) return;
      const key = keyBtn.dataset.key;
      handleKeyInput(key);
      hapticFeedback('light');
    });

    DOM.keyboard.addEventListener('touchstart', (e) => {
      const keyBtn = e.target.closest('.key');
      if (!keyBtn) return;
      keyBtn.classList.add('touch-active');
      touchHandled = true;
    }, { passive: true });

    DOM.keyboard.addEventListener('touchend', (e) => {
      const keyBtn = e.target.closest('.key');
      if (!keyBtn) return;
      keyBtn.classList.remove('touch-active');
      const key = keyBtn.dataset.key;
      handleKeyInput(key);
      hapticFeedback('light');
      e.preventDefault();
    }, { passive: false });

    DOM.keyboard.addEventListener('touchcancel', (e) => {
      const keyBtn = e.target.closest('.key');
      if (keyBtn) keyBtn.classList.remove('touch-active');
      touchHandled = false;
    }, { passive: true });

    DOM.settingsBtn.addEventListener('click', showSettingsModal);
    DOM.statsBtn.addEventListener('click', showStatsModal);
    DOM.newGameBtn.addEventListener('click', () => {
      hideStatsModal();
      newGame();
    });

    DOM.modalCloses.forEach(btn => {
      btn.addEventListener('click', () => {
        hideStatsModal();
        hideSettingsModal();
      });
    });

    DOM.statsModal.querySelector('.modal-backdrop').addEventListener('click', hideStatsModal);
    DOM.settingsModal.querySelector('.modal-backdrop').addEventListener('click', hideSettingsModal);

    DOM.hardModeToggle.addEventListener('change', () => {
      STATE.settings.hardMode = DOM.hardModeToggle.checked;
      STATE.hardMode = STATE.settings.hardMode;
      saveSettings();
    });

    DOM.darkModeToggle.addEventListener('change', () => {
      STATE.settings.darkMode = DOM.darkModeToggle.checked;
      applySettings();
      saveSettings();
    });

    DOM.highContrastToggle.addEventListener('change', () => {
      STATE.settings.highContrast = DOM.highContrastToggle.checked;
      applySettings();
      saveSettings();
    });

    DOM.reduceMotionToggle.addEventListener('change', () => {
      STATE.settings.reduceMotion = DOM.reduceMotionToggle.checked;
      applySettings();
      saveSettings();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        hideStatsModal();
        hideSettingsModal();
      }
    });

    let lastDate = new Date().toISOString().split('T')[0];
    setInterval(() => {
      const currentDate = new Date().toISOString().split('T')[0];
      if (currentDate !== lastDate) {
        lastDate = currentDate;
        newGame();
      }
    }, 60000);
  }

  function init() {
    initDOM();
    createBoard();
    createKeyboard();
    loadSettings();
    loadStats();

    localStorage.removeItem('wordle_game_state');

    newGame();

    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();