const EMOJI_WHITELIST = Object.freeze([
  { emoji: "🎈", name: "balloon" },
  { emoji: "🚁", name: "helicopter" },
  { emoji: "🎸", name: "guitar" },
  { emoji: "🎩", name: "top hat" },
  { emoji: "🍕", name: "pizza" },
  { emoji: "🚀", name: "rocket" },
  { emoji: "🧸", name: "teddy bear" },
  { emoji: "🎃", name: "jack-o'-lantern" },
  { emoji: "🍩", name: "donut" },
  { emoji: "🎨", name: "artist palette" },
  { emoji: "⚽", name: "soccer ball" },
  { emoji: "🎲", name: "dice" },
  { emoji: "🪁", name: "kite" },
  { emoji: "🧲", name: "magnet" },
  { emoji: "🎪", name: "circus tent" },
  { emoji: "🛸", name: "flying saucer" },
  { emoji: "🚂", name: "locomotive" },
  { emoji: "🛼", name: "roller skate" },
  { emoji: "🪀", name: "yo-yo" },
  { emoji: "🎺", name: "trumpet" },
  { emoji: "🪄", name: "magic wand" },
  { emoji: "🧨", name: "firecracker" },
  { emoji: "🛒", name: "shopping cart" },
  { emoji: "📷", name: "camera" },
  { emoji: "🎁", name: "wrapped gift" },
  { emoji: "⏰", name: "alarm clock" },
  { emoji: "🔑", name: "key" },
  { emoji: "🏆", name: "trophy" },
  { emoji: "💡", name: "light bulb" },
  { emoji: "🧩", name: "puzzle piece" },
  { emoji: "🎯", name: "bullseye" },
  { emoji: "🧳", name: "luggage" },
  { emoji: "🦄", name: "unicorn" },
  { emoji: "🌈", name: "rainbow" },
  { emoji: "🦸", name: "superhero" },
  { emoji: "🍭", name: "lollipop" },
  { emoji: "🧁", name: "cupcake" },
  { emoji: "🪲", name: "lady beetle" },
  { emoji: "🎮", name: "video game" },
  { emoji: "🎧", name: "headphones" },
  { emoji: "🛍️", name: "shopping bags" },
  { emoji: "🌻", name: "sunflower" },
  { emoji: "🦋", name: "butterfly" },
  { emoji: "🍦", name: "ice cream" },
  { emoji: "🏀", name: "basketball" },
  { emoji: "🎻", name: "violin" },
  { emoji: "🌙", name: "crescent moon" },
  { emoji: "🪅", name: "piñata" },
  { emoji: "🦖", name: "t-rex" },
  { emoji: "🍄", name: "mushroom" },
]);

const PAIR_COUNT = 8;
const BEST_KEY = "memory-match.best-time";

const boardEl = document.getElementById("board");
const gameEl = document.getElementById("game");
const timerEl = document.getElementById("timer");
const statusEl = document.getElementById("status");
const overlayEl = document.getElementById("overlay");
const finalScoreEl = document.getElementById("final-score");
const finalBestEl = document.getElementById("final-best");
const recordMessageEl = document.getElementById("record-message");
const newGameBtn = document.getElementById("new-game");

let firstCard = null;
let matchedPairs = 0;
let gameOver = false;
let isRunning = false;
let startTime = 0;
let elapsedTime = 0;
let timerId = null;
let bestTime = loadBestTime();
let previousEmojiSet = new Set();
const pendingTimers = new Set();
const resolvingCards = new Set();

function shuffle(items) {
  const result = [...items];

  for (let index = result.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [result[index], result[randomIndex]] = [result[randomIndex], result[index]];
  }

  return result;
}

