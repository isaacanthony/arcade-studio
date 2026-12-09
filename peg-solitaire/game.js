const Game = (function() {
  'use strict';

  const BOARD_SHAPES = {
    triangle: {
      holes: [
        { row: 0, col: 0 },
        { row: 1, col: 0 }, { row: 1, col: 1 },
        { row: 2, col: 0 }, { row: 2, col: 1 }, { row: 2, col: 2 },
        { row: 3, col: 0 }, { row: 3, col: 1 }, { row: 3, col: 2 }, { row: 3, col: 3 },
        { row: 4, col: 0 }, { row: 4, col: 1 }, { row: 4, col: 2 }, { row: 4, col: 3 }, { row: 4, col: 4 }
      ],
      moves: [
        [0, 1, 3], [0, 2, 5],
        [1, 3, 6], [1, 4, 8],
        [2, 4, 7], [2, 5, 9],
        [3, 1, 0], [3, 4, 5], [3, 6, 10], [3, 7, 12],
        [4, 7, 11], [4, 8, 13],
        [5, 2, 0], [5, 4, 3], [5, 8, 12], [5, 9, 14],
        [6, 3, 1], [6, 7, 8],
        [7, 4, 2], [7, 8, 9],
        [8, 4, 1], [8, 7, 6],
        [9, 5, 2], [9, 8, 7],
        [10, 6, 3], [10, 11, 12],
        [11, 7, 4], [11, 12, 13],
        [12, 7, 3], [12, 8, 5], [12, 11, 10], [12, 13, 14],
        [13, 8, 4], [13, 12, 11],
        [14, 9, 5], [14, 13, 12]
      ],
      defaultEmpty: 7,
      rows: 5,
      totalHoles: 15,
      lattice: 'tri'
    },
    cross: {
      holes: [
        { row: 0, col: 2 }, { row: 0, col: 3 },
        { row: 1, col: 2 }, { row: 1, col: 3 },
        { row: 2, col: 0 }, { row: 2, col: 1 }, { row: 2, col: 2 }, { row: 2, col: 3 }, { row: 2, col: 4 }, { row: 2, col: 5 },
        { row: 3, col: 0 }, { row: 3, col: 1 }, { row: 3, col: 2 }, { row: 3, col: 3 }, { row: 3, col: 4 }, { row: 3, col: 5 },
        { row: 4, col: 2 }, { row: 4, col: 3 },
        { row: 5, col: 2 }, { row: 5, col: 3 }
      ],
      moves: [],
      defaultEmpty: 6,
      rows: 6,
      totalHoles: 20
    },
    cross3: {
      holes: [
        { row: 0, col: 2 }, { row: 0, col: 3 }, { row: 0, col: 4 },
        { row: 1, col: 2 }, { row: 1, col: 3 }, { row: 1, col: 4 },
        { row: 2, col: 0 }, { row: 2, col: 1 }, { row: 2, col: 2 }, { row: 2, col: 3 }, { row: 2, col: 4 }, { row: 2, col: 5 }, { row: 2, col: 6 },
        { row: 3, col: 0 }, { row: 3, col: 1 }, { row: 3, col: 2 }, { row: 3, col: 3 }, { row: 3, col: 4 }, { row: 3, col: 5 }, { row: 3, col: 6 },
        { row: 4, col: 0 }, { row: 4, col: 1 }, { row: 4, col: 2 }, { row: 4, col: 3 }, { row: 4, col: 4 }, { row: 4, col: 5 }, { row: 4, col: 6 },
        { row: 5, col: 2 }, { row: 5, col: 3 }, { row: 5, col: 4 },
        { row: 6, col: 2 }, { row: 6, col: 3 }, { row: 6, col: 4 }
      ],
      moves: [],
      defaultEmpty: 16,
      rows: 7,
      totalHoles: 33
    },
    square: {
      holes: [
        { row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 }, { row: 0, col: 3 }, { row: 0, col: 4 },
        { row: 1, col: 0 }, { row: 1, col: 1 }, { row: 1, col: 2 }, { row: 1, col: 3 }, { row: 1, col: 4 },
        { row: 2, col: 0 }, { row: 2, col: 1 }, { row: 2, col: 2 }, { row: 2, col: 3 }, { row: 2, col: 4 },
        { row: 3, col: 0 }, { row: 3, col: 1 }, { row: 3, col: 2 }, { row: 3, col: 3 }, { row: 3, col: 4 },
        { row: 4, col: 0 }, { row: 4, col: 1 }, { row: 4, col: 2 }, { row: 4, col: 3 }, { row: 4, col: 4 }
      ],
      moves: [],
      defaultEmpty: 12,
      rows: 5,
      totalHoles: 25
    }
  };

  let currentShape = 'triangle';
  let initialEmptyIndex = 7;

  // Build valid jumps from hole coordinates.
  // Triangle lattice: horizontal + the two diagonal directions.
  // Square lattice (cross/square): orthogonal only.
  function computeMoves(holes, lattice) {
    const at = new Map();
    holes.forEach((h, i) => at.set(h.row + ',' + h.col, i));
    const dirs = lattice === 'tri'
      ? [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1]]
      : [[0, 1], [0, -1], [1, 0], [-1, 0]];
    const moves = [];
    holes.forEach((h, i) => {
      dirs.forEach(([dr, dc]) => {
        const mid = at.get((h.row + dr) + ',' + (h.col + dc));
        const to = at.get((h.row + 2 * dr) + ',' + (h.col + 2 * dc));
        if (mid !== undefined && to !== undefined) {
          moves.push([i, mid, to]);
        }
      });
    });
    return moves;
  }

  let VALID_MOVES = computeMoves(BOARD_SHAPES.triangle.holes, 'tri');

  let state = {
    board: [],
    selectedPeg: null,
    moveHistory: [],
    gameOver: false,
    // Per-board-type finished-game scores (each entry = pegs remaining)
    scoresByShape: { triangle: [], cross: [], cross3: [], square: [] }
  };

  const elements = {};

  function init() {
    cacheElements();
    loadScoreHistory();
    renderBoard();
    bindEvents();
    newGame();
  }

  function cacheElements() {
    elements.boardSvg = document.getElementById('board-svg');
    elements.holesLayer = document.getElementById('holes-layer');
    elements.pegsLayer = document.getElementById('pegs-layer');
    elements.newGameBtn = document.getElementById('new-game-btn');
    elements.gameOverDialog = document.getElementById('game-over-dialog');
    elements.scoreChart = document.getElementById('score-chart');
    elements.gameOverGames = document.getElementById('game-over-games');
    elements.gearBtn = document.getElementById('gear-btn');
    elements.gearMenu = document.getElementById('gear-menu');
    elements.confirmDialog = document.getElementById('confirm-dialog');
    elements.confirmOk = document.getElementById('confirm-ok');
    elements.confirmCancel = document.getElementById('confirm-cancel');
  }

  function loadScoreHistory() {
    try {
      const stored = localStorage.getItem('pegSolitaireScoresByShape');
      if (stored) {
        const parsed = JSON.parse(stored);
        Object.keys(BOARD_SHAPES).forEach(k => {
          if (Array.isArray(parsed[k])) state.scoresByShape[k] = parsed[k];
        });
      } else {
        // Migrate legacy flat history into the triangle bucket
        const legacy = localStorage.getItem('pegSolitaireScores');
        if (legacy) {
          const arr = JSON.parse(legacy);
          if (Array.isArray(arr)) state.scoresByShape.triangle = arr;
        }
      }
    } catch (e) {
      console.warn('Failed to load score history:', e);
    }
  }

  function saveScoreHistory() {
    try {
      const out = {};
      Object.keys(state.scoresByShape).forEach(k => {
        out[k] = state.scoresByShape[k].slice(-100);
      });
      localStorage.setItem('pegSolitaireScoresByShape', JSON.stringify(out));
    } catch (e) {
      console.warn('Failed to save score history:', e);
    }
  }

  function createBoardGeometry(holes, lattice) {
    const svgWidth = 400;
    const svgHeight = 350;
    const margin = 40;
    const usableWidth = svgWidth - 2 * margin;
    const usableHeight = svgHeight - 2 * margin;

    if (lattice === 'tri') {
      // Triangular lattice: center each row horizontally (staggered rows)
      const rowsMap = new Map();
      holes.forEach((pos, index) => {
        if (!rowsMap.has(pos.row)) rowsMap.set(pos.row, []);
        rowsMap.get(pos.row).push({ pos, index });
      });
      const rowKeys = [...rowsMap.keys()].sort((a, b) => a - b);
      const numRows = rowKeys.length;
      const maxCount = Math.max(...rowKeys.map(r => rowsMap.get(r).length));
      const hSpacing = maxCount > 1 ? usableWidth / (maxCount - 1) : usableWidth;
      const vSpacing = numRows > 1 ? usableHeight / (numRows - 1) : usableHeight;
      const spacing = Math.min(hSpacing, vSpacing);
      const radius = spacing * 0.35;
      const totalHeight = (numRows - 1) * spacing;
      const topY = (svgHeight - totalHeight) / 2;
      const centerX = svgWidth / 2;
      const geo = new Array(holes.length);
      rowKeys.forEach((row, rowIdx) => {
        const rowHoles = rowsMap.get(row);
        const count = rowHoles.length;
        const cy = topY + rowIdx * spacing;
        rowHoles.forEach((h, i) => {
          const cx = centerX + (i - (count - 1) / 2) * spacing;
          geo[h.index] = { index: h.index, cx, cy, radius, row: h.pos.row, col: h.pos.col };
        });
      });
      return geo;
    }

    // Square lattice: align holes by their (col, row) grid indices so
    // multi-wide arms line up across rows
    const minRow = Math.min(...holes.map(h => h.row));
    const maxRow = Math.max(...holes.map(h => h.row));
    const minCol = Math.min(...holes.map(h => h.col));
    const maxCol = Math.max(...holes.map(h => h.col));
    const cols = maxCol - minCol + 1;
    const rows = maxRow - minRow + 1;
    const hSpacing = cols > 1 ? usableWidth / (cols - 1) : usableWidth;
    const vSpacing = rows > 1 ? usableHeight / (rows - 1) : usableHeight;
    const spacing = Math.min(hSpacing, vSpacing);
    const radius = spacing * 0.35;
    const totalW = (cols - 1) * spacing;
    const totalH = (rows - 1) * spacing;
    const leftX = (svgWidth - totalW) / 2;
    const topY = (svgHeight - totalH) / 2;

    return holes.map((pos, index) => ({
      index,
      cx: leftX + (pos.col - minCol) * spacing,
      cy: topY + (pos.row - minRow) * spacing,
      radius,
      row: pos.row,
      col: pos.col
    }));
  }

  let holeGeometry = createBoardGeometry(BOARD_SHAPES.triangle.holes, 'tri');

  function updateBoardGeometry(shape) {
    const lattice = shape.lattice || 'square';
    holeGeometry = createBoardGeometry(shape.holes, lattice);
    VALID_MOVES = computeMoves(shape.holes, lattice);
  }

  function renderBoard() {
    elements.holesLayer.innerHTML = '';
    elements.pegsLayer.innerHTML = '';

    holeGeometry.forEach(geo => {
      const holeGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      holeGroup.classList.add('hole');
      holeGroup.dataset.index = geo.index;
      holeGroup.setAttribute('role', 'button');
      holeGroup.setAttribute('tabindex', '0');
      holeGroup.setAttribute('aria-label', `Hole ${geo.index + 1}, row ${geo.row + 1}, position ${geo.col + 1}`);

      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.classList.add('hole-circle');
      circle.setAttribute('cx', geo.cx);
      circle.setAttribute('cy', geo.cy);
      circle.setAttribute('r', geo.radius);
      circle.setAttribute('fill', '#3d3d3d');
      circle.setAttribute('stroke', '#2c3e50');
      circle.setAttribute('stroke-width', '2');

      holeGroup.appendChild(circle);
      elements.holesLayer.appendChild(holeGroup);
    });
  }

  function renderPegs() {
    elements.pegsLayer.innerHTML = '';

    state.board.forEach((hasPeg, index) => {
      if (!hasPeg) return;

      const geo = holeGeometry[index];
      if (!geo) return;
      const pegGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      pegGroup.classList.add('peg');
      pegGroup.dataset.index = index;
      pegGroup.setAttribute('role', 'button');
      pegGroup.setAttribute('tabindex', '0');
      pegGroup.setAttribute('aria-label', 'Peg at hole ' + (index + 1));

      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.classList.add('peg-circle');
      circle.setAttribute('cx', geo.cx);
      circle.setAttribute('cy', geo.cy);
      circle.setAttribute('r', geo.radius * 0.85);
      circle.setAttribute('fill', '#e74c3c');
      circle.setAttribute('stroke', '#ff6b5b');
      circle.setAttribute('stroke-width', '1.5');

      pegGroup.appendChild(circle);
      elements.pegsLayer.appendChild(pegGroup);
    });
  }

  function newGame() {
    const hasMoves = state.moveHistory.length > 0 && !state.gameOver;
    if (hasMoves) {
      showConfirmDialog(() => startNewGame());
      return;
    }
    startNewGame();
  }

  function startNewGame() {
    const shape = BOARD_SHAPES[currentShape];

    initialEmptyIndex = Math.floor(Math.random() * shape.totalHoles);
    state.board = new Array(shape.totalHoles).fill(true);
    state.board[initialEmptyIndex] = false;
    state.selectedPeg = null;
    state.moveHistory = [];
    state.gameOver = false;
    elements.gameOverDialog.close();

    updateBoardGeometry(shape);
    renderBoard();
    renderPegs();
    updateBoardAria();
  }

  function showConfirmDialog(onConfirm) {
    elements.confirmDialog.dataset.confirmed = 'false';
    const handleConfirm = () => {
      cleanup();
      onConfirm();
    };
    const handleCancel = () => {
      cleanup();
    };
    const cleanup = () => {
      elements.confirmOk.removeEventListener('click', handleConfirm);
      elements.confirmCancel.removeEventListener('click', handleCancel);
      elements.confirmDialog.removeEventListener('close', handleCancel);
      elements.confirmDialog.close();
    };
    elements.confirmOk.addEventListener('click', handleConfirm, { once: true });
    elements.confirmCancel.addEventListener('click', handleCancel, { once: true });
    elements.confirmDialog.addEventListener('close', handleCancel, { once: true });
    elements.confirmDialog.showModal();
    elements.confirmOk.focus();
  }

  function handleHoleClick(index) {
    if (state.gameOver) return;

    const hasPeg = state.board[index];

    if (hasPeg) {
      // Clicking the already-selected peg deselects it; another peg selects it
      if (state.selectedPeg === index) {
        clearSelection();
      } else {
        selectPeg(index);
      }
    } else if (state.selectedPeg !== null) {
      // Empty hole: move if it's a valid target, otherwise deselect
      attemptMove(state.selectedPeg, index);
    }
  }

  function selectPeg(index) {
    clearSelection();
    state.selectedPeg = index;
    const pegEl = elements.pegsLayer.querySelector(`[data-index="${index}"]`);
    if (pegEl) {
      pegEl.classList.add('selected');
      pegEl.setAttribute('aria-pressed', 'true');
    }
    highlightValidTargets(index);
    updateBoardAria();
  }

  function clearSelection() {
    if (state.selectedPeg !== null) {
      const pegEl = elements.pegsLayer.querySelector(`[data-index="${state.selectedPeg}"]`);
      if (pegEl) {
        pegEl.classList.remove('selected');
        pegEl.removeAttribute('aria-pressed');
      }
    }
    clearHighlights();
    state.selectedPeg = null;
  }

  function highlightValidTargets(fromIndex) {
    VALID_MOVES
      .filter(move => move[0] === fromIndex && state.board[move[1]] && !state.board[move[2]])
      .forEach(move => {
        const targetIndex = move[2];
        const holeEl = elements.holesLayer.querySelector(`[data-index="${targetIndex}"]`);
        if (holeEl) {
          holeEl.classList.add('valid-target');
        }
        const pegEl = elements.pegsLayer.querySelector(`[data-index="${fromIndex}"]`);
        if (pegEl) {
          pegEl.classList.add('has-valid-move');
        }
      });
  }

  function clearHighlights() {
    document.querySelectorAll('.valid-target, .has-valid-move').forEach(el => {
      el.classList.remove('valid-target', 'has-valid-move');
    });
  }

  function attemptMove(fromIndex, toIndex) {
    const move = VALID_MOVES.find(m => m[0] === fromIndex && m[2] === toIndex);
    if (!move) {
      clearSelection();
      return false;
    }

    const jumpedIndex = move[1];
    if (!state.board[fromIndex] || !state.board[jumpedIndex] || state.board[toIndex]) {
      clearSelection();
      return false;
    }

    executeMove(fromIndex, jumpedIndex, toIndex);
    return true;
  }

  function executeMove(fromIndex, jumpedIndex, toIndex) {
    state.board[fromIndex] = false;
    state.board[jumpedIndex] = false;
    state.board[toIndex] = true;

    state.moveHistory.push({ fromIndex, jumpedIndex, toIndex });

    animateMove(fromIndex, toIndex, () => {
      clearSelection();
      renderPegs();
      checkGameOver();
      updateBoardAria();
    });
  }

  function animateMove(fromIndex, toIndex, callback) {
    const fromGeo = holeGeometry[fromIndex];
    const toGeo = holeGeometry[toIndex];
    const pegEl = elements.pegsLayer.querySelector(`[data-index="${fromIndex}"]`);

    if (!pegEl) {
      callback();
      return;
    }

    pegEl.classList.add('moving');
    const dx = toGeo.cx - fromGeo.cx;
    const dy = toGeo.cy - fromGeo.cy;
    pegEl.style.transform = `translate(${dx}px, ${dy}px)`;

    setTimeout(() => {
      pegEl.classList.remove('moving');
      pegEl.style.transform = '';
      callback();
    }, 300);
  }

  function checkGameOver() {
    const hasValidMove = VALID_MOVES.some(move =>
      state.board[move[0]] && state.board[move[1]] && !state.board[move[2]]
    );

    if (!hasValidMove) {
      state.gameOver = true;
      const score = state.board.filter(Boolean).length;
      if (!Array.isArray(state.scoresByShape[currentShape])) {
        state.scoresByShape[currentShape] = [];
      }
      state.scoresByShape[currentShape].push(score);
      saveScoreHistory();
      showGameOver(score);
    }
  }

  function showGameOver(score) {
    const games = state.scoresByShape[currentShape] || [];

    // Games played for this board type, under the title
    if (elements.gameOverGames) {
      const n = games.length;
      elements.gameOverGames.textContent = n + (n === 1 ? ' game played' : ' games played');
    }

    // Count finished games by remaining-peg buckets: 1, 2, 3, 4, 5+
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, '5+': 0 };
    games.forEach(s => {
      if (s >= 5) counts['5+'] += 1;
      else if (s >= 1 && s <= 4) counts[s] += 1;
    });

    const rows = [
      { label: '1', count: counts[1] },
      { label: '2', count: counts[2] },
      { label: '3', count: counts[3] },
      { label: '4', count: counts[4] },
      { label: '5+', count: counts['5+'] }
    ];
    const total = games.length;

    elements.scoreChart.innerHTML = rows.map(r => {
      const pct = total > 0 ? (r.count / total) * 100 : 0;
      const rounded = Math.round(pct);
      const text = rounded > 0
        ? '<span class="chart-bar-text">' + rounded + '%</span>'
        : '';
      return (
        '<div class="chart-row">' +
          '<span class="chart-label">' + r.label + '</span>' +
          '<span class="chart-track">' +
            '<span class="chart-bar" style="width:' + pct + '%">' +
              text +
            '</span>' +
          '</span>' +
        '</div>'
      );
    }).join('');

    elements.gameOverDialog.showModal();

    if (score === 1) {
      launchConfetti();
    }
  }

  function launchConfetti() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const colors = ['#c0392b', '#e74c3c', '#f39c12', '#f1c40f', '#27ae60', '#2ecc71', '#3498db', '#9b59b6', '#e91e63'];
    const confettiCount = 50;
    // Append inside the modal dialog so the confetti paints in the top layer
    // (above the dialog backdrop) instead of being hidden behind it.
    const host = elements.gameOverDialog || document.body;

    for (let i = 0; i < confettiCount; i++) {
      const confetti = document.createElement('div');
      confetti.className = 'confetti';
      confetti.style.left = `${Math.random() * 100}vw`;
      confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
      confetti.style.transform = `rotate(${Math.random() * 360}deg)`;
      confetti.style.animationDelay = `${Math.random() * 0.5}s`;
      confetti.style.animationDuration = `${2 + Math.random() * 2}s`;
      const size = 6 + Math.random() * 8;
      confetti.style.width = `${size}px`;
      confetti.style.height = confetti.style.width;
      confetti.style.borderRadius = Math.random() > 0.5 ? '50%' : '0';
      host.appendChild(confetti);

      setTimeout(() => confetti.remove(), 4000);
    }
  }

  function updateBoardAria() {
    const pegCount = state.board.filter(Boolean).length;
    elements.boardSvg.setAttribute('aria-label',
      `Peg Solitaire board. ${pegCount} pegs remaining. ${state.gameOver ? 'Game over.' : 'Your turn.'}`
    );
  }

  function bindEvents() {
    let lastTouchTime = 0;
    let lastTouchTarget = null;

    function handleTouch(e) {
      const now = Date.now();
      const target = e.target.closest('.hole, .peg');
      if (!target) return;

      if (now - lastTouchTime < 300 && lastTouchTarget === target) {
        e.preventDefault();
        const index = parseInt(target.dataset.index, 10);
        handleHoleClick(index);
      }
      lastTouchTime = now;
      lastTouchTarget = target;
    }

    elements.holesLayer.addEventListener('touchend', handleTouch, { passive: false });
    elements.pegsLayer.addEventListener('touchend', handleTouch, { passive: false });

    elements.holesLayer.addEventListener('click', e => {
      const holeGroup = e.target.closest('.hole');
      if (holeGroup) {
        handleHoleClick(parseInt(holeGroup.dataset.index, 10));
      }
    });

    elements.pegsLayer.addEventListener('click', e => {
      const pegGroup = e.target.closest('.peg');
      if (pegGroup) {
        handleHoleClick(parseInt(pegGroup.dataset.index, 10));
      }
    });

    elements.holesLayer.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const holeGroup = e.target.closest('.hole');
        if (holeGroup) {
          handleHoleClick(parseInt(holeGroup.dataset.index, 10));
        }
      }
      handleBoardKeydown(e);
    });

    elements.pegsLayer.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const pegGroup = e.target.closest('.peg');
        if (pegGroup) {
          handleHoleClick(parseInt(pegGroup.dataset.index, 10));
        }
      }
      handleBoardKeydown(e);
    });

    elements.newGameBtn.addEventListener('click', newGame);

    // Gear dropdown menu
    const setMenuOpen = (open) => {
      if (!elements.gearMenu) return;
      elements.gearMenu.hidden = !open;
      elements.gearBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    elements.gearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setMenuOpen(elements.gearMenu.hidden);
    });

    const markActiveShape = () => {
      if (!elements.gearMenu) return;
      elements.gearMenu.querySelectorAll('.shape-option').forEach(btn => {
        const active = btn.dataset.shape === currentShape;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
      });
    };

    if (elements.gearMenu) {
      elements.gearMenu.querySelectorAll('.shape-option').forEach(btn => {
        btn.addEventListener('click', () => {
          const shapeKey = btn.dataset.shape;
          setMenuOpen(false);
          if (shapeKey === currentShape) return;

          const apply = () => {
            currentShape = shapeKey;
            markActiveShape();
            startNewGame();
          };

          if (!state.gameOver && state.moveHistory.length > 0) {
            showConfirmDialog(apply);
          } else {
            apply();
          }
        });
      });
    }

    // Close menu when clicking outside
    document.addEventListener('click', (e) => {
      if (!elements.gearMenu || elements.gearMenu.hidden) return;
      if (!elements.gearMenu.contains(e.target) && !elements.gearBtn.contains(e.target)) {
        setMenuOpen(false);
      }
    });

    // Clicking anywhere that is not a peg or hole deselects the current peg.
    // (Clicks on pegs/holes are handled above, so skip those here.)
    document.addEventListener('click', (e) => {
      if (state.selectedPeg === null) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (target.closest('.hole') || target.closest('.peg')) return;
      clearSelection();
    });

    markActiveShape();
  }

  function handleBoardKeydown(e) {
    if (state.gameOver) return;

    const shape = BOARD_SHAPES[currentShape];
    const totalHoles = shape.totalHoles;
    const holes = shape.holes;

    let currentIndex = -1;
    if (state.selectedPeg !== null) {
      currentIndex = state.selectedPeg;
    } else {
      const focusedEl = document.activeElement;
      if (focusedEl && focusedEl.classList.contains('hole')) {
        currentIndex = parseInt(focusedEl.dataset.index, 10);
      } else if (focusedEl && focusedEl.classList.contains('peg')) {
        currentIndex = parseInt(focusedEl.dataset.index, 10);
      }
    }

    if (currentIndex < 0) return;

    const pos = holes[currentIndex];
    if (!pos) return;

    let targetIndex = -1;
    const { row, col } = pos;

    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        targetIndex = findHoleAt(holes, row - 1, col);
        break;
      case 'ArrowDown':
        e.preventDefault();
        targetIndex = findHoleAt(holes, row + 1, col);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        targetIndex = findHoleAt(holes, row, col - 1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        targetIndex = findHoleAt(holes, row, col + 1);
        break;
      case 'Enter':
      case ' ':
        if (state.selectedPeg === null) {
          const hasPeg = state.board[currentIndex];
          if (hasPeg) {
            e.preventDefault();
            selectPeg(currentIndex);
          }
        } else if (state.selectedPeg !== currentIndex) {
          e.preventDefault();
          attemptMove(state.selectedPeg, currentIndex);
        }
        return;
      case 'Escape':
        e.preventDefault();
        clearSelection();
        return;
    }

    if (targetIndex >= 0) {
      const targetEl = elements.holesLayer.querySelector(`[data-index="${targetIndex}"]`) ||
                       elements.pegsLayer.querySelector(`[data-index="${targetIndex}"]`);
      if (targetEl) {
        targetEl.focus();
      }
    }
  }

  function findHoleAt(holes, row, col) {
    for (let i = 0; i < holes.length; i++) {
      if (holes[i].row === row && holes[i].col === col) {
        return i;
      }
    }
    return -1;
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    newGame,
    getState: () => ({ ...state })
  };
})();