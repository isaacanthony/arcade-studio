'use strict';

// All gameplay tuning lives here. Adjust feel from this single object.
const CONFIG = {
  WIDTH: 288,
  HEIGHT: 512,
  GROUND_HEIGHT: 81,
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
let gameOverTime = 0;
let gameOverLockout = 500;

let clouds = [];
let cloudOffset = 0;
let flashAlpha = 0;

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

function updateClouds(dt) {
  if (state === STATE.GAME_OVER) return;
  const speed = CONFIG.PIPE_SPEED * dt * 60;
  for (const cloud of clouds) {
    cloud.x -= speed * cloud.speed;
    if (cloud.x + cloud.width < 0) {
      cloud.x = CONFIG.WIDTH;
      cloud.y = 30 + Math.random() * (CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT - 100);
    }
  }
}

function drawClouds() {
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  for (const cloud of clouds) {
    ctx.beginPath();
    ctx.ellipse(cloud.x, cloud.y, cloud.width / 2, cloud.height / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cloud.x + cloud.width * 0.3, cloud.y - cloud.height * 0.2, cloud.width * 0.4, cloud.height * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cloud.x - cloud.width * 0.3, cloud.y - cloud.height * 0.1, cloud.width * 0.35, cloud.height * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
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
    highScore = parseInt(localStorage.getItem('flappy-high-score') || '0', 10);
  } catch (e) {
    highScore = 0;
  }
  initClouds();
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
  if (score > highScore) {
    highScore = score;
    try {
      localStorage.setItem('flappy-high-score', String(highScore));
    } catch (e) {
      // ignore localStorage errors (e.g., file:// protocol)
    }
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
  } else if (state === STATE.PLAYING) {
    updateBird(dt);
    updatePipes(dt);
    updateGround(dt);
    updateClouds(dt);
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

function drawReadyBird() {
  ctx.save();
  ctx.translate(CONFIG.BIRD_X, readyBirdY);
  ctx.fillStyle = '#FFD700';
  ctx.beginPath();
  ctx.ellipse(0, 0, 18, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFF';
  ctx.beginPath();
  ctx.arc(8, -4, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(10, -4, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFA500';
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(26, -4);
  ctx.lineTo(26, 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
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

  ctx.fillStyle = '#FFD700';
  ctx.beginPath();
  ctx.ellipse(0, 0, 17, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFF8DC';
  ctx.beginPath();
  ctx.ellipse(0, 3, 10, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  const wingOffset = [0, -3, 3][bird.wingFrame];
  ctx.fillStyle = '#FFB300';
  ctx.beginPath();
  ctx.ellipse(-2, wingOffset, 12, 6, -0.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFF';
  ctx.beginPath();
  ctx.arc(7, -4, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(9, -4, 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E67E22';
  ctx.beginPath();
  ctx.moveTo(16, -1);
  ctx.bezierCurveTo(22, -3, 22, 3, 16, 1);
  ctx.fill();
  ctx.fillStyle = '#D35400';
  ctx.beginPath();
  ctx.moveTo(16, 1);
  ctx.bezierCurveTo(20, 2, 20, 0, 16, -1);
  ctx.fill();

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
