'use strict';

// All gameplay tuning lives here. Adjust feel from this single object.
const CONFIG = {
  WIDTH: 288,
  HEIGHT: 512,
  GROUND_HEIGHT: 70,
  GRAVITY: 0.45,
  FLAP_VELOCITY: -7.5,
  MAX_FALL_SPEED: 11,
  PIPE_SPEED: 2.5,
  PIPE_WIDTH: 60,
  PIPE_GAP: 120,
  PIPE_SPACING: 220,
  BIRD_X: 72,
  BIRD_RADIUS: 14,
};

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

let lastTime = 0;

const STATE = {
  READY: 'READY',
  PLAYING: 'PLAYING',
  GAME_OVER: 'GAME_OVER',
};

let readyBirdY = 0;
let readyTime = 0;

let bird = null;
let pipes = [];
let groundOffset = 0;
let score = 0;
let highScore = 0;
let hasHighScore = false;
let gameOverTime = 0;
let gameOverLockout = 500;

let clouds = [];
let cloudOffset = 0;
let flashAlpha = 0;
let buildings = [];
let bushes = [];

let scorePopScale = 1;
let scorePopTimer = 0;
let gameOverPanelAlpha = 0;
let isPaused = false;

let state = STATE.READY;
onEnterReady();

function initClouds() {
  clouds = [];
  for (let i = 0; i < 5; i++) {
    clouds.push({
      x: Math.random() * CONFIG.WIDTH,
      y: 30 + Math.random() * (CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT - 100),
      speed: 0.2 + Math.random() * 0.3,
      width: 40 + Math.random() * 30,
      height: 15 + Math.random() * 10,
    });
  }
}

function wrapX(x) {
  const width = CONFIG.WIDTH;
  return ((x % width) + width) % width;
}

function updateClouds(dt) {
  if (state === STATE.GAME_OVER) return;
  const speed = CONFIG.PIPE_SPEED * dt * 60;
  for (const cloud of clouds) {
    cloud.x -= speed * cloud.speed;
    if (cloud.x + cloud.width < 0) {
      cloud.x += CONFIG.WIDTH;
    }
  }
}

