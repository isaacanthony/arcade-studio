(() => {
  "use strict";

  const SUITS = [
    { key: "spades", symbol: "♠", color: "black" },
    { key: "hearts", symbol: "♥", color: "red" },
    { key: "diamonds", symbol: "♦", color: "red" },
    { key: "clubs", symbol: "♣", color: "black" },
  ];
  const RANK_LABELS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const BEST_KEY = "solitaire.best-time";
  const HISTORY_KEY = "solitaire.score-history";
  const HISTORY_LIMIT = 200;
  const CHART_MAX_BUCKETS = 16;
  const CHART_MAX_TICKS = 7;
  const MIN_BUCKET_MS = 1000;
  const DRAW_COUNT = 1;
  const PILE_COUNT = 7;
  const FOUNDATION_COUNT = 4;
  const AUTO_MOVE_MS = 120;
  const AUTO_MAX_NODES = 120000;
  const AUTO_MAX_DEPTH = 1000;
  const AUTO_MAX_RETRIES = 3;

  const appEl = document.getElementById("app");
  const topbarEl = document.querySelector(".topbar");
  const tableEl = document.getElementById("table");
  const drawRowEl = document.querySelector(".draw-row");
  const stockEl = document.getElementById("stock");
  const wasteEl = document.getElementById("waste");
  const tableauEl = document.getElementById("tableau");
  const foundationEls = Array.from(document.querySelectorAll('[data-drop="foundation"]'));
  const tableauPileEls = Array.from(document.querySelectorAll('[data-drop="tableau"]'));
  const timerEl = document.getElementById("timer");
  const movesEl = document.getElementById("moves");
  const bestEl = document.getElementById("best");
  const statusEl = document.getElementById("status");
  const overlayEl = document.getElementById("overlay");
  const finalScoreEl = document.getElementById("final-score");
  const finalBestEl = document.getElementById("final-best");
  const recordMessageEl = document.getElementById("record-message");
  const scoreChartGamesEl = document.getElementById("score-chart-games");
  const scoreChartPlotEl = document.getElementById("score-chart-plot");
  const newGameBtn = document.getElementById("new-game");
  const overlayNewGameBtn = document.getElementById("overlay-new-game");
  const waterfallEl = document.getElementById("waterfall");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let state = createEmptyState();
  let bestTime = loadBestTime();
  let scoreHistory = loadScoreHistory();
  if (!scoreHistory.length && bestTime !== null) {
    // Preserve the known best result as the first point in the distribution.
    scoreHistory = [Math.round(bestTime)];
  }
  let drag = null;
  let waterfallTimeout = 0;
  let resizeTimeout = 0;
  let autoTimer = 0;
  let autoCompleteTimer = 0;
  let autoCompleteFailed = false;
  let autoCompleteRetryHash = "";
  let autoCompleteRetries = 0;
  let lastDragEnd = -1000;
  // Touch double-taps are detected from pointer events rather than relying on
  // the browser's native dblclick, which is unreliable for touch input.
  let lastTap = null;
  let lastAutoMoveAt = -1000;

  /* ----------------------------------------------------------
     State & helpers
     ---------------------------------------------------------- */

  function createEmptyState() {
    return {
      stock: [],
      waste: [],
      foundations: Array.from({ length: FOUNDATION_COUNT }, () => []),
      tableau: Array.from({ length: PILE_COUNT }, () => []),
      moves: 0,
      started: false,
      won: false,
      autocompleting: false,
      // Set as soon as the last face-down card turns up, before the solver has
      // run. It locks the table immediately instead of leaving a window where
      // cards can still be moved.
      autoPending: false,
      startTime: 0,
      elapsed: 0,
      timerId: null,
    };
  }

  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  function buildDeck() {
    const deck = [];
    for (const suit of SUITS) {
      for (let rank = 1; rank <= 13; rank += 1) {
        deck.push({
          id: `${suit.key}-${rank}`,
          suit: suit.key,
          symbol: suit.symbol,
          color: suit.color,
          rank,
          faceUp: false,
        });
      }
    }
    return deck;
  }

  function cardLabel(card) {
    return `${RANK_LABELS[card.rank]} of ${card.suit}`;
  }

  function formatTime(milliseconds) {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, "0")}`;
  }

  function loadBestTime() {
    try {
      const saved = Number(localStorage.getItem(BEST_KEY));
      return Number.isFinite(saved) && saved > 0 ? saved : null;
    } catch (error) {
      return null;
    }
  }

  function saveBestTime(milliseconds) {
    try {
      localStorage.setItem(BEST_KEY, String(milliseconds));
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
        .filter((value) => Number.isFinite(value) && value > 0)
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

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function updateBestDisplay() {
    bestEl.textContent = bestTime === null ? "—" : formatTime(bestTime);
  }

  function updateSizing() {
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const compact = vw <= 560;
    // Every pile uses the same card size. The seven-tableau row is the widest,
    // so its spacing sets the maximum width before the height fit below.
    const sideInset = compact ? 20 : 1;
    const gapRatio = 0.13;
    const overlapRatio = 0.0885;
    const tableauOverlap = 0.14;

    let cardW;
    let stepW;
    let tStepW;
    let rowGap;

    if (compact) {
      cardW = (vw - sideInset * 2) / (1 + (PILE_COUNT - 1) * (1 - tableauOverlap));
      cardW = Math.min(cardW, vh * 0.24, 120);
      cardW = Math.max(cardW, 30);
      stepW = cardW * (1 - overlapRatio);
    } else {
      cardW = (vw - sideInset * 2) / (PILE_COUNT + (PILE_COUNT - 1) * gapRatio);
      cardW = Math.min(cardW, 360);
      cardW = Math.max(cardW, 34);
      const gap = Math.max(4, cardW * gapRatio);
      stepW = cardW + gap;
    }

    // The ace, draw and tableau piles all share one size, so on shorter
    // screens every card shrinks together to keep the board inside the
    // viewport. The fit accounts for two card rows, their gaps, and a tableau
    // with room for roughly ten fanned cards.
    const topbarBottom = topbarEl ? topbarEl.getBoundingClientRect().bottom : 0;
    const tableStyles = getComputedStyle(tableEl);
    const tablePadY =
      (parseFloat(tableStyles.paddingTop) || 0) +
      (parseFloat(tableStyles.paddingBottom) || 0);
    const drawMarginBottom = drawRowEl
      ? parseFloat(getComputedStyle(drawRowEl).marginBottom) || 0
      : 0;
    const available = Math.max(
      0,
      vh - topbarBottom - tablePadY - drawMarginBottom - 2,
    );
    const heightFit = compact ? (available - 36) / 5.1 : available / 5.48;
    cardW = Math.min(cardW, Math.max(30, heightFit));

    if (compact) {
      stepW = cardW * (1 - overlapRatio);
      tStepW = cardW * (1 - tableauOverlap);
      rowGap = Math.max(18, cardW * 0.28);
    } else {
      const gap = Math.max(4, cardW * gapRatio);
      stepW = cardW + gap;
      tStepW = stepW;
      rowGap = gap + cardW * 0.06;
    }

    const boardW = vw;
    const tableauW = cardW + tStepW * (PILE_COUNT - 1);

    const root = document.documentElement.style;
    root.setProperty("--card-w", `${cardW.toFixed(2)}px`);
    root.setProperty("--card-h", `${(cardW * 1.4).toFixed(2)}px`);
    root.setProperty("--step-w", `${stepW.toFixed(2)}px`);
    root.setProperty("--t-card-w", `${cardW.toFixed(2)}px`);
    root.setProperty("--t-card-h", `${(cardW * 1.4).toFixed(2)}px`);
    root.setProperty("--t-step-w", `${tStepW.toFixed(2)}px`);
    root.setProperty("--row-gap", `${rowGap.toFixed(2)}px`);
    root.setProperty("--board-w", `${boardW.toFixed(2)}px`);
    root.setProperty("--tableau-w", `${tableauW.toFixed(2)}px`);
    document.documentElement.classList.toggle("is-compact", compact);
  }

  /* ----------------------------------------------------------
     Timer
     ---------------------------------------------------------- */

  function startTimer() {
    if (state.started || state.won) return;
    state.started = true;
    state.startTime = performance.now() - state.elapsed;
    state.timerId = window.setInterval(updateTimer, 100);
    updateTimer();
  }

  function updateTimer() {
    if (!state.started || state.won) return;
    state.elapsed = performance.now() - state.startTime;
    timerEl.textContent = formatTime(state.elapsed);
  }

  function stopTimer() {
    if (state.timerId) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    if (state.started) {
      state.elapsed = performance.now() - state.startTime;
    }
    timerEl.textContent = formatTime(state.elapsed);
  }

  /* ----------------------------------------------------------
     Rendering
     ---------------------------------------------------------- */

  function createCardEl(card, faceUp) {
    const el = document.createElement("div");
    el.className = "card";
    el.classList.add(card.color === "red" ? "is-red" : "is-black");
    el.dataset.id = card.id;

    if (faceUp) {
      const rank = RANK_LABELS[card.rank];
      el.innerHTML = `
        <span class="card-face card-front">
          <span class="corner tl"><span class="rank">${rank}</span><span class="suit">${card.symbol}</span></span>
          <span class="center-suit">${card.symbol}</span>
          <span class="corner br"><span class="rank">${rank}</span><span class="suit">${card.symbol}</span></span>
        </span>
      `;
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", cardLabel(card));
    } else {
      el.innerHTML = `
        <span class="card-face card-back">
          <span class="card-back-frame">
            <span class="card-pip card-pip--tl">◆</span>
            <span class="card-emblem"></span>
            <span class="card-pip card-pip--br">◆</span>
          </span>
        </span>
      `;
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", "Face-down card");
    }

    return el;
  }

  function clearCards(pileEl) {
    pileEl.querySelectorAll(".card, .stock-empty, .stock-count").forEach((el) => el.remove());
  }

  function render(options = {}) {
    renderStock();
    renderWaste();
    renderFoundations();
    renderTableau(Boolean(options.deal));
    layoutTableau();
    movesEl.textContent = String(state.moves);
    updateBestDisplay();
    timerEl.textContent = formatTime(state.elapsed);
  }

  function renderStock() {
    clearCards(stockEl);
    const visible = state.stock.slice(-3);

    visible.forEach((card, index) => {
      const el = createCardEl(card, false);
      el.classList.add("is-static");
      // Keep the backs perfectly stacked on the slot so the deck reads as
      // centred rather than drifting toward the bottom-right corner.
      el.style.left = "0px";
      el.style.top = "0px";
      el.style.zIndex = String(index + 1);
      el.style.pointerEvents = "none";
      stockEl.appendChild(el);
    });

    if (state.stock.length === 0) {
      const empty = document.createElement("span");
      empty.className = "stock-empty";
      empty.textContent = "⟳";
      empty.setAttribute("aria-hidden", "true");
      stockEl.appendChild(empty);
      stockEl.setAttribute(
        "aria-label",
        state.waste.length ? "Recycle waste pile" : "Stock and waste are empty",
      );
    } else {
      stockEl.setAttribute(
        "aria-label",
        `Stock, ${state.stock.length} cards remaining. Draw one.`,
      );
    }

    if (state.stock.length > 0) {
      const badge = document.createElement("span");
      badge.className = "stock-count";
      badge.textContent = String(state.stock.length);
      badge.setAttribute("aria-hidden", "true");
      stockEl.appendChild(badge);
    }
  }

  function renderWaste() {
    clearCards(wasteEl);
    if (!state.waste.length) return;

    // Draw-one: only the top waste card is playable. The card directly beneath
    // it is painted too (hidden behind the top card), so dragging the top card
    // away reveals the next card instead of the bare felt. When the waste has
    // just one card, there is nothing underneath and the felt shows through.
    const under = state.waste[state.waste.length - 2];
    if (under) {
      const underEl = createCardEl(under, true);
      underEl.classList.add("is-static");
      underEl.style.left = "0px";
      underEl.style.top = "0px";
      underEl.style.zIndex = "0";
      underEl.style.pointerEvents = "none";
      underEl.dataset.pileType = "waste";
      underEl.dataset.cardIndex = String(state.waste.length - 2);
      wasteEl.appendChild(underEl);
    }

    const card = state.waste[state.waste.length - 1];
    const el = createCardEl(card, true);
    el.classList.add("is-draggable");
    el.style.left = "0px";
    el.style.top = "0px";
    el.style.zIndex = "1";
    el.dataset.pileType = "waste";
    el.dataset.cardIndex = String(state.waste.length - 1);
    wasteEl.appendChild(el);
  }

  function renderFoundations() {
    state.foundations.forEach((pile, index) => {
      const pileEl = foundationEls[index];
      clearCards(pileEl);

      // Paint the card beneath the top one too, so dragging the top card back
      // into play reveals the previous card instead of the bare slot.
      const under = pile[pile.length - 2];
      if (under) {
        const underEl = createCardEl(under, true);
        underEl.classList.add("is-static");
        underEl.style.pointerEvents = "none";
        underEl.style.zIndex = "1";
        underEl.dataset.pileType = "foundation";
        underEl.dataset.pileIndex = String(index);
        underEl.dataset.cardIndex = String(pile.length - 2);
        pileEl.appendChild(underEl);
      }

      const top = pile[pile.length - 1];
      if (top) {
        const el = createCardEl(top, true);
        el.classList.add("is-draggable");
        el.style.zIndex = "2";
        el.dataset.pileType = "foundation";
        el.dataset.pileIndex = String(index);
        el.dataset.cardIndex = String(pile.length - 1);
        pileEl.appendChild(el);
      }
    });
  }

  function renderTableau(dealAnimation) {
    state.tableau.forEach((pile, pileIndex) => {
      const pileEl = tableauPileEls[pileIndex];
      clearCards(pileEl);

      pile.forEach((card, cardIndex) => {
        const el = createCardEl(card, card.faceUp);
        el.dataset.pileType = "tableau";
        el.dataset.pileIndex = String(pileIndex);
        el.dataset.cardIndex = String(cardIndex);

        if (card.faceUp) {
          el.classList.add("is-draggable");
        } else {
          el.classList.add("is-covered");
        }

        if (card.justFlipped) {
          el.classList.add("flip-in");
          card.justFlipped = false;
        }

        if (dealAnimation) {
          el.classList.add("deal-in");
          el.style.animationDelay = `${pileIndex * 35 + cardIndex * 22}ms`;
        }

        pileEl.appendChild(el);
      });
    });
  }

  function layoutTableau() {
    // Read from the tableau so the scoped, slightly larger card size is used.
    const styles = getComputedStyle(tableauEl);
    const cardW = parseFloat(styles.getPropertyValue("--card-w")) || 80;
    const cardH = cardW * 1.4;
    const preferredDown = cardH * 0.16;
    const preferredUp = cardH * 0.29;

    state.tableau.forEach((pile, pileIndex) => {
      const pileEl = tableauPileEls[pileIndex];
      const cards = Array.from(pileEl.querySelectorAll(":scope > .card"));
      if (!cards.length) return;

      let available = pileEl.clientHeight;
      if (!Number.isFinite(available) || available <= 0) available = Infinity;

      const gaps = [];
      for (let i = 0; i < cards.length - 1; i += 1) {
        gaps.push(pile[i].faceUp ? preferredUp : preferredDown);
      }

      const totalGap = gaps.reduce((sum, value) => sum + value, 0);
      const needed = cardH + totalGap;
      let scale = 1;
      if (needed > available && totalGap > 0) {
        scale = Math.max(0.32, (available - cardH) / totalGap);
      }

      let top = 0;
      cards.forEach((cardEl, index) => {
        cardEl.style.left = "0px";
        cardEl.style.top = `${top.toFixed(2)}px`;
        cardEl.style.zIndex = String(index + 1);
        if (index < gaps.length) top += gaps[index] * scale;
      });
    });
  }

  /* ----------------------------------------------------------
     Game setup & actions
     ---------------------------------------------------------- */

  function deal() {
    const deck = shuffle(buildDeck());
    state = createEmptyState();

    for (let column = 0; column < PILE_COUNT; column += 1) {
      for (let row = 0; row <= column; row += 1) {
        const card = deck.pop();
        card.faceUp = row === column;
        state.tableau[column].push(card);
      }
    }

    state.stock = deck;
  }

  function newGame() {
    cancelDrag();
    if (state.timerId) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
    if (waterfallTimeout) {
      window.clearTimeout(waterfallTimeout);
      waterfallTimeout = 0;
    }
    if (autoTimer) {
      window.clearTimeout(autoTimer);
      autoTimer = 0;
    }
    if (autoCompleteTimer) {
      window.clearTimeout(autoCompleteTimer);
      autoCompleteTimer = 0;
    }
    autoCompleteFailed = false;
    autoCompleteRetryHash = "";
    autoCompleteRetries = 0;

    removeConfetti();
    waterfallEl.classList.remove("is-active");
    waterfallEl.innerHTML = "";
    appEl.classList.remove("is-waterfalling");
    overlayEl.hidden = true;
    appEl.inert = false;
    recordMessageEl.hidden = true;

    deal();
    render({ deal: true });
    setStatus("New game started.");
  }

  function drawFromStock() {
    if (state.won || isAutoFinishing() || !overlayEl.hidden) return;

    if (state.stock.length === 0) {
      if (state.waste.length === 0) return;
      state.stock = state.waste
        .slice()
        .reverse()
        .map((card) => {
          card.faceUp = false;
          return card;
        });
      state.waste = [];
      state.moves += 1;
      setStatus("Waste recycled into the stock.");
    } else {
      const count = Math.min(DRAW_COUNT, state.stock.length);
      for (let i = 0; i < count; i += 1) {
        const card = state.stock.pop();
        card.faceUp = true;
        state.waste.push(card);
      }
      state.moves += 1;
      setStatus(`Drew ${count} card${count === 1 ? "" : "s"}.`);
    }

    startTimer();
    render();
    maybeAutoComplete();
  }

  function canDrop(cards, source, target) {
    if (!cards.length || !target) return false;

    if (target.type === "foundation") {
      if (source.type === "foundation" || cards.length !== 1) return false;
      const card = cards[0];
      const pile = state.foundations[target.index];
      if (!pile) return false;
      if (pile.length === 0) return card.rank === 1;
      const top = pile[pile.length - 1];
      return top.suit === card.suit && top.rank + 1 === card.rank;
    }

    if (target.type === "tableau") {
      if (source.type === "tableau" && source.pileIndex === target.index) return false;
      const pile = state.tableau[target.index];
      if (!pile) return false;
      const card = cards[0];
      if (pile.length === 0) return card.rank === 13;
      const top = pile[pile.length - 1];
      return top.faceUp && top.color !== card.color && top.rank - 1 === card.rank;
    }

    return false;
  }

  function applyMove(source, target, cards, options = {}) {
    if (source.type === "waste") {
      state.waste.pop();
    } else if (source.type === "foundation") {
      state.foundations[source.pileIndex].pop();
    } else {
      const pile = state.tableau[source.pileIndex];
      pile.splice(source.cardIndex);
      if (pile.length && !pile[pile.length - 1].faceUp) {
        pile[pile.length - 1].faceUp = true;
        pile[pile.length - 1].justFlipped = true;
      }
    }

    if (target.type === "foundation") {
      state.foundations[target.index].push(cards[0]);
      if (!options.silent) setStatus(`Moved ${cardLabel(cards[0])} home.`);
    } else {
      state.tableau[target.index].push(...cards);
      if (!options.silent) {
        setStatus(
          cards.length > 1
            ? `Moved ${cards.length} cards to column ${target.index + 1}.`
            : `Moved ${cardLabel(cards[0])} to column ${target.index + 1}.`,
        );
      }
    }

    state.moves += 1;
    startTimer();
    render();

    if (options.checkWin !== false) checkWin();
    maybeAutoComplete();
  }

  function checkWin() {
    if (state.won) return;
    const cleared = state.foundations.every((pile) => pile.length === 13);
    if (cleared) finishGame();
  }

  /* ----------------------------------------------------------
     Dragging
     ---------------------------------------------------------- */

  function onPointerDown(event) {
    if (state.won || isAutoFinishing() || !overlayEl.hidden) return;
    if (!event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const cardEl = event.target.closest(".card");
    if (!cardEl || !tableEl.contains(cardEl)) return;

    const pileType = cardEl.dataset.pileType;
    if (pileType !== "tableau" && pileType !== "waste" && pileType !== "foundation") {
      return;
    }

    let source;
    let cards;
    let originals;

    if (pileType === "waste") {
      if (state.waste.length === 0) return;
      source = { type: "waste" };
      cards = [state.waste[state.waste.length - 1]];
      originals = [cardEl];
    } else if (pileType === "foundation") {
      const pileIndex = Number(cardEl.dataset.pileIndex);
      const cardIndex = Number(cardEl.dataset.cardIndex);
      const pile = state.foundations[pileIndex];
      if (!pile || !pile[cardIndex]) return;
      if (cardIndex !== pile.length - 1) return;
      source = { type: "foundation", pileIndex, cardIndex };
      cards = [pile[cardIndex]];
      originals = [cardEl];
    } else {
      const pileIndex = Number(cardEl.dataset.pileIndex);
      const cardIndex = Number(cardEl.dataset.cardIndex);
      const pile = state.tableau[pileIndex];
      if (!pile || !pile[cardIndex] || !pile[cardIndex].faceUp) return;
      if (pile.slice(cardIndex).some((card) => !card.faceUp)) return;
      source = { type: "tableau", pileIndex, cardIndex };
      cards = pile.slice(cardIndex);
      const pileEl = tableauPileEls[pileIndex];
      originals = Array.from(pileEl.querySelectorAll(":scope > .card")).slice(cardIndex);
    }

    if (originals.length !== cards.length) return;

    const rects = originals.map((el) => el.getBoundingClientRect());
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";

    originals.forEach((original, index) => {
      const clone = original.cloneNode(true);
      clone.classList.remove("deal-in", "flip-in", "is-draggable", "is-covered", "is-static");
      clone.classList.add("drag-card");
      // Carry the source card's size so tableau cards keep their larger
      // dimensions while they are detached from the tableau.
      clone.style.setProperty("--card-w", `${rects[index].width}px`);
      clone.style.setProperty("--card-h", `${rects[index].height}px`);
      clone.style.left = `${rects[index].left}px`;
      clone.style.top = `${rects[index].top}px`;
      clone.style.zIndex = String(index + 1);
      ghost.appendChild(clone);
    });

    document.body.appendChild(ghost);

    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      cardEl,
      moved: false,
      ghost,
      originals,
      cards,
      source,
      hoverEl: null,
      validTarget: null,
    };

    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  }

  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;

    if (!drag.moved && Math.hypot(dx, dy) > 5) {
      drag.moved = true;
      lastTap = null;
      drag.ghost.classList.add("is-active");
      drag.originals.forEach((el) => el.classList.add("is-drag-source"));
      document.body.classList.add("dragging");
    }

    if (!drag.moved) return;

    event.preventDefault();
    drag.ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    updateDropHighlight(event.clientX, event.clientY);
  }

  function findDropTarget(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const dropEl = el.closest("[data-drop]");
    if (!dropEl || !tableEl.contains(dropEl)) return null;
    return {
      type: dropEl.dataset.drop,
      index: Number(dropEl.dataset.dropIndex),
      el: dropEl,
    };
  }

  function updateDropHighlight(x, y) {
    if (!drag) return;
    const target = findDropTarget(x, y);
    const valid = target && canDrop(drag.cards, drag.source, target);

    if (drag.hoverEl && (!valid || !target || drag.hoverEl !== target.el)) {
      drag.hoverEl.classList.remove("is-drop-target");
      drag.hoverEl = null;
    }

    if (valid && target) {
      target.el.classList.add("is-drop-target");
      drag.hoverEl = target.el;
      drag.validTarget = target;
    } else {
      drag.validTarget = null;
    }
  }

  function onPointerUp(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;

    const moved = drag.moved;
    const source = drag.source;
    const cards = drag.cards;
    const tappedCard = drag.cardEl;
    let target = drag.validTarget;

    if (moved && !target) {
      target = findDropTarget(event.clientX, event.clientY);
    }

    const valid = moved && target && canDrop(cards, source, target);

    cleanupDrag();

    if (valid) {
      lastDragEnd = performance.now();
      applyMove(source, target, cards);
    } else if (moved) {
      lastDragEnd = performance.now();
    } else if (
      event.type === "pointerup" &&
      (event.pointerType === "touch" || event.pointerType === "pen")
    ) {
      registerTap(event, tappedCard);
    }
  }

  function registerTap(event, cardEl) {
    if (!cardEl) return;

    const now = performance.now();
    const doubleTapped =
      lastTap &&
      now - lastTap.time <= 300 &&
      lastTap.id === cardEl.dataset.id &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= 30;

    if (!doubleTapped) {
      lastTap = {
        time: now,
        x: event.clientX,
        y: event.clientY,
        id: cardEl.dataset.id,
      };
      return;
    }

    lastTap = null;
    autoMoveCard(cardEl);
    lastAutoMoveAt = performance.now();
  }

  function cleanupDrag() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);

    if (drag) {
      drag.ghost.remove();
      drag.originals.forEach((el) => el.classList.remove("is-drag-source"));
      if (drag.hoverEl) drag.hoverEl.classList.remove("is-drop-target");
      drag = null;
    }

    document.body.classList.remove("dragging");
  }

  function cancelDrag() {
    cleanupDrag();
  }

  function onDoubleClick(event) {
    // Touch double-taps already ran through registerTap(); skip the native
    // dblclick that follows so the card is not moved twice.
    if (performance.now() - lastAutoMoveAt < 350) return;
    if (performance.now() - lastDragEnd < 300) return;

    const cardEl = event.target.closest(".card");
    if (!cardEl || !tableEl.contains(cardEl)) return;
    autoMoveCard(cardEl);
  }

  function autoMoveCard(cardEl) {
    if (state.won || isAutoFinishing() || !overlayEl.hidden) return;
    if (!cardEl || !tableEl.contains(cardEl)) return;

    const pileType = cardEl.dataset.pileType;
    let source;
    let card;

    if (pileType === "waste") {
      if (state.waste.length === 0) return;
      card = state.waste[state.waste.length - 1];
      source = { type: "waste" };
    } else if (pileType === "tableau") {
      const pileIndex = Number(cardEl.dataset.pileIndex);
      const cardIndex = Number(cardEl.dataset.cardIndex);
      const pile = state.tableau[pileIndex];
      if (cardIndex !== pile.length - 1) return;
      card = pile[cardIndex];
      source = { type: "tableau", pileIndex, cardIndex };
    } else {
      return;
    }

    if (!card || !card.faceUp) return;

    for (let index = 0; index < FOUNDATION_COUNT; index += 1) {
      const target = { type: "foundation", index };
      if (canDrop([card], source, target)) {
        applyMove(source, target, [card]);
        return;
      }
    }
  }

  /* ----------------------------------------------------------
     Autocomplete
     ---------------------------------------------------------- */

  function cloneSolverState(source) {
    return {
      stock: source.stock.slice(),
      waste: source.waste.slice(),
      foundations: source.foundations.map((pile) => pile.slice()),
      tableau: source.tableau.map((pile) => pile.slice()),
    };
  }

  function solverCanPlaceOnFoundation(card, pile) {
    if (!pile.length) return card.rank === 1;
    const top = pile[pile.length - 1];
    return top.suit === card.suit && top.rank + 1 === card.rank;
  }

  function solverCanPlaceOnTableau(card, pile) {
    if (!pile.length) return card.rank === 13;
    const top = pile[pile.length - 1];
    // The solver only runs once every tableau card is face up, and cards it
    // simulates drawing from the stock are treated as face up too, so the
    // faceUp flag is intentionally ignored here.
    return top.color !== card.color && top.rank - 1 === card.rank;
  }

  function solverHash(s) {
    // Compact per-card code (suit initial + base-36 rank) keeps the visited
    // set small enough that the node budget stays affordable in memory.
    const code = (card) => `${card.suit[0]}${card.rank.toString(36)}`;
    const foundations = s.foundations
      .map((pile) => (pile.length ? `${pile[0].suit[0]}${pile.length.toString(36)}` : "-"))
      .join(",");
    const tableau = s.tableau.map((pile) => pile.map(code).join("")).join("|");
    const waste = s.waste.map(code).join("");
    const stock = s.stock.map(code).join("");
    return `${foundations}/${tableau}/${waste}/${stock}`;
  }

  function generateSolverMoves(s) {
    const moves = [];

    // Sending an exposed card home is always safe, so try those first.
    const foundationSources = [];
    if (s.waste.length) {
      foundationSources.push({
        source: { type: "waste" },
        card: s.waste[s.waste.length - 1],
      });
    }
    s.tableau.forEach((pile, pileIndex) => {
      const card = pile[pile.length - 1];
      if (!card) return;
      foundationSources.push({
        source: { type: "tableau", pileIndex, cardIndex: pile.length - 1 },
        card,
      });
    });

    foundationSources.forEach(({ source, card }) => {
      for (let index = 0; index < FOUNDATION_COUNT; index += 1) {
        if (solverCanPlaceOnFoundation(card, s.foundations[index])) {
          moves.push({
            kind: "move",
            source,
            target: { type: "foundation", index },
            cards: [card],
          });
          break;
        }
      }
    });

    // Drawing is tried before rearranging so that, once every card is face up,
    // the solver naturally flips through the remaining stock first and sends
    // any exposed card home along the way.
    if (s.stock.length) {
      moves.push({ kind: "draw" });
    }

    // Tableau rearrangements expose the card above the moved stack.
    s.tableau.forEach((pile, pileIndex) => {
      for (let cardIndex = 0; cardIndex < pile.length; cardIndex += 1) {
        const cards = pile.slice(cardIndex);

        s.tableau.forEach((targetPile, targetIndex) => {
          if (targetIndex === pileIndex) return;
          if (!solverCanPlaceOnTableau(cards[0], targetPile)) return;
          moves.push({
            kind: "move",
            source: { type: "tableau", pileIndex, cardIndex },
            target: { type: "tableau", index: targetIndex },
            cards,
          });
        });
      }
    });

    if (s.waste.length) {
      const card = s.waste[s.waste.length - 1];
      s.tableau.forEach((pile, targetIndex) => {
        if (!solverCanPlaceOnTableau(card, pile)) return;
        moves.push({
          kind: "move",
          source: { type: "waste" },
          target: { type: "tableau", index: targetIndex },
          cards: [card],
        });
      });
    }

    // Pulling a foundation card back into play is occasionally the only way to
    // unblock a column, so try it only after the more obvious moves.
    s.foundations.forEach((pile, pileIndex) => {
      const card = pile[pile.length - 1];
      if (!card) return;
      s.tableau.forEach((targetPile, targetIndex) => {
        if (!solverCanPlaceOnTableau(card, targetPile)) return;
        moves.push({
          kind: "move",
          source: { type: "foundation", pileIndex },
          target: { type: "tableau", index: targetIndex },
          cards: [card],
        });
      });
    });

    if (!s.stock.length && s.waste.length) {
      moves.push({ kind: "recycle" });
    }

    return moves;
  }

  function applySolverMove(s, move) {
    if (move.kind === "draw") {
      if (s.stock.length) s.waste.push(s.stock.pop());
      return;
    }

    if (move.kind === "recycle") {
      s.stock = s.waste.slice().reverse();
      s.waste = [];
      return;
    }

    const { source, target, cards } = move;
    if (source.type === "waste") {
      s.waste.pop();
    } else if (source.type === "foundation") {
      s.foundations[source.pileIndex].pop();
    } else {
      s.tableau[source.pileIndex].splice(source.cardIndex);
    }

    if (target.type === "foundation") {
      s.foundations[target.index].push(cards[0]);
    } else {
      s.tableau[target.index].push(...cards);
    }
  }

  function solveEndgame() {
    const root = cloneSolverState(state);
    const seen = new Set();
    const path = [];
    let nodes = 0;
    let hitLimit = false;

    function isComplete(s) {
      return s.foundations.every((pile) => pile.length === 13);
    }

    function search(s) {
      nodes += 1;
      if (nodes > AUTO_MAX_NODES || path.length > AUTO_MAX_DEPTH) {
        hitLimit = true;
        return false;
      }
      if (isComplete(s)) return true;

      const hash = solverHash(s);
      if (seen.has(hash)) return false;
      seen.add(hash);

      const moves = generateSolverMoves(s);
      for (const move of moves) {
        const next = cloneSolverState(s);
        applySolverMove(next, move);
        path.push(move);
        if (search(next)) return true;
        path.pop();
      }
      return false;
    }

    if (search(root)) return { path: path.slice(), complete: true };
    // `complete` means the whole search space was explored, so the table
    // genuinely cannot be finished. Otherwise a limit stopped the search.
    return { path: null, complete: !hitLimit };
  }

  function cardElementFor(card) {
    return tableEl.querySelector(`.card[data-id="${card.id}"]`);
  }

  function animateAutoMove(card, sourceRect) {
    if (reduceMotion.matches || !sourceRect) return;

    const el = cardElementFor(card);
    if (!el) return;

    const destRect = el.getBoundingClientRect();
    if (!destRect.width || !destRect.height) return;

    const dx = sourceRect.left - destRect.left;
    const dy = sourceRect.top - destRect.top;
    const scaleX = sourceRect.width / destRect.width;
    const scaleY = sourceRect.height / destRect.height;

    el.style.transformOrigin = "top left";
    const animation = el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})` },
        { transform: "translate(0, 0) scale(1, 1)" },
      ],
      { duration: AUTO_MOVE_MS, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" },
    );
    animation.onfinish = () => {
      el.style.transformOrigin = "";
    };
  }

  function performAutoMove(move, done) {
    if (state.won) {
      done();
      return;
    }

    if (move.kind === "draw") {
      const card = state.stock.pop();
      if (!card) {
        done();
        return;
      }
      card.faceUp = true;
      state.waste.push(card);
      state.moves += 1;
      startTimer();
      render();
      autoTimer = window.setTimeout(done, reduceMotion.matches ? 20 : 70);
      return;
    }

    if (move.kind === "recycle") {
      state.stock = state.waste
        .slice()
        .reverse()
        .map((card) => {
          card.faceUp = false;
          return card;
        });
      state.waste = [];
      state.moves += 1;
      startTimer();
      render();
      autoTimer = window.setTimeout(done, reduceMotion.matches ? 20 : 90);
      return;
    }

    const { source, target, cards } = move;
    const sourceRects = cards.map((card) => {
      const el = cardElementFor(card);
      return el ? el.getBoundingClientRect() : null;
    });

    applyMove(source, target, cards, { checkWin: false, silent: true });
    cards.forEach((card, index) => {
      animateAutoMove(card, sourceRects[index]);
    });

    autoTimer = window.setTimeout(
      done,
      reduceMotion.matches ? 20 : AUTO_MOVE_MS + 20,
    );
  }

  function hasHiddenTableauCards() {
    return state.tableau.some((pile) => pile.some((card) => !card.faceUp));
  }

  function isAutoFinishing() {
    return state.autocompleting || state.autoPending;
  }

  function maybeAutoComplete() {
    if (state.won || isAutoFinishing() || !overlayEl.hidden) return;
    if (autoCompleteFailed || hasHiddenTableauCards()) return;

    // Nothing left to finish (the win check handles a completed board).
    if (!state.foundations.some((pile) => pile.length < 13)) return;

    // A previous attempt ran out of search budget for this exact position.
    // Wait for the table to change before spending time on it again.
    if (autoCompleteRetryHash && autoCompleteRetryHash === solverHash(state)) return;

    // Lock the table the instant the last face-down card turns up. Without
    // this the player can keep dragging cards during the delay below, and
    // every extra move pushes the automatic finish further away.
    state.autoPending = true;
    // Give the last flip animation a moment to finish before taking over the
    // table automatically.
    setStatus("Every card is face up — finishing the table…");
    autoCompleteTimer = window.setTimeout(
      runAutoComplete,
      reduceMotion.matches ? 0 : 450,
    );
  }

  function runAutoComplete() {
    autoCompleteTimer = 0;
    state.autoPending = false;
    if (state.won || state.autocompleting || !overlayEl.hidden) return;
    if (autoCompleteFailed || hasHiddenTableauCards()) return;

    // The table is locked, so no gesture should be live; cancel one anyway so
    // nothing is left floating over the board.
    if (drag) cancelDrag();

    startAutocomplete();
  }

  function startAutocomplete() {
    if (state.won || state.autocompleting) return;
    // The endgame solver assumes every tableau card is face up.
    if (hasHiddenTableauCards()) {
      state.autoPending = false;
      return;
    }

    cleanupDrag();
    state.autoPending = false;
    state.autocompleting = true;
    setStatus("Finding the quickest way home…");

    let result = null;
    try {
      result = solveEndgame();
    } catch (error) {
      result = null;
    }

    const solution = result && result.path;
    if (!solution || solution.length === 0) {
      state.autocompleting = false;
      if (result && result.complete) {
        // The search space was exhausted: this table cannot be finished.
        autoCompleteFailed = true;
        setStatus("No automatic finish is available — keep playing.");
      } else if (autoCompleteRetries >= AUTO_MAX_RETRIES) {
        autoCompleteFailed = true;
        setStatus("Could not finish the table automatically — keep playing.");
      } else {
        // The solver hit its limits rather than proving the table lost, so
        // let the player continue and try again once the table changes.
        autoCompleteRetries += 1;
        autoCompleteRetryHash = solverHash(state);
        setStatus("Could not finish the table automatically — keep playing.");
      }
      return;
    }

    autoCompleteRetryHash = "";
    setStatus("Autocompleting the table.");
    let index = 0;

    const step = () => {
      if (!state.autocompleting || state.won) return;

      if (index >= solution.length) {
        state.autocompleting = false;
        checkWin();
        return;
      }

      const move = solution[index];
      index += 1;
      performAutoMove(move, () => {
        if (!state.autocompleting || state.won) return;
        autoTimer = window.setTimeout(step, 10);
      });
    };

    step();
  }

  /* ----------------------------------------------------------
     Win state, waterfall & confetti
     ---------------------------------------------------------- */

  function bucketCountFor(min, max, step) {
    return Math.floor(max / step) - Math.floor(min / step) + 1;
  }

  function chooseBucketSize(min, max) {
    const span = Math.max(MIN_BUCKET_MS, max - min);
    const target = span / Math.max(1, CHART_MAX_BUCKETS - 1);
    const magnitude = 10 ** Math.floor(Math.log10(target));
    const candidates = [1, 2, 5, 10]
      .map((multiple) => Math.max(MIN_BUCKET_MS, multiple * magnitude))
      .filter((step, index, list) => list.indexOf(step) === index)
      .sort((a, b) => a - b);

    for (const step of candidates) {
      if (step >= target && bucketCountFor(min, max, step) <= CHART_MAX_BUCKETS) {
        return step;
      }
    }

    // Fall back to widening the largest candidate until the range fits.
    let step = candidates[candidates.length - 1];
    while (bucketCountFor(min, max, step) > CHART_MAX_BUCKETS) {
      step *= 2;
    }
    return step;
  }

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
    scoreChartPlotEl.classList.toggle("is-dense", bucketTotal > 10);

    for (let bucket = first; bucket <= last; bucket += step) {
      const count = counts.get(bucket) || 0;
      const percent = Math.round((count / total) * 100);

      const column = document.createElement("div");
      column.className = "chart-col";
      if (bucket === currentBucket) column.classList.add("current");

      const barArea = document.createElement("div");
      barArea.className = "chart-bar-area";
      barArea.title = `${formatTime(bucket)}–${formatTime(bucket + step)}: ${count} game${count === 1 ? "" : "s"} (${percent}%)`;

      if (count > 0) {
        const bar = document.createElement("div");
        bar.className = "chart-bar";
        bar.style.height = `${Math.max(4, (count / peak) * 100)}%`;

        const label = document.createElement("span");
        label.className = "chart-bar-label";
        label.textContent = `${percent}%`;
        bar.appendChild(label);

        barArea.appendChild(bar);
        summary.push(
          `${formatTime(bucket)} to ${formatTime(bucket + step)}: ${count} (${percent}%)`,
        );
      }

      column.appendChild(barArea);

      // Thin out x-axis labels on crowded plots so they never overflow the
      // chart; keep labels on the first and last buckets for context.
      const isLast = bucketIndex === bucketTotal - 1;
      const showTick =
        bucketIndex === 0 ||
        isLast ||
        (tickStride === 1
          ? true
          : bucketIndex % tickStride === 0 &&
            bucketTotal - 1 - bucketIndex >= tickStride);
      if (showTick) {
        const tick = document.createElement("span");
        tick.className = "chart-tick";
        tick.textContent = formatTime(bucket);
        column.appendChild(tick);
      }

      scoreChartPlotEl.appendChild(column);
      bucketIndex += 1;
    }

    scoreChartPlotEl.setAttribute(
      "aria-label",
      `Score distribution across ${scores.length} game${scores.length === 1 ? "" : "s"}. ${summary.join(". ")}.`,
    );
  }

  function finishGame() {
    state.won = true;
    state.autocompleting = false;
    state.autoPending = false;
    if (autoTimer) {
      window.clearTimeout(autoTimer);
      autoTimer = 0;
    }
    if (autoCompleteTimer) {
      window.clearTimeout(autoCompleteTimer);
      autoCompleteTimer = 0;
    }
    stopTimer();

    const score = Math.round(state.elapsed);
    const previousBest = bestTime;
    const isNewBest = previousBest === null || score < previousBest;
    const showConfetti = isNewBest && previousBest !== null;

    if (isNewBest) {
      bestTime = score;
      saveBestTime(score);
      updateBestDisplay();
    }

    recordScore(score);
    renderScoreDistribution(score);

    finalScoreEl.textContent = formatTime(score);
    finalBestEl.textContent = bestTime === null ? "—" : formatTime(bestTime);
    recordMessageEl.hidden = !showConfetti;
    setStatus(`You win! Your time is ${formatTime(score)}.`);

    cleanupDrag();

    if (reduceMotion.matches) {
      showGameOver(showConfetti);
    } else {
      waterfallTimeout = window.setTimeout(() => {
        waterfallTimeout = 0;
        playWaterfall(() => showGameOver(showConfetti));
      }, 420);
    }
  }

  function playWaterfall(done) {
    const cards = state.foundations.flat();
    const layer = waterfallEl;
    layer.innerHTML = "";
    layer.classList.add("is-active");
    appEl.classList.add("is-waterfalling");

    const vh = document.documentElement.clientHeight;
    const styles = getComputedStyle(document.documentElement);
    const cardW =
      parseFloat(styles.getPropertyValue("--t-card-w")) ||
      parseFloat(styles.getPropertyValue("--card-w")) ||
      80;
    // Start the cascade on the ace row itself rather than the top of the
    // screen, spread across the four foundation piles.
    const firstAceRect = foundationEls[0].getBoundingClientRect();
    const lastAceRect = foundationEls[foundationEls.length - 1].getBoundingClientRect();
    const startY = firstAceRect.top;
    const startLeft = firstAceRect.left;
    const startSpan = Math.max(0, lastAceRect.left - startLeft);
    let maxEnd = 0;

    cards.forEach((card, index) => {
      const el = createCardEl(card, true);
      el.classList.add("waterfall-card");
      el.style.zIndex = String(index + 1);
      layer.appendChild(el);

      const progress = cards.length > 1 ? index / (cards.length - 1) : 0;
      const startX = startLeft + progress * startSpan;
      const delay = index * 16;
      const duration = 1800 + Math.random() * 700;
      const drift = (Math.random() * 2 - 1) * cardW * 1.6;
      const rotation = (Math.random() * 2 - 1) * 240;

      el.animate(
        [
          {
            transform: `translate(${startX}px, ${startY}px) rotate(${rotation * 0.08}deg)`,
            opacity: 1,
          },
          {
            transform: `translate(${startX + drift * 0.5}px, ${startY + (vh - startY) * 0.55}px) rotate(${rotation * 0.6}deg)`,
            offset: 0.55,
            opacity: 1,
          },
          {
            transform: `translate(${startX + drift}px, ${vh + 220}px) rotate(${rotation}deg)`,
            opacity: 1,
          },
        ],
        {
          duration,
          delay,
          easing: "cubic-bezier(0.3, 0.15, 0.55, 1)",
          fill: "both",
        },
      );

      maxEnd = Math.max(maxEnd, delay + duration);
    });

    waterfallTimeout = window.setTimeout(() => {
      waterfallTimeout = 0;
      layer.classList.remove("is-active");
      layer.innerHTML = "";
      done();
    }, maxEnd + 220);
  }

  function showGameOver(withConfetti) {
    overlayEl.hidden = false;
    appEl.inert = true;
    window.requestAnimationFrame(() => overlayNewGameBtn.focus());
    if (withConfetti) launchConfetti();
  }

  function launchConfetti() {
    if (reduceMotion.matches) return;

    const colors = ["#e8c77a", "#f7e2ad", "#c0392b", "#27ae60", "#3b82f6", "#e91e63", "#f39c12"];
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
     Events & boot
     ---------------------------------------------------------- */

  stockEl.addEventListener("click", drawFromStock);
  stockEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      drawFromStock();
    }
  });

  tableEl.addEventListener("pointerdown", onPointerDown);
  tableEl.addEventListener("dblclick", onDoubleClick);
  tableEl.addEventListener("contextmenu", (event) => {
    if (event.target.closest(".card")) event.preventDefault();
  });

  newGameBtn.addEventListener("click", newGame);
  overlayNewGameBtn.addEventListener("click", newGame);

  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimeout);
    resizeTimeout = window.setTimeout(() => {
      cancelDrag();
      updateSizing();
      render();
    }, 120);
  });

  window.addEventListener("blur", cancelDrag);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancelDrag();
  });

  updateSizing();
  updateBestDisplay();
  newGame();
})();
