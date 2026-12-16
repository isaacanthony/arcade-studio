(() => {
  "use strict";

  const SUITS = [
    { key: "spades", symbol: "♠", color: "black" },
    { key: "hearts", symbol: "♥", color: "red" },
    { key: "diamonds", symbol: "♦", color: "red" },
    { key: "clubs", symbol: "♣", color: "black" },
  ];
  const RANK_LABELS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const BEST_KEY = "calculation.best-time";
  const HISTORY_KEY = "calculation.score-history";
  const HISTORY_LIMIT = 200;
  const CHART_MAX_BUCKETS = 8;
  const MIN_BUCKET_MS = 1000;
  const WASTE_PILE_COUNT = 4;
  const FOUNDATION_COUNT = 4;
  const FOUNDATION_SIZE = 13;

  // Each foundation starts with rank (index + 1) and steps upward by that
  // amount, wrapping around after King. Every sequence is a permutation of
  // the 13 ranks, so a won game holds all 52 cards on the foundations.
  const FOUNDATION_SUITS = ["spades", "hearts", "diamonds", "clubs"];
  const SEQUENCES = [1, 2, 3, 4].map((step) => {
    const sequence = [];
    for (let i = 0; i < FOUNDATION_SIZE; i += 1) {
      sequence.push(((step - 1 + i * step) % 13) + 1);
    }
    return sequence;
  });

  const appEl = document.getElementById("app");
  const topbarEl = document.querySelector(".topbar");
  const tableEl = document.getElementById("table");
  const drawRowEl = document.querySelector(".draw-row");
  const stockEl = document.getElementById("stock");
  const drawnEl = document.getElementById("drawn");
  const wasteEl = document.getElementById("waste");
  const foundationEls = Array.from(document.querySelectorAll('[data-drop="foundation"]'));
  const foundationPreviewEls = Array.from(document.querySelectorAll(".foundation-preview"));
  const wastePileEls = Array.from(document.querySelectorAll('[data-drop="waste"]'));
  const timerEl = document.getElementById("timer");
  const movesEl = document.getElementById("moves");
  const bestEl = document.getElementById("best");
  const statusEl = document.getElementById("status");
  const overlayEl = document.getElementById("overlay");
  const overlayEyebrowEl = document.getElementById("overlay-eyebrow");
  const overlayTitleEl = document.getElementById("overlay-title");
  const finalScoreEl = document.getElementById("final-score");
  const finalBestEl = document.getElementById("final-best");
  const finalScoreLabelEl = document.getElementById("final-score-label");
  const finalBestLabelEl = document.getElementById("final-best-label");
  const recordMessageEl = document.getElementById("record-message");
  const scoreChartEl = document.getElementById("score-chart");
  const scoreChartGamesEl = document.getElementById("score-chart-games");
  const scoreChartPlotEl = document.getElementById("score-chart-plot");
  const overlayNoteEl = document.getElementById("overlay-note");
  const newGameBtn = document.getElementById("new-game");
  const overlayNewGameBtn = document.getElementById("overlay-new-game");
  const waterfallEl = document.getElementById("waterfall");
  const rulesBtn = document.getElementById("rules-btn");
  const rulesOverlayEl = document.getElementById("rules-overlay");
  const rulesCloseBtn = document.getElementById("rules-close");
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
  let stuckTimeout = 0;
  let resizeTimeout = 0;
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
      foundations: Array.from({ length: FOUNDATION_COUNT }, () => []),
      waste: Array.from({ length: WASTE_PILE_COUNT }, () => []),
      stock: [],
      drawn: null,
      moves: 0,
      started: false,
      won: false,
      lost: false,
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

  function isBaseCard(suitKey, rank) {
    return FOUNDATION_SUITS[rank - 1] === suitKey && rank <= FOUNDATION_COUNT;
  }

  function buildDeck() {
    const deck = [];
    for (const suit of SUITS) {
      for (let rank = 1; rank <= 13; rank += 1) {
        if (isBaseCard(suit.key, rank)) continue;
        deck.push({
          id: `${suit.key}-${rank}`,
          suit: suit.key,
          symbol: suit.symbol,
          color: suit.color,
          rank,
          faceUp: true,
        });
      }
    }
    return deck;
  }

  function buildFoundationBase(index) {
    const rank = index + 1;
    const suit = SUITS.find((item) => item.key === FOUNDATION_SUITS[index]);
    return {
      id: `${suit.key}-${rank}`,
      suit: suit.key,
      symbol: suit.symbol,
      color: suit.color,
      rank,
      faceUp: true,
    };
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
    const sideInset = compact ? 20 : 1;
    const gapRatio = 0.13;

    let cardW = (vw - sideInset * 2) /
      (WASTE_PILE_COUNT + (WASTE_PILE_COUNT - 1) * gapRatio);
    cardW = Math.min(cardW, 300);
    cardW = Math.max(cardW, 34);

    // The foundation and waste piles share one card size. On shorter screens
    // every card shrinks together to keep the board inside the viewport: two
    // card rows plus a waste area with room for a tall stack.
    const topbarBottom = topbarEl ? topbarEl.getBoundingClientRect().bottom : 0;
    const tableStyles = getComputedStyle(tableEl);
    const tablePadY =
      (parseFloat(tableStyles.paddingTop) || 0) +
      (parseFloat(tableStyles.paddingBottom) || 0);
    const drawMarginBottom = drawRowEl
      ? parseFloat(getComputedStyle(drawRowEl).marginBottom) || 0
      : 0;
    // Reserve room for the next-card previews above the foundations.
    const previewReserve = 24;
    const available = Math.max(
      0,
      vh - topbarBottom - tablePadY - drawMarginBottom - previewReserve - 2,
    );
    const heightFit = compact ? (available - 36) / 5.1 : available / 5.48;
    cardW = Math.min(cardW, Math.max(30, heightFit));

    const gap = Math.max(4, cardW * gapRatio);
    const stepW = cardW + gap;
    const rowGap = compact ? Math.max(18, cardW * 0.28) : gap + cardW * 0.06;
    const boardW = vw;
    const wasteW = cardW + stepW * (WASTE_PILE_COUNT - 1);

    const root = document.documentElement.style;
    root.setProperty("--card-w", `${cardW.toFixed(2)}px`);
    root.setProperty("--card-h", `${(cardW * 1.4).toFixed(2)}px`);
    root.setProperty("--step-w", `${stepW.toFixed(2)}px`);
    root.setProperty("--t-card-w", `${cardW.toFixed(2)}px`);
    root.setProperty("--t-card-h", `${(cardW * 1.4).toFixed(2)}px`);
    root.setProperty("--t-step-w", `${stepW.toFixed(2)}px`);
    root.setProperty("--row-gap", `${rowGap.toFixed(2)}px`);
    root.setProperty("--board-w", `${boardW.toFixed(2)}px`);
    root.setProperty("--waste-w", `${wasteW.toFixed(2)}px`);
    document.documentElement.classList.toggle("is-compact", compact);
  }

  /* ----------------------------------------------------------
     Timer
     ---------------------------------------------------------- */

  function startTimer() {
    if (state.started || state.won || state.lost) return;
    state.started = true;
    state.startTime = performance.now() - state.elapsed;
    state.timerId = window.setInterval(updateTimer, 100);
    updateTimer();
  }

  function updateTimer() {
    if (!state.started || state.won || state.lost) return;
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
    pileEl.querySelectorAll(".card, .stock-count").forEach((el) => el.remove());
  }

  function render() {
    renderStock();
    renderDrawn();
    renderFoundations();
    renderWaste();
    layoutWaste();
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

    stockEl.classList.toggle("is-empty", state.stock.length === 0);

    if (state.stock.length === 0) {
      stockEl.setAttribute("aria-label", "Stock pile is empty.");
      return;
    }

    const badge = document.createElement("span");
    badge.className = "stock-count";
    badge.textContent = String(state.stock.length);
    badge.setAttribute("aria-hidden", "true");
    stockEl.appendChild(badge);

    stockEl.setAttribute(
      "aria-label",
      state.drawn
        ? `Stock pile, ${state.stock.length} cards remaining. Place the turned card first.`
        : `Stock pile, ${state.stock.length} cards remaining. Turn over the top card.`,
    );
  }

  function renderDrawn() {
    clearCards(drawnEl);
    if (!state.drawn) {
      drawnEl.setAttribute("aria-label", "Turned card slot, empty.");
      return;
    }

    const card = state.drawn;
    const el = createCardEl(card, true);
    el.classList.add("is-draggable");
    el.style.zIndex = "2";
    el.dataset.pileType = "drawn";

    if (card.justDealt) {
      el.classList.add("flip-in");
      card.justDealt = false;
    }

    drawnEl.appendChild(el);

    const fits = findFoundationForCard(card) !== -1;
    drawnEl.setAttribute(
      "aria-label",
      `Turned card: ${cardLabel(card)}. ${
        fits ? "Play it on a matching foundation." : "Place it on any waste pile."
      }`,
    );
  }

  function renderFoundations() {
    state.foundations.forEach((pile, index) => {
      const pileEl = foundationEls[index];
      clearCards(pileEl);

      const next = upcomingRanks(index, 3);
      const nextLabel = next.length ? `, next ${next.join(", ")}` : ", complete";

      const top = pile[pile.length - 1];
      if (top) {
        const el = createCardEl(top, true);
        el.classList.add("is-static");
        el.style.zIndex = "2";
        el.dataset.pileType = "foundation";
        el.dataset.pileIndex = String(index);
        el.dataset.cardIndex = String(pile.length - 1);
        pileEl.appendChild(el);
        pileEl.setAttribute(
          "aria-label",
          `Foundation ${index + 1}, add ${index + 1}, ${pile.length} of ${FOUNDATION_SIZE} cards, top card ${cardLabel(top)}${nextLabel}`,
        );
      } else {
        pileEl.setAttribute(
          "aria-label",
          `Foundation ${index + 1}, add ${index + 1}, empty${nextLabel}`,
        );
      }
    });

    updateFoundationPreviews();
  }

  function updateFoundationPreviews() {
    foundationPreviewEls.forEach((el, index) => {
      const next = upcomingRanks(index, 3);
      el.textContent = next.length ? next.join(" → ") : "✓";
      el.title = next.length
        ? `Next: ${next.join(" → ")}`
        : "Foundation complete";
    });
  }

  function renderWaste() {
    state.waste.forEach((pile, pileIndex) => {
      const pileEl = wastePileEls[pileIndex];
      clearCards(pileEl);

      pile.forEach((card, cardIndex) => {
        const el = createCardEl(card, true);
        el.dataset.pileType = "waste";
        el.dataset.pileIndex = String(pileIndex);
        el.dataset.cardIndex = String(cardIndex);

        if (cardIndex === pile.length - 1) {
          el.classList.add("is-draggable");
        } else {
          el.classList.add("is-covered");
        }

        pileEl.appendChild(el);
      });

      const top = pile[pile.length - 1];
      pileEl.setAttribute(
        "aria-label",
        top
          ? `Waste pile ${pileIndex + 1}, ${pile.length} card${pile.length === 1 ? "" : "s"}, top card ${cardLabel(top)}`
          : `Waste pile ${pileIndex + 1}, empty`,
      );
    });
  }

  function layoutWaste() {
    // Read from the waste row so the scoped card size is used.
    const styles = getComputedStyle(wasteEl);
    const cardW = parseFloat(styles.getPropertyValue("--card-w")) || 80;
    const cardH = cardW * 1.4;
    const preferredUp = cardH * 0.29;

    state.waste.forEach((pile, pileIndex) => {
      const pileEl = wastePileEls[pileIndex];
      const cards = Array.from(pileEl.querySelectorAll(":scope > .card"));
      if (!cards.length) return;

      let available = pileEl.clientHeight;
      if (!Number.isFinite(available) || available <= 0) available = Infinity;

      const gaps = [];
      for (let i = 0; i < cards.length - 1; i += 1) {
        gaps.push(preferredUp);
      }

      const totalGap = gaps.reduce((sum, value) => sum + value, 0);
      const needed = cardH + totalGap;
      let scale = 1;
      if (needed > available && totalGap > 0) {
        // A waste pile can hold most of the deck, so allow a very tight fan
        // on short screens rather than letting it spill into the draw row.
        scale = Math.max(0.02, (available - cardH) / totalGap);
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

    for (let index = 0; index < FOUNDATION_COUNT; index += 1) {
      state.foundations[index].push(buildFoundationBase(index));
    }

    state.stock = deck;
    state.drawn = null;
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
    if (stuckTimeout) {
      window.clearTimeout(stuckTimeout);
      stuckTimeout = 0;
    }

    removeConfetti();
    waterfallEl.classList.remove("is-active");
    waterfallEl.innerHTML = "";
    appEl.classList.remove("is-waterfalling");
    overlayEl.hidden = true;
    rulesOverlayEl.hidden = true;
    appEl.inert = false;
    recordMessageEl.hidden = true;
    overlayNoteEl.hidden = true;
    scoreChartEl.hidden = false;

    deal();
    render();
    setStatus("New game started.");
  }

  function nextNeeded(foundationIndex) {
    const pile = state.foundations[foundationIndex];
    if (!pile || pile.length >= FOUNDATION_SIZE) return null;
    return SEQUENCES[foundationIndex][pile.length];
  }

  function upcomingRanks(foundationIndex, count) {
    const pile = state.foundations[foundationIndex];
    const sequence = SEQUENCES[foundationIndex];
    if (!pile || !sequence) return [];

    const ranks = [];
    for (
      let index = pile.length;
      index < Math.min(FOUNDATION_SIZE, pile.length + count);
      index += 1
    ) {
      ranks.push(RANK_LABELS[sequence[index]]);
    }
    return ranks;
  }

  function findFoundationForCard(card) {
    for (let index = 0; index < FOUNDATION_COUNT; index += 1) {
      const needed = nextNeeded(index);
      if (needed !== null && card.rank === needed) return index;
    }
    return -1;
  }

  function canDrop(cards, source, target) {
    if (!cards.length || cards.length !== 1 || !target) return false;
    if (source.type !== "drawn" && source.type !== "waste") return false;

    const card = cards[0];

    if (target.type === "foundation") {
      const pile = state.foundations[target.index];
      if (!pile) return false;
      const needed = nextNeeded(target.index);
      return needed !== null && card.rank === needed;
    }

    if (target.type === "waste") {
      // Only a freshly turned card goes onto a waste pile, and only when it
      // fits none of the foundations. Waste piles never accept cards from
      // other waste piles.
      if (source.type !== "drawn") return false;
      if (!state.waste[target.index]) return false;
      return findFoundationForCard(card) === -1;
    }

    return false;
  }

  function drawFromStock() {
    if (state.won || state.lost || !overlayEl.hidden || !rulesOverlayEl.hidden) return;

    if (state.drawn) {
      setStatus("Place the turned card before turning the next stock card.");
      nudgeDrawn();
      return;
    }

    if (state.stock.length === 0) {
      setStatus("The stock pile is empty.");
      checkGameState();
      return;
    }

    const card = state.stock.pop();
    card.faceUp = true;
    card.justDealt = true;
    state.drawn = card;
    state.moves += 1;
    startTimer();
    render();

    const fits = findFoundationForCard(card) !== -1;
    setStatus(
      `Turned over ${cardLabel(card)}. ${
        fits ? "Play it on a matching foundation." : "Place it on any waste pile."
      }`,
    );
  }

  function nudgeDrawn() {
    const el = drawnEl.querySelector(".card");
    if (!el || reduceMotion.matches) return;
    el.animate(
      [
        { transform: "translateX(0)" },
        { transform: "translateX(-5px)" },
        { transform: "translateX(5px)" },
        { transform: "translateX(-3px)" },
        { transform: "translateX(0)" },
      ],
      { duration: 240, easing: "ease-out" },
    );
  }

  function applyMove(source, target, cards) {
    if (!cards.length) return false;
    const card = cards[0];

    if (source.type === "drawn") {
      if (!state.drawn || state.drawn !== card) return false;
    } else if (source.type === "waste") {
      const pile = state.waste[source.pileIndex];
      if (!pile || pile[pile.length - 1] !== card) return false;
    } else {
      return false;
    }

    if (target.type === "foundation") {
      if (!state.foundations[target.index]) return false;
    } else if (target.type === "waste") {
      if (!state.waste[target.index]) return false;
    } else {
      return false;
    }

    if (source.type === "drawn") {
      state.drawn = null;
    } else {
      state.waste[source.pileIndex].pop();
    }

    if (target.type === "foundation") {
      state.foundations[target.index].push(card);
      setStatus(
        `Moved ${cardLabel(card)} to foundation ${target.index + 1} (+${target.index + 1}).`,
      );
    } else {
      state.waste[target.index].push(card);
      setStatus(`Placed ${cardLabel(card)} on waste pile ${target.index + 1}.`);
    }

    state.moves += 1;
    startTimer();
    render();
    checkGameState();
    return true;
  }

  function checkGameState() {
    if (state.won || state.lost) return;

    const cleared = state.foundations.every(
      (pile) => pile.length === FOUNDATION_SIZE,
    );
    if (cleared) {
      finishGame();
      return;
    }

    // While the stock still has cards (or a turned card is waiting to be
    // placed) the game can continue. Once the stock is empty, the only legal
    // moves are waste-pile tops onto foundations.
    if (state.stock.length > 0 || state.drawn) return;

    const needed = new Set();
    for (let index = 0; index < FOUNDATION_COUNT; index += 1) {
      const rank = nextNeeded(index);
      if (rank !== null) needed.add(rank);
    }

    const anyMove = state.waste.some((pile) => {
      const top = pile[pile.length - 1];
      return top && needed.has(top.rank);
    });

    if (!anyMove) finishStuck();
  }

  /* ----------------------------------------------------------
     Dragging
     ---------------------------------------------------------- */

  function onPointerDown(event) {
    if (state.won || state.lost || !overlayEl.hidden || !rulesOverlayEl.hidden) return;
    if (!event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const cardEl = event.target.closest(".card");
    if (!cardEl || !tableEl.contains(cardEl)) return;

    const pileType = cardEl.dataset.pileType;
    let source;
    let cards;
    let originals;

    if (pileType === "drawn") {
      if (!state.drawn) return;
      source = { type: "drawn" };
      cards = [state.drawn];
      originals = [cardEl];
    } else if (pileType === "waste") {
      const pileIndex = Number(cardEl.dataset.pileIndex);
      const cardIndex = Number(cardEl.dataset.cardIndex);
      const pile = state.waste[pileIndex];
      if (!pile || !pile[cardIndex]) return;
      if (cardIndex !== pile.length - 1) return;
      source = { type: "waste", pileIndex, cardIndex };
      cards = [pile[cardIndex]];
      originals = [cardEl];
    } else {
      return;
    }

    const rects = originals.map((el) => el.getBoundingClientRect());
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";

    originals.forEach((original, index) => {
      const clone = original.cloneNode(true);
      clone.classList.remove("deal-in", "flip-in", "is-draggable", "is-covered", "is-static");
      clone.classList.add("drag-card");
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
      if (target) hintInvalidDrop(source, cards[0], target);
    } else if (
      event.type === "pointerup" &&
      (event.pointerType === "touch" || event.pointerType === "pen")
    ) {
      registerTap(event, tappedCard);
    }
  }

  function hintInvalidDrop(source, card, target) {
    if (source.type === "waste" && target.type === "waste") {
      setStatus("Cards cannot move between waste piles.");
    } else if (
      source.type === "drawn" &&
      target.type === "waste" &&
      findFoundationForCard(card) !== -1
    ) {
      setStatus(`${cardLabel(card)} fits a foundation — play it there.`);
    } else if (target.type === "foundation") {
      const needed = nextNeeded(target.index);
      if (needed !== null) {
        setStatus(`Foundation ${target.index + 1} needs ${RANK_LABELS[needed]}.`);
      } else {
        setStatus(`Foundation ${target.index + 1} is complete.`);
      }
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
    if (state.won || state.lost || !overlayEl.hidden || !rulesOverlayEl.hidden) return;

    const cardEl = event.target.closest(".card");
    if (!cardEl || !tableEl.contains(cardEl)) return;
    autoMoveCard(cardEl);
  }

  function autoMoveCard(cardEl) {
    if (state.won || state.lost || !overlayEl.hidden || !rulesOverlayEl.hidden) return;
    if (!cardEl || !tableEl.contains(cardEl)) return;

    const pileType = cardEl.dataset.pileType;
    let source;
    let card;

    if (pileType === "drawn") {
      if (!state.drawn) return;
      card = state.drawn;
      source = { type: "drawn" };
    } else if (pileType === "waste") {
      const pileIndex = Number(cardEl.dataset.pileIndex);
      const cardIndex = Number(cardEl.dataset.cardIndex);
      const pile = state.waste[pileIndex];
      if (!pile || cardIndex !== pile.length - 1) return;
      card = pile[cardIndex];
      source = { type: "waste", pileIndex, cardIndex };
    } else {
      return;
    }

    if (!card) return;

    for (let index = 0; index < FOUNDATION_COUNT; index += 1) {
      const target = { type: "foundation", index };
      if (canDrop([card], source, target)) {
        applyMove(source, target, [card]);
        return;
      }
    }

    if (source.type === "drawn") {
      setStatus(`${cardLabel(card)} fits no foundation — drag it onto a waste pile.`);
    } else {
      setStatus(`No foundation needs ${RANK_LABELS[card.rank]} right now.`);
    }
  }

  /* ----------------------------------------------------------
     Win / stuck state, waterfall & confetti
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

      const tick = document.createElement("span");
      tick.className = "chart-tick";
      tick.textContent = formatTime(bucket);
      column.appendChild(tick);

      scoreChartPlotEl.appendChild(column);
    }

    scoreChartPlotEl.setAttribute(
      "aria-label",
      `Score distribution across ${scores.length} game${scores.length === 1 ? "" : "s"}. ${summary.join(". ")}.`,
    );
  }

  function finishGame() {
    state.won = true;
    if (waterfallTimeout) {
      window.clearTimeout(waterfallTimeout);
      waterfallTimeout = 0;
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

    overlayEyebrowEl.textContent = "Table cleared";
    overlayTitleEl.textContent = "You Win";
    finalScoreLabelEl.textContent = "Time";
    finalBestLabelEl.textContent = "Best";
    finalScoreEl.textContent = formatTime(score);
    finalBestEl.textContent = bestTime === null ? "—" : formatTime(bestTime);
    recordMessageEl.hidden = !showConfetti;
    scoreChartEl.hidden = false;
    overlayNoteEl.hidden = true;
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

  function finishStuck() {
    if (state.won || state.lost) return;
    state.lost = true;
    stopTimer();
    cleanupDrag();

    const placed = state.foundations.reduce((sum, pile) => sum + pile.length, 0);
    const remaining = 52 - placed;

    overlayEyebrowEl.textContent = "Out of moves";
    overlayTitleEl.textContent = "Stuck";
    finalScoreLabelEl.textContent = "Time";
    finalBestLabelEl.textContent = "Cards placed";
    finalScoreEl.textContent = formatTime(state.elapsed);
    finalBestEl.textContent = `${placed} / 52`;
    recordMessageEl.hidden = true;
    scoreChartEl.hidden = true;
    overlayNoteEl.textContent =
      `The stock pile is empty and none of the top waste cards fits a foundation. ` +
      `${remaining} card${remaining === 1 ? "" : "s"} left off the foundations.`;
    overlayNoteEl.hidden = false;
    setStatus("No moves left. The game is stuck.");

    // Let the final move settle before the overlay covers the table.
    stuckTimeout = window.setTimeout(() => {
      stuckTimeout = 0;
      if (state.lost && !state.won) showGameOver(false);
    }, 1000);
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
    // Start the cascade on the foundation row itself, spread across the four
    // foundation piles.
    const firstRect = foundationEls[0].getBoundingClientRect();
    const lastRect = foundationEls[foundationEls.length - 1].getBoundingClientRect();
    const startY = firstRect.top;
    const startLeft = firstRect.left;
    const startSpan = Math.max(0, lastRect.left - startLeft);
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
     Rules overlay
     ---------------------------------------------------------- */

  function openRules() {
    if (!overlayEl.hidden) return;
    rulesOverlayEl.hidden = false;
    appEl.inert = true;
    window.requestAnimationFrame(() => rulesCloseBtn.focus());
  }

  function closeRules() {
    if (rulesOverlayEl.hidden) return;
    rulesOverlayEl.hidden = true;
    if (overlayEl.hidden) {
      appEl.inert = false;
      rulesBtn.focus();
    }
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
  rulesBtn.addEventListener("click", openRules);
  rulesCloseBtn.addEventListener("click", closeRules);
  rulesOverlayEl.addEventListener("pointerdown", (event) => {
    if (event.target === rulesOverlayEl) closeRules();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !rulesOverlayEl.hidden) closeRules();
  });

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