function formatTime(milliseconds) {
  const totalTenths = Math.floor(Math.max(0, milliseconds) / 100);
  const minutes = Math.floor(totalTenths / 600);
  const seconds = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;

  return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths}`;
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
    return;
  }
}

function schedule(callback, delay) {
  const id = window.setTimeout(() => {
    pendingTimers.delete(id);
    callback();
  }, delay);

  pendingTimers.add(id);
  return id;
}

function clearPendingTimers() {
  pendingTimers.forEach((id) => window.clearTimeout(id));
  pendingTimers.clear();
}

function startTimer() {
  if (isRunning) {
    return;
  }

  isRunning = true;
  startTime = performance.now();
  timerEl.textContent = formatTime(0);

  timerId = window.setInterval(() => {
    if (isRunning) {
      timerEl.textContent = formatTime(performance.now() - startTime);
    }
  }, 100);
}

function stopTimer() {
  if (!isRunning) {
    return;
  }

  elapsedTime = performance.now() - startTime;
  isRunning = false;
  window.clearInterval(timerId);
  timerId = null;
  timerEl.textContent = formatTime(elapsedTime);
}

function cardMarkup(item) {
  return `
    <span class="card-deal">
      <span class="card-inner">
        <span class="card-face card-back" aria-hidden="true">
          <span class="card-back-frame">
            <span class="card-pip card-pip--tl">◆</span>
            <span class="card-emblem"></span>
            <span class="card-pip card-pip--br">◆</span>
          </span>
        </span>
        <span class="card-face card-front" aria-hidden="true">
          <span class="card-emoji">${item.emoji}</span>
        </span>
      </span>
    </span>
  `;
}

function startNewGame(focusBoard = false) {
  clearPendingTimers();
  window.clearInterval(timerId);
  timerId = null;

  firstCard = null;
  matchedPairs = 0;
  resolvingCards.clear();
  gameOver = false;
  isRunning = false;
  startTime = 0;
  elapsedTime = 0;

  timerEl.textContent = formatTime(0);
  statusEl.textContent = "";
  overlayEl.hidden = true;
  gameEl.inert = false;
  recordMessageEl.hidden = true;
  boardEl.innerHTML = "";

  const availableEmojis = EMOJI_WHITELIST.filter(
    (item) => !previousEmojiSet.has(item.emoji),
  );
  const emojiPool =
    availableEmojis.length >= PAIR_COUNT ? availableEmojis : EMOJI_WHITELIST;
  const chosenEmojis = shuffle(emojiPool).slice(0, PAIR_COUNT);
  previousEmojiSet = new Set(chosenEmojis.map((item) => item.emoji));
  const deck = shuffle(chosenEmojis.flatMap((item) => [item, item]));
  const fragment = document.createDocumentFragment();

  deck.forEach((item, index) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    card.dataset.emoji = item.emoji;
    card.dataset.name = item.name;
    card.dataset.index = String(index);
    card.style.setProperty("--i", String(index));
    card.setAttribute("aria-label", `Card ${index + 1}, face down`);
    card.setAttribute("aria-pressed", "false");
    card.innerHTML = cardMarkup(item);
    card.addEventListener("click", () => handleCardClick(card));
    fragment.appendChild(card);
  });

  boardEl.appendChild(fragment);

  if (focusBoard) {
    window.requestAnimationFrame(() => {
      const firstCardElement = boardEl.querySelector(".card");

      if (firstCardElement) {
        firstCardElement.focus();
      }
    });
  }
}

function handleCardClick(card) {
  if (gameOver) {
    return;
  }

  if (card.classList.contains("matched") || resolvingCards.has(card)) {
    return;
  }

  if (card === firstCard) {
    card.classList.remove("flipped");
    card.setAttribute("aria-pressed", "false");
    card.setAttribute(
      "aria-label",
      `Card ${Number(card.dataset.index) + 1}, face down`,
    );
    firstCard = null;
    statusEl.textContent = "Card deselected.";
    return;
  }

  if (card.classList.contains("flipped")) {
    return;
  }

  if (!isRunning) {
    startTimer();
  }

  card.classList.add("flipped");
  card.setAttribute("aria-pressed", "true");
  card.setAttribute("aria-label", `Card ${Number(card.dataset.index) + 1}, ${card.dataset.name}`);

  if (!firstCard) {
    firstCard = card;
    statusEl.textContent = `${card.dataset.name} revealed.`;
    return;
  }

  const firstSelected = firstCard;
  const secondSelected = card;
  firstCard = null;

  if (firstSelected.dataset.emoji === secondSelected.dataset.emoji) {
    matchedPairs += 1;
    resolvingCards.add(firstSelected);
    resolvingCards.add(secondSelected);
    statusEl.textContent = `Match found: ${secondSelected.dataset.name}.`;

    schedule(() => {
      firstSelected.classList.add("matched");
      secondSelected.classList.add("matched");
      firstSelected.disabled = true;
      secondSelected.disabled = true;
    }, 300);

    if (matchedPairs === PAIR_COUNT) {
      schedule(() => {
        endGame();
      }, 900);
    }

    return;
  }

  resolvingCards.add(firstSelected);
  resolvingCards.add(secondSelected);
  statusEl.textContent = "No match.";

  schedule(() => {
    firstSelected.classList.add("shake");
    secondSelected.classList.add("shake");
  }, 350);

  schedule(() => {
    [firstSelected, secondSelected].forEach((cardItem) => {
      cardItem.classList.remove("flipped", "shake");
      cardItem.setAttribute("aria-pressed", "false");
      cardItem.setAttribute(
        "aria-label",
        `Card ${Number(cardItem.dataset.index) + 1}, face down`,
      );
    });

    schedule(() => {
      resolvingCards.delete(firstSelected);
      resolvingCards.delete(secondSelected);
    }, 650);
  }, 800);
}

function endGame() {
  if (gameOver) {
    return;
  }

  gameOver = true;
  stopTimer();

  const score = elapsedTime;
  const isNewBest = bestTime === null || score < bestTime;

  if (isNewBest) {
    bestTime = score;
    saveBestTime(score);
  }

  finalScoreEl.textContent = formatTime(score);
  finalBestEl.textContent = bestTime === null ? "—" : formatTime(bestTime);
  recordMessageEl.hidden = !isNewBest;
  statusEl.textContent = `Game over. Your score is ${formatTime(score)}. Best time is ${formatTime(bestTime)}.`;

  overlayEl.hidden = false;
  gameEl.inert = true;

  window.requestAnimationFrame(() => {
    newGameBtn.focus();
  });
}

newGameBtn.addEventListener("click", () => {
  startNewGame(true);
});

startNewGame();
