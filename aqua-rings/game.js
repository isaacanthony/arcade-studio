(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const hudTime = document.getElementById('hud-time');
  const liveRegion = document.getElementById('live-region');

  const W = 1080, H = 1920;
  const MIN_BUCKET_MS = 1000;
  const CHART_MAX_BUCKETS = 16;
  const CHART_MAX_TICKS = 7;
  const HISTORY_LIMIT = 200;

  const RING_R = 40;
  const RESTITUTION = 0.55;

  const BASKETS = [
    { x: 320, y: 420, r: 57 },
    { x: 540, y: 780, r: 57 },
    { x: 760, y: 1120, r: 57 },
  ];
  BASKETS.forEach(b => { b.landed = []; });

  const RING_COLOR = '#3b82f6';

  const FLOOR_Y = H - 80;
  const GLASS_LINE_Y = H - 320;
  const TOP_Y = 40;
  const BUTTONS_Y = H - 182;

  const nozzles = [
    { x: W * 0.18, y: BUTTONS_Y, r: 100, side: 'left',  color: '#40beff', hold: false },
    { x: W * 0.82, y: BUTTONS_Y, r: 100, side: 'right', color: '#ff9a5c', hold: false },
  ];

  // ---------- state ----------
  let rings = [];
  let particles = [];
  let bubbles = [];
  let timeHistory = [];
  let started = false;
  let playing = false;
  let startTime = 0;
  let elapsedMs = 0;
  let landedCount = 0;
  let bestTime = null;
  let t = 0;
  let lastTs = 0;
  let jetEnergy = 0;
  let activePointers = {};
  let fish = [];

  try {
    const v = localStorage.getItem('aqua-rings-best');
    if (v) bestTime = Number(v);
  } catch (e) { /* ignore */ }

  try {
    const v = localStorage.getItem('aqua-rings-time-history');
    if (v) {
      const parsed = JSON.parse(v);
      if (Array.isArray(parsed)) {
        timeHistory = parsed
          .filter((value) => Number.isFinite(value) && value > 0)
          .map((value) => Math.round(value))
          .slice(-HISTORY_LIMIT);
      }
    }
  } catch (e) { /* ignore */ }

  const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
  const rnd = (a, b) => a + Math.random() * (b - a);

  function fmtTime(ms) {
    const s = Math.max(0, ms) / 1000;
    const sec = s % 60;
    const m = Math.floor(s / 60);
    return m > 0 ? m + ':' + String(Math.floor(sec)).padStart(2, '0') + '.' + String(Math.floor((sec % 1) * 10)) : String(Math.floor(sec)) + '.' + String(Math.floor((sec % 1) * 10)) + 's';
  }

  function fmtShort(ms) {
    const s = Math.max(0, ms) / 1000;
    const sec = Math.floor(s);
    const m = Math.floor(sec / 60);
    const remainingSec = sec % 60;
    return m > 0 ? m + 'm' + String(remainingSec) + 's' : sec + 's';
  }

  function saveTimeHistory() {
    try {
      localStorage.setItem('aqua-rings-time-history', JSON.stringify(timeHistory));
    } catch (e) {
      // Storage can be unavailable; the game still works for this session.
    }
  }

  function recordTime(ms) {
    timeHistory.push(Math.round(ms));
    if (timeHistory.length > HISTORY_LIMIT) {
      timeHistory = timeHistory.slice(-HISTORY_LIMIT);
    }
    saveTimeHistory();
  }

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
    const scores = timeHistory;
    const chartGamesEl = document.getElementById('distribution-games');
    const chartPlotEl = document.getElementById('distribution-plot');

    chartGamesEl.textContent = `${scores.length} game${scores.length === 1 ? '' : 's'}`;
    chartPlotEl.innerHTML = '';

    if (!scores.length) {
      chartPlotEl.setAttribute('aria-label', 'Score distribution. No games recorded yet.');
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
    chartPlotEl.classList.toggle('is-dense', bucketTotal > 10);

    for (let bucket = first; bucket <= last; bucket += step) {
      const count = counts.get(bucket) || 0;
      const percent = Math.round((count / total) * 100);

      const column = document.createElement('div');
      column.className = 'chart-col';
      if (bucket === currentBucket) column.classList.add('current');

      const barArea = document.createElement('div');
      barArea.className = 'chart-bar-area';
      barArea.title = `${fmtShort(bucket)}–${fmtShort(bucket + step)}: ${count} game${count === 1 ? '' : 's'} (${percent}%)`;

      if (count > 0) {
        const bar = document.createElement('div');
        bar.className = 'chart-bar';
        bar.style.height = `${Math.max(4, (count / peak) * 100)}%`;

        const label = document.createElement('span');
        label.className = 'chart-bar-label';
        label.textContent = `${percent}%`;
        bar.appendChild(label);

        barArea.appendChild(bar);
        summary.push(`${fmtShort(bucket)} to ${fmtShort(bucket + step)}: ${count} (${percent}%)`);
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
        const tick = document.createElement('span');
        tick.className = 'chart-tick';
        tick.textContent = fmtShort(bucket);
        column.appendChild(tick);
      }

      chartPlotEl.appendChild(column);
      bucketIndex += 1;
    }

    chartPlotEl.setAttribute(
      'aria-label',
      `Score distribution across ${scores.length} game${scores.length === 1 ? '' : 's'}. ${summary.join('. ')}.`,
    );
  }

  function setHold(side, on) {
    for (const n of nozzles) {
      if (n.side === side) {
        n.hold = on;
        if (on && !started) {
          started = true;
          playing = true;
          startTime = performance.now();
        }
        // Silent - no sound effects
      }
    }
  }

  function makeRings() {
    rings = [];
    const colors = ['#ef4444', '#f97316', '#eab308', '#ffffff', '#a855f7'];
    // 5 rings stacked in the middle: 2 at bottom, 2 in middle, 1 on top
    // Reduced spacing by 50% between layers
    for (let i = 0; i < 5; i++) {
      const layer = i < 2 ? 0 : (i < 4 ? 1 : 2);
      const y = FLOOR_Y - RING_R - 15 - layer * (RING_R * 1.1); // 50% reduced spacing
      const x = 540 + (layer === 1 ? 0 : (layer === 0 ? 0 : 0));
      rings.push({
        x,
        y,
        vx: 0,
        vy: 0,
        c: colors[i],
        landed: null,
        stack: 0,
        landing: null, // { targetX, targetY, progress, startX, startY }
      });
    }
    landedCount = 0;
    BASKETS.forEach(b => { b.landed = []; });
  }

  function landRing(ring, basket) {
    if (ring.landed) return;
    ring.landed = basket;
    ring.stack = basket.landed.length;
    basket.landed.push(ring);
    ring.vx = 0;
    ring.vy = 0;
    
    // Position multiple rings in the same basket - 50% more compact
    const stackOffset = ring.stack * 4; // 4px per ring (50% more compact than 8px)
    const targetX = basket.x + (ring.stack % 2 === 0 ? -stackOffset/2 : stackOffset/2);
    const targetY = basket.y + basket.r * 0.4 - ring.stack * 3; // 3px per ring (50% more compact than 6px)
    
    ring.landing = {
      targetX,
      targetY,
      startX: ring.x,
      startY: ring.y,
      progress: 0,
    };

    // count total landed rings across all baskets
    let totalLanded = 0;
    for (const b of BASKETS) {
      totalLanded += b.landed.length;
    }

    if (totalLanded === 5) {
      setTimeout(win, 400);
    }
  }

  function spawnBurst(x, y, color) {
    for (let i = 0; i < 8; i++) {
      const ang = Math.PI * 2 * i / 8;
      particles.push({
        x, y,
        vx: Math.cos(ang) * rnd(120, 280),
        vy: Math.sin(ang) * rnd(120, 280) - 200,
        r: rnd(3, 7),
        life: 1,
        decay: rnd(1.2, 2),
        color,
      });
    }
  }

  function spawnJetSparkles(r) {
    for (let i = 0; i < 2; i++) {
      particles.push({
        x: r.x + rnd(-10, 10), y: r.y,
        r: rnd(2, 5),
        vx: rnd(-60, 60), vy: rnd(-120, -420),
        life: 1, decay: rnd(1.2, 2), color: '#d8f4ff',
      });
    }
  }

  function canvasPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const s = Math.min(rect.width / W, rect.height / H);
    const offX = (rect.width - W * s) / 2;
    const offY = (rect.height - H * s) / 2;
    return {
      x: clamp((clientX - rect.left - offX) / s, 0, W),
      y: clamp((clientY - rect.top - offY) / s, 0, H),
    };
  }

  function sideAt(px, py) {
    for (const n of nozzles) {
      if (Math.hypot(px - n.x, py - n.y) < n.r + 30) return n.side;
    }
    return null;
  }

  // ---------- physics ----------
  const RHO_W = 1.0;
  const RHO_P = 1.39;
  const G_ACC = 294;
  const BUOY_F = RHO_W / RHO_P;
  const SINK_ACC = G_ACC * (1 - BUOY_F);
  const DRAG_K = SINK_ACC / (290 * 290);
  const DRAG_K2 = DRAG_K * 1.4;

  const JET_LIFT = 1200;
  const BLAST = 400;
  const JET_HALF_WIDTH = 380;
  const BROWNIAN = 4500;
  const SWIRL = 3500;
  const SURGE = 2900;
  const TURBULENCE = 1800;

  function waterAt(x, y) {
    let vx = Math.sin(t * 0.9 + x * 0.01) * 130;
    let vy = Math.cos(t * 0.6 + y * 0.002) * 90;
    const e = jetEnergy;
    if (e > 0.01) {
      for (const n of nozzles) {
        if (!n.hold) continue;
        const dx = x - n.x;
        const dy = y - n.y;
        const d = Math.hypot(dx, dy) + 1;
        const fall = 1 / (1 + d * 0.0009);
        const spin = Math.sin(y * 0.004 + t * 0.6 + n.x * 0.002);
        vx += (-dy / d) * SWIRL * fall * e * spin;
        vy += (dx / d) * SWIRL * 0.7 * fall * e * spin;
      }
      vx += Math.sin(t * 1.7 + y * 0.003) * SURGE * e;
      vy += Math.sin(t * 1.3 + x * 0.004 + t * 0.6) * SURGE * 0.5 * e;
    }
    return { vx, vy };
  }

  function inJetColumn(r) {
    for (const n of nozzles) {
      if (!n.hold) continue;
      if (Math.abs(r.x - n.x) < JET_HALF_WIDTH + RING_R * 0.5) return n;
    }
    return null;
  }

  function stepRing(r, dt) {
    if (r.landed) return;

    r.vy += SINK_ACC * dt;

    const w = waterAt(r.x, r.y);
    const rx = r.vx - w.vx;
    const ry = r.vy - w.vy;
    const rmag = Math.hypot(rx, ry);
    r.vx -= DRAG_K * rmag * rx * dt;
    r.vy -= DRAG_K2 * rmag * ry * dt;

    const jet = inJetColumn(r);
    if (jet) {
      r.vy -= JET_LIFT * dt;
      // Push rings outward from the jet center (horizontal only)
      const jetCenter = jet.x;
      const offset = r.x - jetCenter;
      const outward = Math.sign(offset) || 1;
      r.vx += outward * BLAST * dt;
      
      // Prevent downward motion when jets are active
      if (r.vy > 0) r.vy = 0;
      
      if (Math.random() < 0.3) spawnJetSparkles(r);
    }

    const chaos = BROWNIAN * (0.15 + 1.2 * jetEnergy);
    r.vx += rnd(-1, 1) * chaos * dt;
    r.vy += rnd(-1, 1) * chaos * dt;

    r.x += r.vx * dt;
    r.y += r.vy * dt;

    if (r.x < RING_R) { r.x = RING_R; if (r.vx < 0) r.vx = -r.vx * RESTITUTION; }
    if (r.x > W - RING_R) { r.x = W - RING_R; if (r.vx > 0) r.vx = -r.vx * RESTITUTION; }
    if (r.y < TOP_Y) { r.y = TOP_Y; r.vy = 0; }
    if (r.y > GLASS_LINE_Y - RING_R) { r.y = GLASS_LINE_Y - RING_R; r.vy = 0; }

    if (r.y > FLOOR_Y - RING_R) {
      r.y = FLOOR_Y - RING_R;
      if (r.vy > 60) r.vy = -r.vy * RESTITUTION;
      else r.vy = 0;
      r.vx *= 0.96;
    }

    for (const b of BASKETS) {
      const bob = Math.sin(t * 1.3 + b.x * 0.01) * 10;
      const by0 = b.y + bob;
      const bx = r.x - b.x;
      const by = r.y - (by0 + 40);
      const minDist = b.r * 0.95 + 18;
      const dist = Math.hypot(bx, by);
      if (dist < minDist && dist > 0.001) {
        if (Math.abs(bx) > b.r * 0.7 || r.y > by0 + 20) {
          const nx = bx / dist, ny = by / dist;
          r.x = b.x + nx * minDist;
          r.y = by0 + 40 + ny * minDist;
          const dot = r.vx * nx + r.vy * ny;
          r.vx = (r.vx - 2 * dot * nx) * 0.5;
          r.vy = (r.vy - 2 * dot * ny) * 0.5;
        }
      }
    }

    checkCapture(r);
  }

  function checkCapture(r) {
    for (const b of BASKETS) {
      if (r.landed) return;
      const bob = Math.sin(t * 1.3 + b.x * 0.01) * 10;
      const by0 = b.y + bob;
      const dx = Math.abs(r.x - b.x);
      const ringBottom = r.y + RING_R;
      if (dx < b.r * 0.8 && ringBottom > by0 - 6 && ringBottom < by0 + 90 && r.vy >= 0) {
        landRing(r, b);
        return;
      }
    }
  }

  function collideRings() {
    for (let i = 0; i < rings.length; i++) {
      const a = rings[i];
      if (a.landed) continue;
      
      // collide with other rings only
      for (let j = i + 1; j < rings.length; j++) {
        const b = rings[j];
        if (b.landed) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = RING_R * 1.9;
        if (dist < minDist && dist > 0.001) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) / 2;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;
          const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rel < 0) {
            const imp = -(1 + RESTITUTION) * rel / 2;
            a.vx -= imp * nx;
            a.vy -= imp * ny;
            b.vx += imp * nx;
            b.vy += imp * ny;
            if (rel < -140) spawnBurst((a.x + b.x) / 2, (a.y + b.y) / 2, '#dff6ff');
          }
        }
      }
    }
  }

  function stepParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 260 * dt;
      p.life -= dt * p.decay * 0.6;
      if (p.life <= 0 || p.y > H) particles.splice(i, 1);
    }
  }

  function stepBubbles(dt) {
    // spawn bubbles from the nozzles when held
    if (bubbles.length < 16 && Math.random() < dt * 2) {
      const side = Math.random() < 0.5 ? 'left' : 'right';
      const n = nozzles.find(nz => nz.side === side && nz.hold);
      if (n) {
        bubbles.push({
          x: n.x + rnd(-50, 50),
          y: n.y - 20,
          vx: rnd(-80, 80),
          vy: rnd(-200, -100),
          r: rnd(2, 22),
          w: rnd(0.2, 1.6),
        });
      } else {
        bubbles.push({ x: rnd(60, W - 60), y: FLOOR_Y + 20, vx: rnd(-30, 30), vy: rnd(-160, -60), r: rnd(2, 22), w: rnd(0.2, 1.6) });
      }
    }
    
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      
      // bubbles are lighter than water, so they rise quickly
      const w = waterAt(b.x, b.y);
      const rx = b.vx - w.vx;
      const ry = b.vy - w.vy;
      const rmag = Math.hypot(rx, ry);
      
      // bubbles have lower drag than rings (they're smaller and lighter)
      const DRAG_BUBBLE = 0.000020;
      b.vx -= DRAG_BUBBLE * rmag * rx * dt;
      b.vy -= DRAG_BUBBLE * rmag * ry * dt;
      
      // bubbles rise due to buoyancy (slower speed)
      b.vy -= 50 * dt; // slower upward acceleration
      
      // respond to jets like rings do
      const jet = inJetColumn(b);
      if (jet) {
        b.vy -= JET_LIFT * 0.17 * dt; // bubbles get less lift (they're already buoyant)
        const dir = jet.side === 'left' ? 1 : -1;
        b.vx += dir * BLAST * 0.13 * dt; // less lateral force
        b.vx += Math.sin(t * 7 + b.y * 0.02) * 83 * dt; // less wobble
      }
      
      // Brownian motion: bubbles jitter around (less chaos)
      const chaos = 2000 * (0.2 + 1.2 * jetEnergy);
      b.vx += rnd(-1, 1) * chaos * dt;
      b.vy += rnd(-1, 1) * chaos * dt;
      
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      
      // bubbles bounce off walls
      if (b.x < b.r) { b.x = b.r; if (b.vx < 0) b.vx = -b.vx * 0.3; }
      if (b.x > W - b.r) { b.x = W - b.r; if (b.vx > 0) b.vx = -b.vx * 0.3; }
      
      // remove bubbles that reach the top
      if (b.y < TOP_Y) bubbles.splice(i, 1);
    }
  }

  function stepFish(dt) {
    // spawn new fish if needed (min 1, max 3 at a time)
    if (fish.length < 3 && Math.random() < dt * 0.3) {
      const size = rnd(40, 110); // different sizes for distance
      const speed = rnd(30, 90); // horizontal speed
      const y = rnd(10, GLASS_LINE_Y - 10); // vertical position (10px padding at top and glass line)
      const direction = Math.random() < 0.5 ? 1 : -1; // 1 = left to right, -1 = right to left
      const startX = direction === 1 ? -size * 2 : W + size * 2;
      
      fish.push({
        x: startX,
        y,
        size,
        speed,
        direction,
        tailPhase: rnd(0, Math.PI * 2),
      });
    }
    
    // ensure at least 1 fish on screen at all times
    if (fish.length === 0) {
      const size = rnd(30, 80);
      const speed = rnd(30, 90);
      const y = rnd(10, GLASS_LINE_Y - 10);
      const direction = Math.random() < 0.5 ? 1 : -1;
      const startX = direction === 1 ? -size * 2 : W + size * 2;
      
      fish.push({
        x: startX,
        y,
        size,
        speed,
        direction,
        tailPhase: rnd(0, Math.PI * 2),
      });
    }
    
    // move fish
    for (let i = fish.length - 1; i >= 0; i--) {
      const f = fish[i];
      f.x += f.speed * f.direction * dt;
      f.tailPhase += dt * 3;
      
      // remove when off screen
      if (f.direction === 1 && f.x > W + f.size * 2) {
        fish.splice(i, 1);
      } else if (f.direction === -1 && f.x < -f.size * 2) {
        fish.splice(i, 1);
      }
    }
  }

  function drawFish() {
    ctx.save();
    for (const f of fish) {
      const alpha = 0.15 / f.size * 80; // fainter for smaller (farther) fish
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#0a1f2e';
      
      // mirror fish based on direction so tail is always on the trailing side
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.scale(f.direction, 1);
      
      ctx.beginPath();
      ctx.ellipse(0, 0, f.size, f.size * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
      
      // tail
      const tailX = -f.size * 0.8;
      const tailY = Math.sin(f.tailPhase) * f.size * 0.15;
      ctx.beginPath();
      ctx.moveTo(tailX, 0);
      ctx.lineTo(tailX - f.size * 0.3, tailY - f.size * 0.2);
      ctx.lineTo(tailX - f.size * 0.3, tailY + f.size * 0.2);
      ctx.closePath();
      ctx.fill();
      
      ctx.restore();
    }
    ctx.restore();
  }

  function drawGlassLine() {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 4]);
    ctx.beginPath();
    ctx.moveTo(0, GLASS_LINE_Y);
    ctx.lineTo(W, GLASS_LINE_Y);
    ctx.stroke();
    ctx.setLineDash([]);
    
    // Add subtle glow
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, GLASS_LINE_Y);
    ctx.lineTo(W, GLASS_LINE_Y);
    ctx.stroke();
    ctx.restore();
  }

  function drawUnderwater() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1a6bb8');
    g.addColorStop(0.5, '#2d8fd4');
    g.addColorStop(1, '#1e7cc4');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  function drawBubbles() {
    ctx.save();
    for (const b of bubbles) {
      ctx.globalAlpha = 0.25 + b.w * 0.45;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBasket(b) {
    const bob = Math.sin(t * 1.3 + b.x * 0.01) * 10;
    const y = b.y + bob;
    ctx.save();
    ctx.translate(b.x, y);
    ctx.beginPath();
    ctx.moveTo(-b.r, 0);
    ctx.quadraticCurveTo(-b.r * 1.05, b.r * 1.4, 0, b.r * 1.55);
    ctx.quadraticCurveTo(b.r * 1.05, b.r * 1.4, b.r, 0);
    ctx.closePath();
    ctx.fillStyle = '#f7c873';
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#b97c2e';
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.5;
    for (let i = 1; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(-b.r + i * 9, i * b.r * 0.55);
      ctx.quadraticCurveTo(0, i * b.r * 0.55 + 8, b.r - i * 9, i * b.r * 0.55);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, b.r, 8, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#e8a33d';
    ctx.fill();
    ctx.strokeStyle = '#b97c2e';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
  }

  function drawRingShape(r, x, y) {
    // outer border (black, thicker)
    ctx.beginPath();
    ctx.arc(x, y, RING_R, 0, Math.PI * 2);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 18.7; // 17 * 1.1
    ctx.globalAlpha = 0.5;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // main ring stroke
    ctx.beginPath();
    ctx.arc(x, y, RING_R, 0, Math.PI * 2);
    ctx.strokeStyle = r.c;
    ctx.lineWidth = 11; // 10 * 1.1
    ctx.stroke();

    // inner border (black, thinner, semi-transparent)
    ctx.beginPath();
    ctx.arc(x, y, RING_R - 6.6, 0, Math.PI * 2); // 6 * 1.1
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3.3; // 3 * 1.1
    ctx.globalAlpha = 0.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawRing(r) {
    if (r.landed) {
      // Animate the ring moving into position in the basket
      if (r.landing) {
        r.landing.progress = Math.min(1, r.landing.progress + 0.08);
        const ease = r.landing.progress < 0.5
          ? 2 * r.landing.progress * r.landing.progress
          : 1 - Math.pow(-2 * r.landing.progress + 2, 2) / 2;
        
        const bob = Math.sin(t * 1.3 + r.landed.x * 0.01) * 10;
        const targetY = r.landing.targetY + bob + r.landed.r * 0.4 - r.stack * (RING_R * 0.575); // 50% tighter stacking
        
        const currentX = r.landing.startX + (r.landing.targetX - r.landing.startX) * ease;
        const currentY = r.landing.startY + (targetY - r.landing.startY) * ease;
        
        drawRingShape(r, currentX, currentY);
        
        if (r.landing.progress >= 1) {
          r.landing = null; // Animation complete
        }
      } else {
        // Ring is fully landed, just bobbing
        const b = r.landed;
        const bob = Math.sin(t * 1.3 + b.x * 0.01) * 10;
        const stackY = b.y + bob + b.r * 0.4 - r.stack * (RING_R * 1.15);
        drawRingShape(r, b.x, stackY);
      }
      return;
    }
    drawRingShape(r, r.x, r.y);
  }

  function drawNozzle(n) {
    const pressed = n.hold;
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.translate(n.x, n.y);
    ctx.scale(pressed ? 0.86 : 1, pressed ? 0.86 : 1);
    ctx.beginPath();
    ctx.arc(0, 0, n.r, 0, Math.PI * 2);
    ctx.fillStyle = pressed ? '#0b2e4d' : '#0d3a61';
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.strokeStyle = pressed ? '#9fe3ff' : n.color;
    ctx.stroke();
    if (pressed) {
      ctx.beginPath();
      ctx.arc(0, 0, n.r * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fill();
    }
    ctx.restore();
    if (n.hold) {
      ctx.save();
      const gusts = 8;
      for (let i = 0; i < gusts; i++) {
        const phase = (t * 0.6 + i / gusts) % 1; // half speed
        // Compress the vertical travel to the bottom 60% of the screen
        const travelHeight = (n.y - TOP_Y) * 0.7;
        const gy = n.y - 40 - phase * travelHeight;
        const pulse = Math.sin(phase * Math.PI);
        const spread = 18 + phase * 64; // 2x wider at the top
        
        // Add natural wobble that increases with height
        const wobbleSpeed = 2.8 + i * 0.4;
        const wobbleRange = 6 + phase * 14;
        const wobble = Math.sin(t * wobbleSpeed + i * 1.6) * wobbleRange;
        const wobble2 = Math.sin(t * wobbleSpeed * 1.3 + i * 2.1 + phase * 3) * (3 + phase * 8);
        
        const outward = (n.side === 'left' ? -1 : 1) * phase * 22;
        const x = n.x + wobble + outward + wobble2 * 0.4;
        
        ctx.globalAlpha = 0.3 * pulse;
        ctx.fillStyle = '#dff6ff';
        ctx.beginPath();
        ctx.ellipse(x, gy, spread, 7 + pulse * 9, 0, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.globalAlpha = 0.25 * pulse;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(x + wobble2 * 0.2, gy + 4, spread * 0.42, 5 + pulse * 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function loop(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    t += dt;

    let held = 0;
    for (const n of nozzles) if (n.hold) held++;
    const targetE = held / nozzles.length;
    jetEnergy += (targetE - jetEnergy) * Math.min(1, dt * 2.5);

    if (playing) {
      elapsedMs = performance.now() - startTime;
      hudTime.textContent = fmtTime(elapsedMs);
    }

    stepBubbles(dt);
    stepFish(dt);
    stepParticles(dt);
    for (const r of rings) stepRing(r, dt);
    collideRings();

    ctx.clearRect(0, 0, W, H);
    drawUnderwater();
    drawFish();
    drawBubbles();
    BASKETS.forEach(drawBasket);
    rings.forEach(drawRing);
    drawGlassLine();
    nozzles.forEach(drawNozzle);
    drawParticles();
    requestAnimationFrame(loop);
  }

  function resetGame() {
    removeConfetti();
    makeRings();
    started = false;
    playing = false;
    elapsedMs = 0;
    
    // Show HUD elements when game resets
    document.querySelector('.hud').classList.remove('hidden');
    document.querySelectorAll('.nozzle-container').forEach(n => n.style.display = 'flex');
    
    hudTime.textContent = fmtTime(0);
  }

  function win() {
    playing = false;
    const ms = elapsedMs;
    const previousBest = bestTime;
    const better = previousBest === null || ms < previousBest;
    const showConfetti = better && previousBest !== null;
    if (better) {
      bestTime = ms;
      try { localStorage.setItem('aqua-rings-best', String(ms)); } catch (e) {}
    }

    recordTime(ms);

    document.getElementById('win-title').textContent = 'Complete!';
    document.getElementById('win-time').textContent = fmtShort(ms);
    document.getElementById('win-best').textContent = bestTime === null ? '—' : fmtShort(bestTime);
    renderScoreDistribution(ms);
    
    // Hide HUD elements when game over screen appears
    document.querySelector('.hud').classList.add('hidden');
    document.querySelectorAll('.nozzle-container').forEach(n => n.style.display = 'none');
    
    document.getElementById('win-overlay').classList.remove('hidden');
    if (showConfetti) launchConfetti();
    liveRegion.textContent = 'Complete! All rings landed in ' + fmtShort(ms);
  }

  function launchConfetti() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const colors = ['#e8c77a', '#f7e2ad', '#c0392b', '#27ae60', '#3b82f6', '#e91e63', '#f39c12'];
    const confettiCount = 70;

    for (let i = 0; i < confettiCount; i += 1) {
      const confetti = document.createElement('div');
      confetti.className = 'confetti';
      confetti.style.left = `${Math.random() * 100}vw`;
      confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
      confetti.style.transform = `rotate(${Math.random() * 360}deg)`;
      confetti.style.animationDelay = `${Math.random() * 0.5}s`;
      confetti.style.animationDuration = `${2 + Math.random() * 2}s`;
      const size = 6 + Math.random() * 8;
      confetti.style.width = `${size}px`;
      confetti.style.height = `${size}px`;
      confetti.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
      document.body.appendChild(confetti);

      window.setTimeout(() => confetti.remove(), 4200);
    }
  }

  function removeConfetti() {
    document.querySelectorAll('.confetti').forEach((el) => el.remove());
  }

  // ---------- init ----------
  function init() {
    makeRings();
    hudTime.textContent = fmtTime(0);

    document.getElementById('play-again-btn').addEventListener('click', () => {
      document.getElementById('win-overlay').classList.add('hidden');
      resetGame();
    });

    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const pt = canvasPoint(e.clientX, e.clientY);
      const side = sideAt(pt.x, pt.y);
      if (side) {
        activePointers[e.pointerId] = side;
        setHold(side, true);
        if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
      }
    });

    canvas.addEventListener('pointerup', (e) => {
      e.preventDefault();
      const side = activePointers[e.pointerId];
      if (side) {
        setHold(side, false);
        delete activePointers[e.pointerId];
      }
    });

    canvas.addEventListener('pointerleave', (e) => {
      const side = activePointers[e.pointerId];
      if (side) {
        setHold(side, false);
        delete activePointers[e.pointerId];
      }
    });

    canvas.addEventListener('pointercancel', (e) => {
      const side = activePointers[e.pointerId];
      if (side) {
        setHold(side, false);
        delete activePointers[e.pointerId];
      }
    });

    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('selectstart', (e) => e.preventDefault());
    document.addEventListener('dragstart', (e) => e.preventDefault());

    // Prevent Firefox Mobile from showing "Find in Page" on rapid taps
    let lastTouchEnd = 0;
    document.addEventListener('touchend', (e) => {
      const now = Date.now();
      if (now - lastTouchEnd <= 300) {
        e.preventDefault();
      }
      lastTouchEnd = now;
    }, false);

    requestAnimationFrame(loop);
  }

  init();
  requestAnimationFrame(loop);
})();