function drawCloudAt(cloud, x) {
  ctx.beginPath();
  ctx.ellipse(x, cloud.y, cloud.width / 2, cloud.height / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + cloud.width * 0.3, cloud.y - cloud.height * 0.2, cloud.width * 0.4, cloud.height * 0.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x - cloud.width * 0.3, cloud.y - cloud.height * 0.1, cloud.width * 0.35, cloud.height * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawClouds() {
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  for (const cloud of clouds) {
    // Draw the pattern copy on either side too so it loops seamlessly.
    const x = wrapX(cloud.x);
    drawCloudAt(cloud, x - CONFIG.WIDTH);
    drawCloudAt(cloud, x);
    drawCloudAt(cloud, x + CONFIG.WIDTH);
  }
}

function makeBuilding(x, width) {
  return {
    x,
    width,
    height: 40 + Math.random() * 85,
    color: ['#B4CFD8', '#A8C7D2', '#BFD8DF'][Math.floor(Math.random() * 3)],
    roof: Math.floor(Math.random() * 3),
    hasWindows: Math.random() > 0.35,
  };
}

function makeBush(x, width) {
  const spikeCount = 4 + Math.floor(Math.random() * 3);
  const spikes = [];
  for (let i = 0; i < spikeCount; i++) {
    spikes.push({
      x: 0.1 + Math.random() * 0.8,
      lean: (Math.random() - 0.5) * 3,
      length: 2 + Math.random() * 3.5,
      halfWidth: 1 + Math.random() * 1.4,
    });
  }
  return {
    x,
    width,
    height: width * (0.7 + Math.random() * 0.5),
    color: ['#5F9A5F', '#6EA46E', '#79AE79', '#86B986', '#659D65'][Math.floor(Math.random() * 5)],
    spikes,
  };
}

function initScenery() {
  // One screen width of scenery is enough; it loops seamlessly while scrolling.
  buildings = [];
  let x = -8;
  while (x < CONFIG.WIDTH) {
    const width = 18 + Math.random() * 24;
    buildings.push(makeBuilding(x, width));
    x += width * (0.35 + Math.random() * 0.35);
  }

  bushes = [];
  x = -6 + Math.random() * 10;
  while (x < CONFIG.WIDTH) {
    const width = 24 + Math.random() * 28;
    bushes.push(makeBush(x, width));
    x += width * (0.55 + Math.random() * 0.35);
  }
}

function updateScenery(dt) {
  if (state === STATE.GAME_OVER) return;
  const speed = CONFIG.PIPE_SPEED * dt * 60;

  for (const building of buildings) {
    building.x -= speed * 0.12;
    if (building.x + building.width < 0) {
      building.x += CONFIG.WIDTH;
    }
  }

  for (const bush of bushes) {
    bush.x -= speed * 0.55;
    if (bush.x + bush.width < 0) {
      bush.x += CONFIG.WIDTH;
    }
  }
}

function drawBuildingAt(building, left) {
  const groundY = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
  const top = groundY - building.height;

  ctx.fillStyle = building.color;
  ctx.fillRect(left, top, building.width, building.height);

  if (building.roof === 1) {
    ctx.fillRect(left + building.width / 2 - 1, top - 6, 2, 6);
    ctx.beginPath();
    ctx.arc(left + building.width / 2, top - 7, 1.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (building.roof === 2) {
    const inset = Math.min(6, building.width * 0.25);
    ctx.fillRect(left + inset, top - 5, building.width - inset * 2, 5);
  }

  if (building.hasWindows && building.width >= 20) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    for (let wx = left + 5; wx <= left + building.width - 6; wx += 7) {
      for (let wy = top + 8; wy <= groundY - 7; wy += 8) {
        ctx.fillRect(wx, wy, 2.5, 3.5);
      }
    }
  }
}

function drawBuildings() {
  for (const building of buildings) {
    const x = wrapX(building.x);
    drawBuildingAt(building, x);
    if (x + building.width > CONFIG.WIDTH) {
      drawBuildingAt(building, x - CONFIG.WIDTH);
    }
  }
}

function bushTopY(bush, x, px, baseY) {
  const w = bush.width;
  const h = bush.height;
  const cx = x + w * 0.5;
  let top = baseY;

  const domeDx = (px - cx) / (w * 0.5);
  if (Math.abs(domeDx) <= 1) {
    top = Math.min(top, baseY - h * 0.78 * Math.sqrt(1 - domeDx * domeDx));
  }

  const lobes = [
    { cx: x + w * 0.28, cy: baseY - h * 0.62, rx: w * 0.22, ry: h * 0.38 },
    { cx: x + w * 0.5, cy: baseY - h * 0.62, rx: w * 0.26, ry: h * 0.4 },
    { cx: x + w * 0.72, cy: baseY - h * 0.6, rx: w * 0.23, ry: h * 0.4 },
  ];
  for (const lobe of lobes) {
    const dx = (px - lobe.cx) / lobe.rx;
    if (Math.abs(dx) <= 1) {
      top = Math.min(top, lobe.cy - lobe.ry * Math.sqrt(1 - dx * dx));
    }
  }
  return top;
}

function drawBushAt(bush, x) {
  const w = bush.width;
  const h = bush.height;
  const baseY = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT + 2;

  // Rounded dome with three soft lobes on top.
  ctx.fillStyle = bush.color;
  ctx.beginPath();
  ctx.ellipse(x + w * 0.5, baseY, w * 0.5, h * 0.78, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + w * 0.28, baseY - h * 0.62, w * 0.22, h * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + w * 0.5, baseY - h * 0.62, w * 0.26, h * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + w * 0.72, baseY - h * 0.6, w * 0.23, h * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // A few irregular spikes poking out of the upper edge.
  for (const spike of bush.spikes) {
    const px = x + w * spike.x;
    const topY = bushTopY(bush, x, px, baseY);
    const outward = (spike.x - 0.5) * 5;
    ctx.beginPath();
    ctx.moveTo(px - spike.halfWidth, topY + 1);
    ctx.lineTo(px + spike.lean + outward, topY - spike.length);
    ctx.lineTo(px + spike.halfWidth, topY + 1);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.beginPath();
  ctx.ellipse(x + w * 0.45, baseY - h * 0.8, w * 0.13, h * 0.16, -0.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawBushes() {
  for (const bush of bushes) {
    const x = wrapX(bush.x);
    drawBushAt(bush, x);
    if (x + bush.width > CONFIG.WIDTH) {
      drawBushAt(bush, x - CONFIG.WIDTH);
    }
  }
}

function resetBird() {
  bird = {
    x: CONFIG.BIRD_X,
    y: CONFIG.HEIGHT / 2 - CONFIG.GROUND_HEIGHT / 2,
    velocity: 0,
    rotation: 0,
    wingFrame: 0,
    wingTimer: 0,
  };
}

function createPipePair() {
  const minGapY = 80 + CONFIG.PIPE_GAP / 2;
  const maxGapY = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT - 80 - CONFIG.PIPE_GAP / 2;
  const gapY = minGapY + Math.random() * (maxGapY - minGapY);
  return { x: CONFIG.WIDTH, gapY, scored: false };
}

function setState(newState) {
  state = newState;
  switch (newState) {
    case STATE.READY:
      onEnterReady();
      break;
    case STATE.PLAYING:
      onEnterPlaying();
      break;
    case STATE.GAME_OVER:
      onEnterGameOver();
      break;
  }
}

function onEnterReady() {
  readyTime = 0;
  readyBirdY = CONFIG.HEIGHT / 2 - CONFIG.GROUND_HEIGHT / 2;
  resetBird();
  pipes = [];
  groundOffset = 0;
  score = 0;
  try {
    const storedHighScore = localStorage.getItem('flappy-high-score');
    const parsedHighScore = parseInt(storedHighScore, 10);
    if (Number.isFinite(parsedHighScore)) {
      highScore = Math.max(highScore, parsedHighScore);
      hasHighScore = true;
    }
  } catch (e) {
    // keep the in-memory high score if storage is unavailable
  }
  initClouds();
  initScenery();
  flashAlpha = 0;
  scorePopScale = 1;
  scorePopTimer = 0;
  isPaused = false;
}

function onEnterPlaying() {
  pipes = [createPipePair()];
}

function onEnterGameOver() {
  gameOverTime = 0;
  gameOverPanelAlpha = 0;
  const beatHighScore = hasHighScore && score > highScore;
  if (score > highScore) {
    highScore = score;
    try {
      localStorage.setItem('flappy-high-score', String(highScore));
    } catch (e) {
      // ignore localStorage errors (e.g., file:// protocol)
    }
  }
  if (beatHighScore && score > 0) {
    launchConfetti();
  }
  hasHighScore = true;
}

function launchConfetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const colors = ['#c0392b', '#e74c3c', '#f39c12', '#f1c40f', '#27ae60', '#2ecc71', '#3498db', '#9b59b6', '#e91e63'];
  const confettiCount = 50;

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
    document.body.appendChild(confetti);

    setTimeout(() => confetti.remove(), 4000);
  }
}

function update(dt) {
  if (isPaused) return;

  if (state === STATE.READY) {
    readyTime += dt;
    readyBirdY = CONFIG.HEIGHT / 2 - CONFIG.GROUND_HEIGHT / 2 + Math.sin(readyTime * 4) * 8;
    bird.y = readyBirdY;
    bird.rotation = 0;
    bird.wingTimer += dt;
    if (bird.wingTimer > 0.12) {
      bird.wingTimer = 0;
      bird.wingFrame = (bird.wingFrame + 1) % 3;
    }
    updateClouds(dt);
    updateScenery(dt);
  } else if (state === STATE.PLAYING) {
    updateBird(dt);
    updatePipes(dt);
    updateGround(dt);
    updateClouds(dt);
    updateScenery(dt);
    checkCollisions();
  } else if (state === STATE.GAME_OVER) {
    gameOverTime += dt * 1000;
    updateBird(dt);
    if (flashAlpha > 0) {
      flashAlpha = Math.max(0, flashAlpha - dt * 3);
    }
    gameOverPanelAlpha = Math.min(1, gameOverPanelAlpha + dt * 3);
  }

  if (scorePopTimer > 0) {
    scorePopTimer -= dt;
    const progress = 1 - scorePopTimer / 0.2;
    scorePopScale = 1 + Math.sin(progress * Math.PI) * 0.5;
    if (scorePopTimer <= 0) {
      scorePopScale = 1;
    }
  }
}

function updateBird(dt) {
  bird.velocity += CONFIG.GRAVITY * dt * 60;
  if (bird.velocity > CONFIG.MAX_FALL_SPEED) {
    bird.velocity = CONFIG.MAX_FALL_SPEED;
  }
  bird.y += bird.velocity * dt * 60;

  if (bird.velocity < 0) {
    bird.rotation = Math.max(-25 * Math.PI / 180, bird.velocity / CONFIG.FLAP_VELOCITY * -25 * Math.PI / 180);
  } else {
    bird.rotation = Math.min(90 * Math.PI / 180, bird.velocity / CONFIG.MAX_FALL_SPEED * 90 * Math.PI / 180);
  }

  bird.wingTimer += dt;
  if (bird.wingTimer > 0.12) {
    bird.wingTimer = 0;
    bird.wingFrame = (bird.wingFrame + 1) % 3;
  }

  const groundY = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
  if (bird.y + CONFIG.BIRD_RADIUS >= groundY) {
    bird.y = groundY - CONFIG.BIRD_RADIUS;
    if (state === STATE.PLAYING) {
      setState(STATE.GAME_OVER);
    }
  }
  if (bird.y - CONFIG.BIRD_RADIUS <= 0) {
    bird.y = CONFIG.BIRD_RADIUS;
    bird.velocity = 0;
  }
}

function updatePipes(dt) {
  const speed = CONFIG.PIPE_SPEED * dt * 60;
  for (const pipe of pipes) {
    pipe.x -= speed;
  }
  while (pipes.length > 0 && pipes[0].x + CONFIG.PIPE_WIDTH < 0) {
    pipes.shift();
  }
  if (pipes.length === 0 || pipes[pipes.length - 1].x < CONFIG.WIDTH - CONFIG.PIPE_SPACING) {
    pipes.push(createPipePair());
  }
  if (pipes.length > 4) {
    pipes.shift();
  }
}

function updateGround(dt) {
  groundOffset -= CONFIG.PIPE_SPEED * dt * 60;
  groundOffset %= CONFIG.PIPE_WIDTH;
}

function checkCollisions() {
  for (const pipe of pipes) {
    if (checkPipeCollision(bird, pipe)) {
      flashAlpha = 1;
      setState(STATE.GAME_OVER);
      return;
    }
    if (!pipe.scored && pipe.x + CONFIG.PIPE_WIDTH < bird.x) {
      pipe.scored = true;
      score++;
      scorePopTimer = 0.2;
      scorePopScale = 1.5;
    }
  }
}

function checkPipeCollision(bird, pipe) {
  const birdRight = bird.x + CONFIG.BIRD_RADIUS;
  const birdLeft = bird.x - CONFIG.BIRD_RADIUS;
  const birdTop = bird.y - CONFIG.BIRD_RADIUS;
  const birdBottom = bird.y + CONFIG.BIRD_RADIUS;

  const pipeLeft = pipe.x;
  const pipeRight = pipe.x + CONFIG.PIPE_WIDTH;
  const gapTop = pipe.gapY - CONFIG.PIPE_GAP / 2;
  const gapBottom = pipe.gapY + CONFIG.PIPE_GAP / 2;

  if (birdRight > pipeLeft && birdLeft < pipeRight) {
    if (birdTop < gapTop || birdBottom > gapBottom) {
      return true;
    }
  }
  return false;
}

function render() {
  ctx.clearRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);

  drawBackground();
  drawBuildings();
  drawBushes();
  drawPipes();
  drawGround();
  drawBird();
  drawFlash();

  if (state === STATE.READY) {
    drawTapPrompt();
  } else if (state === STATE.PLAYING) {
    drawScore();
  } else if (state === STATE.GAME_OVER) {
    drawGameOverPanel();
  }
}

function drawTapPrompt() {
  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.font = '20px Arial';
  ctx.textAlign = 'center';
  ctx.fillText('Tap to Start', CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2 + 60);
}

function drawBackground() {
  const skyGradient = ctx.createLinearGradient(0, 0, 0, CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT);
  skyGradient.addColorStop(0, '#70C5CE');
  skyGradient.addColorStop(1, '#E0F4F7');
  ctx.fillStyle = skyGradient;
  ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT);
  drawClouds();
}

function drawFlash() {
  if (flashAlpha > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha})`;
    ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
  }
}

function drawPipes() {
  ctx.fillStyle = '#4CA64C';
  ctx.strokeStyle = '#2E7D32';
  ctx.lineWidth = 2;

  for (const pipe of pipes) {
    const pipeX = pipe.x;
    const pipeWidth = CONFIG.PIPE_WIDTH;
    const gapTop = pipe.gapY - CONFIG.PIPE_GAP / 2;
    const gapBottom = pipe.gapY + CONFIG.PIPE_GAP / 2;
    const capWidth = pipeWidth + 8;
    const capX = pipeX - 4;

    ctx.fillRect(pipeX, 0, pipeWidth, gapTop);
    ctx.fillRect(capX, gapTop - 10, capWidth, 10);

    ctx.fillRect(pipeX, gapBottom, pipeWidth, CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT - gapBottom);
    ctx.fillRect(capX, gapBottom, capWidth, 10);

    ctx.strokeRect(pipeX, 0, pipeWidth, gapTop);
    ctx.strokeRect(capX, gapTop - 10, capWidth, 10);
    ctx.strokeRect(pipeX, gapBottom, pipeWidth, CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT - gapBottom);
    ctx.strokeRect(capX, gapBottom, capWidth, 10);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.fillRect(pipeX + 10, 0, 8, gapTop);
    ctx.fillRect(pipeX + 10, gapBottom, 8, CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT - gapBottom);
    ctx.fillStyle = '#4CA64C';
  }
}

function drawGround() {
  const groundY = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
  ctx.fillStyle = '#DED895';
  ctx.fillRect(0, groundY, CONFIG.WIDTH, CONFIG.GROUND_HEIGHT);

  ctx.fillStyle = '#8FBC8F';
  ctx.fillRect(0, groundY, CONFIG.WIDTH, 4);

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.1)';
  ctx.lineWidth = 1;
  const stripeSpacing = 16;
  for (let x = -groundOffset; x < CONFIG.WIDTH + stripeSpacing; x += stripeSpacing) {
    ctx.beginPath();
    ctx.moveTo(x, groundY);
    ctx.lineTo(x + 8, groundY + 4);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + stripeSpacing / 2, groundY);
    ctx.lineTo(x + stripeSpacing / 2 + 8, groundY + 4);
    ctx.stroke();
  }
}

function drawBird() {
  ctx.save();
  ctx.translate(bird.x, bird.y);
  ctx.rotate(bird.rotation);
  ctx.lineJoin = 'round';

  // --- Tail: a little fan of three feathers angled upward at the back ---
  const tailFeathers = [
    { angle: 0.5, length: 7.5 },
    { angle: 0.78, length: 9 },
    { angle: 1.06, length: 7 },
  ];
  for (const feather of tailFeathers) {
    ctx.save();
    ctx.translate(-11.5, -1);
    ctx.rotate(feather.angle);
    ctx.fillStyle = '#E8A317';
    ctx.strokeStyle = '#B8791B';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-feather.length * 0.55, -3.4, -feather.length, 0);
    ctx.quadraticCurveTo(-feather.length * 0.55, 3.4, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // --- Tiny stick foot poking straight back from under the body ---
  ctx.strokeStyle = '#B8791B';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-10.5, 6.5);
  ctx.lineTo(-16, 6.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-16, 6.5);
  ctx.lineTo(-18, 6.7);
  ctx.moveTo(-16, 6.5);
  ctx.lineTo(-16, 8.3);
  ctx.stroke();

  // --- Body: golden ellipse with a soft shaded gradient ---
  const bodyGradient = ctx.createRadialGradient(-5, -6, 2, 0, 0, 20);
  bodyGradient.addColorStop(0, '#FFE775');
  bodyGradient.addColorStop(0.65, '#FFD23F');
  bodyGradient.addColorStop(1, '#F0B705');
  ctx.fillStyle = bodyGradient;
  ctx.strokeStyle = '#C98A0B';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(-1, 1, 13.5, 11, -0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // White belly patch
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.ellipse(1, 4.2, 8.5, 5.5, -0.05, 0, Math.PI * 2);
  ctx.fill();

  // --- Wing: hinged at the front, tip flaps through three poses ---
  const wingAngle = [-0.18, -0.5, 0.08][bird.wingFrame];
  const shoulderX = 4;
  const shoulderY = 2;
  ctx.save();
  ctx.translate(shoulderX, shoulderY);
  ctx.rotate(wingAngle);
  ctx.translate(-7, -2.5); // keep the wing's front edge pinned to the shoulder
  ctx.scale(0.9, 0.9);
  ctx.fillStyle = '#FFC93C';
  ctx.strokeStyle = '#D99A0B';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(8.5, -0.5);
  ctx.bezierCurveTo(2.5, -8, -6, -8.5, -14.5, -9);
  ctx.bezierCurveTo(-11, -1, -7, 8, -2.5, 8);
  ctx.quadraticCurveTo(2.5, 8, 6.5, 6);
  ctx.bezierCurveTo(9.5, 5, 10, 2, 8.5, -0.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(190, 130, 10, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(5, 1.5);
  ctx.quadraticCurveTo(-1, -2, -9, -6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(2.5, 4.5);
  ctx.quadraticCurveTo(-3, 0.5, -9.5, -4);
  ctx.stroke();
  ctx.restore();

  // --- Head group: scaled down slightly around the head's centre ---
  ctx.save();
  ctx.translate(6, -7);
  ctx.scale(0.9, 0.9);
  ctx.translate(-6, 7);

  // --- Head: overlapping the body up and to the right ---
  const headGradient = ctx.createRadialGradient(3, -11, 2, 6, -7, 12);
  headGradient.addColorStop(0, '#FFEC8A');
  headGradient.addColorStop(1, '#FFCE2C');
  ctx.fillStyle = headGradient;
  ctx.strokeStyle = '#C98A0B';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(6, -7, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // --- Three tiny feathers on the top back of the head ---
  const headFeathers = [
    { angle: 0.25, length: 4.5 },
    { angle: 0.8, length: 5.5 },
    { angle: 1.35, length: 4 },
  ];
  for (const feather of headFeathers) {
    ctx.save();
    ctx.translate(3, -16);
    ctx.rotate(feather.angle);
    ctx.fillStyle = '#F5A623';
    ctx.strokeStyle = '#C77F06';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-feather.length * 0.55, -1.8, -feather.length, 0);
    ctx.quadraticCurveTo(-feather.length * 0.55, 1.8, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // --- Beak: broad triangular base set into the head, softly rounded tip ---
  ctx.strokeStyle = '#C86E00';
  ctx.lineWidth = 1.2;
  ctx.fillStyle = '#FF9F1C';
  ctx.beginPath();
  ctx.moveTo(12.5, -8.5);
  ctx.bezierCurveTo(17.3, -8.6, 20.9, -6.2, 21.3, -4.2);
  ctx.bezierCurveTo(21.5, -3.4, 21.3, -3, 20.7, -3);
  ctx.lineTo(12.5, -3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#E8791A';
  ctx.beginPath();
  ctx.moveTo(12.5, -3);
  ctx.lineTo(20.7, -3);
  ctx.bezierCurveTo(21.3, -3, 21.5, -2.6, 21.3, -1.6);
  ctx.bezierCurveTo(20.9, 0.8, 16.7, 0.8, 12.5, 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // --- Eye: larger, with a dark pupil and a glint ---
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = 'rgba(150, 100, 10, 0.7)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(8.5, -9.5, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1A1A1A';
  ctx.beginPath();
  ctx.arc(10, -9.5, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(11.1, -10.6, 1.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

function drawScore() {
  ctx.save();
  ctx.translate(CONFIG.WIDTH / 2, 40);
  ctx.scale(scorePopScale, scorePopScale);
  ctx.translate(-CONFIG.WIDTH / 2, -40);

  ctx.fillStyle = '#FFF';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 4;
  ctx.font = 'bold 48px Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.strokeText(String(score), CONFIG.WIDTH / 2, 40);
  ctx.fillText(String(score), CONFIG.WIDTH / 2, 40);
  ctx.restore();
}

function drawGameOverPanel() {
  const panelW = 200;
  const panelH = 140;
  const panelX = (CONFIG.WIDTH - panelW) / 2;
  const panelY = (CONFIG.HEIGHT - panelH) / 2;

  ctx.globalAlpha = gameOverPanelAlpha;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.fillRect(panelX, panelY, panelW, panelH);

  ctx.fillStyle = '#FFF';
  ctx.font = 'bold 24px Arial';
  ctx.textAlign = 'center';
  ctx.fillText('Game Over', CONFIG.WIDTH / 2, panelY + 30);

  ctx.font = '18px Arial';
  ctx.fillText(`Score: ${score}`, CONFIG.WIDTH / 2, panelY + 60);
  ctx.fillText(`Best: ${highScore}`, CONFIG.WIDTH / 2, panelY + 90);

  if (gameOverTime > gameOverLockout) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.font = '14px Arial';
    ctx.fillText('Tap to Restart', CONFIG.WIDTH / 2, panelY + 120);
  }
  ctx.globalAlpha = 1;
}

function handleInput() {
  if (state === STATE.READY) {
    setState(STATE.PLAYING);
    flapBird();
  } else if (state === STATE.PLAYING) {
    flapBird();
  } else if (state === STATE.GAME_OVER) {
    if (gameOverTime > gameOverLockout) {
      setState(STATE.READY);
    }
  }
}

function flapBird() {
  bird.velocity = CONFIG.FLAP_VELOCITY;
  bird.wingFrame = 1;
  bird.wingTimer = 0;
}

function onKeyDown(e) {
  if (e.repeat) return;
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault();
    handleInput();
  }
}

function onPointerDown(e) {
  if (e.target === canvas) {
    e.preventDefault();
    handleInput();
  }
}

canvas.addEventListener('keydown', onKeyDown);
canvas.addEventListener('mousedown', onPointerDown);
canvas.addEventListener('touchstart', onPointerDown, { passive: false });

window.addEventListener('blur', () => { isPaused = true; });
window.addEventListener('focus', () => { isPaused = false; });

canvas.setAttribute('tabindex', '0');
canvas.focus();

function loop(timestamp) {
  const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
  lastTime = timestamp;

  update(dt);
  render();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
