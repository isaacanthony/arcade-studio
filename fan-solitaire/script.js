(() => {
  "use strict";

  const SUITS = {
    hearts: { key: "hearts", name: "Hearts", symbol: "♥", color: "red" },
    diamonds: { key: "diamonds", name: "Diamonds", symbol: "♦", color: "red" },
    clubs: { key: "clubs", name: "Clubs", symbol: "♣", color: "black" },
    spades: { key: "spades", name: "Spades", symbol: "♠", color: "black" },
  };
  const CLUB_V_OVERLAY =
    '<svg class="club-v" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.5 8C9.5 9.5 11 11.5 12 13c1-1.5 2.5-3.5 4.5-5" fill="none" stroke="#f8f2e4" stroke-width="1.4" stroke-linecap="round"/></svg>';
  const DECK_SUITS = ["hearts", "diamonds", "clubs", "spades"];
  const RANK_LABELS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const BEST_KEY = "fan-solitaire.best-score";
  const HISTORY_KEY = "fan-solitaire.score-history";
  const HISTORY_LIMIT = 200;
  const CHART_MAX_BUCKETS = 8;
  const FOUNDATION_COUNT = 4;
  const FOUNDATION_SIZE = 13;
  const TOTAL_CARDS = FOUNDATION_COUNT * FOUNDATION_SIZE;
  const FAN_COUNT = 18;
  const FAN_COLUMNS = 6;
  const FAN_ROWS = 3;
  const SHORT_FAN_INDEX = FAN_COUNT - 1;
  const MAX_CARD_W = 94;
  const MIN_CARD_W = 20;
  const MIN_V_STEP = 0.24;
  const MAX_V_STEP = 0.34;
  const MIN_ROW_GAP_FACTOR = 0.14;
  const MAX_ROW_GAP_FACTOR = 0.5;
  const FAN_VISIBLE_CARDS = 3;

  const appEl = document.getElementById("app");
  const topbarEl = document.querySelector(".topbar");
  const tableEl = document.getElementById("table");
  const fansEl = document.querySelector(".fans");
  const foundationEls = Array.from(document.querySelectorAll('[data-drop="foundation"]'));
  const fanEls = Array.from(document.querySelectorAll('[data-drop="fan"]'));
  const scoreEl = document.getElementById("score");
  const movesEl = document.getElementById("moves");
  const bestEl = document.getElementById("best");
  const statusEl = document.getElementById("status");
  const overlayEl = document.getElementById("overlay");
  const overlayEyebrowEl = document.getElementById("overlay-eyebrow");
  const overlayTitleEl = document.getElementById("overlay-title");
  const finalScoreEl = document.getElementById("final-score");
  const finalBestEl = document.getElementById("final-best");
  const recordMessageEl = document.getElementById("record-message");
  const scoreChartEl = document.getElementById("score-chart");
  const scoreChartGamesEl = document.getElementById("score-chart-games");
  const scoreChartPlotEl = document.getElementById("score-chart-plot");
  const newGameBtn = document.getElementById("new-game");
  const overlayNewGameBtn = document.getElementById("overlay-new-game");
  const waterfallEl = document.getElementById("waterfall");
  const rulesBtn = document.getElementById("rules-btn");
  const rulesOverlayEl = document.getElementById("rules-overlay");
  const rulesPanelEl = rulesOverlayEl.querySelector(".rules-panel");
  const rulesCloseBtn = document.getElementById("rules-close");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let state = createEmptyState();
  let bestScore = loadBestScore();
  let scoreHistory = loadScoreHistory();
  if (!scoreHistory.length && bestScore !== null) {
    scoreHistory = [bestScore];
  }
  let selected = null;
  let drag = null;
  let waterfallTimeout = 0;
  let stuckTimeout = 0;
  let resizeTimeout = 0;
  let lastDragEnd = -1000;
  let lastMoveAt = -1000;
  let lastTap = null;
  let suppressClickUntil = 0;
  const expandedFans = new Set();

  /* ----------------------------------------------------------
     State, storage & helpers
     ---------------------------------------------------------- */

  function createEmptyState() {
    return {
      foundations: Array.from({ length: FOUNDATION_COUNT }, () => []),
      fans: Array.from({ length: FAN_COUNT }, () => []),
      moves: 0,
      won: false,
      lost: false,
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
    for (const suitKey of DECK_SUITS) {
      const suit = SUITS[suitKey];
      for (let rank = 1; rank <= FOUNDATION_SIZE; rank += 1) {
        deck.push({
          id: `${suit.key}-${rank}`,
          suit: suit.key,
          symbol: suit.symbol,
          color: suit.color,
          rank,
        });
      }
    }
    return deck;
  }

  function cardLabel(card) {
    return `${RANK_LABELS[card.rank]} of ${card.suit}`;
  }

  function cardsHomed() {
    return state.foundations.reduce((sum, pile) => sum + pile.length, 0);
  }

  function isValidScore(value) {
    return Number.isInteger(value) && value >= 0 && value <= TOTAL_CARDS;
  }

  function loadBestScore() {
    try {
      const raw = localStorage.getItem(BEST_KEY);
      if (raw === null) return null;
      const saved = Number(raw);
      return isValidScore(saved) ? saved : null;
    } catch (error) {
      return null;
    }
  }

  function saveBestScore(score) {
    try {
      localStorage.setItem(BEST_KEY, String(score));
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
      return parsed.filter(isValidScore).slice(-HISTORY_LIMIT);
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
    scoreHistory.push(score);
    if (scoreHistory.length > HISTORY_LIMIT) {
      scoreHistory = scoreHistory.slice(-HISTORY_LIMIT);
    }
    saveScoreHistory();
  }

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function updateScoreDisplay() {
    scoreEl.textContent = String(cardsHomed());
  }

  function updateBestDisplay() {
    bestEl.textContent = bestScore === null ? "—" : String(bestScore);
  }

  function getFanTop(fanIndex) {
    const pile = state.fans[fanIndex];
    return pile && pile.length ? pile[pile.length - 1] : null;
  }

  function foundationCanAccept(foundationIndex, card) {
    const pile = state.foundations[foundationIndex];
    if (!pile || pile.length >= FOUNDATION_SIZE) return false;
    if (pile.length === 0) return card.rank === 1;
    return card.suit === pile[0].suit && card.rank === pile.length + 1;
  }


  function fanCanAccept(fanIndex, card) {
    const pile = state.fans[fanIndex];
    if (!pile) return false;
    if (pile.length === 0) return card.rank === 13;
    const top = pile[pile.length - 1];
    return top.suit === card.suit && top.rank === card.rank + 1;
  }

  function canDropFromFan(fanIndex, target) {
    const card = getFanTop(fanIndex);
    if (!card || !target) return false;
    if (target.type === "foundation") {
      return foundationCanAccept(target.index, card);
    }
    if (target.type === "fan") {
      return target.index !== fanIndex && fanCanAccept(target.index, card);
    }
    return false;
  }

  function minLayoutFor(cardW) {
    const cardH = cardW * 1.4;
    const vGap = cardH * MIN_V_STEP;
    const pileH = cardH + vGap * 2;
    const rowGap = Math.max(8, cardW * MIN_ROW_GAP_FACTOR);
    const foundationGap = Math.max(10, cardW * 0.16);
    const height =
      cardH +
      foundationGap +
      FAN_ROWS * pileH +
      (FAN_ROWS - 1) * rowGap;
    return { cardW, cardH, vGap, pileH, rowGap, foundationGap, height };
  }

  function expandLayoutFor(base, available) {
    const { cardW, cardH, foundationGap } = base;
    const extra = Math.max(0, available - base.height);
    const maxVGap = cardH * MAX_V_STEP;
    const maxRowGap = Math.max(base.rowGap, cardW * MAX_ROW_GAP_FACTOR);
    const vCapacity = FAN_ROWS * 2 * Math.max(0, maxVGap - base.vGap);
    const rowCapacity = (FAN_ROWS - 1) * Math.max(0, maxRowGap - base.rowGap);
    const totalCapacity = vCapacity + rowCapacity;

    if (extra <= 0 || totalCapacity <= 0) {
      return { ...base };
    }

    const usable = Math.min(extra, totalCapacity);
    const vExtra = vCapacity > 0 ? usable * (vCapacity / totalCapacity) : 0;
    const rowExtra = rowCapacity > 0 ? usable * (rowCapacity / totalCapacity) : 0;
    const vGap = base.vGap + vExtra / (FAN_ROWS * 2);
    const rowGap = base.rowGap + rowExtra / (FAN_ROWS - 1);
    const pileH = cardH + vGap * 2;

    return { cardW, cardH, vGap, pileH, rowGap, foundationGap };
  }

  function updateSizing() {
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const compact = vw <= 560;
    const sideInset = compact ? 8 : 16;
    const gapRatio = compact ? 0.1 : 0.13;
    const widthFit =
      (vw - sideInset * 2) / (FAN_COLUMNS + (FAN_COLUMNS - 1) * gapRatio);

    const topbarBottom = topbarEl ? topbarEl.getBoundingClientRect().bottom : 0;
    const tableStyles = getComputedStyle(tableEl);
    const tablePadY =
      (parseFloat(tableStyles.paddingTop) || 0) +
      (parseFloat(tableStyles.paddingBottom) || 0);
    const available = Math.max(120, vh - topbarBottom - tablePadY - 2);

    let lo = MIN_CARD_W;
    let hi = Math.max(lo, Math.min(widthFit, MAX_CARD_W));
    let cardW = lo;

    if (minLayoutFor(hi).height <= available) {
      cardW = hi;
    } else {
      for (let i = 0; i < 26; i += 1) {
        const mid = (lo + hi) / 2;
        if (minLayoutFor(mid).height <= available) {
          cardW = mid;
          lo = mid;
        } else {
          hi = mid;
        }
      }
    }

    const metrics = expandLayoutFor(minLayoutFor(cardW), available);
    const wGap = cardW * gapRatio;
    const gridW = FAN_COLUMNS * cardW + (FAN_COLUMNS - 1) * wGap;
    const boardW = Math.min(vw, gridW + 24);
    const root = document.documentElement.style;

    root.setProperty("--card-w", `${cardW.toFixed(2)}px`);
    root.setProperty("--card-h", `${metrics.cardH.toFixed(2)}px`);
    root.setProperty("--t-card-w", `${cardW.toFixed(2)}px`);
    root.setProperty("--t-card-h", `${metrics.cardH.toFixed(2)}px`);
    root.setProperty("--w-gap", `${wGap.toFixed(2)}px`);
    root.setProperty("--v-gap", `${metrics.vGap.toFixed(2)}px`);
    root.setProperty("--pile-h", `${metrics.pileH.toFixed(2)}px`);
    root.setProperty("--row-gap", `${metrics.rowGap.toFixed(2)}px`);
    root.setProperty("--foundation-gap", `${metrics.foundationGap.toFixed(2)}px`);
    root.setProperty("--board-w", `${boardW.toFixed(2)}px`);
    document.documentElement.classList.toggle("is-compact", compact);
  }

  /* ----------------------------------------------------------
     Rendering
     ---------------------------------------------------------- */

  function createCardEl(card) {
    const el = document.createElement("div");
    el.className = `card ${card.color === "red" ? "is-red" : "is-black"} is-${card.suit}`;
    el.dataset.id = card.id;
    const rank = RANK_LABELS[card.rank];
    const suitMarkup =
      card.suit === "clubs" ? `${card.symbol}${CLUB_V_OVERLAY}` : card.symbol;
    el.innerHTML = `
      <span class="card-face card-front">
        <span class="corner tl"><span class="rank">${rank}</span><span class="suit">${suitMarkup}</span></span>
        <span class="center-suit" aria-hidden="true">${suitMarkup}</span>
        <span class="corner br"><span class="rank">${rank}</span><span class="suit">${suitMarkup}</span></span>
      </span>
    `;
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", cardLabel(card));
    return el;
  }

  function clearCards(pileEl) {
    pileEl.querySelectorAll(":scope > .card").forEach((el) => {
      el.remove();
    });
  }

  function render(options = {}) {
    renderFoundations();
    renderFans(Boolean(options.deal));
    movesEl.textContent = String(state.moves);
    updateScoreDisplay();
    updateBestDisplay();
    refreshSelectionUI();
  }

  function renderFoundations() {
    state.foundations.forEach((pile, index) => {
      const pileEl = foundationEls[index];
      clearCards(pileEl);

      const top = pile[pile.length - 1];
      const suit = top ? SUITS[pile[0].suit] : null;
      if (top) {
        const el = createCardEl(top);
        el.classList.add("is-static");
        el.style.zIndex = "2";
        el.dataset.pileType = "foundation";
        el.dataset.pileIndex = String(index);
        el.dataset.cardIndex = String(pile.length - 1);
        pileEl.appendChild(el);
      }

      if (top) {
        if (pile.length === FOUNDATION_SIZE) {
          pileEl.setAttribute(
            "aria-label",
            `${suit.name} foundation complete with ${cardLabel(top)} on top`,
          );
        } else {
          const next = RANK_LABELS[pile.length + 1];
          pileEl.setAttribute(
            "aria-label",
            `${suit.name} foundation, ${pile.length} of ${FOUNDATION_SIZE} cards, top card ${cardLabel(top)}, next ${next}`,
          );
        }
      } else {
        pileEl.setAttribute(
          "aria-label",
          `Foundation ${index + 1}, empty, any Ace can start it`,
        );
      }
    });
  }

  function renderFans(dealAnimation) {
    for (const fanIndex of Array.from(expandedFans)) {
      const pile = state.fans[fanIndex];
      if (!pile || pile.length <= FAN_VISIBLE_CARDS) {
        expandedFans.delete(fanIndex);
        if (selected && selected.fanIndex === fanIndex) selected = null;
      }
    }

    state.fans.forEach((pile, fanIndex) => {
      const pileEl = fanEls[fanIndex];
      const hasOverflow = pile.length > FAN_VISIBLE_CARDS;
      const isExpanded = hasOverflow && expandedFans.has(fanIndex);
      const isCollapsed = hasOverflow && !isExpanded;

      clearCards(pileEl);
      pileEl.classList.toggle("has-overflow", hasOverflow);
      pileEl.classList.toggle("is-expanded", isExpanded);
      pileEl.classList.toggle("is-collapsed-overflow", isCollapsed);

      // Collapsed fans keep the newest/top three cards visible, tucked below a
      // sliver of the bottom card, and hide the buried cards in between.
      const renderItems = isCollapsed
        ? (() => {
            const firstVisible = pile.length - FAN_VISIBLE_CARDS;
            return [
              { cardIndex: 0, slot: 0, isPeek: true },
              { cardIndex: firstVisible, slot: 0, isPeek: false },
              { cardIndex: firstVisible + 1, slot: 1, isPeek: false },
              { cardIndex: firstVisible + 2, slot: 2, isPeek: false },
            ];
          })()
        : pile.map((_, i) => ({ cardIndex: i, slot: i, isPeek: false }));

      let expandedBase = null;

      if (isExpanded) {
        // Keep an expanded pile inside the viewport by tightening its gap.
        // Bottom-row fans expand upward so they never spill off the bottom.
        const rootStyles = getComputedStyle(document.documentElement);
        const cardH = parseFloat(rootStyles.getPropertyValue("--card-h")) || 0;
        const vGap = parseFloat(rootStyles.getPropertyValue("--v-gap")) || 0;
        const top = pileEl.getBoundingClientRect().top;
        const isBottomRow =
          Math.floor(fanIndex / FAN_COLUMNS) === FAN_ROWS - 1;

        if (isBottomRow) {
          const anchor = vGap * 2;
          const fansTop = fansEl ? fansEl.getBoundingClientRect().top : 0;
          const available = top + anchor - fansTop - 4;
          const fitGap =
            pile.length > 1 ? available / (pile.length - 1) : vGap;
          const fanGap = Math.max(0, Math.min(vGap, fitGap));
          expandedBase = anchor - (pile.length - 1) * fanGap;
          pileEl.style.setProperty("--fan-gap", `${fanGap.toFixed(2)}px`);
        } else {
          const available =
            document.documentElement.clientHeight - top - 8;
          const fitGap =
            pile.length > 1 ? (available - cardH) / (pile.length - 1) : vGap;
          const fanGap = Math.max(0, Math.min(vGap, fitGap));
          expandedBase = 0;
          pileEl.style.setProperty("--fan-gap", `${fanGap.toFixed(2)}px`);
        }
      } else {
        pileEl.style.removeProperty("--fan-gap");
      }

      renderItems.forEach(({ cardIndex, slot, isPeek }) => {
        const card = pile[cardIndex];
        const el = createCardEl(card);
        const isTop = cardIndex === pile.length - 1;

        el.dataset.pileType = "fan";
        el.dataset.pileIndex = String(fanIndex);
        el.dataset.cardIndex = String(cardIndex);

        if (isPeek) {
          el.classList.add("is-peek");
          el.style.zIndex = "0";
          el.setAttribute("aria-hidden", "true");
        } else {
          el.style.top = isCollapsed
            ? `calc(var(--peek-h) + var(--fan-gap, var(--v-gap)) * ${slot})`
            : `calc(${expandedBase || 0}px + var(--fan-gap, var(--v-gap)) * ${slot})`;
          el.style.zIndex = String(slot + 1);
          el.classList.add(isTop ? "is-draggable" : "is-covered");
          if (!isTop) {
            el.setAttribute("aria-hidden", "true");
          }
        }

        if (dealAnimation) {
          el.classList.add("deal-in");
          el.style.animationDelay = `${(fanIndex * 3 + slot) * 9}ms`;
        }

        pileEl.appendChild(el);
      });

      const top = pile[pile.length - 1];
      pileEl.classList.toggle("is-empty", !top);
      if (!top) {
        pileEl.setAttribute(
          "aria-label",
          `Fan ${fanIndex + 1}, empty, only a King can move here`,
        );
      } else if (isCollapsed) {
        pileEl.setAttribute(
          "aria-label",
          `Fan ${fanIndex + 1}, ${pile.length} cards collapsed, top card ${cardLabel(top)}. Tap the top card to select it, or tap the cards below it to show all cards.`,
        );
      } else if (isExpanded) {
        pileEl.setAttribute(
          "aria-label",
          `Fan ${fanIndex + 1}, ${pile.length} cards expanded, top card ${cardLabel(top)}. Tap the top card to select it, or tap the covered cards to collapse.`,
        );
      } else {
        pileEl.setAttribute(
          "aria-label",
          `Fan ${fanIndex + 1}, ${pile.length} card${pile.length === 1 ? "" : "s"}, top card ${cardLabel(top)}`,
        );
      }
    });
  }

  function refreshSelectionUI() {
    tableEl.querySelectorAll(".card.is-selected").forEach((el) => {
      el.classList.remove("is-selected");
    });

    if (!selected) return;
    const card = getFanTop(selected.fanIndex);
    if (!card) {
      selected = null;
      return;
    }

    const topEl = fanEls[selected.fanIndex].querySelector(":scope > .card.is-draggable");
    if (topEl) topEl.classList.add("is-selected");
  }

  /* ----------------------------------------------------------
     Game setup & actions
     ---------------------------------------------------------- */

  function deal() {
    const deck = shuffle(buildDeck());
    state = createEmptyState();
    let cursor = 0;

    for (let fanIndex = 0; fanIndex < FAN_COUNT; fanIndex += 1) {
      const count = fanIndex === SHORT_FAN_INDEX ? 1 : 3;
      for (let slot = 0; slot < count; slot += 1) {
        state.fans[fanIndex].push(deck[cursor]);
        cursor += 1;
      }
    }
  }

  function newGame() {
    cancelDrag();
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
    scoreChartEl.hidden = false;
    expandedFans.clear();
    selected = null;
    lastTap = null;
    lastMoveAt = -1000;
    suppressClickUntil = 0;

    deal();
    render({ deal: true });
    setStatus("New game started.");
    checkGameState();
  }

  function findFoundationForCard(card) {
    return state.foundations.findIndex((pile, index) =>
      foundationCanAccept(index, card),
    );
  }

  function isSecondTap(event, card) {
    if (!lastTap) return false;
    return (
      performance.now() - lastTap.time <= 450 &&
      lastTap.id === card.id &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= 40
    );
  }

  function announceSelection(card) {
    let destinations = state.foundations.filter((pile, index) =>
      foundationCanAccept(index, card),
    ).length;
    if (selected) {
      state.fans.forEach((pile, index) => {
        if (index !== selected.fanIndex && fanCanAccept(index, card)) {
          destinations += 1;
        }
      });
    }
    if (destinations === 0) {
      setStatus(`Selected ${cardLabel(card)}. It has no legal moves right now.`);
    } else {
      setStatus(
        `Selected ${cardLabel(card)}. Tap a destination or drag it.`,
      );
    }
  }

  function nudgeSelected() {
    if (!selected || reduceMotion.matches) return;
    const el = fanEls[selected.fanIndex].querySelector(":scope > .card.is-selected");
    if (!el || typeof el.animate !== "function") return;
    el.animate(
      [
        { transform: "translateX(0)" },
        { transform: "translateX(-4px)" },
        { transform: "translateX(4px)" },
        { transform: "translateX(-2px)" },
        { transform: "translateX(0)" },
      ],
      { duration: 240, easing: "ease-out" },
    );
  }

  function describeInvalidTarget(card, target) {
    if (!target) return "";

    if (target.type === "foundation") {
      const pile = state.foundations[target.index];
      if (pile.length === 0) {
        return `${cardLabel(card)} cannot start an empty foundation — only an Ace can.`;
      }
      const suitName = SUITS[pile[0].suit].name;
      if (pile.length >= FOUNDATION_SIZE) {
        return `The ${suitName} foundation is already complete.`;
      }
      const needed = RANK_LABELS[pile.length + 1];
      return `This foundation is building ${suitName}; it needs the ${needed} of ${suitName} next.`;
    }

    if (target.type === "fan") {
      const pile = state.fans[target.index];
      if (pile.length === 0) {
        return "Only a King can move into an empty fan.";
      }
      const top = pile[pile.length - 1];
      if (top === card) {
        return `${cardLabel(card)} is already the top card of that fan.`;
      }
      if (card.rank === 13) {
        return "A King can only move into an empty fan or onto its foundation.";
      }
      return `The ${cardLabel(card)} can only go on the ${RANK_LABELS[card.rank + 1]} of ${card.suit}.`;
    }

    return "";
  }

  function hintInvalidTap(card, target) {
    setStatus(describeInvalidTarget(card, target) || "That card cannot move there.");
    nudgeSelected();
  }

  function applyMove(source, target, card) {
    if (!card || !source || !target) return false;
    const sourcePile = state.fans[source.pileIndex];
    if (!sourcePile || sourcePile[sourcePile.length - 1] !== card) return false;
    if (!canDropFromFan(source.pileIndex, target)) return false;

    if (target.type === "foundation") {
      if (!state.foundations[target.index]) return false;
    } else if (target.type === "fan") {
      if (!state.fans[target.index]) return false;
    } else {
      return false;
    }

    sourcePile.pop();

    if (target.type === "foundation") {
      const started = state.foundations[target.index].length === 0;
      state.foundations[target.index].push(card);
      setStatus(
        started
          ? `Started the ${SUITS[card.suit].name} foundation with ${cardLabel(card)}.`
          : `Moved ${cardLabel(card)} to the ${SUITS[card.suit].name} foundation.`,
      );
    } else {
      const destination = state.fans[target.index];
      const wasEmpty = destination.length === 0;
      const previousTop = destination[destination.length - 1];
      destination.push(card);
      setStatus(
        wasEmpty
          ? `Moved ${cardLabel(card)} into an empty fan.`
          : `Moved ${cardLabel(card)} onto ${cardLabel(previousTop)}.`,
      );
    }

    state.moves += 1;
    selected = null;
    lastTap = null;
    render();
    checkGameState();
    return true;
  }

  function moveSelectedTo(target) {
    if (!selected) return false;
    const source = { type: "fan", pileIndex: selected.fanIndex };
    if (!canDropFromFan(source.pileIndex, target)) return false;
    const card = getFanTop(source.pileIndex);
    selected = null;
    lastTap = null;
    lastMoveAt = performance.now();
    return applyMove(source, target, card);
  }

  function autoMoveFanToFoundation(fanIndex) {
    const card = getFanTop(fanIndex);
    if (!card) return;
    lastTap = null;
    const foundationIndex = findFoundationForCard(card);

    if (foundationIndex === -1) {
      selected = { fanIndex };
      refreshSelectionUI();
      nudgeSelected();
      setStatus(`No foundation needs ${cardLabel(card)} right now.`);
      return;
    }

    selected = null;
    lastMoveAt = performance.now();
    applyMove(
      { type: "fan", pileIndex: fanIndex },
      { type: "foundation", index: foundationIndex },
      card,
    );
  }

  function collapseOtherExpandedFans(exceptIndex) {
    for (const fanIndex of Array.from(expandedFans)) {
      if (fanIndex === exceptIndex) continue;
      expandedFans.delete(fanIndex);
      if (selected && selected.fanIndex === fanIndex) selected = null;
    }
  }

  function expandFan(fanIndex) {
    const pile = state.fans[fanIndex];
    if (!pile || pile.length <= FAN_VISIBLE_CARDS) return;
    collapseOtherExpandedFans(fanIndex);
    expandedFans.add(fanIndex);
    lastTap = null;
    render();
    setStatus(
      `Expanded fan ${fanIndex + 1} (${pile.length} cards). Tap its top card to play it, or tap the covered cards to collapse.`,
    );
  }

  function collapseFan(fanIndex) {
    if (!expandedFans.delete(fanIndex)) return;
    if (selected && selected.fanIndex === fanIndex) selected = null;
    lastTap = null;
    render();
    setStatus(
      `Collapsed fan ${fanIndex + 1}. Tap its top card to select it, or tap the cards below to show all ${state.fans[fanIndex].length} cards.`,
    );
  }

  /* ----------------------------------------------------------
     Tap / click selection
     ---------------------------------------------------------- */

  function onClick(event) {
    if (performance.now() < suppressClickUntil) return;
    if (state.won || state.lost || !overlayEl.hidden || !rulesOverlayEl.hidden) {
      return;
    }

    const now = performance.now();
    const pileEl = event.target.closest ? event.target.closest("[data-drop]") : null;
    if (!pileEl || !tableEl.contains(pileEl)) {
      if (selected) {
        selected = null;
        refreshSelectionUI();
        setStatus("Selection cleared.");
      }
      lastTap = null;
      return;
    }

    const target = {
      type: pileEl.dataset.drop,
      index: Number(pileEl.dataset.dropIndex),
    };

    if (target.type === "fan") {
      const pile = state.fans[target.index];
      if (pile && pile.length > FAN_VISIBLE_CARDS) {
        if (!expandedFans.has(target.index)) {
          const clickedCardEl = event.target.closest
            ? event.target.closest(".card")
            : null;
          const clickedTopCard =
            clickedCardEl &&
            clickedCardEl.dataset.pileIndex === String(target.index) &&
            Number(clickedCardEl.dataset.cardIndex) === pile.length - 1;
          if (!clickedTopCard) {
            expandFan(target.index);
            return;
          }
        } else {
          const topCardEl = fanEls[target.index].querySelector(
            ":scope > .card.is-draggable",
          );
          const clickedTopCard =
            topCardEl &&
            (event.target === topCardEl || topCardEl.contains(event.target));
          if (!clickedTopCard) {
            collapseFan(target.index);
            return;
          }
        }
      }
    }

    const fanTop = target.type === "fan" ? getFanTop(target.index) : null;

    const isDoubleTap = fanTop && isSecondTap(event, fanTop);

    if (isDoubleTap) {
      lastTap = null;
      autoMoveFanToFoundation(target.index);
      return;
    }

    if (selected) {
      const sourceIndex = selected.fanIndex;
      const selectedCard = getFanTop(sourceIndex);
      if (!selectedCard) {
        selected = null;
        refreshSelectionUI();
        return;
      }

      if (target.type === "fan" && target.index === sourceIndex) {
        selected = null;
        lastTap = null;
        refreshSelectionUI();
        setStatus("Selection cleared.");
        return;
      }

      if (canDropFromFan(sourceIndex, target)) {
        moveSelectedTo(target);
        return;
      }

      if (fanTop) {
        selected = { fanIndex: target.index };
        refreshSelectionUI();
        lastTap = {
          time: now,
          x: event.clientX,
          y: event.clientY,
          id: fanTop.id,
        };
        announceSelection(fanTop);
        return;
      }

      lastTap = null;
      hintInvalidTap(selectedCard, target);
      return;
    }

    if (fanTop) {
      selected = { fanIndex: target.index };
      refreshSelectionUI();
      lastTap = {
        time: now,
        x: event.clientX,
        y: event.clientY,
        id: fanTop.id,
      };
      announceSelection(fanTop);
      return;
    }

    lastTap = null;
    if (target.type === "foundation") {
      const pile = state.foundations[target.index];
      setStatus(
        pile.length === 0
          ? "Select an exposed Ace to start this empty foundation."
          : `Select an exposed top card first, then tap a destination to play it onto the ${SUITS[pile[0].suit].name} foundation.`,
      );
    } else {
      setStatus("Select an exposed top card from a fan first.");
    }
  }

  /* ----------------------------------------------------------
     Dragging
     ---------------------------------------------------------- */

  function onPointerDown(event) {
    if (state.won || state.lost || !overlayEl.hidden || !rulesOverlayEl.hidden) {
      return;
    }
    if (!event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const cardEl = event.target.closest ? event.target.closest(".card") : null;
    if (
      !cardEl ||
      !cardEl.classList.contains("is-draggable") ||
      !tableEl.contains(cardEl) ||
      cardEl.dataset.pileType !== "fan"
    ) {
      return;
    }

    const fanIndex = Number(cardEl.dataset.pileIndex);
    const pile = state.fans[fanIndex];
    const cardIndex = Number(cardEl.dataset.cardIndex);
    if (!pile || cardIndex !== pile.length - 1) return;
    const card = pile[cardIndex];
    if (!card) return;

    const rect = cardEl.getBoundingClientRect();
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";
    const clone = cardEl.cloneNode(true);
    clone.classList.remove("is-draggable", "is-covered", "is-selected", "deal-in");
    clone.classList.add("drag-card");
    clone.style.setProperty("--card-w", `${rect.width}px`);
    clone.style.setProperty("--card-h", `${rect.height}px`);
    clone.style.left = `${rect.left}px`;
    clone.style.top = `${rect.top}px`;
    clone.style.zIndex = "1";
    ghost.appendChild(clone);
    document.body.appendChild(ghost);

    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      cardEl,
      moved: false,
      ghost,
      cards: [card],
      source: { type: "fan", pileIndex: fanIndex, cardIndex },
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

    if (!drag.moved && Math.hypot(dx, dy) > 8) {
      drag.moved = true;
      lastTap = null;
      if (selected) {
        selected = null;
        refreshSelectionUI();
      }
      drag.ghost.classList.add("is-active");
      drag.cardEl.classList.add("is-drag-source");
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
    const valid = target && canDropFromFan(drag.source.pileIndex, target);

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
    const card = drag.cards[0];
    let target = drag.validTarget;

    if (moved && (!target || !canDropFromFan(source.pileIndex, target))) {
      target = findDropTarget(event.clientX, event.clientY);
    }

    const valid = moved && target && canDropFromFan(source.pileIndex, target);
    const secondTap = !moved && isSecondTap(event, card);
    cleanupDrag();

    if (secondTap) {
      suppressClickUntil = performance.now() + 400;
      autoMoveFanToFoundation(source.pileIndex);
      return;
    }

    if (valid) {
      suppressClickUntil = performance.now() + 300;
      lastTap = null;
      lastMoveAt = performance.now();
      applyMove(source, target, card);
    } else if (moved) {
      suppressClickUntil = performance.now() + 300;
      lastTap = null;
      const reason = target ? describeInvalidTarget(card, target) : "";
      setStatus(reason || `${cardLabel(card)} returned to its fan.`);
    }
  }

  function cleanupDrag() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);

    if (drag) {
      drag.ghost.remove();
      drag.cardEl.classList.remove("is-drag-source");
      if (drag.hoverEl) drag.hoverEl.classList.remove("is-drop-target");
      drag = null;
    }

    document.body.classList.remove("dragging");
  }

  function cancelDrag() {
    cleanupDrag();
  }

  /* ----------------------------------------------------------
     Win / lose detection, waterfall & confetti
     ---------------------------------------------------------- */

  function hasAnyLegalMove() {
    const tops = [];
    let hasEmptyFan = false;

    state.fans.forEach((pile) => {
      if (pile.length === 0) {
        hasEmptyFan = true;
        return;
      }
      tops.push(pile[pile.length - 1]);
    });

    for (const card of tops) {
      if (findFoundationForCard(card) !== -1) return true;
    }

    // Moving a lone King to an empty fan is reversible and never unlocks a
    // card, so it should not keep a dead position alive.
    if (hasEmptyFan) {
      for (const pile of state.fans) {
        if (!pile.length) continue;
        const top = pile[pile.length - 1];
        if (top.rank === 13 && pile.length > 1) return true;
      }
    }

    const topKeys = new Set(tops.map((card) => `${card.suit}-${card.rank}`));
    for (const card of tops) {
      if (card.rank < 13 && topKeys.has(`${card.suit}-${card.rank + 1}`)) {
        return true;
      }
    }

    return false;
  }

  function checkGameState() {
    if (state.won || state.lost) return;

    if (state.foundations.every((pile) => pile.length === FOUNDATION_SIZE)) {
      finishGame();
      return;
    }

    if (!hasAnyLegalMove()) finishStuck();
  }

  function bucketCountFor(min, max, step) {
    return Math.floor(max / step) - Math.floor(min / step) + 1;
  }

  function chooseBucketSize(min, max) {
    const span = Math.max(1, max - min);
    const target = span / Math.max(1, CHART_MAX_BUCKETS - 1);
    const candidates = [1, 2, 3, 4, 5, 6, 7, 8, 10, 13, 17, 26, 52];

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

  function bucketRangeLabel(bucket, step) {
    const end = Math.min(TOTAL_CARDS, bucket + step - 1);
    return bucket === end ? String(bucket) : `${bucket}–${end}`;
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
      const range = bucketRangeLabel(bucket, step);

      const column = document.createElement("div");
      column.className = "chart-col";
      if (bucket === currentBucket) column.classList.add("current");

      const barArea = document.createElement("div");
      barArea.className = "chart-bar-area";
      barArea.title = `${range} cards: ${count} game${count === 1 ? "" : "s"} (${percent}%)`;

      if (count > 0) {
        const bar = document.createElement("div");
        bar.className = "chart-bar";
        bar.style.height = `${Math.max(4, (count / peak) * 100)}%`;

        const label = document.createElement("span");
        label.className = "chart-bar-label";
        label.textContent = `${percent}%`;
        bar.appendChild(label);

        barArea.appendChild(bar);
        summary.push(`${range} cards: ${count} (${percent}%)`);
      }

      column.appendChild(barArea);

      const tick = document.createElement("span");
      tick.className = "chart-tick";
      tick.textContent = range;
      column.appendChild(tick);

      scoreChartPlotEl.appendChild(column);
    }

    scoreChartPlotEl.setAttribute(
      "aria-label",
      `Score distribution across ${scores.length} game${scores.length === 1 ? "" : "s"}. ${summary.join(". ")}.`,
    );
  }

  function finalizeScore() {
    const score = cardsHomed();
    const previousBest = bestScore;
    const isNewBest = previousBest !== null && score > previousBest;

    if (previousBest === null || isNewBest) {
      bestScore = score;
      saveBestScore(score);
      updateBestDisplay();
    }

    recordScore(score);
    renderScoreDistribution(score);
    updateScoreDisplay();

    return { score, isNewBest };
  }

  function formatScoreOutOf(score) {
    return score === null || score === undefined ? "—" : `${score}/${TOTAL_CARDS}`;
  }

  function finishGame() {
    if (state.won) return;
    state.won = true;
    state.lost = false;
    if (waterfallTimeout) {
      window.clearTimeout(waterfallTimeout);
      waterfallTimeout = 0;
    }
    if (stuckTimeout) {
      window.clearTimeout(stuckTimeout);
      stuckTimeout = 0;
    }

    const { score, isNewBest } = finalizeScore();
    const showConfetti = isNewBest;

    overlayEyebrowEl.textContent = "Table cleared";
    overlayTitleEl.textContent = "You Win";
    finalScoreEl.textContent = formatScoreOutOf(score);
    finalBestEl.textContent = formatScoreOutOf(bestScore);
    recordMessageEl.textContent = "New best score";
    recordMessageEl.hidden = !showConfetti;
    scoreChartEl.hidden = false;
    setStatus(`You win! All ${TOTAL_CARDS} cards are home.`);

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
    cleanupDrag();

    const { score, isNewBest } = finalizeScore();

    overlayEyebrowEl.textContent = "Out of moves";
    overlayTitleEl.textContent = "Game Over";
    finalScoreEl.textContent = formatScoreOutOf(score);
    finalBestEl.textContent = formatScoreOutOf(bestScore);
    recordMessageEl.textContent = "New best score";
    recordMessageEl.hidden = !isNewBest;
    scoreChartEl.hidden = false;
    setStatus(
      `No legal moves left. ${score} of ${TOTAL_CARDS} cards are home. Game over.`,
    );

    stuckTimeout = window.setTimeout(() => {
      stuckTimeout = 0;
      if (state.lost && !state.won) showGameOver(false);
    }, 900);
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
      parseFloat(styles.getPropertyValue("--card-w")) ||
      parseFloat(styles.getPropertyValue("--t-card-w")) ||
      80;
    const rects = foundationEls.map((el) => el.getBoundingClientRect());
    let maxEnd = 0;

    cards.forEach((card, index) => {
      const column = Math.floor(index / FOUNDATION_SIZE);
      const within = index % FOUNDATION_SIZE;
      const rect = rects[column] || rects[0];
      const startX = rect.left;
      const startY = rect.top;

      const el = createCardEl(card);
      el.classList.add("waterfall-card");
      el.style.zIndex = String(index + 1);
      layer.appendChild(el);

      const delay = (FOUNDATION_SIZE - 1 - within) * 14 + column * 8;
      const duration = 1700 + Math.random() * 700;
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
    rulesPanelEl.scrollTop = 0;
    window.requestAnimationFrame(() => {
      rulesPanelEl.scrollTop = 0;
      rulesCloseBtn.focus({ preventScroll: true });
    });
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

  tableEl.addEventListener("pointerdown", onPointerDown);
  tableEl.addEventListener("click", onClick);

  // Stop the browser's double-tap zoom without disabling single taps.
  let lastTouchEnd = 0;
  document.addEventListener(
    "touchend",
    (event) => {
      const now = Date.now();
      if (now - lastTouchEnd <= 450) event.preventDefault();
      lastTouchEnd = now;
    },
    { passive: false },
  );

  tableEl.addEventListener("contextmenu", (event) => {
    if (event.target.closest && event.target.closest(".card")) {
      event.preventDefault();
    }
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
