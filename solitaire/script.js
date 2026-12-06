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
  const DRAW_COUNT = 1;
  const PILE_COUNT = 7;
  const FOUNDATION_COUNT = 4;

  const appEl = document.getElementById("app");
  const tableEl = document.getElementById("table");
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
  const newGameBtn = document.getElementById("new-game");
  const overlayNewGameBtn = document.getElementById("overlay-new-game");
  const waterfallEl = document.getElementById("waterfall");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let state = createEmptyState();
  let bestTime = loadBestTime();
  let drag = null;
  let waterfallTimeout = 0;
  let resizeTimeout = 0;
  let lastDragEnd = -1000;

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
    // The top row and the tableau have independent widths: the aces/deck row
    // keeps its inset, while the seven game piles run edge to edge with a 1px
    // margin on each side.
    const sidePadding = 26;
    const sideInset = 1;
    const gapRatio = 0.13;
    const overlapRatio = 0.0885;

    let cardW;
    let stepW;
    let tCardW;
    let tStepW;
    let rowGap;
    let boardW;
    let tableauW;
    let topW;

    if (compact) {
      // Narrow portrait screens: the top row keeps its card size, while the
      // seven tableau columns overlap a little more so each game card is
      // visibly larger while the row still spans the full width.
      cardW = vw / (1 + (PILE_COUNT - 1) * (1 - overlapRatio));
      cardW = Math.min(cardW, vh * 0.2, 88);
      cardW = Math.max(cardW, 30);
      stepW = cardW * (1 - overlapRatio);

      const tableauOverlap = 0.14;
      tCardW =
        (vw - sideInset * 2) / (1 + (PILE_COUNT - 1) * (1 - tableauOverlap));
      tCardW = Math.min(tCardW, vh * 0.22, 120);
      tCardW = Math.max(tCardW, cardW);
      tStepW = (vw - sideInset * 2 - tCardW) / (PILE_COUNT - 1);
      if (!(tStepW > 0)) tStepW = tCardW * (1 - tableauOverlap);
      rowGap = Math.max(18, cardW * 0.28);
    } else {
      // The top row keeps the 26px side padding it has always had.
      cardW = (vw - sidePadding * 2) / (PILE_COUNT + (PILE_COUNT - 1) * gapRatio);
      cardW = Math.min(cardW, vh * 0.17, 160);
      cardW = Math.max(cardW, 34);
      const gap = Math.max(4, cardW * gapRatio);
      stepW = cardW + gap;
      rowGap = gap + cardW * 0.06;

      // The tableau gets the full screen minus 1px each side, so its cards are
      // a little larger than the top-row cards.
      tCardW = (vw - sideInset * 2) / (PILE_COUNT + (PILE_COUNT - 1) * gapRatio);
      tCardW = Math.min(tCardW, vh * 0.24, 360);
      tCardW = Math.max(tCardW, 34);
      const tGap = Math.max(4, tCardW * gapRatio);
      tStepW = tCardW + tGap;
    }

    boardW = vw;
    tableauW = tCardW + tStepW * (PILE_COUNT - 1);
    topW = cardW + stepW * (PILE_COUNT - 1);

    const root = document.documentElement.style;
    root.setProperty("--card-w", `${cardW.toFixed(2)}px`);
    root.setProperty("--card-h", `${(cardW * 1.4).toFixed(2)}px`);
    root.setProperty("--step-w", `${stepW.toFixed(2)}px`);
    root.setProperty("--t-card-w", `${tCardW.toFixed(2)}px`);
    root.setProperty("--t-card-h", `${(tCardW * 1.4).toFixed(2)}px`);
    root.setProperty("--t-step-w", `${tStepW.toFixed(2)}px`);
    root.setProperty("--row-gap", `${rowGap.toFixed(2)}px`);
    root.setProperty("--board-w", `${boardW.toFixed(2)}px`);
    root.setProperty("--tableau-w", `${tableauW.toFixed(2)}px`);
    root.setProperty("--top-w", `${topW.toFixed(2)}px`);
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

    const badge = document.createElement("span");
    badge.className = "stock-count";
    badge.textContent = String(state.stock.length);
    badge.setAttribute("aria-hidden", "true");
    stockEl.appendChild(badge);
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
      const top = pile[pile.length - 1];

      if (top) {
        const el = createCardEl(top, true);
        el.classList.add("is-static");
        el.style.pointerEvents = "none";
        el.style.zIndex = "2";
        el.dataset.pileType = "foundation";
        el.dataset.pileIndex = String(index);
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

    removeConfetti();
    waterfallEl.classList.remove("is-active");
    waterfallEl.innerHTML = "";
    overlayEl.hidden = true;
    appEl.inert = false;
    recordMessageEl.hidden = true;

    deal();
    render({ deal: true });
    setStatus("New game started.");
  }

  function drawFromStock() {
    if (state.won || !overlayEl.hidden) return;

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
  }

  function canDrop(cards, source, target) {
    if (!cards.length || !target) return false;

    if (target.type === "foundation") {
      if (cards.length !== 1) return false;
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

  function applyMove(source, target, cards) {
    if (source.type === "waste") {
      state.waste.pop();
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
      setStatus(`Moved ${cardLabel(cards[0])} home.`);
    } else {
      state.tableau[target.index].push(...cards);
      setStatus(
        cards.length > 1
          ? `Moved ${cards.length} cards to column ${target.index + 1}.`
          : `Moved ${cardLabel(cards[0])} to column ${target.index + 1}.`,
      );
    }

    state.moves += 1;
    startTimer();
    render();
    checkWin();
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
    if (state.won || !overlayEl.hidden) return;
    if (!event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const cardEl = event.target.closest(".card");
    if (!cardEl || !tableEl.contains(cardEl)) return;

    const pileType = cardEl.dataset.pileType;
    if (pileType !== "tableau" && pileType !== "waste") return;

    let source;
    let cards;
    let originals;

    if (pileType === "waste") {
      if (state.waste.length === 0) return;
      source = { type: "waste" };
      cards = [state.waste[state.waste.length - 1]];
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
    }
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
    if (state.won || !overlayEl.hidden) return;
    if (performance.now() - lastDragEnd < 300) return;

    const cardEl = event.target.closest(".card");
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
     Win state, waterfall & confetti
     ---------------------------------------------------------- */

  function finishGame() {
    state.won = true;
    stopTimer();

    const score = state.elapsed;
    const previousBest = bestTime;
    const isNewBest = previousBest === null || score < previousBest;
    const showConfetti = isNewBest && previousBest !== null;

    if (isNewBest) {
      bestTime = score;
      saveBestTime(score);
      updateBestDisplay();
    }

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

    const tableRect = tableEl.getBoundingClientRect();
    const vh = document.documentElement.clientHeight;
    const styles = getComputedStyle(document.documentElement);
    const cardW =
      parseFloat(styles.getPropertyValue("--t-card-w")) ||
      parseFloat(styles.getPropertyValue("--card-w")) ||
      80;
    const startY = Math.max(0, tableRect.top - 40);
    let maxEnd = 0;

    cards.forEach((card, index) => {
      const el = createCardEl(card, true);
      el.classList.add("waterfall-card");
      el.style.zIndex = String(index + 1);
      layer.appendChild(el);

      const progress = cards.length > 1 ? index / (cards.length - 1) : 0;
      const startX = tableRect.left + progress * tableRect.width;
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
