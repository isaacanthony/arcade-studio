(() => {
  "use strict";

  const SUITS = [
    { key: "spades", symbol: "♠", color: "black" },
    { key: "hearts", symbol: "♥", color: "red" },
    { key: "diamonds", symbol: "♦", color: "red" },
    { key: "clubs", symbol: "♣", color: "black" },
  ];
  const RANK_LABELS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const PIP_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10, 10];

  const BEST_KEY = "cribbage-solitaire.best-score";
  const HISTORY_KEY = "cribbage-solitaire.score-history";
  const HISTORY_LIMIT = 200;
  const CHART_MAX_BUCKETS = 8;
  const CHART_MAX_TICKS = 7;

  const HAND_SIZE = 6;
  const DISCARD_COUNT = 2;
  const CRIB_SIZE = 4;
  const ROUNDS = 6;
  const BONUS_COUNT = 4;
  const WIN_SCORE = 91;
  const SKUNK_SCORE = 121;

  const appEl = document.getElementById("app");
  const topbarEl = document.querySelector(".topbar");
  const tableEl = document.getElementById("table");
  const handEl = document.getElementById("hand");
  const handSlotEls = Array.from(handEl.querySelectorAll(":scope > .pile"));
  const cribEl = document.getElementById("crib");
  const cribSlotEls = Array.from(cribEl.querySelectorAll(":scope > .crib-slot"));
  const stockEl = document.getElementById("stock");
  const stockCaptionEl = document.getElementById("stock-caption");
  const starterEl = document.getElementById("starter");
  const handHintEl = document.getElementById("hand-hint");
  const cribHintEl = document.getElementById("crib-hint");
  const scoreEl = document.getElementById("score");
  const roundEl = document.getElementById("round");
  const bestEl = document.getElementById("best");
  const statusEl = document.getElementById("status");
  const scoreOverlayEl = document.getElementById("score-overlay");
  const scoreEyebrowEl = document.getElementById("score-eyebrow");
  const scoreTitleEl = document.getElementById("score-title");
  const scoreNoteEl = document.getElementById("score-note");
  const scoreBreakdownEl = document.getElementById("score-breakdown");
  const scoreTotalEl = document.getElementById("score-total");
  const scoreNextBtn = document.getElementById("score-next");
  const overlayEl = document.getElementById("overlay");
  const overlayEyebrowEl = document.getElementById("overlay-eyebrow");
  const overlayTitleEl = document.getElementById("overlay-title");
  const overlayNoteEl = document.getElementById("overlay-note");
  const finalScoreEl = document.getElementById("final-score");
  const finalBestEl = document.getElementById("final-best");
  const recordMessageEl = document.getElementById("record-message");
  const scoreChartEl = document.getElementById("score-chart");
  const scoreChartGamesEl = document.getElementById("score-chart-games");
  const scoreChartPlotEl = document.getElementById("score-chart-plot");
  const newGameBtn = document.getElementById("new-game");
  const overlayNewGameBtn = document.getElementById("overlay-new-game");
  const rulesBtn = document.getElementById("rules-btn");
  const rulesOverlayEl = document.getElementById("rules-overlay");
  const rulesCloseBtn = document.getElementById("rules-close");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let state = createEmptyState();
  let bestScore = loadBestScore();
  let scoreHistory = loadScoreHistory();
  if (!scoreHistory.length && bestScore !== null) {
    // Preserve the known best result as the first point in the distribution.
    scoreHistory = [bestScore];
  }
  let drag = null;
  let selected = null;
  // Touch double-taps are detected from pointer events rather than relying on
  // the browser's native dblclick, which is unreliable for touch input.
  let lastTap = null;
  let lastAutoMoveAt = -1000;
  let lastDragEnd = -1000;
  let suppressClickUntil = 0;
  let scoreOverlayTimeout = 0;
  let scoreOverlayMode = "deal";
  let resizeTimeout = 0;

  /* ----------------------------------------------------------
     State & helpers
     ---------------------------------------------------------- */

  function createEmptyState() {
    return {
      stock: [],
      hand: Array(HAND_SIZE).fill(null),
      cribBase: [],
      cribDiscards: [],
      starter: null,
      round: 0,
      phase: "choose", // choose | scored | bonus | over
      score: 0,
      moves: 0,
      lastResult: null,
      bonusResult: null,
      finished: false,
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

  function shortCard(card) {
    return `${RANK_LABELS[card.rank]}${card.symbol}`;
  }

  function pluralRank(rank, count) {
    const word = count === 4 ? "four" : count === 3 ? "three" : "two";
    const name =
      rank === 1 ? "Ace" :
      rank === 11 ? "Jack" :
      rank === 12 ? "Queen" :
      rank === 13 ? "King" :
      RANK_LABELS[rank];
    return `${word} ${name}s`;
  }

  function isValidScore(value) {
    return Number.isInteger(value) && value >= 0;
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
      return parsed
        .filter((value) => isValidScore(value))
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
    scoreHistory.push(score);
    if (scoreHistory.length > HISTORY_LIMIT) {
      scoreHistory = scoreHistory.slice(-HISTORY_LIMIT);
    }
    saveScoreHistory();
  }

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function overlaysHidden() {
    return overlayEl.hidden && rulesOverlayEl.hidden && scoreOverlayEl.hidden;
  }

  function isChoosing() {
    return state.phase === "choose" && !state.finished && overlaysHidden();
  }

  function updateScoreDisplay() {
    scoreEl.textContent = String(state.score);
  }

  function updateBestDisplay() {
    bestEl.textContent = bestScore === null ? "—" : String(bestScore);
  }

  function updateRoundDisplay() {
    if (state.phase === "bonus") {
      roundEl.textContent = "Bonus";
    } else if (state.phase === "over") {
      roundEl.textContent = "Final";
    } else {
      roundEl.textContent = `${Math.min(state.round + 1, ROUNDS)}/${ROUNDS}`;
    }
  }

  function updateHints() {
    const discards = state.cribDiscards.length;
    if (state.phase === "choose") {
      if (discards === 0) {
        handHintEl.textContent = "Pick 2 cards for the crib";
        cribHintEl.textContent = "2 face-down cards dealt";
      } else if (discards === 1) {
        handHintEl.textContent = "Pick 1 more for the crib";
        cribHintEl.textContent = "2 face down + 1 discard";
      } else {
        handHintEl.textContent = "Tap Stock to turn the starter";
        cribHintEl.textContent = "2 face down + 2 discards";
      }
    } else if (state.phase === "scored") {
      handHintEl.textContent = "Hand kept";
      cribHintEl.textContent = "Crib revealed";
    } else if (state.phase === "bonus") {
      handHintEl.textContent = "Bonus hand · no starter";
      cribHintEl.textContent = "Crib closed";
    } else {
      handHintEl.textContent = "Deck exhausted";
      cribHintEl.textContent = "";
    }
  }

  function updateSizing() {
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const compact = vw <= 560;
    const gapRatio = 0.13;
    const overlapRatio = 0.14;
    const sideInset = compact ? 14 : 2;

    let cardW;
    if (compact) {
      cardW = (vw - sideInset * 2) / (1 + (HAND_SIZE - 1) * (1 - overlapRatio));
    } else {
      cardW = (vw - sideInset * 2) / (HAND_SIZE + (HAND_SIZE - 1) * gapRatio);
    }
    cardW = Math.min(cardW, 300);
    cardW = Math.max(cardW, 30);

    // Fit the hand, crib and draw rows (plus row headers and captions) inside
    // the viewport on shorter screens.
    const topbarBottom = topbarEl ? topbarEl.getBoundingClientRect().bottom : 0;
    const tableStyles = getComputedStyle(tableEl);
    const tablePadY =
      (parseFloat(tableStyles.paddingTop) || 0) +
      (parseFloat(tableStyles.paddingBottom) || 0);
    const available = Math.max(0, vh - topbarBottom - tablePadY - 2);
    const heightFit = (available - 56) / 4.7;
    cardW = Math.min(cardW, Math.max(28, heightFit));

    const gap = Math.max(4, cardW * gapRatio);
    const stepW = compact ? cardW * (1 - overlapRatio) : cardW + gap;
    const handW = cardW + (HAND_SIZE - 1) * stepW;
    const cribW = cardW * CRIB_SIZE + gap * (CRIB_SIZE - 1);
    const rowGap = Math.max(8, cardW * 0.22);

    const root = document.documentElement.style;
    root.setProperty("--card-w", `${cardW.toFixed(2)}px`);
    root.setProperty("--card-h", `${(cardW * 1.4).toFixed(2)}px`);
    root.setProperty("--step-w", `${stepW.toFixed(2)}px`);
    root.setProperty("--hand-w", `${handW.toFixed(2)}px`);
    root.setProperty("--crib-gap", `${gap.toFixed(2)}px`);
    root.setProperty("--crib-w", `${cribW.toFixed(2)}px`);
    root.setProperty("--row-gap", `${rowGap.toFixed(2)}px`);
    document.documentElement.classList.toggle("is-compact", compact);
  }

  /* ----------------------------------------------------------
     Cribbage scoring
     ---------------------------------------------------------- */

  function scoreHand(cards, starter, options = {}) {
    const isCrib = Boolean(options.isCrib);
    const all = starter ? cards.concat(starter) : cards.slice();
    const items = [];

    // Fifteens: every subset of cards whose pip values total exactly 15.
    const fifteenGroups = new Map();
    let fifteenCount = 0;
    for (let mask = 1; mask < (1 << all.length); mask += 1) {
      let sum = 0;
      const ranks = [];
      for (let index = 0; index < all.length; index += 1) {
        if (mask & (1 << index)) {
          sum += PIP_VALUES[all[index].rank];
          ranks.push(all[index].rank);
        }
      }
      if (sum === 15) {
        fifteenCount += 1;
        ranks.sort((a, b) => a - b);
        const key = ranks.map((rank) => RANK_LABELS[rank]).join("+");
        fifteenGroups.set(key, (fifteenGroups.get(key) || 0) + 1);
      }
    }
    if (fifteenCount > 0) {
      items.push({
        key: "fifteens",
        label: "Fifteens",
        points: fifteenCount * 2,
        detail: Array.from(fifteenGroups.entries())
          .map(([key, count]) => (count > 1 ? `${key} ×${count}` : key))
          .join(" · "),
      });
    }

    // Pairs, three of a kind and four of a kind.
    const counts = new Map();
    for (const card of all) {
      counts.set(card.rank, (counts.get(card.rank) || 0) + 1);
    }
    let pairCount = 0;
    const pairDetails = [];
    for (const [rank, count] of counts) {
      if (count < 2) continue;
      pairCount += (count * (count - 1)) / 2;
      pairDetails.push(pluralRank(rank, count));
    }
    if (pairCount > 0) {
      const suffix = pairCount > 1 ? ` (${pairCount} pairs)` : "";
      items.push({
        key: "pairs",
        label: "Pairs",
        points: pairCount * 2,
        detail: pairDetails.join(" · ") + suffix,
      });
    }

    // Runs: the longest stretch of consecutive ranks, multiplied by repeats.
    const sortedRanks = Array.from(counts.keys()).sort((a, b) => a - b);
    const stretches = [];
    let stretchStart = 0;
    for (let index = 1; index <= sortedRanks.length; index += 1) {
      if (index === sortedRanks.length || sortedRanks[index] !== sortedRanks[index - 1] + 1) {
        stretches.push(sortedRanks.slice(stretchStart, index));
        stretchStart = index;
      }
    }
    const longest = stretches.reduce((max, stretch) => Math.max(max, stretch.length), 0);
    if (longest >= 3) {
      let runPoints = 0;
      const runDetails = [];
      for (const stretch of stretches) {
        if (stretch.length !== longest) continue;
        let multiplier = 1;
        for (const rank of stretch) {
          multiplier *= counts.get(rank) || 1;
        }
        runPoints += longest * multiplier;
        const sequence = stretch.map((rank) => RANK_LABELS[rank]).join("-");
        runDetails.push(multiplier > 1 ? `${sequence} ×${multiplier}` : sequence);
      }
      items.push({
        key: "runs",
        label: "Runs",
        points: runPoints,
        detail: runDetails.join(" · "),
      });
    }

    // Flush. A crib flush only counts when the starter matches too.
    const sameSuit = (list) =>
      list.length > 0 && list.every((card) => card.suit === list[0].suit);
    if (starter) {
      if (isCrib) {
        if (sameSuit(cards) && starter.suit === cards[0].suit) {
          items.push({
            key: "flush",
            label: "Flush",
            points: 5,
            detail: "all 5 cards",
          });
        }
      } else if (sameSuit(cards)) {
        const withStarter = starter.suit === cards[0].suit;
        items.push({
          key: "flush",
          label: "Flush",
          points: withStarter ? 5 : 4,
          detail: withStarter ? "4 hand + starter" : "4 hand cards",
        });
      }
    } else if (sameSuit(cards)) {
      // The final bonus hand is scored like a hand with no starter.
      items.push({
        key: "flush",
        label: "Flush",
        points: cards.length,
        detail: `${cards.length} cards`,
      });
    }

    // His nobs: a Jack in the hand matching the starter's suit.
    if (starter && !isCrib) {
      const nob = cards.find((card) => card.rank === 11 && card.suit === starter.suit);
      if (nob) {
        items.push({
          key: "nobs",
          label: "His nobs",
          points: 1,
          detail: `${shortCard(nob)} matches starter`,
        });
      }
    }

    // His heels: the dealer gets 2 when the starter is a Jack. The player owns
    // the crib, so the points are listed with the crib.
    if (starter && isCrib && starter.rank === 11) {
      items.push({
        key: "heels",
        label: "His heels",
        points: 2,
        detail: "Jack starter",
      });
    }

    return {
      cards: cards.slice(),
      starter: starter || null,
      isCrib,
      items,
      total: items.reduce((sum, item) => sum + item.points, 0),
    };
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
    pileEl.querySelectorAll(".card, .stock-count, .stock-empty").forEach((el) => el.remove());
  }

  function cardElementFor(card) {
    return tableEl.querySelector(`.card[data-id="${card.id}"]`);
  }

  function render(options = {}) {
    renderStock();
    renderStarter();
    renderHand(Boolean(options.deal));
    renderCrib();
    updateScoreDisplay();
    updateBestDisplay();
    updateRoundDisplay();
    updateHints();
    refreshSelectionUI();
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

    const ready =
      state.phase === "choose" &&
      state.cribDiscards.length === DISCARD_COUNT &&
      state.stock.length > 0;
    stockEl.classList.toggle("is-empty", state.stock.length === 0);
    stockEl.classList.toggle("is-ready", ready);
    stockCaptionEl.textContent = ready
      ? "Turn Starter"
      : state.stock.length === 0
        ? "Empty"
        : "Stock";

    if (state.stock.length === 0) {
      stockEl.setAttribute("aria-label", "Stock pile is empty.");
      return;
    }

    const badge = document.createElement("span");
    badge.className = "stock-count";
    badge.textContent = String(state.stock.length);
    badge.setAttribute("aria-hidden", "true");
    stockEl.appendChild(badge);

    if (ready) {
      stockEl.setAttribute(
        "aria-label",
        `Stock pile, ${state.stock.length} cards remaining. Turn the starter.`,
      );
    } else if (state.phase === "choose") {
      stockEl.setAttribute(
        "aria-label",
        `Stock pile, ${state.stock.length} cards remaining. Choose two cards for the crib first.`,
      );
    } else {
      stockEl.setAttribute(
        "aria-label",
        `Stock pile, ${state.stock.length} cards remaining.`,
      );
    }
  }

  function renderStarter() {
    starterEl.querySelectorAll(".card").forEach((el) => el.remove());
    if (!state.starter) {
      starterEl.setAttribute("aria-label", "Starter slot, empty.");
      return;
    }

    const el = createCardEl(state.starter, true);
    el.classList.add("is-static");
    if (state.starter.justDealt) {
      el.classList.add("flip-in");
      state.starter.justDealt = false;
    }
    el.style.zIndex = "2";
    starterEl.appendChild(el);
    starterEl.setAttribute("aria-label", `Starter card: ${cardLabel(state.starter)}.`);
  }

  function renderHand(dealAnimation) {
    state.hand.forEach((card, index) => {
      const slotEl = handSlotEls[index];
      slotEl.querySelectorAll(".card").forEach((el) => el.remove());
      if (!card) return;

      const el = createCardEl(card, true);
      el.dataset.pileType = "hand";
      el.dataset.pileIndex = String(index);
      el.style.zIndex = String(index + 1);

      if (state.phase === "choose") {
        el.classList.add("is-draggable");
        if (dealAnimation) {
          el.classList.add("deal-in");
          el.style.animationDelay = `${index * 42}ms`;
        }
      } else {
        el.classList.add("is-static");
        if (state.phase === "bonus") el.classList.add("flip-in");
      }
      slotEl.appendChild(el);
    });

    if (state.phase === "bonus") {
      handEl.setAttribute("aria-label", "Bonus hand of four cards");
    } else {
      const kept = state.hand.filter(Boolean).length;
      handEl.setAttribute("aria-label", `Your hand, ${kept} of ${HAND_SIZE} cards`);
    }
  }

  function renderCrib() {
    const cards = state.phase === "bonus" ? [] : state.cribBase.concat(state.cribDiscards);
    const revealBase = state.phase !== "choose";

    cribSlotEls.forEach((slotEl, index) => {
      slotEl.querySelectorAll(".card").forEach((el) => el.remove());
      const card = cards[index];
      if (!card) return;

      const isBase = index < state.cribBase.length;
      const faceUp = !isBase || revealBase;
      const el = createCardEl(card, faceUp);
      el.style.zIndex = "2";

      if (isBase && !faceUp) {
        el.classList.add("is-static", "is-covered");
      } else if (state.phase === "choose") {
        el.classList.add("is-draggable");
        el.dataset.pileType = "crib";
        el.dataset.cardIndex = String(index);
      } else {
        el.classList.add("is-static");
        if (isBase) {
          if (card.justRevealed) el.classList.add("flip-in");
          card.justRevealed = false;
        }
      }
      slotEl.appendChild(el);
    });

    cribEl.setAttribute(
      "aria-label",
      `Your crib, ${cards.length} of ${CRIB_SIZE} cards${state.phase === "choose" ? ", two dealt face down" : ""}`,
    );
  }

  /* ----------------------------------------------------------
     Score overlay
     ---------------------------------------------------------- */

  function buildMiniCard(card, isStarter) {
    const el = document.createElement("span");
    el.className = "mini-card";
    el.classList.add(card.color === "red" ? "is-red" : "is-black");
    if (isStarter) {
      el.classList.add("is-starter");
      el.title = "Starter";
    }
    el.innerHTML = `${RANK_LABELS[card.rank]}<span class="mini-suit">${card.symbol}</span>`;
    el.setAttribute(
      "aria-label",
      `${cardLabel(card)}${isStarter ? " (starter)" : ""}`,
    );
    return el;
  }

  function buildTally(result, title, isCrib) {
    const section = document.createElement("section");
    section.className = "tally";
    if (isCrib) section.classList.add("tally-crib");

    const head = document.createElement("header");
    head.className = "tally-head";
    const name = document.createElement("h3");
    name.className = "tally-title";
    name.textContent = title;
    const points = document.createElement("span");
    points.className = "tally-points";
    points.textContent = `${result.total} pt${result.total === 1 ? "" : "s"}`;
    head.append(name, points);

    const cards = document.createElement("div");
    cards.className = "tally-cards";
    result.cards.forEach((card) => cards.appendChild(buildMiniCard(card, false)));
    if (result.starter) {
      const plus = document.createElement("span");
      plus.className = "tally-plus";
      plus.textContent = "+";
      plus.setAttribute("aria-hidden", "true");
      cards.appendChild(plus);
      cards.appendChild(buildMiniCard(result.starter, true));
    }
    section.append(head, cards);

    const list = document.createElement("ul");
    list.className = "tally-items";
    if (!result.items.length) {
      const empty = document.createElement("li");
      empty.className = "tally-empty";
      empty.textContent = "No scoring combinations";
      list.appendChild(empty);
    } else {
      result.items.forEach((item) => {
        const row = document.createElement("li");
        row.className = "tally-item";

        const label = document.createElement("span");
        label.className = "tally-label";
        const strong = document.createElement("b");
        strong.textContent = item.label;
        label.appendChild(strong);
        if (item.detail) {
          const detail = document.createElement("em");
          detail.textContent = item.detail;
          label.appendChild(detail);
        }

        const pts = document.createElement("span");
        pts.className = "tally-pts";
        pts.textContent = `+${item.points}`;

        row.append(label, pts);
        list.appendChild(row);
      });
    }
    section.appendChild(list);
    return section;
  }

  function scoreHeadline(points) {
    return `+${points} point${points === 1 ? "" : "s"}`;
  }

  function openScoreOverlay(mode) {
    scoreOverlayMode = mode;
    scoreBreakdownEl.innerHTML = "";

    if (mode === "bonus") {
      const result = state.bonusResult;
      if (!result) return;
      scoreEyebrowEl.textContent = "Final hand";
      scoreTitleEl.textContent = scoreHeadline(result.total);
      scoreNoteEl.textContent = "Last four cards · no starter";
      scoreBreakdownEl.appendChild(buildTally(result, "Bonus Hand", false));
      scoreNextBtn.textContent = "See Results";
    } else {
      const result = state.lastResult;
      if (!result) return;
      scoreEyebrowEl.textContent = `Deal ${state.round + 1} of ${ROUNDS}`;
      scoreTitleEl.textContent = scoreHeadline(result.total);
      scoreNoteEl.textContent = "Your hand and crib both score";
      scoreBreakdownEl.appendChild(buildTally(result.hand, "Hand", false));
      scoreBreakdownEl.appendChild(buildTally(result.crib, "Crib", true));
      scoreNextBtn.textContent =
        state.round < ROUNDS - 1 ? "Next Deal" : "Bonus Hand";
    }

    scoreTotalEl.textContent = String(state.score);
    scoreOverlayEl.hidden = false;
    appEl.inert = true;
    window.requestAnimationFrame(() => scoreNextBtn.focus());
  }

  function onScoreNext() {
    if (scoreOverlayEl.hidden) return;
    scoreOverlayEl.hidden = true;
    appEl.inert = false;

    if (scoreOverlayMode === "bonus") {
      finishGame();
      return;
    }

    // Tuck the starter under the stock before the next deal.
    if (state.starter) {
      state.starter.faceUp = false;
      state.stock.unshift(state.starter);
      state.starter = null;
    }

    if (state.round < ROUNDS - 1) {
      state.round += 1;
      dealRound();
      render({ deal: true });
      setStatus(`Deal ${state.round + 1} of ${ROUNDS}. Choose two cards for the crib.`);
    } else {
      playBonusHand();
    }
  }

  /* ----------------------------------------------------------
     Game setup & actions
     ---------------------------------------------------------- */

  function dealRound() {
    state.hand = Array(HAND_SIZE).fill(null);
    state.cribBase = [];
    state.cribDiscards = [];
    state.starter = null;
    state.phase = "choose";
    state.lastResult = null;
    selected = null;

    // Three cards to the hand, two to the crib, then three more to the hand.
    for (let count = 0; count < 3; count += 1) {
      const card = state.stock.pop();
      if (!card) break;
      card.faceUp = true;
      state.hand[count] = card;
    }
    for (let count = 0; count < 2; count += 1) {
      const card = state.stock.pop();
      if (!card) break;
      card.faceUp = false;
      state.cribBase.push(card);
    }
    for (let count = 3; count < HAND_SIZE; count += 1) {
      const card = state.stock.pop();
      if (!card) break;
      card.faceUp = true;
      state.hand[count] = card;
    }

    // Remember each card's home slot so a discard can return to it.
    state.hand.forEach((card, index) => {
      if (card) {
        card.handSlot = index;
        card.faceUp = true;
      }
    });
  }

  function newGame() {
    cancelDrag();
    if (scoreOverlayTimeout) {
      window.clearTimeout(scoreOverlayTimeout);
      scoreOverlayTimeout = 0;
    }
    removeConfetti();
    scoreOverlayEl.hidden = true;
    overlayEl.hidden = true;
    rulesOverlayEl.hidden = true;
    appEl.inert = false;
    recordMessageEl.hidden = true;
    scoreChartEl.hidden = false;
    selected = null;
    lastTap = null;
    lastAutoMoveAt = -1000;
    lastDragEnd = -1000;
    suppressClickUntil = 0;
    scoreOverlayMode = "deal";

    state = createEmptyState();
    state.stock = shuffle(buildDeck());
    dealRound();
    render({ deal: true });
    updateBestDisplay();
    setStatus("New game started. Choose two cards for the crib.");
  }

  function nudgeStock() {
    if (reduceMotion.matches) return;
    if (!stockEl || typeof stockEl.animate !== "function") return;
    stockEl.animate(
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

  function turnStarter() {
    if (state.phase !== "choose" || state.finished || !overlaysHidden()) return;

    if (state.cribDiscards.length < DISCARD_COUNT) {
      setStatus("Choose two cards for the crib before turning the starter.");
      nudgeStock();
      return;
    }
    if (!state.stock.length) {
      setStatus("The stock is empty.");
      return;
    }

    clearSelection();
    const starter = state.stock.pop();
    starter.faceUp = true;
    starter.justDealt = true;
    state.starter = starter;
    state.phase = "scored";
    state.cribBase.forEach((card) => {
      card.justRevealed = true;
    });

    const keptCards = state.hand.filter(Boolean);
    const cribCards = state.cribBase.concat(state.cribDiscards);
    const handResult = scoreHand(keptCards, starter, { isCrib: false });
    const cribResult = scoreHand(cribCards, starter, { isCrib: true });
    const total = handResult.total + cribResult.total;
    state.lastResult = { hand: handResult, crib: cribResult, total };
    state.score += total;
    state.moves += 1;

    render();
    setStatus(
      `Starter is ${cardLabel(starter)}. Hand scores ${handResult.total}, crib scores ${cribResult.total}. ${total} points this deal.`,
    );

    if (scoreOverlayTimeout) window.clearTimeout(scoreOverlayTimeout);
    scoreOverlayTimeout = window.setTimeout(() => {
      scoreOverlayTimeout = 0;
      if (state.phase !== "scored" || !overlayEl.hidden) return;
      openScoreOverlay("deal");
    }, reduceMotion.matches ? 0 : 470);
  }

  function playBonusHand() {
    const bonusCards = [];
    for (let count = 0; count < BONUS_COUNT; count += 1) {
      const card = state.stock.pop();
      if (!card) break;
      card.faceUp = true;
      bonusCards.push(card);
    }
    if (bonusCards.length < BONUS_COUNT) {
      finishGame();
      return;
    }

    state.round = ROUNDS;
    state.phase = "bonus";
    state.hand = Array(HAND_SIZE).fill(null);
    bonusCards.forEach((card, offset) => {
      // Centre the four bonus cards across the middle hand slots.
      state.hand[offset + 1] = card;
    });
    state.cribBase = [];
    state.cribDiscards = [];
    state.starter = null;
    state.lastResult = null;
    selected = null;

    const result = scoreHand(bonusCards, null, { isCrib: false });
    state.bonusResult = result;
    state.score += result.total;

    render();
    setStatus(
      `Bonus hand: ${bonusCards.map(cardLabel).join(", ")}. It scores ${result.total} points.`,
    );
    openScoreOverlay("bonus");
  }

  /* ----------------------------------------------------------
     Selection & moving discards
     ---------------------------------------------------------- */

  function getSelectedCard() {
    if (!selected || state.phase !== "choose") return null;
    const card = state.hand.find((entry) => entry && entry.id === selected.cardId);
    return card || null;
  }

  function refreshSelectionUI() {
    tableEl.querySelectorAll(".card.is-selected").forEach((el) => {
      el.classList.remove("is-selected");
    });
    if (!selected) return;

    const card = getSelectedCard();
    if (!card) {
      selected = null;
      return;
    }
    const el = cardElementFor(card);
    if (el && el.dataset.pileType === "hand") el.classList.add("is-selected");
  }

  function announceSelection(card) {
    if (state.cribDiscards.length >= DISCARD_COUNT) {
      setStatus(
        `Selected ${cardLabel(card)}. Your crib already has two discards — tap one to return it.`,
      );
    } else {
      setStatus(
        `Selected ${cardLabel(card)}. Tap the crib or drag the card to discard it.`,
      );
    }
  }

  function clearSelection(message) {
    if (!selected) {
      if (message) setStatus(message);
      return;
    }
    selected = null;
    refreshSelectionUI();
    if (message) setStatus(message);
  }

  function canDrop(cards, source, target) {
    if (!cards.length || cards.length !== 1 || !source || !target) return false;
    if (state.phase !== "choose" || state.finished) return false;

    if (source.type === "hand") {
      if (target.type !== "crib") return false;
      if (state.cribDiscards.length >= DISCARD_COUNT) return false;
      const card = state.hand[source.index];
      return Boolean(card && card.id === cards[0].id);
    }

    if (source.type === "crib") {
      if (target.type !== "hand") return false;
      const card = state.cribDiscards[source.index];
      return Boolean(card && card.id === cards[0].id);
    }

    return false;
  }

  function applyMove(source, target, cards) {
    if (!canDrop(cards, source, target)) return false;
    const card = cards[0];

    if (source.type === "hand") {
      state.hand[source.index] = null;
      state.cribDiscards.push(card);
    } else {
      state.cribDiscards.splice(source.index, 1);
      let home = card.handSlot;
      if (!Number.isInteger(home) || state.hand[home]) {
        home = state.hand.findIndex((entry) => !entry);
      }
      if (home !== -1) state.hand[home] = card;
    }

    state.moves += 1;
    selected = null;
    lastTap = null;
    render();

    if (target.type === "crib") {
      if (state.cribDiscards.length >= DISCARD_COUNT) {
        setStatus(
          `Discarded ${cardLabel(card)} to the crib. Tap the stock to turn the starter.`,
        );
      } else {
        setStatus(`Discarded ${cardLabel(card)} to the crib. Choose one more card.`);
      }
    } else {
      setStatus(`Returned ${cardLabel(card)} to your hand.`);
    }
    return true;
  }

  function nudgeInvalidDrop(source, target) {
    if (!target) return;
    if (source.type === "hand") {
      setStatus("Drop hand cards on the crib to discard them.");
    } else if (source.type === "crib") {
      setStatus("Drop the card back on your hand to return it.");
    }
  }

  function autoMoveCard(cardEl) {
    if (!isChoosing()) return;
    if (!cardEl || !cardEl.isConnected || !tableEl.contains(cardEl)) return;
    const pileType = cardEl.dataset.pileType;

    if (pileType === "hand") {
      const index = Number(cardEl.dataset.pileIndex);
      const card = state.hand[index];
      if (!card || card.id !== cardEl.dataset.id) return;
      if (state.cribDiscards.length >= DISCARD_COUNT) {
        setStatus("Your crib already has two discards. Tap one to return it first.");
        return;
      }
      applyMove({ type: "hand", index }, { type: "crib" }, [card]);
    } else if (pileType === "crib") {
      const cardIndex = Number(cardEl.dataset.cardIndex);
      if (cardIndex < state.cribBase.length) return;
      const discardIndex = cardIndex - state.cribBase.length;
      const card = state.cribDiscards[discardIndex];
      if (!card || card.id !== cardEl.dataset.id) return;
      applyMove({ type: "crib", index: discardIndex }, { type: "hand" }, [card]);
    }
  }

  /* ----------------------------------------------------------
     Click / tap handling
     ---------------------------------------------------------- */

  function onClick(event) {
    if (performance.now() < suppressClickUntil) return;
    if (!isChoosing()) return;

    // Ignore the stock; its own handler turns the starter.
    if (event.target.closest && event.target.closest("#stock")) return;

    const cardEl = event.target.closest ? event.target.closest(".card") : null;
    const cardInTable = cardEl && tableEl.contains(cardEl) ? cardEl : null;

    if (cardInTable) {
      const pileType = cardInTable.dataset.pileType;

      if (pileType === "hand") {
        const index = Number(cardInTable.dataset.pileIndex);
        const card = state.hand[index];
        if (!card || card.id !== cardInTable.dataset.id) return;
        if (selected && selected.cardId === card.id) {
          clearSelection("Selection cleared.");
        } else {
          selected = { cardId: card.id };
          refreshSelectionUI();
          announceSelection(card);
        }
        return;
      }

      // Any tap inside the crib with a selected hand card tries to discard it.
      if (cardInTable.closest("#crib")) {
        const selectedCard = getSelectedCard();
        if (selectedCard && state.cribDiscards.length < DISCARD_COUNT) {
          const index = state.hand.indexOf(selectedCard);
          if (applyMove({ type: "hand", index }, { type: "crib" }, [selectedCard])) {
            return;
          }
        }
        if (pileType === "crib") {
          const cardIndex = Number(cardInTable.dataset.cardIndex);
          if (cardIndex < state.cribBase.length) return;
          const discardIndex = cardIndex - state.cribBase.length;
          const discard = state.cribDiscards[discardIndex];
          if (!discard || discard.id !== cardInTable.dataset.id) return;
          applyMove({ type: "crib", index: discardIndex }, { type: "hand" }, [discard]);
        }
        return;
      }

      return;
    }

    const dropEl = event.target.closest ? event.target.closest("[data-drop]") : null;
    const dropInTable = dropEl && tableEl.contains(dropEl) ? dropEl : null;

    if (dropInTable && dropInTable.dataset.drop === "crib") {
      const selectedCard = getSelectedCard();
      if (selectedCard && state.cribDiscards.length < DISCARD_COUNT) {
        const index = state.hand.indexOf(selectedCard);
        if (applyMove({ type: "hand", index }, { type: "crib" }, [selectedCard])) {
          return;
        }
      }
      setStatus(
        state.cribDiscards.length >= DISCARD_COUNT
          ? "Your crib has both discards. Tap one to return it to your hand."
          : "Select a card from your hand, then tap the crib to discard it.",
      );
      return;
    }

    clearSelection(selected ? "Selection cleared." : "");
  }

  /* ----------------------------------------------------------
     Dragging
     ---------------------------------------------------------- */

  function onPointerDown(event) {
    if (!isChoosing()) return;
    if (!event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const cardEl = event.target.closest(".card");
    if (!cardEl || !tableEl.contains(cardEl)) return;

    const pileType = cardEl.dataset.pileType;
    let source;
    let card;
    let originals;

    if (pileType === "hand") {
      const index = Number(cardEl.dataset.pileIndex);
      card = state.hand[index];
      if (!card || card.id !== cardEl.dataset.id) return;
      source = { type: "hand", index };
      originals = [cardEl];
    } else if (pileType === "crib") {
      const cardIndex = Number(cardEl.dataset.cardIndex);
      if (cardIndex < state.cribBase.length) return;
      const discardIndex = cardIndex - state.cribBase.length;
      card = state.cribDiscards[discardIndex];
      if (!card || card.id !== cardEl.dataset.id) return;
      source = { type: "crib", index: discardIndex };
      originals = [cardEl];
    } else {
      return;
    }

    const cards = [card];
    const rects = originals.map((el) => el.getBoundingClientRect());
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";

    originals.forEach((original, index) => {
      const clone = original.cloneNode(true);
      clone.classList.remove(
        "deal-in",
        "flip-in",
        "is-draggable",
        "is-covered",
        "is-static",
        "is-selected",
      );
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
      if (selected) clearSelection();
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
    if (moved) suppressClickUntil = performance.now() + 300;

    if (valid) {
      lastDragEnd = performance.now();
      applyMove(source, target, cards);
    } else if (moved) {
      lastDragEnd = performance.now();
      if (target) nudgeInvalidDrop(source, target);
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
    suppressClickUntil = performance.now() + 400;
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
    if (!isChoosing()) return;

    const cardEl = event.target.closest(".card");
    if (!cardEl || !tableEl.contains(cardEl)) return;
    autoMoveCard(cardEl);
  }

  /* ----------------------------------------------------------
     Game over, score distribution & confetti
     ---------------------------------------------------------- */

  function bucketCountFor(min, max, step) {
    return Math.floor(max / step) - Math.floor(min / step) + 1;
  }

  function chooseBucketSize(min, max) {
    const span = Math.max(1, max - min);
    const target = span / Math.max(1, CHART_MAX_BUCKETS - 1);
    const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, target)));
    const candidates = [1, 2, 5, 10]
      .map((multiple) => Math.max(1, multiple * magnitude))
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

  function bucketRangeLabel(bucket, step) {
    const end = bucket + step - 1;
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
    const bucketTotal = Math.round((last - first) / step) + 1;
    const tickStride = Math.ceil(bucketTotal / CHART_MAX_TICKS);
    const summary = [];
    let bucketIndex = 0;

    for (let bucket = first; bucket <= last; bucket += step) {
      const count = counts.get(bucket) || 0;
      const percent = Math.round((count / total) * 100);
      const range = bucketRangeLabel(bucket, step);

      const column = document.createElement("div");
      column.className = "chart-col";
      if (bucket === currentBucket) column.classList.add("current");

      const barArea = document.createElement("div");
      barArea.className = "chart-bar-area";
      barArea.title = `${range} points: ${count} game${count === 1 ? "" : "s"} (${percent}%)`;

      if (count > 0) {
        const bar = document.createElement("div");
        bar.className = "chart-bar";
        bar.style.height = `${Math.max(4, (count / peak) * 100)}%`;

        const label = document.createElement("span");
        label.className = "chart-bar-label";
        label.textContent = `${percent}%`;
        bar.appendChild(label);

        barArea.appendChild(bar);
        summary.push(`${range} points: ${count} (${percent}%)`);
      }

      column.appendChild(barArea);

      // Keep first and last ticks even when crowded, like the solitaire chart.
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
        tick.textContent = range;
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
    if (state.finished) return;
    state.finished = true;
    state.phase = "over";
    cleanupDrag();
    selected = null;
    refreshSelectionUI();
    scoreOverlayEl.hidden = true;

    const score = state.score;
    const previousBest = bestScore;
    // The first game only establishes a baseline; beating it is a new best.
    const isNewBest = previousBest !== null && score > previousBest;

    if (previousBest === null || isNewBest) {
      bestScore = score;
      saveBestScore(score);
      updateBestDisplay();
    }

    recordScore(score);
    renderScoreDistribution(score);
    updateScoreDisplay();
    updateRoundDisplay();
    updateHints();

    let title = "Game Over";
    let note = `Target is ${WIN_SCORE} points — ${WIN_SCORE - score} short`;
    if (score >= SKUNK_SCORE) {
      title = "Skunked It!";
      note = `${SKUNK_SCORE}+ points — top of the board`;
    } else if (score >= WIN_SCORE) {
      title = "You Win";
      note = `Cleared the ${WIN_SCORE}-point target`;
    }

    overlayEyebrowEl.textContent = "Deck exhausted";
    overlayTitleEl.textContent = title;
    overlayNoteEl.textContent = note;
    finalScoreEl.textContent = String(score);
    finalBestEl.textContent = String(bestScore);
    recordMessageEl.textContent = isNewBest ? "New best score" : "";
    recordMessageEl.hidden = !isNewBest;
    scoreChartEl.hidden = false;
    setStatus(`Game over. You scored ${score} points. Best score ${bestScore}.`);

    showGameOver(isNewBest);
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
    if (!overlaysHidden()) return;
    rulesOverlayEl.hidden = false;
    appEl.inert = true;
    // Keep the long rules panel at the top on open, even though focus moves to
    // the close button for keyboard users.
    const panel = rulesOverlayEl.querySelector(".rules-panel");
    if (panel) panel.scrollTop = 0;
    window.requestAnimationFrame(() => {
      if (panel) panel.scrollTop = 0;
      rulesCloseBtn.focus({ preventScroll: true });
    });
  }

  function closeRules() {
    if (rulesOverlayEl.hidden) return;
    rulesOverlayEl.hidden = true;
    if (overlaysHidden()) {
      appEl.inert = false;
      rulesBtn.focus();
    }
  }

  /* ----------------------------------------------------------
     Events & boot
     ---------------------------------------------------------- */

  stockEl.addEventListener("click", turnStarter);
  stockEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      turnStarter();
    }
  });

  tableEl.addEventListener("pointerdown", onPointerDown);
  tableEl.addEventListener("click", onClick);
  tableEl.addEventListener("dblclick", onDoubleClick);
  tableEl.addEventListener("contextmenu", (event) => {
    if (event.target.closest(".card")) event.preventDefault();
  });

  scoreNextBtn.addEventListener("click", onScoreNext);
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
