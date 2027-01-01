/* Getting Over It — a hand-built HTML5 physics climb. No libraries, no images. */
(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // DOM
  // ---------------------------------------------------------------------------
  const canvas = document.getElementById('game');
  let ctx = canvas.getContext('2d', { alpha: false });
  const shell = document.getElementById('game-shell');
  const ui = {
    startOverlay: document.getElementById('start-overlay'),
    pauseOverlay: document.getElementById('pause-overlay'),
    winOverlay: document.getElementById('win-overlay'),
    startBtn: document.getElementById('start-btn'),
    resumeBtn: document.getElementById('resume-btn'),
    restartBtn: document.getElementById('restart-btn'),
    playAgainBtn: document.getElementById('play-again-btn'),
    winTime: document.getElementById('win-time'),
    winFalls: document.getElementById('win-falls'),
    winElevation: document.getElementById('win-elevation'),
    winBest: document.getElementById('win-best'),
  };

  // ---------------------------------------------------------------------------
  // Math helpers
  // ---------------------------------------------------------------------------
  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
  const smoothstep = (t) => t * t * (3 - 2 * t);
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const fract = (n) => n - Math.floor(n);
  const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const rgb = (a, b, t) =>
    `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
  const rgba = (a, b, t, alpha) =>
    `rgba(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))},${alpha})`;
  function seeded(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  // ---------------------------------------------------------------------------
  // World constants
  // ---------------------------------------------------------------------------
  const START_X = 1500;
  const GROUND_Y = 300;
  // Top of the highest authentic platform built so far (the chimney exit rock).
  const PEAK_Y = -1840;
  const BODY_R = 34;
  const HAMMER_R = 20;
  const ROD_LEN = 236;
  const ANCHOR_Y = -38;
  // The hammer is a rigid object of constant size, gripped at two fixed
  // points on its shaft. The hands never slide along it: only the two arms
  // fold and extend at the shoulders and elbows.
  const HAMMER_LEN = 152;
  const GRIP_TO_HEAD = 128;        // fixed grip-centre to hammer-head distance
  const BUTT_BACK = HAMMER_LEN - GRIP_TO_HEAD;
  const HAND_GAP = 22;             // fixed spacing between the two hands
  const ARM_UPPER = 34;
  const ARM_FORE = 38;
  const ARM_REACH = ARM_UPPER + ARM_FORE;
  const GRAVITY = 1750;
  const FIXED_DT = 1 / 120;
  const START_CENTER_Y = GROUND_Y - BODY_R;
  const TOTAL_ELEV = START_CENTER_Y - (PEAK_Y - BODY_R);
  const M_PER_PX = 0.125;
  const WORLD_LEFT = 0;
  const WORLD_RIGHT = 3200;
  const CAMERA_Y_MIN = PEAK_Y - 560;
  const GOAL = { x: 2826, y: PEAK_Y - 62, r: 88 };

  const STORAGE_KEY = 'arcade-studio-getting-over-it-best-v1';

  // Platform route: [center x, top y, width, thickness, style, tilt, ...]
  //
  // Tiers 1-10 are the faithfully rebuilt opening of the real game:
  //   1  the big pale boulder on top of the first rock pile ("Devil's Bottom")
  //   2  the rooted yellow boulder wedged above the paddle rock
  //   3  the roof of the green-and-cream striped hut
  //   4  the first grey-green boulder of the stack above the hut
  //   5  the barrel shelf jutting out of the grey-green tower
  //   6  the mossy flower shelf above the barrels
  //   7  the small levitating slab ledge near the top of the tower
  //   8  the pale cap boulder that crowns the tower
  //   9  the small rock at the foot of the Devil's Chimney
  //   10 the top of the pale left wall, the tree-topped exit from the chimney
  // Nothing above the chimney exit exists yet; the next section (the
  // construction site at the start of Stage 2) will be added in a later pass.
  const PLATFORM_DEFS = [
    [1870, -78, 56, 26, 'moundtop', 0],
    [2396, -96, 68, 44, 'rootedrock', 0],
    [2532, -186, 148, 84, 'hut', 0.3],
    [2650, -372, 170, 52, 'bouldergrey', 0.06],
    [2570, -560, 190, 34, 'towertable', -0.055],
    [2625, -742, 165, 40, 'towerflower', 0.045],
    [2655, -906, 122, 24, 'towerslab', -0.05],
    [2725, -1085, 158, 54, 'towercap', 0.035],
    [3005, -1270, 120, 42, 'chimneyfoot', 0.04],
    [2826, -1840, 136, 48, 'chimneyexit', -0.035],
  ];

  const AUTH_PLATFORM_STYLES = new Set([
    'moundtop', 'rootedrock', 'hut', 'bouldergrey',
    'towertable', 'towerflower', 'towerslab', 'towercap',
    'chimneyfoot', 'chimneyexit',
  ]);

  const platforms = PLATFORM_DEFS.map((d, i) => {
    const p = { x: d[0], y: d[1], w: d[2], t: d[3], style: d[4], tilt: d[5], tier: i + 1 };
    const cs = Math.cos(p.tilt);
    const sn = Math.sin(p.tilt);
    const corners = [
      [-p.w / 2, 0],
      [p.w / 2, 0],
      [p.w / 2, p.t],
      [-p.w / 2, p.t],
    ].map(([lx, ly]) => ({ x: p.x + lx * cs - ly * sn, y: p.y + lx * sn + ly * cs }));
    p.pts = corners;
    p.solid = { pts: corners, tier: p.tier, platform: p, style: p.style };
    return p;
  });

  const baseSolid = {
    pts: [
      { x: -400, y: GROUND_Y },
      { x: 3600, y: GROUND_Y },
      { x: 3600, y: 1300 },
      { x: -400, y: 1300 },
    ],
    tier: 0,
    style: 'ground',
  };
  // Authentic opening silhouettes, shared by collision and artwork so the
  // hand-built diorama and its physics can never drift apart.
  const OPENING_SHAPES = {
    // far-left dark outcrop with ferns (decor, solid so the player can stand on it)
    fernRock: [[1128, 306], [1136, 262], [1152, 250], [1238, 246], [1294, 258], [1316, 282], [1322, 306]],
    // trunk of the tree right beside the starting slab
    startTree: [[1384, 306], [1378, -24], [1390, -24], [1400, 306]],

    // --- first rock pile ("Devil's Bottom") ---
    moundFoot: [[1552, 306], [1568, 258], [1612, 230], [1664, 246], [1686, 306]],
    moundYellowL: [[1608, 306], [1618, 204], [1654, 170], [1702, 180], [1730, 226], [1722, 306]],
    moundYellowM: [[1682, 306], [1700, 214], [1736, 146], [1790, 118], [1830, 142], [1838, 226], [1806, 306]],
    moundYellowR: [[1806, 306], [1824, 162], [1852, 86], [1894, 72], [1916, 128], [1906, 226], [1872, 306]],
    moundFront: [[1628, 300], [1642, 232], [1684, 206], [1724, 224], [1718, 300]],
    greyBlock: [[1622, 178], [1636, 136], [1708, 124], [1738, 152], [1704, 184]],
    greySlab: [[1676, 160], [1700, 96], [1742, 44], [1774, 52], [1776, 92], [1746, 140], [1712, 170]],
    bigBoulder: [[1784, 96], [1800, 22], [1830, -56], [1848, -82], [1892, -82], [1914, -44], [1918, 18], [1894, 90], [1840, 116]],
    boat: [[1588, 300], [1598, 268], [1716, 248], [1846, 228], [1852, 244], [1820, 284], [1742, 306], [1604, 308]],

    // --- orange-paddle cliff ---
    cliffFoot: [[2222, 306], [2240, 266], [2282, 248], [2312, 264], [2320, 306]],
    cliffLowerL: [[2248, 306], [2262, 252], [2302, 228], [2350, 246], [2362, 306]],
    cliffLowerM: [[2310, 306], [2322, 214], [2360, 160], [2412, 150], [2444, 190], [2442, 262], [2412, 306]],
    cliffOlive: [[2282, 306], [2292, 264], [2332, 248], [2362, 266], [2352, 306]],
    cliffTower: [[2400, 306], [2412, 176], [2444, 80], [2488, 10], [2536, 16], [2568, 88], [2540, 198], [2490, 306]],
    paddleRock: [[2272, 184], [2282, 102], [2304, 58], [2324, 44], [2382, 44], [2410, 62], [2418, 110], [2400, 158], [2356, 186], [2306, 194]],
    rootedBoulder: [[2318, 12], [2334, -52], [2360, -82], [2382, -93], [2424, -93], [2446, -80], [2462, -44], [2452, 8], [2406, 36], [2350, 32]],

    // --- grey-green stack above and behind the cliff ---
    stackFoot: [[2538, 168], [2552, 78], [2588, 14], [2636, 40], [2648, 124], [2598, 176]],
    stackLowL: [[2566, 148], [2578, 44], [2612, -42], [2672, -70], [2732, -56], [2764, 18], [2748, 112], [2680, 146]],
    stackLowR: [[2736, 134], [2758, 30], [2806, -46], [2874, -32], [2914, 46], [2896, 122], [2836, 156]],
    stackLeft: [[2596, -112], [2612, -180], [2656, -220], [2708, -208], [2732, -156], [2720, -100], [2668, -74], [2612, -78]],
    stackMid: [[2678, -64], [2704, -150], [2762, -198], [2834, -182], [2870, -118], [2854, -40], [2792, 6], [2716, -2]],
    stackDark: [[2508, -196], [2538, -266], [2598, -304], [2668, -294], [2706, -242], [2690, -186], [2630, -158], [2562, -162]],
    stackBig: [[2718, -226], [2756, -314], [2824, -372], [2902, -366], [2946, -298], [2936, -218], [2884, -160], [2808, -150], [2752, -176]],
    stackTopDark: [[2786, -388], [2818, -432], [2880, -446], [2924, -414], [2916, -370], [2864, -350], [2812, -358]],
    stackLedge: [[2548, -344], [2568, -382], [2624, -400], [2700, -394], [2742, -356], [2732, -314], [2690, -292], [2612, -292], [2562, -312]],
  };

  // Grey-green rock tower that carries the climb up from the stack. The four
  // playable ledges are the tiers 5-8 platforms; these blocks are the tower
  // itself, painted into the baked diorama behind them.
  const TOWER_SHAPES = {
    twFoot: [[2770, -352], [2784, -448], [2814, -490], [2866, -504], [2912, -476], [2934, -410], [2918, -350], [2842, -340]],
    twCoreL: [[2606, -514], [2620, -596], [2652, -654], [2716, -674], [2758, -626], [2764, -548], [2736, -488], [2652, -460]],
    twCoreR: [[2718, -530], [2752, -652], [2816, -744], [2904, -770], [2976, -720], [2998, -624], [2962, -512], [2892, -424], [2800, -418], [2742, -462]],
    twRightMid: [[2852, -756], [2886, -858], [2950, -920], [3024, -916], [3068, -848], [3054, -760], [2998, -706], [2916, -694]],
    twCoreMid: [[2650, -712], [2680, -826], [2740, -892], [2812, -880], [2846, -794], [2812, -708], [2744, -664], [2676, -668]],
    twPrismA: [[2728, -882], [2772, -1000], [2842, -1052], [2906, -1034], [2926, -944], [2884, -852], [2806, -818]],
    twPrismB: [[2898, -884], [2936, -1000], [3002, -1058], [3064, -1028], [3072, -930], [3024, -846], [2952, -828]],
    twBackR: [[3008, -1010], [3052, -1124], [3132, -1188], [3214, -1152], [3238, -1044], [3192, -936], [3104, -914]],
    twTopR: [[3088, -1170], [3124, -1256], [3196, -1302], [3262, -1272], [3274, -1186], [3228, -1108], [3150, -1098]],
    twBirdBody: [[2368, -986], [2392, -1058], [2448, -1104], [2508, -1108], [2556, -1082], [2578, -1044], [2548, -1010], [2500, -988], [2456, -962], [2408, -952]],
    twBirdBeak: [[2504, -1088], [2642, -1028], [2620, -1000], [2548, -1002], [2488, -1044]],
  };

  // Devil's Chimney: the slot the player climbs between the tree-topped pale
  // rock on the left and the dark boulder on the right. Both walls carry a few
  // small ledges; the two lamp shelves are the middle pair. The polygons are
  // shared by collision and artwork.
  const CHIMNEY_SHAPES = {
    // dark recessed rock at the back of the slot (scenic only) so the shaft
    // reads as a deep cave mouth rather than a cut-out against the sky
    chBack: [
      [2868, -1826], [2990, -1848], [3102, -1840], [3102, -1240],
      [3070, -1200], [2990, -1190], [2930, -1230], [2896, -1300],
      [2910, -1340], [2898, -1480], [2884, -1640], [2876, -1750],
    ],
    // Slot face from the bottom up: bottom lip -> L1 shelf -> L2 shelf (the
    // upper lamp sits on L2) -> overhang under the exit rim.
    chLeft: [
      [2722, -1832], [2760, -1840], [2894, -1838], [2904, -1822],
      [2894, -1800], [2894, -1745], [2898, -1640], [2950, -1640],
      [2950, -1618], [2908, -1610], [2934, -1462], [2980, -1462],
      [2980, -1440], [2938, -1436], [2948, -1360], [2898, -1360],
      [2852, -1404], [2798, -1510], [2752, -1630], [2722, -1740],
      [2712, -1800],
    ],
    // Slot face from the top down: top corner -> R3 shelf -> R2 shelf (the
    // lower lamp sits on R2) -> R1 shelf -> bottom bulge.
    chRight: [
      [3018, -1850], [3044, -1888], [3112, -1896], [3172, -1872],
      [3212, -1810], [3234, -1730], [3252, -1640], [3257, -1540],
      [3244, -1440], [3214, -1350], [3188, -1290], [3142, -1235],
      [3088, -1202], [3062, -1232], [3072, -1300], [3076, -1346],
      [3020, -1352], [3020, -1370], [3070, -1370], [3070, -1404],
      [3056, -1520], [2996, -1528], [2996, -1548], [3048, -1548],
      [3046, -1584], [3030, -1714], [2974, -1720], [2974, -1734],
      [3026, -1734], [3024, -1766], [3022, -1820],
    ],
  };

  function makeAuthSolid(points, tier, name) {
    return {
      pts: points.map(([x, y]) => ({ x, y })),
      tier,
      style: 'auth-' + name,
      auth: name,
    };
  }

  const AUTH_SOLIDS = [
    ['fernRock', 0],
    ['startTree', 0],
    // Devil's Bottom
    ['moundFoot', 1], ['moundYellowL', 1], ['moundYellowM', 1], ['moundYellowR', 1],
    ['moundFront', 1], ['greyBlock', 1], ['greySlab', 1], ['bigBoulder', 1], ['boat', 1],
    // Orange-paddle cliff
    ['cliffFoot', 2], ['cliffLowerL', 2], ['cliffLowerM', 2], ['cliffOlive', 2],
    ['cliffTower', 2], ['paddleRock', 2], ['rootedBoulder', 2],
    // Grey-green stack
    ['stackFoot', 4], ['stackLowL', 4], ['stackLowR', 4], ['stackLeft', 4], ['stackMid', 4],
    ['stackDark', 4], ['stackBig', 4], ['stackTopDark', 4], ['stackLedge', 4],
  ].map(([name, tier]) => makeAuthSolid(OPENING_SHAPES[name], tier, name));
  // Tower blocks the hammer can catch on. The blocks that sit directly behind
  // the tower ledges stay scenic so they can never crowd a standing spot.
  const TOWER_SOLIDS = [
    ['twFoot', 5], ['twCoreR', 5], ['twRightMid', 6],
    ['twBirdBody', 7], ['twBirdBeak', 7], ['twBackR', 8], ['twTopR', 8],
  ].map(([name, tier]) => makeAuthSolid(TOWER_SHAPES[name], tier, name));

  const CHIMNEY_SOLIDS = [
    ['chLeft', 9], ['chRight', 9],
  ].map(([name, tier]) => makeAuthSolid(CHIMNEY_SHAPES[name], tier, name));

  // Decorative sticks/pipes that should be collidable
  const STICK_PIPE_SOLIDS = [
    {
      pts: [
        { x: 1702, y: 92 },
        { x: 1624, y: 36 },
        { x: 1624, y: 42 },
        { x: 1702, y: 98 },
      ],
      tier: 1,
      style: 'stick-mound',
    },
    {
      pts: [
        { x: 2463, y: -527 },
        { x: 2627, y: -483 },
        { x: 2627, y: -461 },
        { x: 2463, y: -505 },
      ],
      tier: 5,
      style: 'pipe',
    },
    {
      pts: [
        { x: 2286, y: -26 },
        { x: 2488, y: -8 },
        { x: 2488, y: 2 },
        { x: 2286, y: -16 },
      ],
      tier: 4,
      style: 'branch',
    },
  ];

  const solids = [baseSolid, ...platforms.map((p) => p.solid), ...AUTH_SOLIDS, ...TOWER_SOLIDS, ...CHIMNEY_SOLIDS, ...STICK_PIPE_SOLIDS];

  // The mountain massif behind the route. Purely scenic; all physics is on the
  // base and the ledges above.
  const CRAG = [
    [250, 420], [430, 330], [610, 190], [690, 40], [625, -100], [560, -220], [650, -340],
    [725, -480], [690, -620], [790, -760], [865, -910], [1010, -1020], [1110, -1170],
    [1220, -1330], [1370, -1440], [1450, -1610], [1345, -1780], [1420, -1950], [1325, -2120],
    [1260, -2290], [1360, -2450], [1520, -2610], [1630, -2800], [1675, -2965], [1685, -3115],
    [1740, -3220], [1800, -3110], [1875, -2960], [2005, -2835], [2085, -2665], [2030, -2485],
    [2150, -2305], [2140, -2125], [2225, -1975], [2190, -1805], [2245, -1625], [2330, -1495],
    [2300, -1325], [2195, -1195], [2215, -1025], [2075, -875], [2045, -705], [1905, -565],
    [1960, -415], [1900, -255], [1810, -95], [1920, 60], [2080, 175], [2580, 340], [2760, 600],
    [200, 900],
  ].map(([x, y]) => ({ x, y }));

  // ---------------------------------------------------------------------------
  // Particles
  // ---------------------------------------------------------------------------
  const particles = [];
  let simTime = 0;

  function addParticle(p) {
    if (particles.length > 420) particles.shift();
    particles.push(p);
  }

  function spawnDust(x, y, count, force, nx = 0, ny = -1, palette = 'earth') {
    const colors = palette === 'gold'
      ? ['255,220,140', '255,190,95', '255,245,210']
      : palette === 'wood'
        ? ['214,164,112', '166,112,70', '236,195,146']
        : ['206,168,130', '156,120,94', '236,206,170'];
    for (let i = 0; i < count; i++) {
      const spread = rand(-1, 1);
      const speed = force * rand(0.12, 0.65);
      const life = rand(0.35, 0.9);
      addParticle({
        type: 'dust',
        x: x + rand(-6, 6),
        y: y + rand(-5, 5),
        vx: nx * speed * 0.55 + spread * speed * 0.65 + rand(-20, 20),
        vy: ny * speed * 0.4 - rand(10, 55),
        life,
        maxLife: life,
        size: rand(3, 8),
        grow: rand(12, 26),
        color: pick(colors),
        gravity: -20,
        drag: 2.2,
      });
    }
  }

  function spawnSparks(x, y, count, force, nx = 0, ny = -1) {
    for (let i = 0; i < count; i++) {
      const a = Math.atan2(ny, nx) + rand(-1.3, 1.3);
      const sp = force * rand(0.25, 0.85);
      const life = rand(0.18, 0.5);
      addParticle({
        type: 'spark',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - rand(10, 70),
        life,
        maxLife: life,
        size: rand(1.2, 2.8),
        gravity: 780,
        drag: 0.8,
      });
    }
  }

  function spawnSweat(x, y, vx = 0, vy = 0) {
    const life = rand(0.35, 0.6);
    addParticle({
      type: 'sweat',
      x,
      y,
      vx: vx + rand(-50, 50),
      vy: vy - rand(40, 110),
      life,
      maxLife: life,
      size: rand(2, 3.4),
      gravity: 900,
      drag: 0.3,
    });
  }

  function spawnConfetti(x, y, count = 80) {
    const colors = ['#ffd166', '#ff8c42', '#f45b69', '#7bdff2', '#f7f3e8', '#b8e986'];
    for (let i = 0; i < count; i++) {
      const a = rand(-Math.PI, 0);
      const sp = rand(180, 780);
      const life = rand(1.6, 3.4);
      addParticle({
        type: 'confetti',
        x: x + rand(-16, 16),
        y: y + rand(-12, 12),
        vx: Math.cos(a) * sp * rand(0.45, 1.1),
        vy: Math.sin(a) * sp,
        life,
        maxLife: life,
        size: rand(4, 8),
        rot: rand(TAU),
        vr: rand(-12, 12),
        color: pick(colors),
        gravity: 420,
        drag: 0.9,
        flutter: rand(0.5, 1.6),
      });
    }
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      const drag = Math.exp(-(p.drag || 0) * dt);
      p.vx *= drag;
      p.vy = p.vy * drag + (p.gravity || 0) * dt;
      if (p.type === 'confetti') {
        p.vx += Math.sin(simTime * p.flutter * 6 + p.rot) * 110 * dt;
        p.rot += p.vr * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.type === 'dust') p.size += p.grow * dt;
    }
  }

  // ---------------------------------------------------------------------------
  // Physics — two weighted particles (the man in his cauldron, and the hammer
  // head) joined by a rigid rod, solved with position-based dynamics.
  // ---------------------------------------------------------------------------
  const body = { x: 0, y: 0, vx: 0, vy: 0 };
  const hammer = { x: 0, y: 0, vx: 0, vy: 0 };
  const aim = { x: 0, y: 0, active: false };
  const INV_BODY = 1 / 4.2;
  const INV_HAMMER = 1 / 1.25;
  const BODY_FRICTION = 10;
  const HAMMER_FRICTION = 25;
  let impactCooldownBody = 0;
  let impactCooldownHammer = 0;
  let targetVelocity = { x: 0, y: 0 };

  // Variable-length hammer arm. In the air the hammer follows the cursor
  // without ever moving the cauldron; only a hammer hooked onto an upward
  // surface can pull or push the cauldron.
  const ARM_PULL_K = 24;       // winch acceleration per pixel of error
  const ARM_E_CAP = 240;       // cap on winch error (px) so yanks stay smooth
  const ARM_DRAG = 3.2;        // velocity damping while hooked
  const ARM_MAX_SPEED = 900;   // px/s while pulling on the arm
  const BODY_MAX_SPEED = 1900; // px/s in free flight
  const ARM_RELEASE_EPS = 3;   // cursor pixels past the head needed to let go
  const arm = { grabbed: false, gx: 0, gy: 0, gnx: 0, gny: -1, gsolid: null };
  // Last rendered hammer angle, used to keep the fixed grip's IK branch
  // continuous when the hammer is pulled close to the body.
  let hammerVisualAngle = -0.86;

  function resetArm() {
    arm.grabbed = false;
    arm.gx = 0;
    arm.gy = 0;
    arm.gnx = 0;
    arm.gny = -1;
    arm.gsolid = null;
  }

  function anchorPoint() {
    return { x: body.x, y: body.y + ANCHOR_Y };
  }

  function resetPlayer() {
    body.x = START_X;
    body.y = START_CENTER_Y;
    body.vx = 0;
    body.vy = 0;
    const a = anchorPoint();
    const ang = -0.86;
    hammer.x = a.x + Math.cos(ang) * ROD_LEN;
    hammer.y = a.y + Math.sin(ang) * ROD_LEN;
    hammer.vx = 0;
    hammer.vy = 0;
    hammerVisualAngle = ang;
    aim.x = hammer.x;
    aim.y = hammer.y;
    aim.active = false;
    particles.length = 0;
    targetVelocity.x = 0;
    targetVelocity.y = 0;
    impactCooldownBody = 0;
    impactCooldownHammer = 0;
    resetArm();
  }

  function aimAtWorld(wx, wy) {
    // Unlike the hammer, the cursor is not limited by the rod's length. When
    // the cursor sits beyond reach, the taut rod pulls the cauldron after it.
    targetVelocity.x = wx - aim.x;
    targetVelocity.y = wy - aim.y;
    aim.x = wx;
    aim.y = wy;
    aim.active = true;
  }

  // Closest point / containment test for a circle and a convex polygon.
  function circleVsPoly(cx, cy, r, pts) {
    let minD2 = Infinity;
    let qx = 0;
    let qy = 0;
    let bi = 0;
    let inside = false;
    const n = pts.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = pts[j].x;
      const ay = pts[j].y;
      const bx = pts[i].x;
      const by = pts[i].y;
      const ex = bx - ax;
      const ey = by - ay;
      const len2 = ex * ex + ey * ey || 1;
      let t = ((cx - ax) * ex + (cy - ay) * ey) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + ex * t;
      const py = ay + ey * t;
      const dx = cx - px;
      const dy = cy - py;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD2) {
        minD2 = d2;
        qx = px;
        qy = py;
        bi = i;
      }
      if ((ay > cy) !== (by > cy) && cx < ((bx - ax) * (cy - ay)) / (by - ay) + ax) {
        inside = !inside;
      }
    }
    let d = Math.sqrt(minD2);
    if (inside) {
      let nx;
      let ny;
      if (d > 1e-5) {
        nx = (qx - cx) / d;
        ny = (qy - cy) / d;
      } else {
        const p1 = pts[(bi + n - 1) % n];
        const p2 = pts[bi];
        const ex = p2.x - p1.x;
        const ey = p2.y - p1.y;
        const el = Math.hypot(ex, ey) || 1;
        nx = ey / el;
        ny = -ex / el;
        // Make sure the fallback normal points out of the polygon.
        let mx = 0;
        let my = 0;
        for (const p of pts) { mx += p.x; my += p.y; }
        mx = mx / n - cx;
        my = my / n - cy;
        if (nx * mx + ny * my > 0) { nx = -nx; ny = -ny; }
      }
      const depth = r + d;
      return { x: cx + nx * depth, y: cy + ny * depth, nx, ny, depth, hit: true };
    }
    if (d < r) {
      let nx = 0;
      let ny = -1;
      if (d > 1e-6) {
        nx = (cx - qx) / d;
        ny = (cy - qy) / d;
      }
      return { x: cx + nx * (r - d), y: cy + ny * (r - d), nx, ny, depth: r - d, hit: true };
    }
    return null;
  }

  function collideCircle(x, y, r) {
    let contact = null;
    for (let s = 0; s < solids.length; s++) {
      const res = circleVsPoly(x, y, r, solids[s].pts);
      if (res) {
        x = res.x;
        y = res.y;
        res.solid = solids[s];
        if (!contact || res.depth > contact.depth * 0.72) contact = res;
      }
    }
    return { x, y, contact };
  }

  function solveRod() {
    const ax = body.x;
    const ay = body.y + ANCHOR_Y;
    let dx = hammer.x - ax;
    let dy = hammer.y - ay;
    const dist = Math.hypot(dx, dy) || 1e-6;
    const invSum = INV_BODY + INV_HAMMER;
    const corr = (dist - ROD_LEN) / dist / invSum;
    body.x += dx * corr * INV_BODY;
    body.y += dy * corr * INV_BODY;
    hammer.x -= dx * corr * INV_HAMMER;
    hammer.y -= dy * corr * INV_HAMMER;
  }

  function applyFriction(obj, contact, dt, mu) {
    if (!contact) return;
    const nx = contact.nx;
    const ny = contact.ny;
    const vn = obj.vx * nx + obj.vy * ny;
    if (vn < 0) {
      obj.vx -= vn * nx;
      obj.vy -= vn * ny;
    }
    const tx = -ny;
    const ty = nx;
    const vt = obj.vx * tx + obj.vy * ty;
    const f = 1 - Math.exp(-mu * dt);
    obj.vx -= tx * vt * f;
    obj.vy -= ty * vt * f;
  }

  function stepPhysics(dt) {
    simTime += dt;
    impactCooldownBody -= dt;
    impactCooldownHammer -= dt;

    const preBvx = body.vx;
    const preBvy = body.vy;

    // While the hammer is hooked to a surface, pointing the cursor out of
    // that surface (past the hammer head) lets go.
    if (arm.grabbed) {
      const out = (aim.x - arm.gx) * arm.gnx + (aim.y - arm.gy) * arm.gny;
      if (out > ARM_RELEASE_EPS) resetArm();
    }

    // Gravity and gentle air drag act on the cauldron at all times.
    body.vy += GRAVITY * dt;
    const air = Math.exp(-0.08 * dt);
    body.vx *= air;
    body.vy *= air;

    const oldBx = body.x;
    const oldBy = body.y;
    const oldHx = hammer.x;
    const oldHy = hammer.y;

    let cb = null;
    let ch = null;

    if (arm.grabbed) {
      // --- Hooked: the hammer head is planted on a solid surface ------------
      // The player's cursor becomes a winch target relative to the planted
      // head: moving toward the body-side shortens the arm (pulling the
      // cauldron in), pushing past the head extends it (shoving the cauldron
      // away, e.g. a pogo push off the ground).
      const nx = arm.gnx;
      const ny = arm.gny;
      const px = aim.x;
      const py = aim.y;
      const atAim = collideCircle(px, py, HAMMER_R);
      const ct = atAim.contact;
      const aligned = !!(ct && ct.solid === arm.gsolid && ct.nx * nx + ct.ny * ny > 0.5);

      let ex;
      let ey;
      if (aligned) {
        // The cursor is pressed into the same surface. Only the part beyond
        // the hammer's resting depth counts as push; slide along the surface
        // freely.
        const vx = arm.gx - px;
        const vy = arm.gy - py;
        const vn = vx * nx + vy * ny;
        const tx = vx - vn * nx;
        const ty = vy - vn * ny;
        const resn = Math.max(0, vn - HAMMER_R);
        ex = tx + nx * resn;
        ey = ty + ny * resn;
      } else {
        ex = arm.gx - px;
        ey = arm.gy - py;
      }
      const em = Math.hypot(ex, ey);
      if (em > 1e-4) {
        const mag = Math.min(em, ARM_E_CAP);
        body.vx += (ex / em) * mag * ARM_PULL_K * dt;
        body.vy += (ey / em) * mag * ARM_PULL_K * dt;
      }
      // Damping while hooked keeps the winch from feeling like a slingshot.
      const gd = Math.exp(-ARM_DRAG * dt);
      body.vx *= gd;
      body.vy *= gd;

      hammer.x = arm.gx;
      hammer.y = arm.gy;
      hammer.vx = 0;
      hammer.vy = 0;

      body.x += body.vx * dt;
      body.y += body.vy * dt;
      const rb = collideCircle(body.x, body.y, BODY_R);
      body.x = rb.x;
      body.y = rb.y;
      cb = rb.contact;

      // The arm can retract freely but never stretches past its full length.
      for (let iter = 0; iter < 4; iter++) {
        const ax = body.x;
        const ay = body.y + ANCHOR_Y;
        const dx = ax - arm.gx;
        const dy = ay - arm.gy;
        const dist = Math.hypot(dx, dy);
        if (dist <= ROD_LEN) break;
        const ux = dx / dist;
        const uy = dy / dist;
        const vout = body.vx * ux + body.vy * uy;
        if (vout > 0) {
          body.vx -= ux * vout;
          body.vy -= uy * vout;
        }
        const corr = dist - ROD_LEN;
        body.x -= ux * corr;
        body.y -= uy * corr;
        const rr = collideCircle(body.x, body.y, BODY_R);
        body.x = rr.x;
        body.y = rr.y;
        if (rr.contact) cb = rr.contact;
      }
      if (!cb) {
        const rr = collideCircle(body.x, body.y, BODY_R);
        body.x = rr.x;
        body.y = rr.y;
        cb = rr.contact;
      }
      ch = { nx, ny, solid: arm.gsolid, depth: 0 };
    } else {
      // --- Free: the cauldron moves under gravity only. The hammer follows
      // the cursor directly (clamped to arm length) with a swept collision
      // test; it only hooks onto an upward-facing surface when the cursor is
      // pressing into that surface.
      body.x += body.vx * dt;
      body.y += body.vy * dt;
      const rb = collideCircle(body.x, body.y, BODY_R);
      body.x = rb.x;
      body.y = rb.y;
      cb = rb.contact;

      const ax = body.x;
      const ay = body.y + ANCHOR_Y;
      let tx = aim.x;
      let ty = aim.y;
      const dx = tx - ax;
      const dy = ty - ay;
      const dist = Math.hypot(dx, dy);
      if (dist > ROD_LEN) {
        tx = ax + (dx / dist) * ROD_LEN;
        ty = ay + (dy / dist) * ROD_LEN;
      }

      let sx = hammer.x;
      let sy = hammer.y;
      const s0 = collideCircle(sx, sy, HAMMER_R);
      sx = s0.x;
      sy = s0.y;
      const stepX = tx - sx;
      const stepY = ty - sy;
      const sweepDist = Math.hypot(stepX, stepY);
      const substeps = Math.max(1, Math.ceil(sweepDist / 8));
      let grabbedNow = false;
      let gc = null;
      for (let i = 0; i < substeps; i++) {
        sx += stepX / substeps;
        sy += stepY / substeps;
        const rh = collideCircle(sx, sy, HAMMER_R);
        sx = rh.x;
        sy = rh.y;
        const c = rh.contact;
        if (!c) continue;
        if (!ch) ch = c;
        if (c.ny < -0.55) {
          const press = (tx - sx) * c.nx + (ty - sy) * c.ny;
          if (press <= ARM_RELEASE_EPS) {
            grabbedNow = true;
            gc = c;
            break;
          }
        }
      }

      hammer.x = sx;
      hammer.y = sy;
      hammer.vx = (sx - oldHx) / dt;
      hammer.vy = (sy - oldHy) / dt;

      if (grabbedNow) {
        arm.grabbed = true;
        arm.gx = sx;
        arm.gy = sy;
        arm.gnx = gc.nx;
        arm.gny = gc.ny;
        arm.gsolid = gc.solid;
        hammer.vx = 0;
        hammer.vy = 0;
        ch = gc;
        const sweepSpeed = sweepDist / dt;
        if (sweepSpeed > 360 && impactCooldownHammer <= 0) {
          impactCooldownHammer = 0.1;
          const px = sx - gc.nx * HAMMER_R;
          const py = sy - gc.ny * HAMMER_R;
          spawnDust(px, py, 3, Math.min(sweepSpeed * 0.28, 190), gc.nx, gc.ny, 'earth');
          if (sweepSpeed > 760) {
            spawnSparks(px, py, clamp(Math.round(sweepSpeed / 210), 2, 7), Math.min(sweepSpeed * 0.5, 420), gc.nx, gc.ny);
          }
        }
      }
    }

    // Speed ceilings keep the position integration stable and the motion
    // readable. Hooked movement is much slower than a free fall.
    const cap = arm.grabbed ? ARM_MAX_SPEED : BODY_MAX_SPEED;
    let bs = Math.hypot(body.vx, body.vy);
    if (bs > cap) {
      body.vx *= cap / bs;
      body.vy *= cap / bs;
    }

    applyFriction(body, cb, dt, BODY_FRICTION);

    bs = Math.hypot(body.vx, body.vy);
    if (bs > cap) {
      body.vx *= cap / bs;
      body.vy *= cap / bs;
    }

    // Landing feedback.
    if (cb && impactCooldownBody <= 0) {
      const impact = -(preBvx * cb.nx + preBvy * cb.ny);
      if (impact > 320) {
        impactCooldownBody = 0.11;
        const count = clamp(Math.round(impact / 130), 3, 12);
        spawnDust(body.x - cb.nx * BODY_R, body.y - cb.ny * BODY_R, count, Math.min(impact * 0.55, 420), cb.nx, cb.ny, 'earth');
        if (impact > 950) addShake(clamp((impact - 950) / 220, 0, 9));
      }
    }

    lastContacts.body = cb;
    lastContacts.hammer = ch;
    return { body: cb, hammer: ch };
  }

  const lastContacts = { body: null, hammer: null };

  // ---------------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------------
  let state = 'menu'; // menu | playing | paused | won
  let elapsed = 0;
  let falls = 0;
  let maxTier = 0;
  let currentTier = 0;
  let wasAirborne = false;
  let airTime = 0;
  let airPeakY = START_CENTER_Y;
  let maxElevationPx = 0;
  let fallChipTimer = null;
  let shake = 0;
  let shakeX = 0;
  let shakeY = 0;
  let sweatTimer = 0;
  let best = loadBest();

  function addShake(amount) {
    shake = Math.max(shake, amount);
  }

  function loadBest() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') return data;
    } catch (_) { /* storage may be unavailable */ }
    return null;
  }

  function saveBest() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(best));
    } catch (_) { /* ignore */ }
  }

  function formatTime(sec) {
    sec = Math.max(0, sec);
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    if (m >= 60) {
      const h = Math.floor(m / 60);
      return `${h}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function elevationMeters() {
    return Math.max(0, (START_CENTER_Y - body.y) * M_PER_PX);
  }

  function updateBestSummary() {
    // best summary removed from intro screen
  }

  function updateFallChip(show = true) {
    // fall indicator removed
  }

  function showWinOverlay() {
    const timeSec = elapsed;
    const elev = elevationMeters();
    const hadTime = !!(best && Number.isFinite(best.timeSec));
    const isNewBest = !hadTime || timeSec < best.timeSec;
    if (best) {
      best.heightM = Math.max(best.heightM || 0, Math.round(elev));
      if (isNewBest) {
        best.timeSec = timeSec;
        best.falls = falls;
        best.when = Date.now();
      }
    } else {
      best = { timeSec, falls, heightM: Math.round(elev), when: Date.now() };
    }
    saveBest();
    ui.winTime.textContent = formatTime(timeSec);
    ui.winFalls.textContent = String(falls);
    ui.winElevation.textContent = `${Math.round(elev)}m`;
    ui.winBest.textContent = isNewBest
      ? (best.falls === falls ? 'A new best climb!' : 'New best time!')
      : `Best climb: ${formatTime(best.timeSec)} · ${best.falls} fall${best.falls === 1 ? '' : 's'}`;
    ui.winOverlay.classList.remove('hidden');
    updateBestSummary();
  }

  function registerFall(drop) {
    falls += 1;
    updateFallChip(true);
    addShake(clamp(drop / 130, 3, 11));
  }

  function updatePlaying(dt) {
    elapsed += dt;
    const contacts = stepPhysics(dt);
    const cb = contacts.body;
    const onGround = !!(cb && cb.ny < -0.42);
    const tier = onGround && cb.solid ? cb.solid.tier : currentTier;

    if (onGround) {
      if (wasAirborne) {
        if (airTime > 0.1) {
          const drop = body.y - airPeakY;
          if (drop > 185) registerFall(drop);
        }
        wasAirborne = false;
        airTime = 0;
        airPeakY = body.y;
      }
      currentTier = tier;
    } else {
      if (!wasAirborne) {
        wasAirborne = true;
        airTime = 0;
        airPeakY = body.y;
      } else {
        airTime += dt;
        if (body.y < airPeakY) airPeakY = body.y;
      }
    }

    if (tier > maxTier) {
      maxTier = tier;
    }
    if (tier > 0 && tier !== currentTier && onGround) currentTier = tier;

    const elevPx = START_CENTER_Y - body.y;
    if (elevPx > maxElevationPx) {
      const prevCheckpoint = Math.floor(Math.max(0, Math.round(maxElevationPx * M_PER_PX)) / 20);
      maxElevationPx = elevPx;
      const nowM = Math.round(maxElevationPx * M_PER_PX);
      const checkpoint = Math.floor(nowM / 20);
      if (checkpoint > prevCheckpoint && nowM > 0) {
        // Save every 20 m, even when a big swing skips past the exact number.
        best = best || { timeSec: null, falls: 0, heightM: 0 };
        const heightM = Math.min(420, checkpoint * 20);
        if (heightM > (best.heightM || 0)) {
          best.heightM = heightM;
          saveBest();
        }
      }
    }

    // Sweat when working hard.
    sweatTimer -= dt;
    if (sweatTimer <= 0 && (Math.abs(body.vx) + Math.abs(body.vy) + Math.abs(hammer.vx) + Math.abs(hammer.vy) > 1150)) {
      sweatTimer = rand(0.12, 0.3);
      const lean = clamp((body.vx + hammer.vx * 0.22) / 1600, -0.2, 0.2);
      const hx = body.x + lean * 24 + rand(8, 15);
      const hy = body.y - 100;
      spawnSweat(hx, hy, body.vx * 0.25, body.vy * 0.18);
    }

    // Summit! Standing anywhere on the top ledge wins, and so does drifting
    // into the golden ring at its centre.
    const gx = body.x - GOAL.x;
    const gy = body.y - GOAL.y;
    const onSummit = !!(cb && cb.solid && cb.solid.tier === platforms.length);
    if ((onSummit || gx * gx + gy * gy < GOAL.r * GOAL.r) && body.y < PEAK_Y - 20) {
      triggerWin();
      return;
    }

    updateParticles(dt);
    shake = damp(shake, 0, 7, dt);
  }

  function triggerWin() {
    state = 'won';
    shell.classList.remove('is-manual');
    spawnConfetti(GOAL.x, GOAL.y - 30, 110);
    spawnDust(GOAL.x, GOAL.y, 18, 360, 0, -1, 'gold');
    addShake(7);
    showWinOverlay();
  }

  function startRun() {
    resetPlayer();
    elapsed = 0;
    falls = 0;
    maxTier = 0;
    currentTier = 0;
    wasAirborne = false;
    airTime = 0;
    airPeakY = body.y;
    maxElevationPx = 0;
    shake = 0;
    state = 'playing';
    camera.mode = 'auto';
    shell.classList.remove('is-manual');
    ui.startOverlay.classList.add('hidden');
    ui.pauseOverlay.classList.add('hidden');
    ui.winOverlay.classList.add('hidden');
    camera.zoom = camera.baseZoom;
    camera.x = START_X + 20;
    camera.y = START_CENTER_Y - 110;
    resetPointerTargetToAim();
  }

  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused';
    document.getElementById('pause-elevation').textContent = `${Math.round(elevationMeters())}m`;
    document.getElementById('pause-time').textContent = formatTime(elapsed);
    document.getElementById('pause-falls').textContent = String(falls);
    ui.pauseOverlay.classList.remove('hidden');
    activeTouches.clear();
    controlPointerId = null;
  }

  function resumeGame() {
    if (state !== 'paused') return;
    state = 'playing';
    ui.pauseOverlay.classList.add('hidden');
    resetPointerTargetToAim();
  }

  // ---------------------------------------------------------------------------
  // Camera
  // ---------------------------------------------------------------------------
  const camera = {
    x: START_X + 20,
    y: START_CENTER_Y - 110,
    zoom: 0.9,
    baseZoom: 0.9,
    mode: 'auto',
    userZoomed: false,
  };
  let viewW = 1;
  let viewH = 1;
  let dpr = 1;
  const MIN_ZOOM = 0.46;
  const MAX_ZOOM = 2.25;

  function computeBaseZoom() {
    return clamp(Math.min(viewW / 460, viewH / 880), 0.74, 1.14);
  }

  function clampCamera() {
    const halfW = viewW / (2 * camera.zoom);
    const halfH = viewH / (2 * camera.zoom);
    const xMin = WORLD_LEFT - 180 + halfW;
    const xMax = WORLD_RIGHT + 180 - halfW;
    camera.x = xMin > xMax ? (WORLD_LEFT + WORLD_RIGHT) / 2 : clamp(camera.x, xMin, xMax);
    const yMin = CAMERA_Y_MIN + halfH;
    const yMax = 660 - halfH;
    camera.y = yMin > yMax ? (yMin + yMax) / 2 : clamp(camera.y, yMin, yMax);
  }

  function resizeCanvas() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    viewW = w;
    viewH = h;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const base = computeBaseZoom();
    camera.baseZoom = base;
    if (!camera.userZoomed) camera.zoom = base;
    camera.zoom = clamp(camera.zoom, MIN_ZOOM, MAX_ZOOM);
    if (state === 'menu') {
      camera.x = START_X + 20;
      camera.y = START_CENTER_Y - 110;
    }
    clampCamera();
  }

  function screenToWorld(sx, sy) {
    return {
      x: camera.x + (sx - viewW / 2) / camera.zoom,
      y: camera.y + (sy - viewH / 2) / camera.zoom,
    };
  }

  function setCameraAuto() {
    camera.mode = 'auto';
    shell.classList.remove('is-manual');
  }

  function recenterCamera() {
    camera.zoom = camera.baseZoom;
    camera.userZoomed = false;
    setCameraAuto();
    if (state === 'playing') {
      const target = cameraFollowTarget();
      camera.x = target.x;
      camera.y = target.y;
      clampCamera();
    }
  }

  function cameraFollowTarget() {
    const hx = hammer.x - body.x;
    const hy = hammer.y - body.y;
    // Sit the cauldron a little below centre so there is room to aim upward
    // at the next ledge (less so in short landscape windows). Lean the view
    // toward wherever the hammer and cursor are reaching so the far ledge and
    // the aiming spot stay on-screen on a narrow phone.
    const lift = viewH < 600 ? 58 : 108;
    const leanX = clamp((aim.x - body.x) * 0.18 + hx * 0.12, -110, 110);
    const leanY = clamp((aim.y - body.y + 140) * 0.07 + hy * 0.05, -64, 28);
    return {
      x: body.x + leanX + clamp(body.vx * 0.1 + hammer.vx * 0.03, -80, 80),
      y: body.y - lift + leanY + clamp(body.vy * 0.11, -64, 180) + clamp(hammer.vy * 0.03, -30, 40),
    };
  }

  function updateCamera(dt) {
    if (camera.mode === 'auto') {
      const t = cameraFollowTarget();
      camera.x = damp(camera.x, t.x, 5.2, dt);
      camera.y = damp(camera.y, t.y, 5.2, dt);
    }
    clampCamera();
  }

  function zoomAt(sx, sy, nextZoom) {
    const before = screenToWorld(sx, sy);
    camera.zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    camera.userZoomed = true;
    if (camera.mode === 'manual') {
      camera.x = before.x - (sx - viewW / 2) / camera.zoom;
      camera.y = before.y - (sy - viewH / 2) / camera.zoom;
      clampCamera();
    }
  }

  // ---------------------------------------------------------------------------
  // Input — mouse or a single finger steers the hammer.
  // ---------------------------------------------------------------------------
  const activeTouches = new Map();
  let controlPointerId = null;
  let lastTouchTime = -1e9;
  let mouseDown = false;
  let latestPointerDebug = null;
  // Latest screen-space steering position. Re-projected into world space
  // every frame so the hammer stays under a finger/cursor even while the
  // camera follows the cauldron.
  const pointerAim = { active: false, sx: 0, sy: 0, type: 'mouse' };

  function resetPointerTargetToAim() {
    activeTouches.clear();
    controlPointerId = null;
    mouseDown = false;
    pointerAim.active = false;
  }

  function updatePointerAim() {
    if (!pointerAim.active) return;
    const w = screenToWorld(pointerAim.sx, pointerAim.sy);
    aimAtWorld(w.x, w.y);
  }

  function eventPoint(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function steerAt(sx, sy, viaTouch) {
    pointerAim.active = true;
    pointerAim.sx = sx;
    pointerAim.sy = sy;
    pointerAim.type = viaTouch ? 'touch' : 'mouse';
    const w = screenToWorld(sx, sy);
    aimAtWorld(w.x, w.y);
    if (viaTouch) lastTouchTime = performance.now();
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (state !== 'playing') return;
    e.preventDefault();
    const p = eventPoint(e);
    latestPointerDebug = { phase: 'down', type: e.pointerType, x: p.x, y: p.y, touches: activeTouches.size };
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }

    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
      if (e.pointerType === 'mouse' && performance.now() - lastTouchTime < 1000) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      mouseDown = true;
      steerAt(p.x, p.y, false);
      return;
    }

    // One finger steers. Any extra fingers are ignored so the controlling
    // touch keeps working uninterrupted.
    if (controlPointerId !== null) return;
    activeTouches.set(e.pointerId, p);
    controlPointerId = e.pointerId;
    steerAt(p.x, p.y, true);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (state !== 'playing') return;
    const p = eventPoint(e);
    latestPointerDebug = { phase: 'move', type: e.pointerType, x: p.x, y: p.y, touches: activeTouches.size };

    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
      if (e.pointerType === 'mouse' && performance.now() - lastTouchTime < 1000) return;
      steerAt(p.x, p.y, false);
      return;
    }

    const t = activeTouches.get(e.pointerId);
    if (!t) return;
    e.preventDefault();
    t.x = p.x;
    t.y = p.y;

    if (controlPointerId === e.pointerId) {
      steerAt(p.x, p.y, true);
    }
  });

  function releasePointer(e) {
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
      if (e.pointerId !== undefined && mouseDown) mouseDown = false;
      return;
    }
    if (!activeTouches.has(e.pointerId)) return;
    activeTouches.delete(e.pointerId);
    if (controlPointerId === e.pointerId) {
      controlPointerId = null;
      pointerAim.active = false;
    }
  }

  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('lostpointercapture', (e) => {
    if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) releasePointer(e);
  });

  canvas.addEventListener('wheel', (e) => {
    if (state !== 'playing') return;
    e.preventDefault();
    const p = eventPoint(e);
    const intensity = e.ctrlKey ? 0.012 : 0.0014;
    zoomAt(p.x, p.y, camera.zoom * Math.exp(-e.deltaY * intensity));
  }, { passive: false });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => {
    if (e.touches && e.touches.length > 1 && e.cancelable) e.preventDefault();
  }, { passive: false });

  // ---------------------------------------------------------------------------
  // Canvas drawing helpers & scenery palettes
  // ---------------------------------------------------------------------------
  function roundRectPath(c, x, y, w, h, r) {
    const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.lineTo(x + w - rr, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rr);
    c.lineTo(x + w, y + h - rr);
    c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    c.lineTo(x + rr, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rr);
    c.lineTo(x, y + rr);
    c.quadraticCurveTo(x, y, x + rr, y);
    c.closePath();
  }

  function softEllipse(cx, cy, rx, ry, color, alpha) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(${color},${alpha})`);
    g.addColorStop(0.5, `rgba(${color},${alpha * 0.72})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  const SKY_LOW = { top: [61, 49, 88], mid: [201, 108, 92], low: [249, 201, 134] };
  const SKY_HIGH = { top: [15, 23, 56], mid: [101, 59, 110], low: [242, 145, 89] };
  const CLOUDS = [
    { x: 40, y: -88, s: 1.05, p: 0.2, speed: 1.6, o: 0.62 },
    { x: 165, y: -220, s: 0.64, p: 0.18, speed: 1.1, o: 0.46 },
    { x: 318, y: -135, s: 1.28, p: 0.22, speed: 2.0, o: 0.58 },
    { x: 470, y: -48, s: 0.82, p: 0.19, speed: 1.3, o: 0.5 },
    { x: 612, y: -255, s: 0.76, p: 0.21, speed: 1.7, o: 0.44 },
    { x: 760, y: -108, s: 1.16, p: 0.23, speed: 1.8, o: 0.54 },
    { x: 902, y: -196, s: 0.72, p: 0.2, speed: 1.2, o: 0.44 },
    { x: 1040, y: -72, s: 1.02, p: 0.21, speed: 1.5, o: 0.5 },
  ];
  const BIRDS = [
    { x: 280, y: -182, s: 1.0, ph: 0.2 },
    { x: 322, y: -205, s: 0.76, ph: 1.7 },
    { x: 372, y: -164, s: 0.66, ph: 3.1 },
    { x: 465, y: -228, s: 0.85, ph: 4.4 },
  ];
  const RIDGES = [
    {
      p: 0.055, baseY: 190, amp: 245, freq: 0.0051, seed: 1.3, alpha: 0.72,
      topLow: [228, 158, 130], botLow: [248, 198, 148], topHigh: [112, 84, 128], botHigh: [188, 112, 132],
    },
    {
      p: 0.092, baseY: 335, amp: 302, freq: 0.0042, seed: 4.7, alpha: 0.86,
      topLow: [176, 99, 101], botLow: [223, 145, 113], topHigh: [75, 58, 104], botHigh: [128, 78, 113],
    },
    {
      p: 0.155, baseY: 425, amp: 318, freq: 0.0035, seed: 8.1, alpha: 0.96,
      topLow: [108, 61, 77], botLow: [154, 84, 69], topHigh: [37, 35, 69], botHigh: [81, 52, 81],
    },
  ];

  function skyAmount() {
    return smoothstep(clamp((START_CENTER_Y - camera.y) / (TOTAL_ELEV + 200), 0, 1));
  }

  // 1 while the camera is still down in the real opening (hazy green valley),
  // fading out as the player climbs into the sunset upper mountain.
  function openingAmount() {
    const rise = (START_CENTER_Y - 110) - camera.y;
    return 1 - smoothstep(clamp((rise - 1488) / 370, 0, 1));
  }

  function ridgeWave(bx, freq, seed) {
    return 0.43 +
      0.33 * Math.sin(bx * freq + seed) +
      0.22 * Math.sin(bx * freq * 2.17 + seed * 1.9 + 1.2) +
      0.13 * Math.sin(bx * freq * 4.73 + seed * 0.7) +
      0.08 * Math.abs(Math.sin(bx * freq * 8.9 + seed * 3.1));
  }

  function drawRidge(layer, t) {
    const pts = [];
    for (let sx = -28; sx <= viewW + 28; sx += 12) {
      const bx = (sx - viewW / 2) / camera.zoom + camera.x * layer.p;
      const wy = layer.baseY - layer.amp * ridgeWave(bx, layer.freq, layer.seed);
      const sy = (wy - camera.y * layer.p) * camera.zoom + viewH / 2;
      pts.push([sx, sy]);
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.lineTo(viewW + 28, viewH + 40);
    ctx.lineTo(-28, viewH + 40);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, viewH);
    g.addColorStop(0, rgba(layer.topLow, layer.topHigh, t, layer.alpha * 0.86));
    g.addColorStop(1, rgba(layer.botLow, layer.botHigh, t, layer.alpha));
    ctx.fillStyle = g;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.strokeStyle = `rgba(255,222,182,${0.1 + 0.09 * (1 - t)})`;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // Cloud puffs are pre-rendered once into three small palette sprites and
  // cross-faded by altitude. Far cheaper than stacking radial gradients live.
  const CLOUD_W = 320;
  const CLOUD_H = 160;
  const CLOUD_OX = 160;
  const CLOUD_OY = 95;
  const CLOUD_SCALE = 1.5;
  const CLOUD_PALETTES = [
    { color: '255,206,174', shade: '255,244,220' },
    { color: '164,128,176', shade: '255,244,220' },
    { color: '122,106,178', shade: '224,226,250' },
  ];
  const cloudSprites = [];

  function buildCloudSprite(pal) {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(CLOUD_W * CLOUD_SCALE);
    cv.height = Math.ceil(CLOUD_H * CLOUD_SCALE);
    const c = cv.getContext('2d');
    const paint = (cx, cy, rx, ry, color, alpha) => {
      c.save();
      c.translate((CLOUD_OX + cx) * CLOUD_SCALE, (CLOUD_OY + cy) * CLOUD_SCALE);
      c.scale(1, ry / rx);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, rx * CLOUD_SCALE);
      g.addColorStop(0, `rgba(${color},${alpha})`);
      g.addColorStop(0.5, `rgba(${color},${alpha * 0.72})`);
      g.addColorStop(1, `rgba(${color},0)`);
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, rx * CLOUD_SCALE, 0, TAU);
      c.fill();
      c.restore();
    };
    const col = pal.color;
    paint(0, 12, 134, 26, col, 0.26);
    paint(-58, 2, 70, 42, col, 0.72);
    paint(-12, -18, 82, 56, col, 0.88);
    paint(48, -5, 72, 46, col, 0.74);
    paint(88, 6, 52, 30, col, 0.54);
    paint(8, 8, 110, 30, col, 0.5);
    paint(-14, -36, 52, 20, pal.shade, 0.5);
    paint(36, -23, 38, 16, pal.shade, 0.38);
    return cv;
  }

  function getCloudSprite(ci, pi) {
    let entry = cloudSprites[ci];
    if (!entry) entry = cloudSprites[ci] = [];
    if (!entry[pi]) entry[pi] = buildCloudSprite(CLOUD_PALETTES[pi]);
    return entry[pi];
  }

  function drawCloud(c, t, time, ci) {
    const bx = c.x + time * c.speed;
    const sx = (bx - camera.x * c.p) * camera.zoom + viewW / 2;
    const sy = (c.y - camera.y * c.p) * camera.zoom + viewH / 2;
    const sc = c.s * camera.zoom;
    if (sx < -180 * sc || sx > viewW + 180 * sc || sy < -110 * sc || sy > viewH + 110 * sc) return;
    const baseA = ctx.globalAlpha;
    const a = c.o * lerp(1, 0.74, t);
    const w = CLOUD_W * sc;
    const h = CLOUD_H * sc;
    const dx = sx - CLOUD_OX * sc;
    const dy = sy - CLOUD_OY * sc;
    if (t < 0.55) {
      const k = t / 0.55;
      ctx.globalAlpha = baseA * a;
      ctx.drawImage(getCloudSprite(ci, 0), dx, dy, w, h);
      if (k > 0.01) {
        ctx.globalAlpha = baseA * a * k;
        ctx.drawImage(getCloudSprite(ci, 1), dx, dy, w, h);
      }
    } else {
      const k = clamp((t - 0.55) / 0.45, 0, 1);
      ctx.globalAlpha = baseA * a * (1 - k);
      ctx.drawImage(getCloudSprite(ci, 1), dx, dy, w, h);
      ctx.globalAlpha = baseA * a * k;
      ctx.drawImage(getCloudSprite(ci, 2), dx, dy, w, h);
    }
    ctx.globalAlpha = baseA;
  }

  // Hazy green valley backdrop of the real opening, drawn in screen space.
  function drawGreenBackdrop(time) {
    const W = viewW;
    const H = viewH;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#39443c');
    g.addColorStop(0.22, '#4b5a43');
    g.addColorStop(0.46, '#627646');
    g.addColorStop(0.68, '#70884a');
    g.addColorStop(0.86, '#5c7542');
    g.addColorStop(1, '#3f5734');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const rise = Math.max(0, (START_CENTER_Y - 110) - camera.y);
    const dropY = rise * 0.16 * camera.zoom;
    const shiftX = clamp((camera.x - (START_X + 20)) * -0.2 * camera.zoom, -W * 0.4, W * 0.4);
    const slide = ((camera.x - (START_X + 20)) * -0.055) % W;

    // soft light pools and drifting mist blobs give the haze some depth
    softEllipse(W * 0.3, H * 0.34, W * 0.46, H * 0.26, '150,168,96', 0.2);
    softEllipse(W * 0.7, H * 0.58, W * 0.5, H * 0.3, '128,150,78', 0.2);
    for (let i = 0; i < 9; i++) {
      let bx = seeded(i * 3.7 + 1.2) * (W + 400) - 200 + slide + Math.sin(time * 0.05 + i) * 26;
      bx = ((bx % (W + 400)) + (W + 400)) % (W + 400) - 200;
      const by = H * (0.26 + seeded(i * 5.1) * 0.3) + dropY * 0.6;
      softEllipse(bx, by, 130 + seeded(i * 2.9) * 150, 42 + seeded(i * 4.3) * 44,
        i % 2 ? '54,74,50' : '156,172,98', i % 2 ? 0.14 : 0.12);
    }

    // Far, dark, tree-covered ridge. It rises in stepped shoulders toward the
    // right like the real vista behind the first rocks.
    const baseY = H * 0.66 + dropY;
    const hx = shiftX;
    ctx.beginPath();
    ctx.moveTo(-60 + hx, baseY + 44);
    ctx.lineTo(W * 0.38 + hx, baseY + 40);
    ctx.lineTo(W * 0.46 + hx, baseY + 8);
    ctx.lineTo(W * 0.52 + hx, baseY + 1);
    ctx.lineTo(W * 0.575 + hx, baseY - H * 0.026);
    ctx.lineTo(W * 0.598 + hx, baseY - H * 0.072);
    ctx.lineTo(W * 0.655 + hx, baseY - H * 0.082);
    ctx.lineTo(W * 0.70 + hx, baseY - H * 0.132);
    ctx.lineTo(W * 0.76 + hx, baseY - H * 0.152);
    ctx.lineTo(W * 0.80 + hx, baseY - H * 0.212);
    ctx.lineTo(W * 0.88 + hx, baseY - H * 0.25);
    ctx.lineTo(W * 0.94 + hx, baseY - H * 0.315);
    ctx.lineTo(W * 1.14 + hx, baseY - H * 0.4);
    ctx.lineTo(W * 1.14 + hx, H + 80);
    ctx.lineTo(-60 + hx, H + 80);
    ctx.closePath();
    const hg = ctx.createLinearGradient(0, baseY - H * 0.36, 0, baseY + 60);
    hg.addColorStop(0, 'rgba(32,54,49,0.95)');
    hg.addColorStop(0.72, 'rgba(27,47,43,0.96)');
    hg.addColorStop(1, 'rgba(22,39,35,0.9)');
    ctx.fillStyle = hg;
    ctx.fill();
    // tiny distant watchtower on the ridge line
    {
      const tx = W * 0.777 + hx;
      const ty = baseY - H * 0.188;
      const th = Math.max(14, H * 0.036);
      const tw = Math.max(3, H * 0.0085);
      ctx.fillStyle = 'rgba(23,41,39,0.96)';
      ctx.beginPath();
      ctx.moveTo(tx - tw * 0.55, ty + 3);
      ctx.lineTo(tx - tw * 0.42, ty - th * 0.74);
      ctx.lineTo(tx - tw * 1.15, ty - th * 0.8);
      ctx.lineTo(tx - tw * 1.15, ty - th);
      ctx.lineTo(tx + tw * 1.15, ty - th);
      ctx.lineTo(tx + tw * 1.15, ty - th * 0.8);
      ctx.lineTo(tx + tw * 0.42, ty - th * 0.74);
      ctx.lineTo(tx + tw * 0.55, ty + 3);
      ctx.closePath();
      ctx.fill();
    }
    // a faint mist seam drifting across the foot of the ridge
    const seam = ctx.createLinearGradient(0, baseY - H * 0.16, 0, baseY + H * 0.08);
    seam.addColorStop(0, 'rgba(104,128,76,0)');
    seam.addColorStop(0.72, 'rgba(104,128,76,0.2)');
    seam.addColorStop(1, 'rgba(104,128,76,0)');
    ctx.fillStyle = seam;
    ctx.fillRect(0, baseY - H * 0.18, W, H * 0.28);

    // Closer, blockier outcrop on the far left edge.
    ctx.beginPath();
    ctx.moveTo(-50 + hx * 1.5, baseY + 60);
    ctx.lineTo(W * 0.02 + hx * 1.5, baseY - H * 0.03);
    ctx.lineTo(W * 0.07 + hx * 1.5, baseY - H * 0.085);
    ctx.lineTo(W * 0.115 + hx * 1.5, baseY - H * 0.05);
    ctx.lineTo(W * 0.17 + hx * 1.5, baseY + 48);
    ctx.closePath();
    ctx.fillStyle = 'rgba(24,42,40,0.92)';
    ctx.fill();

    const mist = ctx.createLinearGradient(0, H * 0.46, 0, H * 0.84);
    mist.addColorStop(0, 'rgba(140,158,86,0)');
    mist.addColorStop(0.6, 'rgba(140,158,86,0.22)');
    mist.addColorStop(1, 'rgba(126,146,80,0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, H * 0.44, W, H * 0.44);
  }

  function drawBackground(time) {
    const open = openingAmount();
    if (open > 0.002) drawGreenBackdrop(time);
    if (open < 0.998) {
      ctx.save();
      ctx.globalAlpha = 1 - open;
      drawSunsetBackground(time);
      ctx.restore();
    }
  }

  function drawSunsetBackground(time) {
    const t = skyAmount();
    const sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, rgb(SKY_LOW.top, SKY_HIGH.top, t));
    sky.addColorStop(0.48, rgb(SKY_LOW.mid, SKY_HIGH.mid, t));
    sky.addColorStop(0.84, rgb(SKY_LOW.low, SKY_HIGH.low, t));
    sky.addColorStop(1, rgb([251, 213, 154], [247, 168, 106], t));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);

    // Stars fade in as the player climbs toward the blue hour.
    if (t > 0.06) {
      const starA = smoothstep(clamp((t - 0.06) / 0.7, 0, 1));
      for (let i = 0; i < 96; i++) {
        const x = seeded(i * 3.17 + 0.4) * viewW;
        const y = seeded(i * 7.31 + 2.2) * viewH * 0.68;
        const size = 0.55 + seeded(i * 5.9 + 4) * 1.35;
        const twinkle = 0.55 + 0.45 * Math.sin(time * (0.7 + seeded(i + 71) * 1.8) + i * 2.1);
        ctx.fillStyle = `rgba(255,238,214,${starA * (0.28 + seeded(i * 2.3) * 0.62) * twinkle})`;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, TAU);
        ctx.fill();
        if (i % 17 === 0) {
          ctx.strokeStyle = `rgba(255,240,216,${starA * 0.4 * twinkle})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x - size * 3.2, y);
          ctx.lineTo(x + size * 3.2, y);
          ctx.moveTo(x, y - size * 3.2);
          ctx.lineTo(x, y + size * 3.2);
          ctx.stroke();
        }
      }
    }

    // Sun, setting slowly as we climb.
    const sunX = (432 - camera.x * 0.22) * camera.zoom + viewW / 2;
    const sunY = (-178 - camera.y * 0.22) * camera.zoom + viewH / 2;
    const sunR = 60 * clamp(camera.zoom, 0.72, 1.35);
    if (sunY > -sunR * 5 && sunY < viewH + sunR * 5) {
      const glowA = lerp(0.5, 0.32, t);
      softEllipse(sunX, sunY, sunR * 5.2, sunR * 5.2, '255,196,112', glowA * 0.55);
      softEllipse(sunX, sunY, sunR * 2.8, sunR * 2.8, '255,211,134', glowA);
      const sg = ctx.createRadialGradient(sunX - sunR * 0.25, sunY - sunR * 0.3, sunR * 0.08, sunX, sunY, sunR);
      sg.addColorStop(0, '#fff8df');
      sg.addColorStop(0.45, '#ffe0a0');
      sg.addColorStop(1, rgb([255, 179, 89], [255, 134, 86], t));
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, TAU);
      ctx.fill();
      // a couple of soft retro bands
      ctx.save();
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, TAU);
      ctx.clip();
      ctx.fillStyle = rgba(SKY_LOW.mid, SKY_HIGH.mid, t, 0.22);
      ctx.fillRect(sunX - sunR, sunY + sunR * 0.2, sunR * 2, sunR * 0.1);
      ctx.fillRect(sunX - sunR, sunY + sunR * 0.44, sunR * 2, sunR * 0.14);
      ctx.restore();
    }

    // Far clouds.
    for (let i = 0; i < CLOUDS.length; i++) drawCloud(CLOUDS[i], t, time, i);

    // A few distant birds.
    const birdAlpha = clamp(1 - t * 1.3, 0, 1);
    if (birdAlpha > 0.02) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < BIRDS.length; i++) {
        const b = BIRDS[i];
        const bx = b.x + time * (7 + i * 1.3);
        const sx = (bx - camera.x * 0.23) * camera.zoom + viewW / 2;
        const sy = (b.y - camera.y * 0.23) * camera.zoom + viewH / 2;
        if (sx < -30 || sx > viewW + 30) continue;
        const flap = Math.sin(time * 4.6 + b.ph) * 3.6 * b.s;
        const ws = 7.5 * b.s * camera.zoom;
        ctx.strokeStyle = `rgba(48,30,42,${0.58 * birdAlpha})`;
        ctx.lineWidth = 1.6 * b.s;
        ctx.beginPath();
        ctx.moveTo(sx - ws, sy + flap);
        ctx.quadraticCurveTo(sx - ws * 0.4, sy - 3.2 * b.s + flap * 0.25, sx, sy + 1.5 * b.s);
        ctx.quadraticCurveTo(sx + ws * 0.4, sy - 3.2 * b.s + flap * 0.25, sx + ws, sy + flap);
        ctx.stroke();
      }
    }

    // Layered mountain ridges.
    drawRidge(RIDGES[0], t);
    // Thin valley haze.
    const haze = ctx.createLinearGradient(0, viewH * 0.4, 0, viewH * 0.88);
    haze.addColorStop(0, rgba([255, 203, 144], [236, 144, 128], t, 0));
    haze.addColorStop(0.7, rgba([255, 203, 144], [219, 131, 126], t, 0.14));
    haze.addColorStop(1, rgba([255, 203, 144], [200, 118, 122], t, 0));
    ctx.fillStyle = haze;
    ctx.fillRect(0, viewH * 0.38, viewW, viewH * 0.55);
    drawRidge(RIDGES[1], t);
    drawRidge(RIDGES[2], t);
  }

  // ---------------------------------------------------------------------------
  // World scenery: crag, supports, platforms, base
  // ---------------------------------------------------------------------------
  const CRAG_FACETS = [
    { p: [[560, -220], [650, -340], [725, -480], [690, -620], [600, -470], [535, -350]], fill: 'rgba(255,176,112,0.06)' },
    { p: [[790, -760], [865, -910], [1010, -1020], [1110, -1170], [1060, -1310], [900, -1060], [810, -900]], fill: 'rgba(8,7,14,0.16)' },
    { p: [[1220, -1330], [1370, -1440], [1450, -1610], [1345, -1780], [1280, -1640], [1160, -1450]], fill: 'rgba(255,190,120,0.055)' },
    { p: [[1420, -1950], [1520, -2610], [1630, -2800], [1675, -2965], [1555, -2860], [1460, -2500], [1340, -2050]], fill: 'rgba(255,180,110,0.06)' },
    { p: [[1730, -3150], [1800, -3110], [1875, -2960], [2005, -2835], [1860, -2770], [1750, -2950], [1700, -3070]], fill: 'rgba(255,194,124,0.09)' },
    { p: [[2030, -2485], [2150, -2305], [2140, -2125], [2225, -1975], [2060, -2130], [1940, -2360]], fill: 'rgba(7,6,13,0.17)' },
    { p: [[2245, -1625], [2330, -1495], [2300, -1325], [2195, -1195], [2130, -1400], [2210, -1560]], fill: 'rgba(255,170,110,0.055)' },
    { p: [[1905, -565], [1960, -415], [1900, -255], [1810, -95], [1790, -300], [1850, -470]], fill: 'rgba(8,7,14,0.15)' },
    { p: [[610, 190], [690, 40], [625, -100], [560, -220], [480, -90], [500, 100]], fill: 'rgba(8,7,14,0.13)' },
    { p: [[800, -190], [1040, -675], [1250, -830], [1040, -420], [850, -180]], fill: 'rgba(8,7,14,0.1)' },
    { p: [[1680, -1300], [1960, -1315], [2180, -1480], [2140, -1700], [1800, -1580]], fill: 'rgba(8,7,14,0.1)' },
    { p: [[1000, -2100], [1260, -2140], [1120, -2400], [980, -2700], [880, -2400]], fill: 'rgba(255,176,112,0.045)' },
  ];

  function tracePoly(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
  }

  function drawCrag(time) {
    ctx.save();
    tracePoly(CRAG);
    ctx.clip();

    const base = ctx.createLinearGradient(0, 380, 0, -3230);
    base.addColorStop(0, '#3a231a');
    base.addColorStop(0.32, '#38221f');
    base.addColorStop(0.7, '#38212c');
    base.addColorStop(1, '#472a39');
    ctx.fillStyle = base;
    ctx.fillRect(-100, -3300, 3200, 4400);

    // Sun-warmed flank and cooler shadow flank.
    const warm = ctx.createLinearGradient(520, -900, 2250, -900);
    warm.addColorStop(0, 'rgba(255,96,34,0.05)');
    warm.addColorStop(0.45, 'rgba(255,126,52,0.02)');
    warm.addColorStop(0.78, 'rgba(255,178,92,0.1)');
    warm.addColorStop(1, 'rgba(20,16,34,0.18)');
    ctx.fillStyle = warm;
    ctx.fillRect(-100, -3300, 3200, 4400);

    // Big angular facets catch the last light.
    for (let i = 0; i < CRAG_FACETS.length; i++) {
      const f = CRAG_FACETS[i];
      ctx.beginPath();
      ctx.moveTo(f.p[0][0], f.p[0][1]);
      for (let k = 1; k < f.p.length; k++) ctx.lineTo(f.p[k][0], f.p[k][1]);
      ctx.closePath();
      ctx.fillStyle = f.fill;
      ctx.fill();
    }

    // Sediment bands following the mountain's mass.
    for (let k = 0; k < 16; k++) {
      const y0 = -3040 + k * 228 + seeded(k * 3.3) * 72;
      ctx.beginPath();
      for (let x = 260; x <= 2800; x += 70) {
        const yy = y0 +
          Math.sin(x * 0.0062 + k * 1.7) * 26 +
          Math.sin(x * 0.015 + k * 0.6) * 11;
        if (x === 260) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      if (k % 2 === 0) {
        ctx.strokeStyle = 'rgba(8,6,10,0.2)';
        ctx.lineWidth = 12 + seeded(k) * 9;
      } else {
        ctx.strokeStyle = 'rgba(255,190,130,0.065)';
        ctx.lineWidth = 5;
      }
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Vertical cracks.
    for (let k = 0; k < 11; k++) {
      const x0 = 560 + seeded(k * 5.1 + 2) * 1700;
      const y0 = -2900 + seeded(k * 2.7 + 6) * 2750;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      let px = x0;
      let py = y0;
      for (let s = 0; s < 6; s++) {
        px += (seeded(k * 11 + s * 2.1) - 0.5) * 54;
        py += 30 + seeded(k * 7 + s * 3.7) * 42;
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(9,6,9,0.24)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Deep shadow at the base and a faint blue-teal rim light up high.
    const shade = ctx.createLinearGradient(0, 250, 0, -700);
    shade.addColorStop(0, 'rgba(12,7,8,0.34)');
    shade.addColorStop(1, 'rgba(12,7,8,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(-100, -700, 3200, 1100);
    const topCool = ctx.createLinearGradient(0, -2300, 0, -3250);
    topCool.addColorStop(0, 'rgba(120,147,186,0)');
    topCool.addColorStop(1, 'rgba(120,147,186,0.16)');
    ctx.fillStyle = topCool;
    ctx.fillRect(-100, -3300, 3200, 1100);

    // Warm sunset rim along the sun-facing silhouette.
    ctx.strokeStyle = 'rgba(255,196,130,0.2)';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    tracePoly(CRAG);
    ctx.stroke();
    ctx.restore();
  }

  function drawSupport(p, idx) {
    const w = p.w;
    const t = p.t;
    const drop = 92 + seeded(idx * 4.7 + 1.2) * 34;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.tilt);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (p.style === 'metal') {
      const legTop = w * 0.29;
      const legBot = w * 0.37;
      const leg = (x1, y1, x2, y2, col, lw) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      };
      leg(-legTop, t - 3, -legBot, t + drop, '#1c252d', 9);
      leg(legTop, t - 3, legBot, t + drop, '#1c252d', 9);
      leg(-legTop, t - 3, legBot, t + drop, '#26333d', 5.5);
      leg(legTop, t - 3, -legBot, t + drop, '#26333d', 5.5);
      leg(-legBot + 3, t + drop, legBot - 3, t + drop, '#1b242b', 8);
      // warm edge highlights
      leg(-legTop - 2, t - 1, -legBot - 2, t + drop, 'rgba(240,170,104,0.22)', 1.5);
      leg(legTop - 2, t - 1, legBot - 2, t + drop, 'rgba(240,170,104,0.18)', 1.5);
      // a dangling cable
      ctx.strokeStyle = 'rgba(14,17,22,0.72)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(legTop * 0.7, t + 6);
      ctx.quadraticCurveTo(w * 0.18, t + drop * 0.95 + 26, legBot, t + drop * 0.32);
      ctx.stroke();
    } else if (p.style === 'rock' || p.style === 'stone' || p.style === 'brick' || p.style === 'summit') {
      const isBrick = p.style === 'brick';
      const isSummit = p.style === 'summit';
      const d = drop + (isSummit ? 42 : 0);
      ctx.beginPath();
      ctx.moveTo(-w * 0.43, t - 4);
      ctx.lineTo(w * 0.43, t - 4);
      ctx.lineTo(w * 0.37, t + d * 0.42);
      ctx.lineTo(w * 0.22, t + d);
      ctx.lineTo(w * 0.03, t + d * 0.82);
      ctx.lineTo(-w * 0.17, t + d);
      ctx.lineTo(-w * 0.33, t + d * 0.56);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, t, 0, t + d);
      if (isBrick) {
        g.addColorStop(0, '#523027');
        g.addColorStop(1, '#2b1917');
      } else if (isSummit) {
        g.addColorStop(0, '#4b3540');
        g.addColorStop(1, '#21161f');
      } else {
        g.addColorStop(0, '#3d2a24');
        g.addColorStop(1, '#211614');
      }
      ctx.fillStyle = g;
      ctx.fill();
      // facet highlight
      ctx.beginPath();
      ctx.moveTo(w * 0.04, t + 2);
      ctx.lineTo(w * 0.39, t + 2);
      ctx.lineTo(w * 0.24, t + d * 0.7);
      ctx.lineTo(w * 0.06, t + d * 0.7);
      ctx.closePath();
      ctx.fillStyle = isSummit ? 'rgba(255,204,130,0.08)' : 'rgba(255,190,130,0.055)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(8,6,10,0.26)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-w * 0.1, t + 8);
      ctx.lineTo(-w * 0.03, t + d * 0.45);
      ctx.lineTo(-w * 0.11, t + d * 0.7);
      ctx.stroke();
    } else {
      const legTop = w * 0.27;
      const legBot = w * 0.34;
      const leg = (x1, y1, x2, y2, col, lw) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      };
      leg(-legTop, t - 3, -legBot, t + drop, '#2a1a11', 12);
      leg(legTop, t - 3, legBot, t + drop, '#2a1a11', 12);
      leg(-legTop - 2, t - 1, -legBot - 2, t + drop, 'rgba(224,152,92,0.2)', 2);
      leg(-legBot, t + drop * 0.38, legBot, t + drop * 0.38, '#342115', 9);
      leg(-legBot + 2, t + drop * 0.38 - 4, legBot - 2, t + drop * 0.38 - 4, 'rgba(224,152,92,0.16)', 1.5);
      leg(-legTop, t + 2, legBot, t + drop * 0.8, '#3b2518', 5);
      leg(legTop, t + 2, -legBot, t + drop * 0.8, '#3b2518', 5);
    }
    ctx.restore();
  }

  function drawLantern(p, idx, side, time) {
    const w = p.w;
    const t = p.t;
    const drop = 64 + seeded(idx * 2.9) * 34;
    const lx = side * w * 0.35;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.tilt);

    // chain
    ctx.strokeStyle = '#160f0c';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(lx, t - 3);
    ctx.lineTo(lx, t + drop);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(230,170,104,0.28)';
    ctx.lineWidth = 1;
    for (let y = t + 4; y < t + drop; y += 9) {
      ctx.beginPath();
      ctx.moveTo(lx - 2.5, y);
      ctx.lineTo(lx + 2.5, y + 4);
      ctx.stroke();
    }

    // warm halo
    const cy = t + drop + 11;
    const flicker = 0.9 + 0.1 * Math.sin(time * 7.3 + idx);
    softEllipse(lx, cy, 62 * flicker, 62 * flicker, '255,170,74', 0.32);
    softEllipse(lx, cy, 30 * flicker, 30 * flicker, '255,208,128', 0.44);

    // lantern body
    ctx.fillStyle = '#1b130f';
    roundRectPath(ctx, lx - 9, t + drop - 2, 18, 5, 2);
    ctx.fill();
    ctx.fillStyle = '#ffd67e';
    roundRectPath(ctx, lx - 6, t + drop + 3, 12, 16, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,250,220,0.85)';
    roundRectPath(ctx, lx - 2.5, t + drop + 6, 5, 8, 2);
    ctx.fill();
    ctx.strokeStyle = '#1b130f';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, lx - 6, t + drop + 3, 12, 16, 3);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(lx - 9, t + drop + 19);
    ctx.lineTo(lx + 9, t + drop + 19);
    ctx.lineTo(lx + 6, t + drop + 23);
    ctx.lineTo(lx - 6, t + drop + 23);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawWoodPlatform(p, idx, facade) {
    const w = p.w;
    const t = p.t;
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, 0, t);
    if (facade === 'crate') {
      g.addColorStop(0, '#a86b3a');
      g.addColorStop(0.55, '#89502b');
      g.addColorStop(1, '#63391d');
    } else if (facade === 'porch') {
      g.addColorStop(0, '#b56143');
      g.addColorStop(0.55, '#954a35');
      g.addColorStop(1, '#6d3528');
    } else {
      g.addColorStop(0, '#a4693a');
      g.addColorStop(0.5, '#834f2c');
      g.addColorStop(1, '#5e391f');
    }
    roundRectPath(ctx, -w / 2, 0, w, t, 4.5);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, -w / 2, 0, w, t, 4.5);
    ctx.clip();

    // individual boards
    const boards = 4;
    for (let i = 0; i < boards; i++) {
      const x = -w / 2 + (w / boards) * i;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,205,140,0.055)' : 'rgba(25,12,6,0.055)';
      ctx.fillRect(x, 0, w / boards, t);
      if (i > 0) {
        ctx.strokeStyle = 'rgba(32,16,8,0.4)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x + (seeded(idx + i) - 0.5) * 4, 2);
        ctx.lineTo(x + (seeded(idx * 3 + i) - 0.5) * 4, t - 2);
        ctx.stroke();
      }
    }
    // plank seam
    ctx.strokeStyle = 'rgba(28,14,7,0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 2, t * 0.52);
    ctx.lineTo(w / 2 - 2, t * 0.52 + (seeded(idx) - 0.5) * 2);
    ctx.stroke();

    // grain & cracks
    for (let i = 0; i < 5; i++) {
      const gx = -w / 2 + 18 + seeded(idx * 5.3 + i) * (w - 36);
      const gy = 6 + seeded(idx * 2.1 + i * 3.7) * (t - 12);
      const gl = 8 + seeded(idx + i * 1.3) * 18;
      ctx.strokeStyle = i % 2 ? 'rgba(43,22,10,0.25)' : 'rgba(255,208,150,0.11)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + gl, gy + (seeded(i + idx) - 0.5) * 2);
      ctx.stroke();
    }

    if (facade === 'crate') {
      // frames and a diagonal brace
      ctx.strokeStyle = '#4a2a14';
      ctx.lineWidth = 4.5;
      roundRectPath(ctx, -w / 2 + 3, 3, w - 6, t - 6, 2.5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(224,158,96,0.5)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 6, 5.3);
      ctx.lineTo(w / 2 - 6, 5.3);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(56,30,15,0.65)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-w * 0.29, t - 4);
      ctx.lineTo(-w * 0.04, 4);
      ctx.moveTo(w * 0.04, 4);
      ctx.lineTo(w * 0.29, t - 4);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(230,168,104,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-w * 0.29 - 1.5, t - 5);
      ctx.lineTo(-w * 0.04 - 1.5, 5);
      ctx.stroke();
      // nails
      for (const nx of [-w * 0.29, w * 0.29, -w * 0.04, w * 0.04]) {
        ctx.fillStyle = 'rgba(34,20,12,0.8)';
        ctx.beginPath();
        ctx.arc(nx, t - 8, 1.8, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(245,200,140,0.4)';
        ctx.beginPath();
        ctx.arc(nx - 0.6, t - 8.6, 0.7, 0, TAU);
        ctx.fill();
      }
      // stencil
      ctx.fillStyle = 'rgba(48,25,12,0.55)';
      ctx.font = '700 9px "Trebuchet MS", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('↑  F R A G I L E  ↑', 0, t * 0.5 + 1);
    } else if (facade === 'porch') {
      // peeling pale paint
      for (let i = 0; i < 7; i++) {
        const px = -w / 2 + 14 + seeded(idx * 7.7 + i) * (w - 28);
        const py = 6 + seeded(idx * 4.1 + i) * (t - 12);
        ctx.fillStyle = 'rgba(244,214,174,0.3)';
        ctx.beginPath();
        ctx.ellipse(px, py, 4 + seeded(i + 1) * 7, 1.2 + seeded(i + 4) * 2, seeded(i) * 0.5, 0, TAU);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(52,23,17,0.38)';
      ctx.lineWidth = 1.3;
      for (const sx of [-w * 0.22, w * 0.1, w * 0.3]) {
        ctx.beginPath();
        ctx.moveTo(sx, 1);
        ctx.lineTo(sx, t - 1);
        ctx.stroke();
      }
    }

    // shading at the edges
    const edge = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    edge.addColorStop(0, 'rgba(18,9,5,0.34)');
    edge.addColorStop(0.12, 'rgba(18,9,5,0)');
    edge.addColorStop(0.86, 'rgba(255,190,120,0.04)');
    edge.addColorStop(1, 'rgba(12,6,4,0.32)');
    ctx.fillStyle = edge;
    ctx.fillRect(-w / 2, 0, w, t);
    ctx.restore();

    // top light and soft underside lip
    ctx.strokeStyle = facade === 'porch' ? '#ffd19b' : '#ffca89';
    ctx.globalAlpha = 0.86;
    ctx.lineWidth = 2.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 4, 1.6);
    ctx.lineTo(w / 2 - 4, 1.6);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(20,10,6,0.34)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 5, t - 1.2);
    ctx.lineTo(w / 2 - 5, t - 1.2);
    ctx.stroke();
    ctx.restore();
  }

  function drawRockPlatform(p, idx) {
    const w = p.w;
    const t = p.t;
    ctx.save();
    const path = new Path2D();
    path.moveTo(-w / 2 + 5, 0);
    path.lineTo(w / 2 - 6, 0);
    path.lineTo(w / 2, 6);
    path.lineTo(w / 2 - 3, t * 0.55);
    path.lineTo(w / 2 - 11, t - 2);
    path.lineTo(w * 0.2, t + 2);
    path.lineTo(-w * 0.08, t - 4);
    path.lineTo(-w * 0.35, t + 1);
    path.lineTo(-w / 2 + 9, t - 4);
    path.lineTo(-w / 2 + 2, t * 0.5);
    path.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, t);
    g.addColorStop(0, '#8a7364');
    g.addColorStop(0.5, '#68554c');
    g.addColorStop(1, '#413330');
    ctx.fillStyle = g;
    ctx.fill(path);

    ctx.save();
    ctx.clip(path);
    // facets
    ctx.fillStyle = 'rgba(255,202,150,0.09)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.34, 0);
    ctx.lineTo(w * 0.14, 0);
    ctx.lineTo(-w * 0.02, t * 0.7);
    ctx.lineTo(-w * 0.36, t * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(12,8,10,0.2)';
    ctx.beginPath();
    ctx.moveTo(w * 0.3, 0);
    ctx.lineTo(w * 0.52, 0);
    ctx.lineTo(w * 0.48, t);
    ctx.lineTo(w * 0.22, t);
    ctx.closePath();
    ctx.fill();
    // strata cracks
    ctx.strokeStyle = 'rgba(24,16,16,0.38)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-w * 0.2, 3);
    ctx.lineTo(-w * 0.14, t * 0.46);
    ctx.lineTo(-w * 0.22, t * 0.8);
    ctx.moveTo(w * 0.12, 2);
    ctx.lineTo(w * 0.19, t * 0.4);
    ctx.lineTo(w * 0.14, t * 0.75);
    ctx.moveTo(w * 0.32, t * 0.3);
    ctx.lineTo(w * 0.38, t * 0.56);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,214,165,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.13, 3);
    ctx.lineTo(w * 0.2, t * 0.4);
    ctx.stroke();
    ctx.restore();

    // sunlit top edge
    ctx.strokeStyle = '#e7b380';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 7, 1.5);
    ctx.lineTo(w / 2 - 8, 1.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,232,196,0.5)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 12, 0.4);
    ctx.lineTo(w / 2 - 14, 0.4);
    ctx.stroke();

    // moss and tiny wildflowers, kept near the edges
    const tuft = (x, h, col) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, 0.5);
      ctx.quadraticCurveTo(x - 2, -h * 0.55, x - 4, -h);
      ctx.moveTo(x + 1, 0.5);
      ctx.quadraticCurveTo(x + 2, -h * 0.6, x + 2, -h * 1.05);
      ctx.moveTo(x + 3, 0.5);
      ctx.quadraticCurveTo(x + 5, -h * 0.45, x + 7, -h * 0.8);
      ctx.stroke();
    };
    const leftEdge = -w / 2 + 14 + seeded(idx * 2.2) * 18;
    const rightEdge = w / 2 - 14 - seeded(idx * 3.7) * 20;
    tuft(leftEdge, 6 + seeded(idx) * 4, '#9b8b44');
    tuft(leftEdge + 9, 4 + seeded(idx + 2) * 3, '#81743a');
    tuft(rightEdge, 6 + seeded(idx + 4) * 4, '#9b8b44');
    tuft(rightEdge - 10, 4 + seeded(idx + 5) * 3, '#c2a75c');
    if (idx % 2 === 0) {
      ctx.fillStyle = '#ffd07a';
      ctx.beginPath();
      ctx.arc(leftEdge - 4, -9, 1.7, 0, TAU);
      ctx.fill();
    } else {
      ctx.fillStyle = '#f28b5c';
      ctx.beginPath();
      ctx.arc(rightEdge + 6, -8, 1.7, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawStonePlatform(p, idx, bricks) {
    const w = p.w;
    const t = p.t;
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, 0, t);
    if (bricks) {
      g.addColorStop(0, '#ad5a40');
      g.addColorStop(0.55, '#8b4434');
      g.addColorStop(1, '#632f26');
    } else {
      g.addColorStop(0, '#9c9080');
      g.addColorStop(0.52, '#7c7065');
      g.addColorStop(1, '#544a45');
    }
    roundRectPath(ctx, -w / 2, 0, w, t, 4);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, -w / 2, 0, w, t, 4);
    ctx.clip();

    if (bricks) {
      const rows = 3;
      const rowH = t / rows;
      // warm variation on individual bricks
      for (let r = 0; r < rows; r++) {
        const off = r % 2 ? w * 0.08 : -w * 0.03;
        for (let c = 0; c < 6; c++) {
          const bx = -w / 2 + c * (w / 5) + off;
          ctx.fillStyle = seeded(idx * 5.3 + r * 3.1 + c * 7.7) > 0.5
            ? 'rgba(255,183,128,0.09)'
            : 'rgba(35,12,10,0.09)';
          ctx.fillRect(bx, r * rowH, w / 5 - 2.5, rowH - 1.5);
        }
      }
      ctx.strokeStyle = 'rgba(37,16,14,0.46)';
      ctx.lineWidth = 1.5;
      for (let r = 1; r < rows; r++) {
        ctx.beginPath();
        ctx.moveTo(-w / 2, r * rowH);
        ctx.lineTo(w / 2, r * rowH);
        ctx.stroke();
      }
      for (let r = 0; r < rows; r++) {
        const step = 42;
        const start = -w / 2 - (r % 2 ? step * 0.5 : 0) + ((idx + r) % 3) * 5;
        for (let x = start; x < w / 2; x += step) {
          ctx.beginPath();
          ctx.moveTo(x, r * rowH + 1.5);
          ctx.lineTo(x, (r + 1) * rowH - 1.5);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = 'rgba(255,205,160,0.09)';
      ctx.lineWidth = 1;
      for (let r = 1; r < rows; r++) {
        ctx.beginPath();
        ctx.moveTo(-w / 2, r * rowH + 1.4);
        ctx.lineTo(w / 2, r * rowH + 1.4);
        ctx.stroke();
      }
    } else {
      // dressed stone blocks
      const split = t * 0.55;
      ctx.strokeStyle = 'rgba(38,31,27,0.4)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-w / 2, split);
      ctx.lineTo(w / 2, split + 1);
      ctx.stroke();
      const joints = [-w * 0.3, -w * 0.02 + seeded(idx) * 10, w * 0.28];
      for (let j = 0; j < joints.length; j++) {
        const x = joints[j] + (j % 2 ? 14 : 0);
        ctx.beginPath();
        ctx.moveTo(x, 1);
        ctx.lineTo(x, split - 1);
        ctx.moveTo(x + (j % 2 ? -18 : 18), split + 1);
        ctx.lineTo(x + (j % 2 ? -18 : 18), t - 1);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,234,200,0.11)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-w / 2, split + 1.5);
      ctx.lineTo(w / 2, split + 1.5);
      ctx.stroke();
      // weathered streaks
      for (let i = 0; i < 5; i++) {
        const sx = -w / 2 + 20 + seeded(idx * 9 + i) * (w - 40);
        ctx.strokeStyle = 'rgba(40,32,28,0.2)';
        ctx.lineWidth = 1 + seeded(i) * 2;
        ctx.beginPath();
        ctx.moveTo(sx, 4);
        ctx.lineTo(sx + (seeded(i + 2) - 0.5) * 8, t - 4);
        ctx.stroke();
      }
      // moss near the edges
      ctx.fillStyle = 'rgba(116,132,70,0.26)';
      ctx.beginPath();
      ctx.ellipse(-w / 2 + 18, t * 0.35, 24, t * 0.25, 0.2, 0, TAU);
      ctx.ellipse(w / 2 - 16, t * 0.68, 20, t * 0.22, -0.2, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // highlights
    ctx.strokeStyle = bricks ? '#ffd098' : '#f7d5a9';
    ctx.globalAlpha = 0.86;
    ctx.lineWidth = 2.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 5, 1.6);
    ctx.lineTo(w / 2 - 5, 1.6);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(20,13,11,0.36)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 5, t - 1.2);
    ctx.lineTo(w / 2 - 5, t - 1.2);
    ctx.stroke();
    ctx.restore();
  }

  function drawMetalPlatform(p, idx) {
    const w = p.w;
    const t = p.t;
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, 0, t);
    g.addColorStop(0, '#8998a0');
    g.addColorStop(0.4, '#5e6e79');
    g.addColorStop(1, '#34424e');
    roundRectPath(ctx, -w / 2, 0, w, t, 3);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, -w / 2, 0, w, t, 3);
    ctx.clip();
    // web shadow and flanges
    ctx.fillStyle = 'rgba(17,24,31,0.3)';
    ctx.fillRect(-w / 2 + 20, 7, w - 40, t - 14);
    ctx.fillStyle = 'rgba(225,192,150,0.16)';
    ctx.fillRect(-w / 2 + 20, 7, w - 40, 1.5);

    // hazard stripe on the right
    const hx = w / 2 - 30;
    ctx.fillStyle = '#d8a249';
    ctx.fillRect(hx, 4, 20, t - 8);
    ctx.fillStyle = 'rgba(28,28,30,0.82)';
    for (let s = -t; s < 30; s += 11) {
      ctx.beginPath();
      ctx.moveTo(hx, 4 + s + 9);
      ctx.lineTo(hx + 20, 4 + s);
      ctx.lineTo(hx + 20, 4 + s + 5);
      ctx.lineTo(hx, 4 + s + 14);
      ctx.closePath();
      ctx.fill();
    }

    // rust blooms
    for (let i = 0; i < 4; i++) {
      const rx = -w / 2 + 18 + seeded(idx * 6.1 + i) * (w - 66);
      const ry = 7 + seeded(idx * 3.9 + i * 2) * (t - 14);
      ctx.fillStyle = i % 2 ? 'rgba(182,88,42,0.36)' : 'rgba(112,52,26,0.34)';
      ctx.beginPath();
      ctx.ellipse(rx, ry, 8 + seeded(i + idx) * 13, 3 + seeded(i + 4) * 4, seeded(i) * 0.8, 0, TAU);
      ctx.fill();
    }

    // rivets along the bottom flange
    for (let x = -w / 2 + 20; x < w / 2 - 36; x += 23) {
      ctx.fillStyle = 'rgba(18,25,31,0.72)';
      ctx.beginPath();
      ctx.arc(x, t - 6.5, 2.2, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,222,172,0.55)';
      ctx.beginPath();
      ctx.arc(x - 0.7, t - 7.2, 0.85, 0, TAU);
      ctx.fill();
    }
    // welded seams
    ctx.strokeStyle = 'rgba(16,22,28,0.36)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 14, 0);
    ctx.lineTo(-w / 2 + 14, t);
    ctx.moveTo(hx - 16, 0);
    ctx.lineTo(hx - 16, t);
    ctx.stroke();
    ctx.restore();

    // top rim light
    ctx.strokeStyle = '#ffd39a';
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 5, 1.6);
    ctx.lineTo(w / 2 - 5, 1.6);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(12,17,22,0.5)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 4, t - 1.3);
    ctx.lineTo(w / 2 - 4, t - 1.3);
    ctx.stroke();
    ctx.restore();
  }

  function drawSummitPlatform(p) {
    const w = p.w;
    const t = p.t;
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, 0, t);
    g.addColorStop(0, '#87707a');
    g.addColorStop(0.45, '#5c4653');
    g.addColorStop(1, '#2d202b');
    roundRectPath(ctx, -w / 2, 0, w, t, 5);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    roundRectPath(ctx, -w / 2, 0, w, t, 5);
    ctx.clip();
    // gold inlay band
    const bandY = t * 0.54;
    const band = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    band.addColorStop(0, '#9a6225');
    band.addColorStop(0.25, '#ffd985');
    band.addColorStop(0.5, '#fff1bf');
    band.addColorStop(0.75, '#e8a748');
    band.addColorStop(1, '#8e5720');
    ctx.fillStyle = band;
    ctx.fillRect(-w / 2, bandY, w, 7);
    ctx.fillStyle = 'rgba(35,20,12,0.55)';
    for (let x = -w / 2 + 14; x < w / 2; x += 28) {
      ctx.beginPath();
      ctx.arc(x, bandY + 3.5, 1.9, 0, TAU);
      ctx.fill();
    }
    // stars and little diamonds
    ctx.fillStyle = 'rgba(255,228,166,0.74)';
    for (const sx of [-w * 0.3, 0, w * 0.3]) {
      ctx.save();
      ctx.translate(sx, t * 0.27);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        const r = i % 2 === 0 ? 6 : 2.2;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    ctx.strokeStyle = '#ffe1a0';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 6, 1.7);
    ctx.lineTo(w / 2 - 6, 1.7);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,214,140,0.5)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 7, t - 2.2);
    ctx.lineTo(w / 2 - 7, t - 2.2);
    ctx.stroke();
    ctx.restore();
  }

  function drawPlatform(p, idx, time = 0) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.tilt);
    if (p.style === 'moundtop') {
      drawMoundTopPlatform(p);
    } else if (p.style === 'rootedrock') {
      drawRootedRockPlatform(p);
    } else if (p.style === 'hut') {
      drawHutPlatform(p);
    } else if (p.style === 'bouldergrey') {
      drawGreyBoulderPlatform(p);
    } else if (p.style === 'towertable') {
      drawTowerTablePlatform(p, time);
    } else if (p.style === 'towerflower') {
      drawTowerFlowerPlatform(p, time);
    } else if (p.style === 'towerslab') {
      drawTowerSlabPlatform(p);
    } else if (p.style === 'towercap') {
      drawTowerCapPlatform(p, time);
    } else if (p.style === 'chimneyfoot') {
      drawChimneyFootPlatform(p, time);
    } else if (p.style === 'chimneyexit') {
      drawChimneyExitPlatform(p, time);
    } else {
      // slim drop shadow
      ctx.fillStyle = 'rgba(8,5,5,0.28)';
      roundRectPath(ctx, -p.w / 2 + 5, p.t + 1, p.w - 10, 9, 5);
      ctx.fill();
      if (p.style === 'crate' || p.style === 'porch' || p.style === 'wood') drawWoodPlatform(p, idx, p.style);
      else if (p.style === 'rock') drawRockPlatform(p, idx);
      else if (p.style === 'stone') drawStonePlatform(p, idx, false);
      else if (p.style === 'brick') drawStonePlatform(p, idx, true);
      else if (p.style === 'metal') drawMetalPlatform(p, idx);
      else if (p.style === 'summit') drawSummitPlatform(p);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // The authentic opening diorama: hazy green valley, dark water, sandstone
  // shore, the start tree, "Devil's Bottom" with its rowboat, and the
  // orange-paddle cliff with the striped hut.
  // ---------------------------------------------------------------------------
  const AUTH_PAL = {
    tan: { light: [246, 208, 134], mid: [205, 158, 90], dark: [126, 90, 48] },
    tanPale: { light: [248, 226, 164], mid: [216, 184, 118], dark: [140, 112, 64] },
    yellow: { light: [248, 200, 102], mid: [212, 150, 66], dark: [126, 84, 40] },
    ochre: { light: [236, 178, 90], mid: [186, 126, 58], dark: [108, 72, 36] },
    oliveYellow: { light: [200, 170, 90], mid: [146, 124, 64], dark: [82, 72, 40] },
    boulder: { light: [212, 204, 130], mid: [158, 150, 90], dark: [86, 84, 52] },
    slate: { light: [178, 185, 162], mid: [120, 131, 112], dark: [58, 69, 56] },
    slateDark: { light: [118, 127, 113], mid: [78, 88, 79], dark: [38, 48, 44] },
    sage: { light: [180, 189, 158], mid: [122, 135, 108], dark: [58, 72, 56] },
    granite: { light: [214, 212, 178], mid: [152, 158, 128], dark: [68, 82, 64] },
    graniteDark: { light: [148, 160, 138], mid: [92, 108, 92], dark: [38, 54, 48] },
    graniteCream: { light: [238, 232, 198], mid: [190, 186, 148], dark: [92, 98, 80] },
    graniteCool: { light: [206, 214, 200], mid: [148, 160, 150], dark: [70, 86, 84] },
    rust: { light: [212, 170, 118], mid: [160, 112, 70], dark: [88, 58, 34] },
    chimneyPale: { light: [242, 236, 208], mid: [196, 194, 170], dark: [96, 104, 94] },
    chimneyDark: { light: [132, 138, 132], mid: [78, 88, 88], dark: [30, 40, 44] },
    chimneyDeep: { light: [96, 104, 104], mid: [54, 62, 66], dark: [16, 22, 28] },
  };

  function rgbStr(c, a = 1) {
    return a >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  }

  function mixRgb(a, b, t) {
    const k = clamp(t, 0, 1);
    return [
      Math.round(lerp(a[0], b[0], k)),
      Math.round(lerp(a[1], b[1], k)),
      Math.round(lerp(a[2], b[2], k)),
    ];
  }

  function traceXY(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }

  // Flat-shaded low-poly rock: fan triangulation from the centroid, each
  // facet tinted by how much it faces the upper-left sun, plus optional
  // hand-placed highlight / shadow wedges.
  function drawFacetRock(pts, pal, opts = {}) {
    const seed = opts.seed || 1;
    const n = pts.length;
    let cx = 0;
    let cy = 0;
    let top = Infinity;
    let bottom = -Infinity;
    let left = Infinity;
    let right = -Infinity;
    for (const p of pts) {
      cx += p[0];
      cy += p[1];
      if (p[1] < top) top = p[1];
      if (p[1] > bottom) bottom = p[1];
      if (p[0] < left) left = p[0];
      if (p[0] > right) right = p[0];
    }
    cx /= n;
    cy /= n;
    const bw = right - left + 24;
    const bh = bottom - top + 24;
    // The fan origin sits off-centre like a real ridge line, so the facets
    // don't read as a pinwheel around one point.
    const fx = cx + (seeded(seed * 1.73 + 0.4) - 0.5) * (right - left) * 0.3;
    const fy = cy + (seeded(seed * 2.61 + 1.1) - 0.55) * (bottom - top) * 0.22;
    const contrast = opts.contrast ?? 0.52;
    const jitter = opts.jitter ?? 0.24;
    ctx.save();
    traceXY(pts);
    ctx.clip();
    const bg = ctx.createLinearGradient(left, top, right, bottom);
    bg.addColorStop(0, rgbStr(mixRgb(pal.mid, pal.light, 0.22)));
    bg.addColorStop(0.5, rgbStr(pal.mid));
    bg.addColorStop(1, rgbStr(mixRgb(pal.mid, pal.dark, 0.7)));
    ctx.fillStyle = bg;
    ctx.fillRect(left - 12, top - 12, bw, bh);

    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      const ox = mx - fx;
      const oy = my - fy;
      const L = Math.hypot(ox, oy) || 1;
      // key light comes from the upper-left (-x, -y)
      let lit = (ox / L) * 0.58 - (oy / L) * 0.81;
      lit += (seeded(seed * 2.37 + i * 1.91) - 0.5) * jitter;
      const t = clamp(0.5 + lit * contrast, 0, 1);
      const col = t < 0.5 ? mixRgb(pal.dark, pal.mid, t * 2) : mixRgb(pal.mid, pal.light, (t - 0.5) * 2);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(fx, fy);
      ctx.closePath();
      ctx.fillStyle = rgbStr(col);
      ctx.fill();
      if (i % 2 === 0) {
        ctx.strokeStyle = rgbStr(pal.dark, 0.16);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(a[0], a[1]);
        ctx.stroke();
      }
    }

    if (opts.hi) {
      for (const h of opts.hi) {
        traceXY(h.pts);
        ctx.fillStyle = rgbStr(pal.light, h.a ?? 0.5);
        ctx.fill();
      }
    }
    if (opts.sh) {
      for (const s of opts.sh) {
        traceXY(s.pts);
        ctx.fillStyle = rgbStr(pal.dark, s.a ?? 0.35);
        ctx.fill();
      }
    }

    // soft mottling, like weathered stone
    const mot = opts.mottle ?? 5;
    for (let i = 0; i < mot; i++) {
      const ex = left + seeded(seed * 5.17 + i * 2.71) * (right - left);
      const ey = top + seeded(seed * 3.91 + i * 1.37) * (bottom - top);
      ctx.fillStyle = i % 2 ? rgbStr(pal.light, 0.12) : rgbStr(pal.dark, 0.13);
      ctx.beginPath();
      ctx.ellipse(ex, ey, 8 + seeded(seed + i * 4.3) * 16, 4 + seeded(seed * 2 + i * 1.9) * 8,
        seeded(i * 2.2 + seed) * 0.9 - 0.45, 0, TAU);
      ctx.fill();
    }

    const sh = ctx.createLinearGradient(0, cy - bh * 0.1, 0, bottom + 4);
    sh.addColorStop(0, rgbStr(pal.dark, 0));
    sh.addColorStop(1, rgbStr(pal.dark, 0.3));
    ctx.fillStyle = sh;
    ctx.fillRect(left - 12, cy - bh * 0.1, bw, bottom - cy + bh * 0.1 + 14);

    if (opts.grain !== false) {
      const flecks = opts.flecks ?? 20;
      for (let i = 0; i < flecks; i++) {
        const gx = left + seeded(seed * 7.3 + i * 2.1) * (right - left);
        const gy = top + seeded(seed * 4.1 + i * 3.7) * (bottom - top);
        ctx.fillStyle = i % 2 ? rgbStr(pal.light, 0.17) : rgbStr(pal.dark, 0.19);
        const fw = 1.6 + seeded(seed + i * 5.9) * 3.4;
        ctx.fillRect(gx, gy, fw, 1.4 + seeded(seed + i * 2.3) * 1.8);
      }
    }
    // sunlit rim, strongest along the top-left edges
    ctx.strokeStyle = rgbStr(pal.light, 0.34);
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    traceXY(pts);
    ctx.stroke();
    ctx.restore();

    // crisp outline
    traceXY(pts);
    ctx.strokeStyle = rgbStr(pal.dark, 0.58);
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Big rounded boulder: a smooth top-left-to-bottom-right gradient split into
  // two broad planes by an off-centre ridge, with hand-placed facet highlights
  // and a few crack lines. Reads as chunky sculpted rock instead of a gem.
  function drawChunkRock(pts, pal, opts = {}) {
    const seed = opts.seed || 1;
    const n = pts.length;
    let cx = 0, cy = 0, top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
    let it = 0, ib = 0, il = 0, ir = 0;
    for (let i = 0; i < n; i++) {
      const [x, y] = pts[i];
      cx += x; cy += y;
      if (y < top) { top = y; it = i; }
      if (y > bottom) { bottom = y; ib = i; }
      if (x < left) { left = x; il = i; }
      if (x > right) { right = x; ir = i; }
    }
    cx /= n; cy /= n;
    const bw = right - left + 24;
    const bh = bottom - top + 24;
    ctx.save();
    traceXY(pts);
    ctx.clip();
    const bg = ctx.createLinearGradient(left, top, right, bottom);
    bg.addColorStop(0, rgbStr(pal.light));
    bg.addColorStop(0.45, rgbStr(pal.mid));
    bg.addColorStop(1, rgbStr(pal.dark));
    ctx.fillStyle = bg;
    ctx.fillRect(left - 12, top - 12, bw, bh);

    // ridge from the top point to the bottom point through an interior elbow
    const T = pts[it];
    const B = pts[ib];
    const elbow = [
      lerp(T[0], B[0], 0.46) + (cx - lerp(T[0], B[0], 0.46)) * 0.5 + (seeded(seed * 1.7) - 0.5) * bw * 0.14,
      lerp(T[1], B[1], 0.5) + (cy - lerp(T[1], B[1], 0.5)) * 0.25,
    ];
    // walk the boundary from top to bottom through the right-hand side
    const sideRight = [];
    const sideLeft = [];
    for (let k = 0; k <= n; k++) {
      const a = (it + k) % n;
      sideRight.push(pts[a]);
      if (a === ib) break;
      if (k === n) break;
    }
    for (let k = 0; k <= n; k++) {
      const a = (it - k + n * 2) % n;
      sideLeft.push(pts[a]);
      if (a === ib) break;
    }
    // lit upper-left plane (covers the left side and sweeps just past the ridge)
    const hiAlpha = opts.hiAlpha ?? 0.34;
    ctx.beginPath();
    ctx.moveTo(sideLeft[0][0], sideLeft[0][1]);
    for (let k = 1; k < sideLeft.length; k++) ctx.lineTo(sideLeft[k][0], sideLeft[k][1]);
    ctx.lineTo(elbow[0] - bw * 0.06, elbow[1]);
    ctx.lineTo(T[0] + (cx - T[0]) * 0.12, T[1] + (cy - T[1]) * 0.12);
    ctx.closePath();
    ctx.fillStyle = rgbStr(mixRgb(pal.mid, pal.light, 0.72), hiAlpha);
    ctx.fill();
    // shaded right / lower plane
    const shAlpha = opts.shAlpha ?? 0.44;
    ctx.beginPath();
    ctx.moveTo(T[0] + (cx - T[0]) * 0.2, T[1] + (cy - T[1]) * 0.2);
    ctx.lineTo(elbow[0] + bw * 0.05, elbow[1]);
    ctx.lineTo(sideRight[sideRight.length - 1][0], sideRight[sideRight.length - 1][1]);
    for (let k = sideRight.length - 2; k >= 0; k--) ctx.lineTo(sideRight[k][0], sideRight[k][1]);
    ctx.closePath();
    ctx.fillStyle = rgbStr(pal.dark, shAlpha);
    ctx.fill();

    // a couple of crisp facet planes along the upper silhouette
    const facetCount = opts.facets ?? 3;
    for (let i = 0; i < facetCount; i++) {
      const idx = (il + (i % 2 ? i + 1 : -(i + 2)) + n * 3) % n;
      const p0 = pts[idx];
      const p1 = pts[(idx + (i % 2 ? 1 : n - 1)) % n];
      const midX = (p0[0] + p1[0]) / 2 + (cx - (p0[0] + p1[0]) / 2) * (0.24 + seeded(seed * 2.1 + i) * 0.2);
      const midY = (p0[1] + p1[1]) / 2 + (cy - (p0[1] + p1[1]) / 2) * (0.24 + seeded(seed * 3.7 + i) * 0.2);
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(midX, midY);
      ctx.closePath();
      ctx.fillStyle = i % 2 ? rgbStr(pal.light, 0.24) : rgbStr(pal.dark, 0.22);
      ctx.fill();
    }

    // mottled lichen patches
    for (let i = 0; i < (opts.mottle ?? 6); i++) {
      const ex = left + seeded(seed * 5.17 + i * 2.71) * (right - left);
      const ey = top + seeded(seed * 3.91 + i * 1.37) * (bottom - top);
      ctx.fillStyle = i % 2 ? rgbStr(pal.light, 0.13) : 'rgba(52,68,48,0.16)';
      ctx.beginPath();
      ctx.ellipse(ex, ey, 10 + seeded(seed + i * 4.3) * 22, 5 + seeded(seed * 2 + i * 1.9) * 9,
        seeded(i * 2.2 + seed) * 0.9 - 0.45, 0, TAU);
      ctx.fill();
    }
    // speckle
    for (let i = 0; i < 26; i++) {
      const gx = left + seeded(seed * 7.3 + i * 2.1) * (right - left);
      const gy = top + seeded(seed * 4.1 + i * 3.7) * (bottom - top);
      ctx.fillStyle = i % 2 ? rgbStr(pal.light, 0.2) : rgbStr(pal.dark, 0.22);
      ctx.fillRect(gx, gy, 1.6 + seeded(seed + i * 5.9) * 3, 1.3 + seeded(seed + i * 2.3) * 1.6);
    }
    // cracks
    const cracks = opts.cracks ?? 2;
    ctx.strokeStyle = rgbStr(pal.dark, 0.5);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < cracks; i++) {
      const sx = left + (0.24 + seeded(seed * 4.3 + i * 2.9) * 0.5) * (right - left);
      const sy = top + (0.18 + seeded(seed * 6.1 + i * 1.7) * 0.36) * (bottom - top);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + (seeded(seed + i * 3.1) - 0.38) * 26, sy + 18 + seeded(seed * 2 + i) * 16);
      ctx.lineTo(sx + (seeded(seed + i * 5.3) - 0.5) * 36, sy + 38 + seeded(seed * 3 + i) * 22);
      ctx.stroke();
    }
    // deep grounding shadow
    const gs = ctx.createLinearGradient(0, cy + (bottom - cy) * 0.1, 0, bottom + 4);
    gs.addColorStop(0, rgbStr(pal.dark, 0));
    gs.addColorStop(1, rgbStr(pal.dark, 0.4));
    ctx.fillStyle = gs;
    ctx.fillRect(left - 12, cy, bw, bottom - cy + 14);
    // tight sunlit rim
    ctx.strokeStyle = rgbStr(pal.light, 0.34);
    ctx.lineWidth = 3.4;
    ctx.lineJoin = 'round';
    traceXY(pts);
    ctx.stroke();
    ctx.restore();

    traceXY(pts);
    ctx.strokeStyle = rgbStr(pal.dark, 0.66);
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  function relShape(name, p) {
    return OPENING_SHAPES[name].map(([x, y]) => [x - p.x, y - p.y]);
  }

  function drawOpeningWater(time) {
    const g = ctx.createLinearGradient(0, 300, 0, 760);
    g.addColorStop(0, '#14301c');
    g.addColorStop(0.14, '#0c2213');
    g.addColorStop(0.42, '#06130a');
    g.addColorStop(0.78, '#020805');
    g.addColorStop(1, '#010402');
    ctx.fillStyle = g;
    ctx.fillRect(-200, 300, 3600, 560);

    // mossy gold reflections under the sunlit sandstone
    const reflect = (x, y, rx, ry, a, col) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      rg.addColorStop(0, `rgba(${col},${a})`);
      rg.addColorStop(0.55, `rgba(${col},${a * 0.6})`);
      rg.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, TAU);
      ctx.fill();
      ctx.restore();
    };
    reflect(620, 398, 130, 88, 0.2, '146,160,52');
    reflect(1040, 398, 126, 84, 0.2, '154,166,56');
    reflect(1485, 400, 126, 90, 0.26, '160,172,60');
    reflect(1780, 402, 140, 94, 0.28, '160,166,60');
    reflect(2150, 398, 126, 86, 0.24, '150,158,58');
    reflect(2480, 404, 126, 96, 0.28, '146,152,56');
    reflect(2790, 398, 120, 86, 0.2, '136,142,54');

    // bright chartreuse reflection shards hanging beneath each shelf of rock
    for (let i = 0; i < 24; i++) {
      const x = 470 + i * 112 + (seeded(i * 5.3 + 1) - 0.5) * 64;
      const w = 16 + seeded(i * 3.7 + 2) * 58;
      const len = 52 + seeded(i * 2.9 + 3) * 104;
      const bright = 0.3 + seeded(i * 4.1 + 0.9) * 0.2;
      const rg = ctx.createLinearGradient(0, 348, 0, 348 + len);
      rg.addColorStop(0, 'rgba(160,180,58,0)');
      rg.addColorStop(0.14, `rgba(166,184,60,${bright})`);
      rg.addColorStop(0.5, `rgba(120,148,44,${bright * 0.62})`);
      rg.addColorStop(1, 'rgba(50,82,26,0)');
      ctx.fillStyle = rg;
      const skew = (seeded(i * 6.1 + 0.7) - 0.5) * 16;
      ctx.beginPath();
      ctx.moveTo(x, 346);
      ctx.lineTo(x + w, 346);
      ctx.lineTo(x + w + skew - 6, 348 + len);
      ctx.lineTo(x + skew - 10, 342 + len);
      ctx.closePath();
      ctx.fill();
    }
    // dark shards cutting between the reflections
    for (let i = 0; i < 26; i++) {
      const x = 480 + seeded(i * 4.9 + 3.1) * 2520;
      const w = 7 + seeded(i * 2.3 + 1.4) * 18;
      const len = 70 + seeded(i * 3.3 + 0.8) * 110;
      const dg = ctx.createLinearGradient(0, 348, 0, 348 + len);
      dg.addColorStop(0, 'rgba(2,10,5,0.52)');
      dg.addColorStop(0.65, 'rgba(2,10,5,0.3)');
      dg.addColorStop(1, 'rgba(2,10,5,0)');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.moveTo(x, 344);
      ctx.lineTo(x + w, 344);
      ctx.lineTo(x + w + 4 + seeded(i * 7.1) * 10, 348 + len);
      ctx.lineTo(x - 4 - seeded(i * 5.7) * 8, 344 + len);
      ctx.closePath();
      ctx.fill();
    }

    // dark ripple bands and broken reflections
    for (let i = 0; i < 16; i++) {
      const y = 330 + i * 23 + seeded(i * 2.7) * 8;
      const x = -100 + seeded(i * 5.1 + 2) * 3300;
      const w = 120 + seeded(i * 3.3) * 280;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(150,172,74,0.1)' : 'rgba(0,0,0,0.34)';
      ctx.lineWidth = 4 + seeded(i * 1.9) * 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + w * 0.5, y + 4, x + w, y + 1);
      ctx.stroke();
    }
    // slow glints near the surface
    for (let i = 0; i < 9; i++) {
      const x = 900 + seeded(i * 4.7 + 0.6) * 2100 + Math.sin(time * 0.6 + i) * 6;
      const y = 320 + seeded(i * 3.1 + 5) * 26;
      ctx.strokeStyle = 'rgba(214,232,178,0.2)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 22 + seeded(i) * 30, y);
      ctx.stroke();
    }
  }

  // A fan of short needle strokes used for pine boughs and the sparse crown of
  // the start tree.
  // A fan of short needle strokes used for pine boughs and the sparse crown of
  // the start tree.
  function drawNeedleTuft(cx, cy, len, seed, opts = {}) {
    const palette = opts.pal || [[48, 68, 42], [86, 108, 58], [124, 140, 74]];
    const baseAng = opts.baseAng ?? -Math.PI / 2;
    const spread = opts.spread ?? 2.1;
    const count = opts.count ?? 11;
    const droop = opts.droop ?? 0.22;
    const alpha = opts.alpha ?? 1;
    if (opts.mass !== false) {
      softEllipse(cx + Math.cos(baseAng) * len * 0.28, cy + Math.sin(baseAng) * len * 0.28,
        len * 1.25, len * 1.0, '32,52,34', 0.34 * alpha);
    }
    ctx.save();
    ctx.lineCap = 'round';
    for (let layer = 0; layer < 3; layer++) {
      const r = [0.6, 0.82, 1.0][layer];
      const col = palette[layer];
      const n = Math.max(4, count - layer * 2);
      for (let i = 0; i < n; i++) {
        const u = n === 1 ? 0.5 : i / (n - 1);
        const a = baseAng + (u - 0.5) * spread + (seeded(seed * 3.1 + layer * 7.3 + i * 1.7) - 0.5) * 0.26;
        const l = len * r * (0.62 + seeded(seed * 2.2 + layer * 3.1 + i * 2.3) * 0.46);
        const ex = cx + Math.cos(a) * l;
        const ey = cy + Math.sin(a) * l + Math.abs(Math.cos(a)) * l * droop;
        const mx = cx + Math.cos(a) * l * 0.55;
        const my = cy + Math.sin(a) * l * 0.55 + l * droop * 0.25;
        ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${alpha * (0.9 - layer * 0.05)})`;
        ctx.lineWidth = 2.7 - layer * 0.55;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // A fuller cluster of needles built from a main spray plus two smaller
  // offshoots, so boughs read as feathery foliage rather than sticks.
  function drawNeedleCluster(cx, cy, len, seed, opts = {}) {
    const baseAng = opts.baseAng ?? -Math.PI / 2;
    const pal = opts.pal || [[40, 60, 38], [74, 96, 52], [108, 126, 66]];
    const alpha = opts.alpha ?? 1;
    drawNeedleTuft(cx, cy, len, seed, { ...opts, pal, alpha, mass: opts.mass });
    const fan = opts.fan ?? 1.15;
    for (const side of [-1, 1]) {
      const a = baseAng + side * fan * (0.55 + seeded(seed * 1.9 + side * 2.3) * 0.35);
      const ox = Math.cos(a) * len * 0.34;
      const oy = Math.sin(a) * len * 0.34 + len * 0.05;
      drawNeedleTuft(cx + ox, cy + oy, len * (0.56 + seeded(seed * 3.3 + side) * 0.14), seed + side * 4.7 + 1, {
        baseAng: a + side * 0.12,
        spread: opts.spread ?? 1.9,
        count: Math.max(5, (opts.count ?? 10) - 2),
        droop: opts.droop ?? 0.35,
        pal,
        alpha: alpha * 0.96,
        mass: opts.mass,
      });
    }
  }

  function drawPineTree(x, baseY, height, time) {
    const topX = x - 7;
    const topY = baseY - height;
    ctx.save();
    ctx.lineCap = 'round';
    // tapered trunk
    ctx.beginPath();
    ctx.moveTo(x - 7, baseY + 4);
    ctx.quadraticCurveTo(x - 5, baseY - height * 0.45, topX - 2, topY);
    ctx.lineTo(topX + 2, topY);
    ctx.quadraticCurveTo(x + 5, baseY - height * 0.45, x + 7, baseY + 4);
    ctx.closePath();
    ctx.fillStyle = '#3d3322';
    ctx.fill();
    // sunlit left edge
    ctx.strokeStyle = '#75623b';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x - 4.5, baseY - 2);
    ctx.quadraticCurveTo(x - 3, baseY - height * 0.45, topX - 0.5, topY + 10);
    ctx.stroke();
    // bark flecks
    ctx.strokeStyle = 'rgba(170,148,94,0.5)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 18; i++) {
      const t = seeded(i * 2.9 + 0.7) * 0.78 + 0.04;
      const yy = baseY - height * t;
      const xx = x - 6 * t + (seeded(i * 4.1 + 2) - 0.5) * 5;
      ctx.beginPath();
      ctx.moveTo(xx - 2, yy);
      ctx.lineTo(xx + 1, yy - 4);
      ctx.stroke();
    }

    // layered, overlapping boughs from the lower third to the crown
    const tiers = 20;
    const pal = [[36, 56, 38], [68, 90, 50], [104, 122, 64]];
    // back layer, slightly darker and offset
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < tiers; k++) {
        const t = (k + (pass ? 0.45 : 0)) / tiers;
        if (t > 1) continue;
        const ty = baseY - height * (0.2 + 0.8 * t) + (seeded(k * 4.7 + 5) - 0.5) * 16;
        const tx = x + (topX - x) * t;
        const env = Math.pow(1 - t, 0.78) * (0.55 + 0.45 * Math.min(1, t * 5.5));
        const halfW = 92 * env;
        const sway = Math.sin(time * 0.7 + k * 0.6 + pass) * (1.5 + t * 3.5);
        const sides = pass ? [1, -1] : [-1, 1];
        for (const dir of sides) {
          const len = halfW * (0.78 + seeded(k * 5.3 + (dir > 0 ? 3 : 7) + pass * 11) * 0.34);
          if (len < 7) continue;
          const bx = tx + dir * len * 0.72 + sway * 0.6;
          const by = ty + len * 0.2 + (seeded(k * 2.7 + dir + 3 + pass) - 0.5) * 10;
          // woody bough
          ctx.strokeStyle = pass ? '#3b3222' : '#332b1e';
          ctx.lineWidth = 2.6 - t * 1.3;
          ctx.beginPath();
          ctx.moveTo(tx, ty + 3);
          ctx.quadraticCurveTo(tx + dir * len * 0.34, ty + len * 0.02, bx, by);
          ctx.stroke();
          // foliage tufts along the bough
          const fan = dir > 0 ? -0.42 : Math.PI + 0.42;
          const cLen = Math.max(12, len * (pass ? 0.46 : 0.6));
          drawNeedleCluster(bx, by - 2, cLen, 100 + k * 7 + (dir > 0 ? 3 : 1) + pass * 31, {
            baseAng: fan,
            spread: 2.1,
            count: 10,
            droop: 0.62,
            pal: pass ? [[32, 52, 36], [58, 80, 46], [88, 108, 58]] : pal,
            alpha: pass ? 0.94 : 0.98,
            fan: 0.9,
          });
          // an inner, upper tuft fills the gaps toward the trunk
          if (len > 22) {
            drawNeedleCluster(tx + dir * len * 0.42 + sway * 0.3, ty - 3, cLen * 0.8,
              170 + k * 9 + (dir > 0 ? 5 : 2) + pass * 17, {
                baseAng: fan - dir * 0.3,
                spread: 1.8,
                count: 8,
                droop: 0.45,
                pal: pass ? [[32, 52, 36], [60, 82, 47], [90, 110, 60]] : pal,
                alpha: pass ? 0.92 : 0.96,
                fan: 0.85,
              });
          }
        }
      }
    }
    // crown spire
    drawNeedleCluster(topX, topY + 18, 34, 77, {
      baseAng: -Math.PI / 2,
      spread: 1.4,
      count: 11,
      droop: 0.3,
      pal: [[36, 56, 38], [72, 94, 52], [108, 126, 66]],
      fan: 0.8,
    });
    ctx.restore();
  }

  function drawFern(x, y, size, seed, pal) {
    const cols = pal || ['#3e5960', '#58777c', '#84a3a4'];
    ctx.save();
    ctx.lineCap = 'round';
    const fronds = 7;
    for (let i = 0; i < fronds; i++) {
      const u = i / (fronds - 1);
      const ang = -Math.PI * (0.94 - u * 0.88) + (seeded(seed * 2.1 + i * 1.3) - 0.5) * 0.18;
      const len = size * (0.72 + seeded(seed * 3.3 + i * 2.7) * 0.42);
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      const ex = x + dx * len;
      const ey = y + dy * len + len * 0.28;
      const mx = x + dx * len * 0.55;
      const my = y + dy * len * 0.55 - len * 0.1;
      ctx.strokeStyle = cols[0];
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
      for (let k = 1; k <= 5; k++) {
        const t = k / 6;
        const px = (1 - t) * (1 - t) * x + 2 * (1 - t) * t * mx + t * t * ex;
        const py = (1 - t) * (1 - t) * y + 2 * (1 - t) * t * my + t * t * ey;
        const tx = 2 * (1 - t) * (mx - x) + 2 * t * (ex - mx);
        const ty = 2 * (1 - t) * (my - y) + 2 * t * (ey - my);
        const tl = Math.hypot(tx, ty) || 1;
        const nx = -ty / tl;
        const ny = tx / tl;
        const ll = size * 0.22 * (1 - t * 0.55);
        ctx.strokeStyle = k % 2 ? cols[1] : cols[2];
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + nx * ll + (tx / tl) * ll * 0.45, py + ny * ll + (ty / tl) * ll * 0.45);
        ctx.moveTo(px, py);
        ctx.lineTo(px - nx * ll + (tx / tl) * ll * 0.45, py - ny * ll + (ty / tl) * ll * 0.45);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawGrassTuft(x, y, scale, seed, colDark, colMid, colLight, time) {
    ctx.save();
    ctx.lineCap = 'round';
    const n = 13;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const bx = x + (u - 0.5) * 30 * scale;
      const lean = (u - 0.5) * 26 * scale + (seeded(seed + i * 2.3) - 0.5) * 10;
      const h = (20 + seeded(seed * 1.7 + i * 3.1) * 22) * scale;
      const sway = Math.sin(time * 1.3 + seed + i * 0.6) * 2.2;
      ctx.strokeStyle = i % 3 === 0 ? colLight : i % 3 === 1 ? colMid : colDark;
      ctx.lineWidth = 2.4 * scale;
      ctx.beginPath();
      ctx.moveTo(bx, y);
      ctx.quadraticCurveTo(bx + lean * 0.4, y - h * 0.6, bx + lean + sway, y - h);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStartTree(time) {
    const bx = 1394;
    const topX = 1379;
    const topY = -44;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // main trunk, slightly crooked
    const trunkPath = () => {
      ctx.beginPath();
      ctx.moveTo(bx + 3, 304);
      ctx.bezierCurveTo(bx + 3, 190, bx + 9, 80, topX + 2, topY);
    };
    ctx.strokeStyle = '#332a1b';
    ctx.lineWidth = 14;
    trunkPath();
    ctx.stroke();
    ctx.strokeStyle = '#75653c';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(bx - 3, 300);
    ctx.bezierCurveTo(bx - 3, 190, bx + 3, 84, topX - 1.5, topY + 6);
    ctx.stroke();
    // mossy patches catching the light down the bark
    for (let i = 0; i < 22; i++) {
      const t = seeded(i * 3.7 + 1) * 0.92 + 0.03;
      const y = 300 - t * 346;
      const x = bx - 2 + 5 * Math.sin(t * 2.6) - (300 - y) * 0.035 + (seeded(i * 5.1) - 0.5) * 5;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(168,152,88,0.6)' : 'rgba(38,32,20,0.5)';
      ctx.lineWidth = i % 3 === 0 ? 1.8 : 1.3;
      ctx.beginPath();
      ctx.moveTo(x - 2.5, y);
      ctx.lineTo(x + 1.8, y - 4 - seeded(i * 2.1) * 4);
      ctx.stroke();
    }
    // gnarled branches
    const branch = (x0, y0, cx1, cy1, x1, y1, w, light = true) => {
      ctx.strokeStyle = '#3a2f1f';
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx1, cy1, x1, y1);
      ctx.stroke();
      if (light) {
        ctx.strokeStyle = 'rgba(150,130,78,0.65)';
        ctx.lineWidth = Math.max(1.2, w * 0.36);
        ctx.beginPath();
        ctx.moveTo(x0 - 1, y0 - 1.2);
        ctx.quadraticCurveTo(cx1 - 1, cy1 - 2, x1, y1 - 1);
        ctx.stroke();
      }
    };
    branch(1391, 128, 1364, 122, 1338, 108, 6.5);
    branch(1356, 119, 1350, 104, 1342, 90, 3.6);
    branch(1389, 62, 1418, 48, 1442, 34, 6.2);
    branch(1418, 46, 1424, 30, 1432, 16, 3.6);
    branch(1392, 176, 1368, 174, 1348, 162, 4, false);
    branch(1389, 100, 1420, 92, 1438, 78, 3.2, false);
    branch(1384, 212, 1360, 214, 1342, 206, 3.2, false);

    // sparse evergreen clusters, lit from the upper left
    const tufts = [
      [topX, topY - 2, 38, 11, -Math.PI / 2 - 0.08, 2.4],
      [1356, -28, 34, 12, -Math.PI * 0.76, 2.1],
      [1412, -24, 34, 13, -Math.PI * 0.2, 2.1],
      [1342, 96, 30, 14, -Math.PI * 0.78, 1.9],
      [1380, 10, 31, 15, -Math.PI / 2 + 0.1, 2.2],
      [1442, 28, 31, 16, -Math.PI * 0.18, 2.0],
      [1406, 44, 26, 17, -Math.PI * 0.28, 1.9],
      [1348, 56, 23, 18, -Math.PI * 0.82, 1.8],
      [1366, -4, 25, 19, -Math.PI * 0.7, 1.9],
      [1434, 2, 22, 20, -Math.PI * 0.24, 1.8],
    ];
    const pal = [[42, 60, 34], [84, 102, 48], [134, 144, 70]];
    for (const [tx, ty, len, seed, ang, spread] of tufts) {
      const sway = Math.sin(time * 1.05 + seed) * 0.05;
      drawNeedleCluster(tx, ty, len, seed, {
        baseAng: ang + sway,
        spread,
        count: 11,
        droop: 0.32,
        pal,
        fan: 0.95,
      });
    }
    ctx.restore();
  }

  // One flat-topped slab of shoreline sandstone. The top edge sits at y = 300
  // (the physics floor), the face drops into the water and reflects beneath.
  function drawShoreSlab(x0, x1, topY, botY, seed, palKey = 'tanPale') {
    const pal = AUTH_PAL[palKey];
    const w = x1 - x0;
    const h = botY - topY;
    const pts = [
      [x0, topY + 2],
      [x0 + w * 0.1, topY - 1],
      [x0 + w * 0.5, topY - 2],
      [x0 + w * 0.9, topY - 1],
      [x1, topY + 3],
      [x1 - w * 0.03, topY + h * 0.58],
      [x1 - w * 0.12, botY - 6],
      [x1 - w * 0.3, botY],
      [x0 + w * 0.22, botY - 4],
      [x0 + w * 0.06, botY - 14],
      [x0 - 2, topY + h * 0.45],
    ];
    drawFacetRock(pts, pal, {
      seed,
      contrast: 0.34,
      jitter: 0.17,
      mottle: 3,
      flecks: 12,
      hi: [
        { pts: [[x0 + 2, topY + 1], [x1 - 6, topY - 1], [x1 - 16, topY + 7], [x0 + 14, topY + 9]], a: 0.42 },
      ],
      sh: [
        { pts: [[x1 - w * 0.16, topY + 4], [x1, topY + 3], [x1 - 10, botY - 8], [x1 - w * 0.28, botY]], a: 0.34 },
      ],
    });
    // Flat, sunlit top surface: a broad pale plane with a slightly ragged
    // front lip, like the sandstone shelves of the real shoreline.
    const lip = topY + 11 + seeded(seed * 1.7 + 0.3) * 4;
    ctx.save();
    traceXY(pts);
    ctx.clip();
    const cap = [
      [x0 + 1, topY + 2],
      [x0 + w * 0.08, topY - 0.5],
      [x0 + w * 0.5, topY - 1.5],
      [x0 + w * 0.92, topY - 0.5],
      [x1 - 1, topY + 2.5],
      [x1 - w * 0.04, lip + 1],
      [x1 - w * 0.3, lip + 2],
      [x0 + w * 0.56, lip + 3.5],
      [x0 + w * 0.1, lip + 2.5],
    ];
    const cg = ctx.createLinearGradient(0, topY - 2, 0, lip + 4);
    cg.addColorStop(0, rgbStr(mixRgb(pal.light, [255, 250, 224], 0.3), 0.92));
    cg.addColorStop(0.5, rgbStr(mixRgb(pal.light, pal.mid, 0.25), 0.9));
    cg.addColorStop(1, rgbStr(mixRgb(pal.mid, pal.light, 0.2), 0.82));
    traceXY(cap);
    ctx.fillStyle = cg;
    ctx.fill();
    // soft top light and a couple of shallow grooves
    ctx.strokeStyle = rgbStr([255, 252, 232], 0.55);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0 + 8, topY + 2);
    ctx.lineTo(x1 - 12, topY + 1);
    ctx.stroke();
    ctx.strokeStyle = rgbStr(pal.dark, 0.2);
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 2; i++) {
      const gx = x0 + w * (0.28 + i * 0.4 + seeded(seed + i * 4.1) * 0.12);
      ctx.beginPath();
      ctx.moveTo(gx, topY + 3);
      ctx.lineTo(gx + (seeded(seed * 2 + i) - 0.5) * 26, lip - 1);
      ctx.stroke();
    }
    // lip shadow
    ctx.strokeStyle = rgbStr(pal.dark, 0.42);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x0 + w * 0.06, lip + 2.5);
    ctx.lineTo(x0 + w * 0.56, lip + 3.5);
    ctx.lineTo(x1 - w * 0.04, lip + 1);
    ctx.stroke();
    ctx.restore();
    // crisp lit top edge at standing height
    ctx.strokeStyle = rgbStr(pal.light, 0.85);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0 + 5, topY + 1);
    ctx.lineTo(x1 - 8, topY);
    ctx.stroke();
  }

  function drawOrangePaddle() {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#8c5a2c';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(2312, 78);
    ctx.lineTo(2226, 74);
    ctx.stroke();
    ctx.strokeStyle = '#d08a48';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(2310, 77);
    ctx.lineTo(2228, 73);
    ctx.stroke();
    const blade = [[2232, 66], [2206, 65], [2192, 70], [2190, 74], [2194, 80], [2208, 83], [2232, 82]];
    traceXY(blade);
    const g = ctx.createLinearGradient(0, 64, 0, 84);
    g.addColorStop(0, '#efb268');
    g.addColorStop(1, '#c67e3e');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#7e4a24';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120,70,34,0.6)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(2198, 73);
    ctx.lineTo(2230, 74);
    ctx.stroke();
    ctx.restore();
  }

  function drawRowboat() {
    const hull = OPENING_SHAPES.boat;
    ctx.save();
    traceXY(hull);
    ctx.fillStyle = '#1b2a27';
    ctx.fill();
    ctx.clip();
    const g = ctx.createLinearGradient(0, 236, 0, 306);
    g.addColorStop(0, '#6b7d74');
    g.addColorStop(0.35, '#4c5e57');
    g.addColorStop(1, '#25332f');
    ctx.fillStyle = g;
    ctx.fillRect(1580, 220, 290, 100);
    // planks
    ctx.strokeStyle = 'rgba(20,32,30,0.55)';
    ctx.lineWidth = 2;
    for (const off of [14, 30, 46]) {
      ctx.beginPath();
      ctx.moveTo(1596, 262 + off);
      ctx.quadraticCurveTo(1710, 244 + off, 1850, 226 + off * 0.62);
      ctx.stroke();
    }
    // ribs
    ctx.strokeStyle = 'rgba(16,26,24,0.5)';
    for (const rx of [1650, 1712, 1774, 1822]) {
      const ty = 268 - (rx - 1600) * 0.165;
      ctx.beginPath();
      ctx.moveTo(rx, ty + 2);
      ctx.lineTo(rx - 12, ty + 62);
      ctx.stroke();
    }
    // gunwale highlight and its shadow
    ctx.strokeStyle = '#93a399';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(1598, 266);
    ctx.quadraticCurveTo(1718, 246, 1848, 228);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(22,34,32,0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(1600, 273);
    ctx.quadraticCurveTo(1718, 253, 1848, 235);
    ctx.stroke();
    ctx.restore();
    traceXY(hull);
    ctx.strokeStyle = 'rgba(18,28,26,0.7)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  function drawLogBranch() {
    ctx.save();
    ctx.lineCap = 'round';
    const seg = (x0, y0, x1, y1, w, col) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    };
    // main log
    seg(2286, -26, 2488, -8, 11, '#33291c');
    seg(2287, -29, 2488, -11, 6.5, '#635338');
    seg(2292, -31, 2484, -14, 2, 'rgba(196,170,112,0.5)');
    // snapped stub at the left end
    seg(2286, -26, 2262, -44, 6, '#3a2e20');
    // tangled twigs
    const twig = (x0, y0, x1, y1, x2, y2, w) => {
      ctx.strokeStyle = '#2c2318';
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    twig(2392, -16, 2408, -48, 2432, -64, 4.5);
    twig(2408, -48, 2388, -66, 2376, -86, 3);
    twig(2432, -64, 2458, -58, 2478, -72, 3);
    twig(2416, -14, 2436, 10, 2452, 14, 4);
    twig(2436, 10, 2458, 26, 2466, 44, 2.6);
    twig(2372, -18, 2358, 6, 2352, 22, 3.4);
    twig(2358, 6, 2338, 12, 2326, 24, 2.4);
    twig(2462, -18, 2492, -32, 2508, -40, 3.2);
    ctx.restore();
  }

  // The whole diorama behind the platforms is static, so it is painted once
  // into an offscreen buffer and composited with a single drawImage per frame.
  const BASE_X0 = 0;
  const BASE_Y0 = -1340;
  const BASE_W = 3380;
  const BASE_H = 2040;
  let baseBuffer = null;
  let baseBufferScale = 0;

  function getBaseBuffer() {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const scale = Math.min(1.5, Math.max(1.15, dpr * 1.1));
    if (baseBuffer && baseBufferScale === scale) return baseBuffer;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(BASE_W * scale);
    cv.height = Math.ceil(BASE_H * scale);
    const bctx = cv.getContext('2d');
    const mainCtx = ctx;
    ctx = bctx;
    try {
      ctx.setTransform(scale, 0, 0, scale, -BASE_X0 * scale, -BASE_Y0 * scale);
      ctx.clearRect(BASE_X0, BASE_Y0, BASE_W, BASE_H);
      bakeOpeningDiorama(0);
    } finally {
      ctx = mainCtx;
    }
    baseBuffer = cv;
    baseBufferScale = scale;
    return cv;
  }

  function drawBase(time) {
    const buf = getBaseBuffer();
    ctx.drawImage(buf, BASE_X0, BASE_Y0, BASE_W, BASE_H);
  }

  function bakeOpeningDiorama(time) {
    drawOpeningWater(time);

    // soft-focus background trees on the far left shore
    drawPineTree(1005, 300, 430, time);
    drawFern(968, 301, 24, 9, ['#3a5450', '#54706c', '#7f9994']);
    drawFern(1042, 301, 20, 11, ['#3a5450', '#54706c', '#7f9994']);

    // grey-green boulders stacked behind the cliff and hut
    drawChunkRock(OPENING_SHAPES.stackFoot, AUTH_PAL.slate, { seed: 49, hiAlpha: 0.24 });
    drawChunkRock(OPENING_SHAPES.stackLowL, AUTH_PAL.sage, { seed: 50, hiAlpha: 0.26 });
    drawChunkRock(OPENING_SHAPES.stackLowR, AUTH_PAL.slateDark, { seed: 50.5, hiAlpha: 0.26 });
    drawChunkRock(OPENING_SHAPES.stackTopDark, AUTH_PAL.slateDark, { seed: 56 });
    drawChunkRock(OPENING_SHAPES.stackBig, AUTH_PAL.sage, { seed: 52, facets: 4 });
    drawChunkRock(OPENING_SHAPES.stackDark, AUTH_PAL.slate, { seed: 51 });
    drawChunkRock(OPENING_SHAPES.stackMid, AUTH_PAL.sage, { seed: 53, facets: 4 });
    drawChunkRock(OPENING_SHAPES.stackLeft, AUTH_PAL.slate, { seed: 54 });

    // the grey-green rock tower rising above the stack
    drawTowerDiorama();

    // dark fern-covered outcrop on the left
    drawFacetRock(OPENING_SHAPES.fernRock, AUTH_PAL.slateDark, { seed: 61 });
    drawFern(1158, 268, 34, 3);
    drawFern(1196, 258, 42, 5);
    drawFern(1240, 262, 36, 7);
    drawFern(1286, 280, 26, 8);

    // continuous sandstone shoreline (physics floor sits at y = 300)
    const slabs = [
      [560, 760, 300, 352, 1, 'tan'],
      [756, 980, 300, 350, 2, 'tanPale'],
      [976, 1160, 300, 356, 3, 'tanPale'],
      [1156, 1330, 300, 354, 4, 'tan'],
      [1326, 1372, 300, 342, 5, 'tan'],
      [1368, 1592, 300, 362, 6, 'tanPale'],
      [1600, 1740, 300, 358, 7, 'tan'],
      [1736, 1880, 300, 356, 8, 'tanPale'],
      [1876, 2005, 300, 350, 9, 'tanPale'],
      [2001, 2130, 300, 356, 10, 'tan'],
      [2126, 2240, 300, 350, 11, 'tanPale'],
      [2236, 2360, 300, 360, 12, 'tan'],
      [2356, 2520, 300, 356, 13, 'tanPale'],
      [2516, 2670, 300, 352, 14, 'tan'],
      [2666, 2840, 300, 358, 15, 'tanPale'],
      [2836, 3010, 300, 350, 16, 'tan'],
      [3006, 3170, 300, 344, 17, 'tanPale'],
    ];
    for (const s of slabs) drawShoreSlab(s[0], s[1], s[2], s[3], s[4], s[5]);

    // the tall thin tree beside the starting slab
    drawStartTree(time);

    // Devil's Bottom, the first rock pile
    drawFacetRock(OPENING_SHAPES.moundYellowR, AUTH_PAL.ochre, { seed: 21 });
    drawFacetRock(OPENING_SHAPES.moundYellowM, AUTH_PAL.yellow, {
      seed: 22,
      hi: [{ pts: [[1730, 236], [1746, 168], [1792, 132], [1796, 206], [1762, 262]], a: 0.34 }],
    });
    drawFacetRock(OPENING_SHAPES.moundYellowL, AUTH_PAL.tan, { seed: 23 });
    drawFacetRock(OPENING_SHAPES.moundFoot, AUTH_PAL.tanPale, { seed: 24 });
    drawFacetRock(OPENING_SHAPES.moundFront, AUTH_PAL.ochre, { seed: 25 });
    // pale sticks poking out from behind the leaning slabs
    ctx.save();
    ctx.lineCap = 'round';
    for (const [x0, y0, x1, y1, w] of [[1702, 92, 1624, 36, 6], [1710, 96, 1642, 56, 5]]) {
      ctx.strokeStyle = '#5b4a2c';
      ctx.lineWidth = w + 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.strokeStyle = '#cdb781';
      ctx.lineWidth = w - 1.5;
      ctx.beginPath();
      ctx.moveTo(x0, y0 - 1);
      ctx.lineTo(x1, y1 - 1);
      ctx.stroke();
    }
    ctx.restore();
    drawFacetRock(OPENING_SHAPES.greyBlock, AUTH_PAL.slate, { seed: 27 });
    drawFacetRock(OPENING_SHAPES.greySlab, AUTH_PAL.slate, {
      seed: 26,
      hi: [{ pts: [[1700, 102], [1712, 70], [1746, 48], [1750, 86], [1722, 126]], a: 0.32 }],
    });

    // orange-paddle cliff
    drawFacetRock(OPENING_SHAPES.cliffFoot, AUTH_PAL.slateDark, { seed: 31 });
    drawFacetRock(OPENING_SHAPES.cliffLowerL, AUTH_PAL.tan, { seed: 32 });
    drawFacetRock(OPENING_SHAPES.cliffLowerM, AUTH_PAL.yellow, {
      seed: 33,
      hi: [{ pts: [[2338, 250], [2356, 180], [2398, 162], [2406, 226], [2372, 276]], a: 0.32 }],
    });
    drawFacetRock(OPENING_SHAPES.cliffOlive, AUTH_PAL.oliveYellow, { seed: 34 });
    drawFacetRock(OPENING_SHAPES.cliffTower, AUTH_PAL.ochre, {
      seed: 35,
      hi: [{ pts: [[2456, 92], [2500, 26], [2524, 44], [2500, 132], [2458, 178]], a: 0.32 }],
      sh: [{ pts: [[2528, 48], [2566, 100], [2540, 198], [2506, 268], [2498, 150]], a: 0.3 }],
    });
    drawOrangePaddle();
    drawPaddleRockArt();
  }

  function drawOpeningForeground(time) {
    drawRowboat();
    drawLogBranch();
    // grass tuft on the hanging boulder at the top of the tower
    drawGrassTuft(2464, -1106, 0.52, 71, '#22381f', '#3d5a2d', '#6b8a46', time);
    drawGrassTuft(2514, -1104, 0.38, 73, '#22381f', '#3d5a2d', '#6b8a46', time);
    // seaside grass clump right of the boat
    drawGrassTuft(1898, 301, 1.05, 41, '#243d26', '#3d5c31', '#668444', time);
    drawGrassTuft(1940, 301, 0.72, 43, '#243d26', '#3d5c31', '#668444', time);
    // waterline glints
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const x = 960 + seeded(i * 4.1 + 2) * 1900 + Math.sin(time * 0.7 + i * 1.3) * 10;
      ctx.strokeStyle = 'rgba(188,214,150,0.34)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, 302.5);
      ctx.lineTo(x + 34 + seeded(i * 2.7) * 46, 302.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // --- custom-drawn tiers 1-4 (translated to p.x / p.y and rotated by p.tilt) ---

  function drawMoundTopPlatform(p) {
    const pts = relShape('bigBoulder', p);
    drawFacetRock(pts, AUTH_PAL.boulder, {
      seed: 41,
      hi: [
        { pts: [[-46, 32], [-20, 6], [20, -6], [32, 30], [-14, 72]], a: 0.34 },
        { pts: [[-58, 108], [-40, 58], [-16, 84], [-30, 138]], a: 0.22 },
      ],
      sh: [
        { pts: [[34, 34], [64, 76], [50, 128], [8, 168], [6, 104]], a: 0.34 },
        { pts: [[-12, 120], [14, 110], [10, 182], [-12, 186]], a: 0.26 },
      ],
    });
    // cracks and a sunlit crest
    ctx.strokeStyle = 'rgba(62,62,42,0.4)';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-28, 40);
    ctx.lineTo(-10, 76);
    ctx.lineTo(-22, 104);
    ctx.moveTo(22, 52);
    ctx.lineTo(30, 92);
    ctx.lineTo(18, 124);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(238,232,172,0.36)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-38, 30);
    ctx.lineTo(-16, 2);
    ctx.lineTo(22, -6);
    ctx.stroke();
  }

  // The yellow rock the orange paddle is wedged under. It sits in the crevice
  // beneath the rooted boulder, so it is scenery / a hookable face rather than
  // a platform.
  function drawPaddleRockArt() {
    const pts = OPENING_SHAPES.paddleRock;
    drawFacetRock(pts, AUTH_PAL.yellow, {
      seed: 36,
      hi: [
        { pts: [[2308, 86], [2322, 54], [2360, 44], [2374, 80], [2340, 112], [2318, 124]], a: 0.36 },
        { pts: [[2284, 158], [2302, 116], [2322, 138], [2314, 180]], a: 0.2 },
      ],
      sh: [
        { pts: [[2370, 84], [2412, 110], [2400, 160], [2356, 186], [2354, 132]], a: 0.34 },
      ],
    });
    // grey cap rock wedged on the left shoulder, right where the paddle roots
    const cap = [[2276, 58], [2288, 38], [2322, 30], [2352, 42], [2344, 60], [2308, 68]];
    drawFacetRock(cap, AUTH_PAL.slate, { seed: 38, grain: false });
    // facet cracks
    ctx.strokeStyle = 'rgba(92,58,28,0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(2362, 72);
    ctx.lineTo(2374, 120);
    ctx.lineTo(2360, 154);
    ctx.moveTo(2328, 132);
    ctx.lineTo(2340, 174);
    ctx.stroke();
  }

  function drawRootedRockPlatform(p) {
    const pts = relShape('rootedBoulder', p);
    drawFacetRock(pts, AUTH_PAL.yellow, {
      seed: 37,
      hi: [
        { pts: [[-56, 34], [-42, -12], [-8, -36], [4, 4], [-22, 58], [-50, 66]], a: 0.34 },
        { pts: [[18, -14], [46, 4], [40, 48], [8, 78], [2, 30]], a: 0.2 },
      ],
      sh: [
        { pts: [[-18, 62], [28, 56], [52, 88], [6, 116], [-42, 104]], a: 0.32 },
      ],
    });
    // rough cracks, roots and sun on the crest
    ctx.strokeStyle = 'rgba(88,56,28,0.5)';
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8, -14);
    ctx.lineTo(2, 26);
    ctx.lineTo(-12, 52);
    ctx.moveTo(30, 24);
    ctx.lineTo(22, 58);
    ctx.lineTo(34, 86);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(248,218,144,0.5)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-44, -8);
    ctx.lineTo(-12, -36);
    ctx.lineTo(22, -36);
    ctx.stroke();
  }

  function drawHutPlatform(p) {
    const w = p.w;
    const h = p.t;
    const half = w / 2;
    const stripe = 15;
    ctx.save();
    // --- striped front face ---
    const bx0 = -half + 8;
    const bw = w - 16;
    const by0 = 6;
    const bh = h - 10;
    // dark left end face
    ctx.fillStyle = '#3c5148';
    ctx.beginPath();
    ctx.moveTo(bx0 - 9, by0 - 6);
    ctx.lineTo(bx0 + 2, by0);
    ctx.lineTo(bx0 + 2, by0 + bh);
    ctx.lineTo(bx0 - 9, by0 + bh - 10);
    ctx.closePath();
    ctx.fill();
    // cream-and-sage stripes
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx0, by0, bw, bh);
    ctx.clip();
    ctx.fillStyle = '#dde7cf';
    ctx.fillRect(bx0, by0, bw, bh);
    ctx.fillStyle = '#5a9a76';
    for (let x = bx0; x < bx0 + bw + stripe; x += stripe * 2) {
      ctx.fillRect(x, by0, stripe, bh);
    }
    // shadow under the eave
    const eave = ctx.createLinearGradient(0, by0, 0, by0 + 18);
    eave.addColorStop(0, 'rgba(18,32,28,0.58)');
    eave.addColorStop(1, 'rgba(18,32,28,0)');
    ctx.fillStyle = eave;
    ctx.fillRect(bx0, by0, bw, 20);
    // grounding shadow toward the bottom
    const low = ctx.createLinearGradient(0, by0 + bh * 0.45, 0, by0 + bh);
    low.addColorStop(0, 'rgba(20,34,28,0)');
    low.addColorStop(1, 'rgba(20,34,28,0.38)');
    ctx.fillStyle = low;
    ctx.fillRect(bx0, by0, bw, bh);
    // sun patch on the right half
    const sun = ctx.createLinearGradient(bx0 + bw * 0.45, 0, bx0 + bw, 0);
    sun.addColorStop(0, 'rgba(255,246,204,0)');
    sun.addColorStop(1, 'rgba(255,246,204,0.24)');
    ctx.fillStyle = sun;
    ctx.fillRect(bx0, by0, bw, bh);
    // weather drips and specks
    for (let i = 0; i < 9; i++) {
      const sx = bx0 + seeded(i * 3.7 + 2) * bw;
      const sy = by0 + 22 + seeded(i * 5.9 + 1) * (bh - 30);
      ctx.fillStyle = 'rgba(30,48,40,0.28)';
      ctx.fillRect(sx, sy, 2.5, 8 + seeded(i) * 12);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(24,36,32,0.65)';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(bx0, by0, bw, bh);

    // --- mint-and-white roof slab ---
    ctx.save();
    ctx.beginPath();
    ctx.rect(-half, -6, w, 14);
    ctx.clip();
    ctx.fillStyle = '#eef5e8';
    ctx.fillRect(-half, -6, w, 14);
    ctx.fillStyle = '#86cba8';
    for (let x = -half; x < half + stripe; x += stripe * 2) {
      ctx.fillRect(x, -6, stripe, 14);
    }
    const roofLight = ctx.createLinearGradient(-half, 0, half, 0);
    roofLight.addColorStop(0, 'rgba(255,255,255,0.24)');
    roofLight.addColorStop(0.55, 'rgba(255,255,255,0)');
    roofLight.addColorStop(1, 'rgba(20,40,32,0.18)');
    ctx.fillStyle = roofLight;
    ctx.fillRect(-half, -6, w, 14);
    ctx.restore();
    // fascia and top highlight
    ctx.fillStyle = '#4d8a6f';
    ctx.fillRect(-half, 8, w, 6);
    ctx.fillStyle = 'rgba(20,40,32,0.35)';
    ctx.fillRect(-half, 13, w, 3);
    ctx.strokeStyle = 'rgba(240,255,244,0.6)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-half + 2, -5);
    ctx.lineTo(half - 2, -5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(22,36,32,0.6)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-half, -6, w, 22);
    ctx.restore();
  }

  function drawGreyBoulderPlatform(p) {
    const pts = relShape('stackLedge', p);
    drawFacetRock(pts, AUTH_PAL.slate, {
      seed: 55,
      hi: [
        { pts: [[-82, 22], [-58, -8], [-8, -22], [22, 6], [-16, 30], [-62, 44]], a: 0.36 },
        { pts: [[28, -14], [68, -4], [86, 32], [42, 34]], a: 0.22 },
      ],
      sh: [
        { pts: [[-30, 44], [22, 40], [64, 66], [24, 88], [-36, 82]], a: 0.32 },
      ],
    });
    // mossy streaks on the grey-green stone
    ctx.strokeStyle = 'rgba(110,140,92,0.45)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-60, 10);
    ctx.lineTo(-34, 22);
    ctx.moveTo(8, -6);
    ctx.lineTo(34, 6);
    ctx.stroke();
  }

  // ---------------------------------------------------------------------------
  // Grey-green rock tower above the stack (tiers 5-8): speckled granite blocks
  // baked into the diorama, plus the four ledges the player actually climbs.
  // ---------------------------------------------------------------------------
  function polyHull(pts) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    let cx = 0;
    let cy = 0;
    for (const [x, y] of pts) {
      cx += x; cy += y;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
    return { left, right, top, bottom, cx: cx / pts.length, cy: cy / pts.length };
  }

  function pointInPoly(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0];
      const yi = pts[i][1];
      const xj = pts[j][0];
      const yj = pts[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  // Angular weathered granite: flat tinted facet planes over a clipped base
  // gradient, a shaded belly, salt-and-pepper speckling and fracture lines.
  function drawTowerRock(pts, pal, opts = {}) {
    const seed = opts.seed || 1;
    const n = pts.length;
    const { left, right, top, bottom } = polyHull(pts);
    const bw = right - left + 24;
    const bh = bottom - top + 24;
    ctx.save();
    traceXY(pts);
    ctx.clip();
    const bg = ctx.createLinearGradient(left, top, right, bottom);
    bg.addColorStop(0, rgbStr(mixRgb(pal.mid, pal.light, 0.4)));
    bg.addColorStop(0.5, rgbStr(pal.mid));
    bg.addColorStop(1, rgbStr(mixRgb(pal.mid, pal.dark, 0.85)));
    ctx.fillStyle = bg;
    ctx.fillRect(left - 12, top - 12, bw, bh);

    if (opts.planes) {
      for (const [pp, col, a] of opts.planes) {
        traceXY(pp);
        ctx.fillStyle = rgbStr(col, a ?? 0.9);
        ctx.fill();
      }
    } else {
      // broad facets fanning out from a ridge point set off-centre
      const px = left + (right - left) * (0.4 + (seeded(seed * 1.7) - 0.5) * 0.18);
      const py = top + (bottom - top) * (0.36 + (seeded(seed * 2.3) - 0.5) * 0.2);
      const contrast = opts.contrast ?? 0.46;
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % n];
        const mx = (a[0] + b[0]) / 2 - px;
        const my = (a[1] + b[1]) / 2 - py;
        const L = Math.hypot(mx, my) || 1;
        let lit = (mx / L) * 0.58 - (my / L) * 0.81;
        lit += (seeded(seed * 2.37 + i * 1.91) - 0.5) * 0.3;
        const t = clamp(lit * contrast, -0.75, 0.75);
        const col = t >= 0 ? mixRgb(pal.mid, pal.light, t) : mixRgb(pal.mid, pal.dark, -t);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.lineTo(px, py);
        ctx.closePath();
        ctx.fillStyle = rgbStr(col, 0.88);
        ctx.fill();
      }
    }

    // shaded belly
    const belly = ctx.createLinearGradient(0, top + bh * 0.55, 0, bottom + 6);
    belly.addColorStop(0, rgbStr(pal.dark, 0));
    belly.addColorStop(1, rgbStr(pal.dark, opts.belly ?? 0.42));
    ctx.fillStyle = belly;
    ctx.fillRect(left - 12, top + bh * 0.55, bw, bh * 0.45 + 8);

    // granite salt-and-pepper
    const speckle = opts.speckle ?? 80;
    for (let i = 0; i < speckle; i++) {
      const sx = left + seeded(seed * 7.3 + i * 2.1) * (right - left);
      const sy = top + seeded(seed * 4.1 + i * 3.7) * (bottom - top);
      if (!pointInPoly(sx, sy, pts)) continue;
      const r = 0.7 + seeded(seed + i * 5.9) * 1.9;
      ctx.fillStyle = i % 2
        ? rgbStr(pal.light, 0.24 + seeded(seed * 2.2 + i) * 0.36)
        : rgbStr(pal.dark, 0.26 + seeded(seed * 3.3 + i) * 0.36);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, TAU);
      ctx.fill();
    }

    // fracture lines
    const cracks = opts.cracks ?? 2;
    ctx.strokeStyle = rgbStr(pal.dark, 0.6);
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < cracks; i++) {
      let x = left + (0.2 + seeded(seed * 4.3 + i * 2.9) * 0.56) * (right - left);
      let y = top + (0.14 + seeded(seed * 6.1 + i * 1.7) * 0.3) * (bottom - top);
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 3; k++) {
        x += (seeded(seed * 3.1 + i * 5.3 + k * 1.9) - 0.5) * 28;
        y += 12 + seeded(seed * 2.3 + i * 4.1 + k * 1.3) * 18;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // inner sunlit bevel
    ctx.strokeStyle = rgbStr(pal.light, opts.rim ?? 0.4);
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    traceXY(pts);
    ctx.stroke();
    ctx.restore();
    traceXY(pts);
    ctx.strokeStyle = rgbStr(pal.dark, 0.72);
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Concrete pipe stub jutting out of the tower's lower-left flank, under the
  // barrel shelf. Its right end is tucked behind twCoreL.
  function drawTowerPipe() {
    ctx.save();
    ctx.translate(2545, -505);
    ctx.rotate(-0.215);
    const halfLen = 82;
    const r = 22;
    // contact shadow underneath
    ctx.fillStyle = 'rgba(14,24,18,0.34)';
    ctx.beginPath();
    ctx.ellipse(6, r + 3, halfLen - 8, 7, 0, 0, TAU);
    ctx.fill();
    // cylinder body
    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, '#98a391');
    g.addColorStop(0.26, '#727e6f');
    g.addColorStop(0.62, '#4d5a53');
    g.addColorStop(1, '#2e3a36');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-halfLen, -r);
    ctx.lineTo(halfLen, -r);
    ctx.lineTo(halfLen, r);
    ctx.lineTo(-halfLen, r);
    ctx.closePath();
    ctx.fill();
    // concrete speckle and a couple of form seams
    ctx.save();
    ctx.beginPath();
    ctx.rect(-halfLen, -r, halfLen * 2, r * 2);
    ctx.clip();
    for (let i = 0; i < 46; i++) {
      const sx = -halfLen + seeded(i * 3.1 + 2.2) * halfLen * 2;
      const sy = -r + seeded(i * 5.7 + 0.4) * r * 2;
      ctx.fillStyle = i % 2 ? 'rgba(206,212,194,0.22)' : 'rgba(28,38,34,0.28)';
      ctx.fillRect(sx, sy, 1.6 + seeded(i * 1.7) * 2.4, 1.4 + seeded(i * 2.3) * 1.8);
    }
    ctx.strokeStyle = 'rgba(26,36,32,0.36)';
    ctx.lineWidth = 1.6;
    for (const sx of [-34, 26]) {
      ctx.beginPath();
      ctx.moveTo(sx, -r);
      ctx.lineTo(sx, r);
      ctx.stroke();
    }
    // top light band
    ctx.strokeStyle = 'rgba(206,214,196,0.4)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-halfLen + 3, -r + 5);
    ctx.lineTo(halfLen - 3, -r + 5);
    ctx.stroke();
    ctx.restore();
    // open mouth at the left end
    ctx.fillStyle = '#5b6760';
    ctx.beginPath();
    ctx.ellipse(-halfLen, 0, 12, r + 2, 0, 0, TAU);
    ctx.fill();
    const ig = ctx.createLinearGradient(0, -r, 0, r);
    ig.addColorStop(0, '#0f1614');
    ig.addColorStop(0.55, '#222c29');
    ig.addColorStop(1, '#3a4641');
    ctx.fillStyle = ig;
    ctx.beginPath();
    ctx.ellipse(-halfLen + 1.5, 0, 8.6, r - 3.5, 0, 0, TAU);
    ctx.fill();
    // lit lip along the upper-left arc of the mouth
    ctx.strokeStyle = 'rgba(204,212,194,0.62)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(-halfLen, 0, 12, r + 2, 0, Math.PI * 0.6, Math.PI * 1.58);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(22,32,28,0.7)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(-halfLen, 0, 12, r + 2, 0, Math.PI * 1.58, Math.PI * 2.6);
    ctx.stroke();
    ctx.restore();
  }

  // Small slatted wooden barrel (upright by default, rotate to lay it down).
  function drawBarrel(x, y, s = 1, rot = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(18,28,20,0.32)';
    ctx.beginPath();
    ctx.ellipse(0, -1, 17.5, 5, 0, 0, TAU);
    ctx.fill();
    const body = () => {
      ctx.beginPath();
      ctx.moveTo(-12, -2);
      ctx.bezierCurveTo(-18, -10, -18, -27, -12, -36);
      ctx.lineTo(12, -36);
      ctx.bezierCurveTo(18, -27, 18, -10, 12, -2);
      ctx.closePath();
    };
    body();
    const g = ctx.createLinearGradient(-17, 0, 17, 0);
    g.addColorStop(0, '#8a5c2c');
    g.addColorStop(0.24, '#d7a25e');
    g.addColorStop(0.58, '#b17a3c');
    g.addColorStop(0.86, '#7a4f25');
    g.addColorStop(1, '#593a1c');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    body();
    ctx.clip();
    ctx.strokeStyle = 'rgba(66,40,18,0.6)';
    ctx.lineWidth = 1.3;
    for (const sx of [-9, -4.5, -1, 3, 8]) {
      ctx.beginPath();
      ctx.moveTo(sx * 0.8, -1);
      ctx.quadraticCurveTo(sx * 1.22, -18, sx * 0.82, -37);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(248,210,146,0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-6.4, -4);
    ctx.quadraticCurveTo(-9.6, -18, -6.6, -34);
    ctx.stroke();
    ctx.restore();
    for (const [hy, hw] of [[-8.5, 15.6], [-29, 13.6]]) {
      ctx.strokeStyle = '#3a3d38';
      ctx.lineWidth = 3.1;
      ctx.beginPath();
      ctx.moveTo(-hw, hy + 1.2);
      ctx.quadraticCurveTo(0, hy - 2.2, hw, hy + 1.2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(196,196,170,0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-hw + 2, hy);
      ctx.quadraticCurveTo(0, hy - 3.1, hw - 2, hy);
      ctx.stroke();
    }
    ctx.fillStyle = '#7d5629';
    ctx.beginPath();
    ctx.ellipse(0, -36, 12, 4.4, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#a3723c';
    ctx.beginPath();
    ctx.ellipse(0, -36.4, 9.4, 3.2, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52,32,14,0.7)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, -36, 12, 4.4, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // A drift of tiny red and pink flowers on the mossy tower shelf.
  function drawTowerFlowerBed(x0, x1, y, seed, time = 0) {
    ctx.save();
    ctx.lineCap = 'round';
    const n = 17;
    for (let i = 0; i < n; i++) {
      const u = (i + seeded(seed * 1.3 + i * 2.7) * 0.8) / n;
      const fx = lerp(x0, x1, u);
      const h = 7 + seeded(seed * 2.1 + i * 3.3) * 9;
      const sway = Math.sin(time * 1.25 + seed + i * 0.8) * 1.5;
      ctx.strokeStyle = i % 3 === 0 ? '#5f7c42' : '#3d5a30';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(fx, y + 1);
      ctx.quadraticCurveTo(fx + sway * 0.4, y - h * 0.55, fx + sway, y - h);
      ctx.stroke();
      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(92,122,64,0.9)';
        ctx.beginPath();
        ctx.ellipse(fx + 2.4, y - h * 0.42, 2.6, 1.2, -0.5, 0, TAU);
        ctx.fill();
      }
      const bx = fx + sway;
      const by = y - h;
      ctx.fillStyle = i % 4 === 0 ? '#e0556f' : i % 4 === 1 ? '#c93a5a' : i % 4 === 2 ? '#ee7f8f' : '#f3d2cd';
      ctx.beginPath();
      ctx.arc(bx, by, 1.9 + seeded(seed + i * 4.1) * 1.1, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,240,220,0.85)';
      ctx.beginPath();
      ctx.arc(bx - 0.7, by - 0.7, 0.75, 0, TAU);
      ctx.fill();
      if (i % 3 === 0) {
        ctx.fillStyle = i % 2 ? '#d84666' : '#ec6f84';
        ctx.beginPath();
        ctx.arc(bx + 3.1, by + 1.8, 1.5, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Scenic blocks of the tower, painted into the baked diorama.
  function drawTowerDiorama() {
    // right shoulder, leaning up behind the cap
    drawTowerRock(TOWER_SHAPES.twTopR, AUTH_PAL.graniteDark, { seed: 78, speckle: 64, contrast: 0.4 });
    drawTowerRock(TOWER_SHAPES.twBackR, AUTH_PAL.granite, {
      seed: 76, speckle: 96, contrast: 0.44,
      planes: [
        [[[3008, -1010], [3052, -1124], [3132, -1188], [3148, -1096], [3082, -1010], [3050, -960]], [176, 184, 158], 0.5],
        [[[3132, -1188], [3214, -1152], [3238, -1044], [3192, -936], [3148, -1096]], [74, 90, 78], 0.5],
      ],
    });

    // base block bridging the old stack and the tower
    drawTowerRock(TOWER_SHAPES.twFoot, AUTH_PAL.granite, {
      seed: 71, speckle: 80, contrast: 0.42,
      planes: [
        [[[2770, -352], [2784, -448], [2814, -490], [2866, -504], [2860, -430], [2822, -364]], [192, 194, 162], 0.5],
        [[[2866, -504], [2912, -476], [2934, -410], [2918, -350], [2884, -428]], [76, 92, 78], 0.5],
      ],
    });

    drawTowerPipe();

    // main column
    drawTowerRock(TOWER_SHAPES.twCoreR, AUTH_PAL.graniteDark, {
      seed: 72, speckle: 90, contrast: 0.42, cracks: 3,
      planes: [
        [[[2718, -530], [2752, -652], [2816, -744], [2848, -724], [2804, -636], [2768, -532], [2774, -470], [2742, -462]], [150, 162, 140], 0.5],
        [[[2816, -744], [2904, -770], [2940, -700], [2872, -660], [2848, -724]], [112, 128, 110], 0.5],
        [[[2940, -700], [2976, -720], [2998, -624], [2962, -512], [2924, -520], [2938, -620]], [54, 70, 62], 0.5],
        [[[2800, -418], [2892, -424], [2962, -512], [2938, -620], [2872, -660], [2848, -724], [2804, -636], [2774, -470]], [86, 102, 86], 0.35],
      ],
    });
    drawTowerRock(TOWER_SHAPES.twRightMid, AUTH_PAL.granite, { seed: 73, speckle: 92, contrast: 0.46 });
    drawTowerRock(TOWER_SHAPES.twCoreL, AUTH_PAL.granite, {
      seed: 74, speckle: 86, contrast: 0.44,
      planes: [
        [[[2606, -514], [2620, -596], [2652, -654], [2676, -640], [2654, -580], [2636, -508], [2652, -460]], [190, 192, 160], 0.45],
        [[[2716, -674], [2758, -626], [2764, -548], [2736, -488], [2712, -560], [2694, -640]], [70, 86, 72], 0.42],
      ],
    });
    drawTowerRock(TOWER_SHAPES.twCoreMid, AUTH_PAL.granite, { seed: 75, speckle: 96, contrast: 0.46, cracks: 3 });

    // pale prism blocks wedged under the cap
    drawTowerRock(TOWER_SHAPES.twPrismB, AUTH_PAL.graniteCool, {
      seed: 83, speckle: 16, cracks: 2, rim: 0.5, belly: 0.3,
      planes: [
        [[[2898, -884], [2936, -1000], [3002, -1058], [3008, -976], [2962, -902]], [234, 232, 204], 0.92],
        [[[3002, -1058], [3064, -1028], [3072, -930], [3024, -846], [3008, -976]], [188, 198, 186], 0.92],
        [[[2962, -902], [3008, -976], [3024, -846], [2952, -828]], [226, 210, 164], 0.9],
        [[[2940, -850], [2952, -828], [3024, -846], [2996, -880]], [214, 168, 110], 0.78],
        [[[3064, -1028], [3072, -930], [3048, -902], [3052, -1000]], [90, 102, 96], 0.6],
        [[[2936, -1000], [3002, -1058], [3008, -1016], [2952, -978]], [250, 246, 220], 0.5],
      ],
    });
    drawTowerRock(TOWER_SHAPES.twPrismA, AUTH_PAL.graniteCream, {
      seed: 82, speckle: 16, cracks: 2, rim: 0.5, belly: 0.3,
      planes: [
        [[[2728, -882], [2772, -1000], [2842, -1052], [2854, -968], [2812, -896], [2762, -852]], [242, 236, 206], 0.92],
        [[[2842, -1052], [2906, -1034], [2926, -944], [2884, -852], [2854, -968]], [196, 204, 188], 0.9],
        [[[2762, -852], [2812, -896], [2854, -968], [2884, -852], [2806, -818]], [232, 214, 168], 0.9],
        [[[2794, -856], [2806, -818], [2884, -852], [2866, -896]], [222, 176, 118], 0.78],
        [[[2906, -1034], [2926, -944], [2904, -922], [2898, -1008]], [96, 108, 100], 0.6],
        [[[2772, -1000], [2842, -1052], [2854, -1010], [2792, -980]], [252, 248, 222], 0.55],
      ],
    });

    // overhanging "bird" boulder at the upper-left of the tower
    drawTowerRock(TOWER_SHAPES.twBirdBeak, AUTH_PAL.graniteDark, { seed: 80, speckle: 46, contrast: 0.42, belly: 0.36 });
    drawTowerRock(TOWER_SHAPES.twBirdBody, AUTH_PAL.granite, {
      seed: 79, speckle: 104, contrast: 0.48, cracks: 3,
      planes: [
        [[[2368, -986], [2392, -1058], [2448, -1104], [2508, -1108], [2464, -1058], [2416, -1010], [2408, -952]], [188, 190, 158], 0.45],
        [[[2508, -1108], [2556, -1082], [2578, -1044], [2548, -1010], [2500, -988], [2504, -1052]], [78, 94, 80], 0.45],
      ],
    });
  }

  // --- tower ledges (translated to p.x / p.y and rotated by p.tilt) ---

  // Tier 5: the big table slab the two barrels sit on.
  function drawTowerTablePlatform(p, time = 0) {
    const pts = [
      [-97, 5], [-88, -4], [-42, -6], [20, -4], [70, -3], [96, 3],
      [93, 19], [66, 33], [22, 42], [-22, 40], [-64, 29], [-92, 17],
    ];
    drawTowerRock(pts, AUTH_PAL.granite, {
      seed: 101, speckle: 80, cracks: 2,
      planes: [
        [[[-97, 5], [-88, -4], [-42, -6], [20, -4], [70, -3], [96, 3], [94, 12], [40, 14], [-20, 13], [-70, 12], [-94, 12]], [214, 210, 174], 0.78],
        [[[-94, 12], [-70, 12], [-20, 13], [40, 14], [94, 12], [93, 19], [66, 33], [22, 42], [-22, 40], [-64, 29], [-92, 17]], [88, 102, 84], 0.46],
        [[[-97, 5], [-88, -4], [-74, 12], [-94, 12]], [238, 232, 198], 0.55],
        [[[70, -3], [96, 3], [93, 19], [74, 14]], [72, 88, 74], 0.4],
      ],
    });
    // two wooden barrels resting on the left half of the shelf
    drawBarrel(-74, -5, 0.82, 0);
    drawBarrel(-46, -18, 0.78, Math.PI / 2 - 0.07);
    // dry tufts on the right shoulder
    drawGrassTuft(54, -3, 0.38, 104, '#2b4326', '#486534', '#738f4c', time);
    drawGrassTuft(74, -2, 0.3, 105, '#2b4326', '#486534', '#738f4c', time);
  }

  // Tier 6: mossy shelf with a drift of red flowers and a rust-brown wedge.
  function drawTowerFlowerPlatform(p, time = 0) {
    const pts = [
      [-82, 6], [-76, -4], [-36, -5], [18, -4], [70, -3], [83, 8],
      [80, 33], [46, 46], [4, 46], [-42, 38], [-74, 26],
    ];
    drawTowerRock(pts, AUTH_PAL.granite, {
      seed: 111, speckle: 100, cracks: 2,
      planes: [
        [[[-76, -4], [-36, -5], [18, -4], [70, -3], [79, 4], [40, 9], [-6, 10], [-50, 9], [-77, 3]], [150, 164, 114], 0.72],
        [[[-77, 3], [-50, 9], [-6, 10], [40, 9], [79, 4], [80, 18], [46, 30], [4, 31], [-42, 25], [-73, 14]], [182, 186, 154], 0.55],
        [[[-42, 25], [4, 31], [46, 30], [80, 18], [80, 33], [46, 46], [4, 46], [-42, 38], [-74, 26], [-73, 14]], [76, 92, 78], 0.6],
        [[[70, -3], [83, 8], [80, 33], [62, 26], [68, 12]], [70, 86, 72], 0.45],
      ],
    });
    drawTowerRock([[26, -4], [36, -28], [54, -40], [72, -28], [77, -2], [52, 5]], AUTH_PAL.rust, {
      seed: 112, speckle: 22, cracks: 1, rim: 0.3, belly: 0.3,
      planes: [
        [[[26, -4], [36, -28], [54, -40], [52, -20], [40, -6]], [212, 170, 118], 0.6],
        [[[54, -40], [72, -28], [77, -2], [60, 2], [58, -22]], [128, 86, 52], 0.55],
      ],
    });
    drawTowerFlowerBed(-74, 20, -4, 113, time);
    drawGrassTuft(-68, -4, 0.42, 114, '#2b4326', '#486534', '#738f4c', time);
    drawGrassTuft(4, -4, 0.46, 115, '#2b4326', '#486534', '#738f4c', time);
    drawGrassTuft(18, -3, 0.3, 116, '#2b4326', '#486534', '#738f4c', time);
  }

  // Tier 7: small flat slab ledge with dangling root threads.
  function drawTowerSlabPlatform(p) {
    const pts = [
      [-62, 4], [-56, -3], [-22, -4], [18, -3], [58, -2], [63, 6],
      [48, 15], [12, 22], [-24, 21], [-52, 13],
    ];
    drawTowerRock(pts, AUTH_PAL.granite, {
      seed: 131, speckle: 48, cracks: 2,
      planes: [
        [[[-56, -3], [-22, -4], [18, -3], [58, -2], [60, 3], [20, 5], [-24, 5], [-55, 2]], [216, 212, 176], 0.76],
        [[[-55, 2], [-24, 5], [20, 5], [60, 3], [63, 6], [48, 15], [12, 22], [-24, 21], [-52, 13], [-60, 7]], [84, 98, 80], 0.5],
      ],
    });
    ctx.strokeStyle = 'rgba(64,58,40,0.7)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-14, 20);
    ctx.lineTo(-16, 34);
    ctx.lineTo(-12, 44);
    ctx.moveTo(18, 20);
    ctx.lineTo(20, 30);
    ctx.lineTo(16, 38);
    ctx.stroke();
    drawGrassTuft(-34, -3, 0.3, 132, '#2b4326', '#486534', '#738f4c', 0);
  }

  // Tier 8: pale cream cap boulder that crowns the tower.
  function drawTowerCapPlatform(p, time = 0) {
    const pts = [
      [-94, 12], [-88, -2], [-48, -5], [16, -4], [66, -3], [90, 10],
      [82, 32], [52, 54], [4, 66], [-42, 60], [-78, 40],
    ];
    drawTowerRock(pts, AUTH_PAL.graniteCream, {
      seed: 121, speckle: 74, cracks: 2,
      planes: [
        [[[-88, -2], [-48, -5], [16, -4], [66, -3], [78, 6], [30, 12], [-24, 12], [-74, 8]], [244, 238, 206], 0.72],
        [[[78, 6], [90, 10], [82, 32], [52, 54], [4, 66], [22, 40], [46, 16]], [128, 136, 118], 0.55],
        [[[-42, 60], [-18, 38], [10, 40], [34, 56], [4, 66]], [98, 120, 84], 0.42],
        [[[-94, 12], [-88, -2], [-74, 8], [-70, 26], [-84, 30]], [250, 244, 214], 0.5],
        [[[46, 16], [78, 6], [90, 10], [82, 32], [74, 22]], [84, 96, 84], 0.42],
      ],
    });
    drawGrassTuft(56, -3, 0.42, 122, '#2b4326', '#486534', '#738f4c', time);
    drawGrassTuft(72, -2, 0.3, 123, '#2b4326', '#486534', '#738f4c', time);
  }

  // --- Devil's Chimney (tiers 9-10) -----------------------------------------
  //
  // The two walls sit above the baked opening diorama (which ends at
  // y = -1340), so they are painted live each frame. The polygons come from
  // CHIMNEY_SHAPES and are the same ones that collide.

  // Static walls of the chimney slot: dark boulder on the right, pale
  // tree-topped rock on the left. Two small lamp shelves and three rock lips
  // stick out into the slot as hammer holds.
  function drawChimneyWalls() {
    // --- deep recessed rock behind the slot ---
    drawTowerRock(CHIMNEY_SHAPES.chBack, AUTH_PAL.chimneyDeep, {
      seed: 200, speckle: 34, contrast: 0.34, cracks: 2, belly: 0.55, rim: 0.12,
    });

    // --- right wall: big dark boulder ---
    drawTowerRock(CHIMNEY_SHAPES.chRight, AUTH_PAL.chimneyDark, {
      seed: 201, speckle: 110, contrast: 0.46, cracks: 4, belly: 0.5, rim: 0.22,
      planes: [
        [[[3018, -1850], [3044, -1888], [3112, -1896], [3150, -1852], [3084, -1800], [3024, -1780], [3022, -1820]], [130, 136, 128], 0.55],
        [[[3150, -1852], [3172, -1872], [3212, -1810], [3234, -1730], [3252, -1640], [3257, -1540], [3244, -1440], [3214, -1350], [3188, -1290], [3202, -1440], [3218, -1590], [3196, -1730], [3130, -1800]], [24, 33, 38], 0.6],
        // lighter band down the slot-side flank, shelves included
        [[[3018, -1850], [3044, -1888], [3084, -1800], [3130, -1800], [3196, -1730], [3218, -1590], [3202, -1440], [3188, -1290], [3142, -1235], [3088, -1202], [3062, -1232], [3072, -1300], [3076, -1346], [3020, -1352], [3020, -1370], [3070, -1370], [3070, -1404], [3056, -1520], [2996, -1528], [2996, -1548], [3048, -1548], [3046, -1584], [3030, -1714], [2974, -1720], [2974, -1734], [3026, -1734], [3024, -1766], [3022, -1820]], [104, 112, 108], 0.34],
        [[[3088, -1202], [3142, -1235], [3188, -1290], [3240, -1420], [3200, -1330], [3140, -1300], [3072, -1310], [3062, -1232]], [118, 124, 112], 0.42],
        // dark undersides of the three shelves
        [[[3076, -1346], [3020, -1352], [3020, -1362], [3074, -1358]], [16, 22, 26], 0.5],
        [[[3056, -1520], [2996, -1528], [2996, -1538], [3054, -1532]], [16, 22, 26], 0.5],
        [[[3030, -1714], [2974, -1720], [2974, -1728], [3028, -1724]], [16, 22, 26], 0.5],
      ],
    });
    // mineral streaks running down the boulder
    ctx.save();
    traceXY(CHIMNEY_SHAPES.chRight);
    ctx.clip();
    ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const x0 = 3030 + seeded(i * 3.7 + 1) * 190;
      const y0 = -1880 + seeded(i * 5.1 + 2) * 240;
      const len = 110 + seeded(i * 2.3 + 4) * 190;
      ctx.strokeStyle = i % 2 ? 'rgba(18,26,30,0.34)' : 'rgba(176,176,158,0.12)';
      ctx.lineWidth = 3 + seeded(i * 4.3) * 5;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(x0 + 8, y0 + len * 0.35, x0 - 10, y0 + len * 0.7, x0 + 4, y0 + len);
      ctx.stroke();
    }
    ctx.restore();

    // --- left wall: pale rock with the tree on top ---
    drawTowerRock(CHIMNEY_SHAPES.chLeft, AUTH_PAL.chimneyPale, {
      seed: 202, speckle: 96, contrast: 0.44, cracks: 3, belly: 0.34, rim: 0.5,
      planes: [
        [[[2722, -1832], [2760, -1840], [2894, -1838], [2912, -1812], [2890, -1800], [2820, -1790], [2760, -1796], [2714, -1808]], [250, 244, 220], 0.72],
        [[[2722, -1740], [2760, -1796], [2820, -1790], [2802, -1680], [2762, -1560], [2752, -1630]], [238, 230, 200], 0.5],
        // shadowed chimney-side face, including the hold profiles
        [[[2894, -1838], [2904, -1822], [2894, -1800], [2894, -1745], [2898, -1640], [2950, -1640], [2950, -1618], [2908, -1610], [2934, -1462], [2980, -1462], [2980, -1440], [2938, -1436], [2948, -1360], [2898, -1360], [2852, -1404], [2886, -1440], [2902, -1520], [2896, -1610], [2904, -1700], [2892, -1770], [2880, -1822]], [86, 98, 92], 0.52],
        // dark undersides of the two shelves
        [[[2938, -1436], [2980, -1440], [2980, -1450], [2936, -1448]], [52, 64, 60], 0.5],
        [[[2908, -1610], [2950, -1618], [2950, -1628], [2910, -1622]], [52, 64, 60], 0.5],
      ],
    });
    // bright top faces of the holds on both walls
    ctx.fillStyle = 'rgba(248,242,216,0.88)';
    ctx.beginPath();
    ctx.moveTo(2898, -1640); ctx.lineTo(2956, -1640); ctx.lineTo(2950, -1631); ctx.lineTo(2903, -1632); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(2934, -1462); ctx.lineTo(2984, -1462); ctx.lineTo(2979, -1453); ctx.lineTo(2939, -1454); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(168,172,158,0.66)';
    ctx.beginPath();
    ctx.moveTo(3020, -1370); ctx.lineTo(3074, -1370); ctx.lineTo(3068, -1361); ctx.lineTo(3025, -1362); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(2996, -1548); ctx.lineTo(3052, -1548); ctx.lineTo(3046, -1539); ctx.lineTo(3001, -1540); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(2974, -1734); ctx.lineTo(3030, -1734); ctx.lineTo(3024, -1725); ctx.lineTo(2979, -1726); ctx.closePath();
    ctx.fill();
  }

  // Wall-mounted lamp: a caged warm bulb on a short iron bracket. side = +1
  // reaches to the right of the anchor (left wall), -1 to the left.
  function drawChimneyLamp(x, y, side, time, idx) {
    const flicker = 0.9 + 0.1 * Math.sin(time * 7.1 + idx * 2.3) + 0.04 * Math.sin(time * 17.3 + idx);
    const cx = x + side * 5;
    const cy = y - 14;
    softEllipse(cx, cy, 74 * flicker, 74 * flicker, '255,168,72', 0.2);
    softEllipse(cx, cy, 36 * flicker, 36 * flicker, '255,206,126', 0.4);
    // bracket
    ctx.strokeStyle = '#241c18';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - side * 8, y + 2);
    ctx.lineTo(x - side * 8, y - 12);
    ctx.quadraticCurveTo(x - side * 8, y - 20, cx, y - 20);
    ctx.lineTo(cx, cy - 10);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(214,178,128,0.34)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - side * 8, y);
    ctx.lineTo(x - side * 8, y - 12);
    ctx.stroke();
    // cap, glass, base
    ctx.fillStyle = '#1b1512';
    roundRectPath(ctx, cx - 8, cy - 12, 16, 5, 2);
    ctx.fill();
    const g = ctx.createLinearGradient(0, cy - 8, 0, cy + 12);
    g.addColorStop(0, '#fff7d6');
    g.addColorStop(0.5, '#ffd67d');
    g.addColorStop(1, '#f59a3c');
    ctx.fillStyle = g;
    roundRectPath(ctx, cx - 6, cy - 7, 12, 19, 4);
    ctx.fill();
    ctx.fillStyle = `rgba(255,252,232,${0.7 + flicker * 0.2})`;
    roundRectPath(ctx, cx - 2.4, cy - 3, 4.8, 9, 2);
    ctx.fill();
    ctx.strokeStyle = '#211812';
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, cx - 6, cy - 7, 12, 19, 4);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy + 12);
    ctx.lineTo(cx + 9, cy + 12);
    ctx.lineTo(cx + 6, cy + 16);
    ctx.lineTo(cx - 6, cy + 16);
    ctx.closePath();
    ctx.fillStyle = '#1b1512';
    ctx.fill();
  }

  // The gnarled pine rooted on the chimney-exit rock.
  function drawChimneyTree(time) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const branch = (x0, y0, cx1, cy1, x1, y1, w, lit = true) => {
      ctx.strokeStyle = '#35291a';
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx1, cy1, x1, y1);
      ctx.stroke();
      if (lit) {
        ctx.strokeStyle = 'rgba(182,158,96,0.6)';
        ctx.lineWidth = Math.max(1.1, w * 0.34);
        ctx.beginPath();
        ctx.moveTo(x0 - w * 0.2, y0 - 0.6);
        ctx.quadraticCurveTo(cx1 - w * 0.2, cy1 - 1.4, x1 - 0.6, y1 - 0.6);
        ctx.stroke();
      }
    };
    // roots sprawled over the rock top
    branch(2766, -1836, 2742, -1843, 2712, -1838, 6.5, false);
    branch(2768, -1836, 2792, -1842, 2820, -1837, 5.5, false);
    // leaning trunk
    ctx.strokeStyle = '#35291a';
    ctx.beginPath();
    ctx.moveTo(2764, -1834);
    ctx.bezierCurveTo(2760, -1870, 2736, -1898, 2726, -1936);
    ctx.bezierCurveTo(2720, -1962, 2708, -1986, 2702, -2016);
    ctx.lineWidth = 15;
    ctx.stroke();
    ctx.strokeStyle = '#8a7444';
    ctx.beginPath();
    ctx.moveTo(2759, -1836);
    ctx.bezierCurveTo(2755, -1870, 2731, -1900, 2721, -1938);
    ctx.bezierCurveTo(2715, -1962, 2703, -1986, 2697, -2012);
    ctx.lineWidth = 6.5;
    ctx.stroke();
    // bark flecks
    for (let i = 0; i < 16; i++) {
      const t = seeded(i * 3.1 + 2);
      const yy = -1842 - t * 160;
      const xx = 2762 - t * 56 + (seeded(i * 5.3) - 0.5) * 8;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(190,168,104,0.56)' : 'rgba(34,26,14,0.56)';
      ctx.lineWidth = i % 3 === 0 ? 1.7 : 1.3;
      ctx.beginPath();
      ctx.moveTo(xx - 3, yy);
      ctx.lineTo(xx + 2, yy - 5);
      ctx.stroke();
    }
    // boughs
    branch(2746, -1900, 2700, -1902, 2652, -1882, 7.5);
    branch(2700, -1902, 2676, -1920, 2638, -1926, 4.6);
    branch(2734, -1946, 2768, -1952, 2800, -1938, 6.4);
    branch(2768, -1952, 2790, -1970, 2806, -1990, 4.2);
    branch(2718, -1984, 2676, -1992, 2644, -2020, 5.8);
    branch(2676, -1992, 2662, -2008, 2648, -2000, 3.8, false);
    branch(2706, -2006, 2734, -2026, 2762, -2046, 5.2);
    // needle clusters
    const pal = [[40, 58, 36], [82, 100, 48], [132, 142, 70]];
    const tufts = [
      [2702, -2040, 40, 201, -Math.PI / 2 - 0.06, 2.4],
      [2650, -1884, 34, 202, -Math.PI * 0.84, 2.0],
      [2638, -1928, 32, 203, -Math.PI * 0.8, 2.0],
      [2802, -1936, 32, 204, -Math.PI * 0.22, 2.0],
      [2806, -1992, 28, 205, -Math.PI * 0.3, 1.9],
      [2644, -2022, 36, 206, -Math.PI * 0.76, 2.1],
      [2762, -2048, 32, 207, -Math.PI * 0.34, 2.1],
      [2712, -1994, 26, 208, -Math.PI * 0.62, 1.8],
    ];
    for (const [tx, ty, len, seed, ang, spread] of tufts) {
      const sway = Math.sin(time * 1.05 + seed) * 0.05;
      drawNeedleCluster(tx, ty, len, seed, {
        baseAng: ang + sway, spread, count: 11, droop: 0.34, pal, fan: 0.95,
      });
    }
    ctx.restore();
  }

  // Tier 9: the base rock at the mouth of the chimney.
  function drawChimneyFootPlatform(p, time = 0) {
    const pts = [
      [-60, 7], [-55, -2], [-26, -4], [8, -3], [40, -3], [57, 2], [61, 10],
      [52, 22], [30, 36], [6, 43], [-22, 41], [-46, 30], [-57, 18],
    ];
    drawTowerRock(pts, AUTH_PAL.granite, {
      seed: 211, speckle: 86, cracks: 2,
      planes: [
        [[[-55, -2], [-26, -4], [8, -3], [40, -3], [57, 2], [52, 8], [14, 12], [-24, 11], [-54, 5]], [222, 218, 184], 0.76],
        [[[-54, 5], [-24, 11], [14, 12], [52, 8], [61, 10], [52, 22], [30, 36], [6, 43], [-22, 41], [-46, 30], [-57, 18]], [92, 106, 88], 0.5],
        [[[40, -3], [57, 2], [61, 10], [48, 8], [42, 2]], [150, 164, 140], 0.45],
        [[[-60, 7], [-55, -2], [-54, 5], [-54, 16], [-58, 17]], [240, 234, 202], 0.5],
      ],
    });
    drawGrassTuft(-40, -3, 0.32, 212, '#2b4326', '#486534', '#738f4c', time);
    drawGrassTuft(34, -3, 0.28, 213, '#2b4326', '#486534', '#738f4c', time);
  }

  // Tier 10: the pale tree-topped rock at the top of the chimney.
  function drawChimneyExitPlatform(p, time = 0) {
    const pts = [
      [-68, 10], [-62, -2], [-36, -5], [-4, -4], [28, -4], [60, -3], [71, 7],
      [68, 22], [46, 38], [14, 48], [-18, 47], [-46, 38], [-62, 24],
    ];
    drawTowerRock(pts, AUTH_PAL.graniteCream, {
      seed: 221, speckle: 78, cracks: 3,
      planes: [
        [[[-62, -2], [-36, -5], [-4, -4], [28, -4], [60, -3], [66, 5], [30, 10], [-8, 10], [-50, 7]], [248, 242, 214], 0.76],
        [[[66, 5], [71, 7], [68, 22], [46, 38], [14, 48], [30, 34], [50, 16]], [132, 142, 120], 0.52],
        [[[-18, 47], [4, 30], [30, 32], [14, 48], [-18, 47]], [98, 116, 86], 0.42],
        [[[-68, 10], [-62, -2], [-50, 7], [-48, 24], [-62, 24]], [246, 240, 212], 0.5],
        [[[-4, 10], [30, 10], [50, 16], [30, 34], [4, 30], [-12, 22]], [210, 208, 180], 0.34],
      ],
    });
    drawGrassTuft(42, -3, 0.4, 222, '#2b4326', '#486534', '#738f4c', time);
    drawGrassTuft(56, -2, 0.3, 223, '#2b4326', '#486534', '#738f4c', time);
    drawGrassTuft(-40, -2, 0.26, 224, '#2b4326', '#486534', '#738f4c', time);
  }

  function drawFlag(x, yBase, height, colorA, colorB, dir, time, phase = 0) {
    ctx.save();
    ctx.strokeStyle = '#2a1a12';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, yBase);
    ctx.lineTo(x, yBase - height);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,216,160,0.46)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x - 1, yBase - 2);
    ctx.lineTo(x - 1, yBase - height);
    ctx.stroke();
    ctx.fillStyle = '#e2b25e';
    ctx.beginPath();
    ctx.arc(x, yBase - height - 2, 3, 0, TAU);
    ctx.fill();

    const top = yBase - height + 2;
    const fw = 42;
    const fh = 24;
    ctx.beginPath();
    ctx.moveTo(x, top);
    for (let i = 1; i <= 6; i++) {
      const u = i / 6;
      const wave = Math.sin(u * 7.2 - time * 4.4 + phase) * 4.2 * u;
      ctx.lineTo(x + dir * fw * u, top + wave);
    }
    for (let i = 6; i >= 0; i--) {
      const u = i / 6;
      const wave = Math.sin(u * 7.2 - time * 4.4 + phase + 0.5) * 4.2 * u;
      ctx.lineTo(x + dir * fw * u, top + fh - u * 5 + wave);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(x, top, x + dir * fw, top + fh);
    g.addColorStop(0, colorA);
    g.addColorStop(1, colorB);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(50,25,15,0.38)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    // little emblem
    ctx.fillStyle = 'rgba(255,243,210,0.86)';
    ctx.beginPath();
    ctx.arc(x + dir * fw * 0.42, top + fh * 0.42, 4.2, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawSummitDecor(time) {
    const cx = GOAL.x;
    const cy = GOAL.y - 92;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.3);
    // golden beacon
    softEllipse(cx, cy, 150 + pulse * 12, 150 + pulse * 12, '255,192,88', 0.22 + pulse * 0.05);
    softEllipse(cx, cy, 70, 70, '255,222,150', 0.3);
    ctx.save();
    ctx.translate(cx, cy);
    // rays
    ctx.save();
    ctx.rotate(time * 0.18);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      const r1 = 36 + (i % 2) * 9;
      const r2 = r1 + 15 + (i % 3) * 5 + pulse * 4;
      ctx.strokeStyle = `rgba(255,220,146,${0.24 + (i % 2) * 0.12})`;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
      ctx.stroke();
    }
    ctx.restore();
    // star
    ctx.shadowColor = 'rgba(255,190,82,0.9)';
    ctx.shadowBlur = 18 + pulse * 10;
    const sg = ctx.createLinearGradient(0, -18, 0, 18);
    sg.addColorStop(0, '#fff5cf');
    sg.addColorStop(0.5, '#ffd06d');
    sg.addColorStop(1, '#e8912e');
    ctx.fillStyle = sg;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * TAU;
      const r = i % 2 === 0 ? 17 + pulse * 1.5 : 7.2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.restore();

    // dashed goal ring around the summit center
    ctx.save();
    ctx.translate(GOAL.x, GOAL.y);
    ctx.rotate(time * 0.22);
    ctx.strokeStyle = `rgba(255,219,142,${0.2 + pulse * 0.14})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, GOAL.r - 6, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawParticles() {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const a = clamp(p.life / p.maxLife, 0, 1);
      if (p.type === 'dust') {
        const fade = easeOutCubic(a);
        const r = p.size * (1.25 - a * 0.3);
        softEllipse(p.x, p.y, r, r * 0.82, p.color, 0.36 * fade);
      } else if (p.type === 'spark') {
        ctx.strokeStyle = `rgba(255,${Math.round(180 + 60 * a)},${Math.round(80 + 80 * a)},${a})`;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025);
        ctx.stroke();
      } else if (p.type === 'sweat') {
        ctx.fillStyle = `rgba(196,232,246,${0.72 * a})`;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.size * 0.72, p.size, Math.atan2(p.vy, p.vx) + Math.PI / 2, 0, TAU);
        ctx.fill();
      } else if (p.type === 'confetti') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.rot * 1.7));
        ctx.globalAlpha = Math.min(1, a * 2.4);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size * 0.32, p.size, p.size * 0.64);
        ctx.restore();
      }
    }
  }

  function drawWorld(time) {
    const halfW = viewW / (2 * camera.zoom);
    const halfH = viewH / (2 * camera.zoom);
    const vx0 = camera.x - halfW;
    const vx1 = camera.x + halfW;
    const vy0 = camera.y - halfH;
    const vy1 = camera.y + halfH;
    const near = [];
    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      const padX = 90;
      if (p.x + p.w / 2 + padX < vx0 || p.x - p.w / 2 - padX > vx1) continue;
      if (p.y - 170 > vy1 || p.y + p.t + 190 < vy0) continue;
      near.push(i);
      if (!AUTH_PLATFORM_STYLES.has(p.style)) drawSupport(p, i);
    }
    const chimneyNear = vy1 > -1990 && vy0 < -1130 && vx1 > 2580 && vx0 < 3320;
    const openingNear = vy1 > BASE_Y0 && vx1 > BASE_X0 && vx0 < BASE_X0 + BASE_W;
    if (openingNear) drawBase(time);
    if (chimneyNear) drawChimneyWalls();
    for (const i of near) drawPlatform(platforms[i], i, time);
    if (chimneyNear) {
      // two lamps on opposite walls: the lower one on the right wall, the
      // higher one on the left wall (as in the real chimney)
      drawChimneyLamp(2906, -1640, 1, time, 2);
      drawChimneyLamp(3038, -1548, -1, time, 1);
      drawChimneyTree(time);
    }
    if (openingNear) drawOpeningForeground(time);
    if (vy1 > GOAL.y - 280 && vy0 < PEAK_Y + 180 && vx1 > GOAL.x - 240 && vx0 < GOAL.x + 240) drawSummitDecor(time);
  }

  // The massif never moves on its own, so it is painted opaque into a slightly
  // reduced off-screen buffer and then composited translucently over the sky in
  // one pass. The buffer is reused while the camera is still.
  const cragBuffer = document.createElement('canvas');
  const cragBufCtx = cragBuffer.getContext('2d');
  const CRAG_RES = 0.62;
  let cragKey = '';

  function drawCragLayer() {
    const cragFade = 1 - openingAmount();
    if (cragFade < 0.02) return;
    if (camera.y - viewH / (2 * camera.zoom) > 900 || camera.y + viewH / (2 * camera.zoom) < CAMERA_Y_MIN - 40) return;
    const bw = Math.max(2, Math.round(viewW * CRAG_RES));
    const bh = Math.max(2, Math.round(viewH * CRAG_RES));
    const key = `${viewW}|${viewH}|${bw}|${bh}|${camera.x.toFixed(1)}|${camera.y.toFixed(1)}|${camera.zoom.toFixed(3)}`;
    if (cragBuffer.width !== bw || cragBuffer.height !== bh) {
      cragBuffer.width = bw;
      cragBuffer.height = bh;
    }
    if (key !== cragKey) {
      cragKey = key;
      const sx = bw / viewW;
      const sy = bh / viewH;
      cragBufCtx.setTransform(1, 0, 0, 1, 0, 0);
      cragBufCtx.clearRect(0, 0, bw, bh);
      cragBufCtx.setTransform(sx, 0, 0, sy, 0, 0);
      cragBufCtx.save();
      cragBufCtx.translate(viewW / 2, viewH / 2);
      cragBufCtx.scale(camera.zoom, camera.zoom);
      cragBufCtx.translate(-camera.x, -camera.y);
      const mainCtx = ctx;
      ctx = cragBufCtx;
      try {
        drawCrag(simTime);
      } finally {
        ctx = mainCtx;
      }
      cragBufCtx.restore();
    }
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Slightly translucent so the sunset sky glows through the massif and it
    // reads as a hazy, distant cliff rather than a flat wall. It stays out of
    // the way down in the green opening valley.
    ctx.globalAlpha = 0.62 * cragFade;
    ctx.drawImage(cragBuffer, 0, 0, viewW, viewH);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // The man in the cauldron, his hammer, and the aiming reticle
  // ---------------------------------------------------------------------------
  const swingTrail = [];

  function updateTrail(dt) {
    for (let i = swingTrail.length - 1; i >= 0; i--) {
      swingTrail[i].age += dt;
      if (swingTrail[i].age > 0.24) swingTrail.splice(i, 1);
    }
    const speed = Math.hypot(hammer.vx, hammer.vy);
    if (state === 'playing' && speed > 560) {
      const last = swingTrail[swingTrail.length - 1];
      if (!last || Math.hypot(last.x - hammer.x, last.y - hammer.y) > 5) {
        swingTrail.push({ x: hammer.x, y: hammer.y, age: 0, hot: clamp(speed / 1500, 0.2, 1) });
        if (swingTrail.length > 11) swingTrail.shift();
      }
    }
  }

  function drawArm(shoulder, hand, far) {
    const l1 = ARM_UPPER;
    const l2 = ARM_FORE;
    const dx = hand.x - shoulder.x;
    const dy = hand.y - shoulder.y;
    const d = Math.hypot(dx, dy);
    const maxReach = l1 + l2 - 0.6;
    const reach = clamp(d, Math.abs(l1 - l2) + 2, maxReach);
    const ux = d > 1e-4 ? dx / d : 1;
    const uy = d > 1e-4 ? dy / d : 0;
    const a = (l1 * l1 - l2 * l2 + reach * reach) / (2 * reach);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const bx = shoulder.x + ux * a;
    const by = shoulder.y + uy * a;
    const px = -uy;
    const py = ux;
    const e1 = { x: bx + px * h, y: by + py * h };
    const e2 = { x: bx - px * h, y: by - py * h };
    // Let elbows hang down and flare slightly away from the body, like
    // relaxed shoulders, instead of winging up around the head.
    const side = shoulder.x < body.x ? -1 : 1;
    const score1 = (e1.y - shoulder.y) + (e1.x - shoulder.x) * side * 0.45;
    const score2 = (e2.y - shoulder.y) + (e2.x - shoulder.x) * side * 0.45;
    const elbow = score1 >= score2 ? e1 : e2;
    const end = {
      x: shoulder.x + ux * reach,
      y: shoulder.y + uy * reach,
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // outline
    ctx.strokeStyle = far ? '#38201a' : '#43251a';
    ctx.lineWidth = far ? 14.4 : 15.4;
    ctx.beginPath();
    ctx.moveTo(shoulder.x, shoulder.y);
    ctx.lineTo(elbow.x, elbow.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    // skin
    ctx.strokeStyle = far ? '#a97752' : '#c69164';
    ctx.lineWidth = far ? 10.6 : 11.6;
    ctx.beginPath();
    ctx.moveTo(shoulder.x, shoulder.y);
    ctx.lineTo(elbow.x, elbow.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    // deltoid cap so the arm grows out of the shoulder instead of starting
    // as a bare round stroke
    ctx.fillStyle = far ? '#a97752' : '#c69164';
    ctx.beginPath();
    ctx.ellipse(shoulder.x, shoulder.y + 1.2, far ? 7.4 : 7.9, far ? 7.2 : 7.6, 0, 0, TAU);
    ctx.fill();
    // soft top light along the limb
    ctx.strokeStyle = far ? 'rgba(226,180,138,0.32)' : 'rgba(240,204,164,0.44)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(shoulder.x - 1.5, shoulder.y - 2);
    ctx.lineTo(elbow.x - 1.5, elbow.y - 2);
    ctx.lineTo(end.x - 1.2, end.y - 2);
    ctx.stroke();
    // shadow under the limb for roundness
    ctx.strokeStyle = 'rgba(78,42,26,0.24)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(shoulder.x + 2.4, shoulder.y + 2.6);
    ctx.lineTo(elbow.x + 2.4, elbow.y + 2.8);
    ctx.lineTo(end.x + 2.2, end.y + 2.4);
    ctx.stroke();
    // elbow crease so the joint reads when the arm is folded or extended
    ctx.strokeStyle = far ? 'rgba(90,48,30,0.4)' : 'rgba(112,62,40,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(elbow.x, elbow.y, far ? 4.6 : 5.2, 0.2, Math.PI - 0.2);
    ctx.stroke();
    // a few forearm hairs on the near arm
    if (!far) {
      ctx.strokeStyle = 'rgba(66,42,28,0.34)';
      ctx.lineWidth = 1;
      const fdx = end.x - elbow.x;
      const fdy = end.y - elbow.y;
      const fl = Math.hypot(fdx, fdy) || 1;
      const fnx = -fdy / fl;
      const fny = fdx / fl;
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const t = 0.24 + i * 0.13;
        const hx2 = elbow.x + fdx * t + fnx * (i % 2 ? 2.2 : -2.0);
        const hy2 = elbow.y + fdy * t + fny * (i % 2 ? 2.2 : -2.0);
        ctx.moveTo(hx2, hy2);
        ctx.lineTo(hx2 + fdx / fl * 2.2 + fnx * 1.4, hy2 + fdy / fl * 2.2 + fny * 1.4);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawHand(x, y, angle, skin, far) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    // fist wrapped around the shaft (local x runs along the handle)
    ctx.fillStyle = 'rgba(18,10,7,0.22)';
    ctx.beginPath();
    ctx.ellipse(1.2, 2.2, 9.4, 8.0, 0, 0, TAU);
    ctx.fill();
    const hg = ctx.createLinearGradient(0, -8, 0, 8);
    hg.addColorStop(0, far ? '#b98560' : '#d8a67a');
    hg.addColorStop(0.55, skin);
    hg.addColorStop(1, far ? '#8a5c3e' : '#a2704c');
    ctx.fillStyle = hg;
    ctx.strokeStyle = far ? '#38201a' : '#43251a';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.ellipse(0, 0, 7.9, 6.7, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // fingers curled round the handle
    ctx.strokeStyle = 'rgba(66,34,22,0.55)';
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const fx of [-3.8, -1.3, 1.3, 3.8]) {
      ctx.moveTo(fx, -4.6);
      ctx.quadraticCurveTo(fx + 0.8, 0, fx, 4.7);
    }
    ctx.stroke();
    // thumb laid along the top of the grip
    ctx.fillStyle = far ? '#ad7a56' : '#cf9b6e';
    ctx.strokeStyle = far ? '#40251c' : '#4a2a1d';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.ellipse(1.4, -5.3, 4.6, 2.4, -0.12, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // knuckle light
    ctx.fillStyle = 'rgba(255,224,188,0.22)';
    ctx.beginPath();
    ctx.ellipse(-2.2, -3.2, 3.6, 1.5, -0.3, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawHammerHead(angle) {
    ctx.save();
    ctx.translate(hammer.x, hammer.y);
    ctx.rotate(angle);

    // Soft contact shadow, then an asymmetric forged pick. The socket stays
    // local to the shaft: the long hammer poll points right and only the short
    // claw curves to the left, as in the reference tool.
    ctx.fillStyle = 'rgba(10,6,5,0.22)';
    ctx.beginPath();
    ctx.ellipse(1.5, 3.2, 12.2, 14.5, 0, 0, TAU);
    ctx.fill();

    const tracePick = () => {
      ctx.beginPath();
      // Long straight right side and short hooked left side.
      ctx.moveTo(-7.2, -7.8);
      ctx.quadraticCurveTo(-2.5, -10.2, 4.8, -8.4);
      ctx.lineTo(22.8, -4.6);
      ctx.quadraticCurveTo(27.2, -2.5, 28.8, 0);
      ctx.quadraticCurveTo(25.8, 2.6, 19.5, 4.2);
      ctx.lineTo(2.5, 8.6);
      ctx.quadraticCurveTo(-3.6, 9.8, -8.2, 7.2);
      // Concave sweep of the short claw, with a blunt ground tip.
      ctx.bezierCurveTo(-13.4, 5.8, -18.2, 2.4, -20.4, -2.2);
      ctx.bezierCurveTo(-18.2, -4.8, -14.8, -6.1, -11.5, -4.8);
      ctx.bezierCurveTo(-9.2, -3.8, -8.0, -2.5, -7.2, -0.6);
      ctx.closePath();
    };

    const g = ctx.createLinearGradient(-20, -8, 28, 8);
    g.addColorStop(0, '#73797b');
    g.addColorStop(0.24, '#aeb0ad');
    g.addColorStop(0.48, '#d0cfc5');
    g.addColorStop(0.68, '#969b9d');
    g.addColorStop(1, '#555d63');
    tracePick();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#202529';
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.save();
    tracePick();
    ctx.clip();
    // Bright forged plane along the upper shoulder.
    ctx.strokeStyle = 'rgba(255,255,247,0.42)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8.2, -4.2);
    ctx.quadraticCurveTo(5.8, -6.4, 24.5, -1.5);
    ctx.stroke();
    // Darker lower plane and a cool reflection on the claw.
    ctx.strokeStyle = 'rgba(22,27,31,0.36)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-8.8, 5.5);
    ctx.quadraticCurveTo(4.2, 8.0, 23.5, 2.8);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(232,239,237,0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-16.5, -1.8);
    ctx.quadraticCurveTo(-13.2, 1.8, -8.5, 3.2);
    ctx.stroke();
    ctx.restore();

    // A narrow forged collar around the shaft, slightly darker than the head.
    ctx.fillStyle = '#4b5155';
    ctx.strokeStyle = '#202529';
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, -9.2, -7.2, 12.2, 14.2, 3.2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(236,239,233,0.24)';
    roundRectPath(ctx, -7.6, -5.2, 8.8, 3.2, 1.6);
    ctx.fill();

    ctx.restore();
  }

  function drawPoleAndHammer(buttX, buttY, hvx, hvy, gripToHead, handHalf, angle) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // outline
    ctx.strokeStyle = '#2a190f';
    ctx.lineWidth = 9.6;
    ctx.beginPath();
    ctx.moveTo(buttX, buttY);
    ctx.lineTo(hammer.x, hammer.y);
    ctx.stroke();
    // wood
    const poleGrad = ctx.createLinearGradient(buttX, buttY, hammer.x, hammer.y);
    poleGrad.addColorStop(0, '#6c4528');
    poleGrad.addColorStop(0.32, '#b47f4d');
    poleGrad.addColorStop(0.66, '#906034');
    poleGrad.addColorStop(1, '#c59661');
    ctx.strokeStyle = poleGrad;
    ctx.lineWidth = 5.9;
    ctx.beginPath();
    ctx.moveTo(buttX, buttY);
    ctx.lineTo(hammer.x, hammer.y);
    ctx.stroke();
    // highlight
    const pnx = -hvy;
    const pny = hvx;
    ctx.strokeStyle = 'rgba(255,224,172,0.5)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(buttX + pnx * 1.6 + hvx * 6, buttY + pny * 1.6 + hvy * 6);
    ctx.lineTo(hammer.x + pnx * 1.6 - hvx * 14, hammer.y + pny * 1.6 - hvy * 14);
    ctx.stroke();
    // dark leather wraps at the two grips and between them
    ctx.strokeStyle = 'rgba(38,22,13,0.74)';
    ctx.lineWidth = 2.2;
    const gripAlong = HAMMER_LEN - gripToHead;
    const gripLimit = Math.max(2, HAMMER_LEN - 4);
    for (const gdRaw of [gripAlong - handHalf, gripAlong, gripAlong + handHalf]) {
      const gd = clamp(gdRaw, 2, gripLimit);
      const wx = buttX + hvx * gd;
      const wy = buttY + hvy * gd;
      ctx.beginPath();
      ctx.moveTo(wx - pnx * 4.0, wy - pny * 4.0);
      ctx.lineTo(wx + pnx * 4.0, wy + pny * 4.0);
      ctx.stroke();
    }
    ctx.restore();

    drawHammerHead(angle);
  }

  function wrapAngle(a) {
    return Math.atan2(Math.sin(a), Math.cos(a));
  }

  // Solve the rigid hammer pose for the current physics head position. The
  // grip stays at a fixed point on the shaft (GRIP_TO_HEAD from the head), so
  // the only free degree of freedom is the hammer's rotation. We choose the
  // reachable rotation that best follows the aim direction, keeps the shaft
  // clear of the torso, and stays continuous from the previous frame.
  function solveHammerPose(a, sL, sR) {
    const hx = hammer.x;
    const hy = hammer.y;
    const dx = hx - a.x;
    const dy = hy - a.y;
    const d = Math.hypot(dx, dy) || 1e-4;
    const theta = Math.atan2(dy, dx);
    const prev = hammerVisualAngle;
    const half = HAND_GAP * 0.5;
    const reachMax = ARM_REACH - 1.2;
    const cx = body.x;
    const cy = body.y - 20;
    const steps = 180;
    let best = null;
    let bestScore = Infinity;
    let fallback = null;
    let fallbackScore = Infinity;

    for (let i = 0; i < steps; i++) {
      const phi = -Math.PI + (i / steps) * TAU;
      const vx = Math.cos(phi);
      const vy = Math.sin(phi);
      const gx = hx - GRIP_TO_HEAD * vx;
      const gy = hy - GRIP_TO_HEAD * vy;
      const n0x = gx - half * vx;
      const n0y = gy - half * vy;
      const n1x = gx + half * vx;
      const n1y = gy + half * vy;
      const d00 = Math.hypot(n0x - sL.x, n0y - sL.y);
      const d11 = Math.hypot(n1x - sR.x, n1y - sR.y);
      const d01 = Math.hypot(n0x - sR.x, n0y - sR.y);
      const d10 = Math.hypot(n1x - sL.x, n1y - sL.y);
      const maxA = Math.max(d00, d11);
      const maxB = Math.max(d01, d10);
      let maxd;
      let s0;
      let s1;
      if (maxA <= maxB) {
        maxd = maxA;
        s0 = sL;
        s1 = sR;
      } else {
        maxd = maxB;
        s0 = sR;
        s1 = sL;
      }

      // Distance from the shaft segment to the torso centre.
      const bx = hx - vx * HAMMER_LEN;
      const by = hy - vy * HAMMER_LEN;
      const sx = vx * HAMMER_LEN;
      const sy = vy * HAMMER_LEN;
      const tt = clamp(((cx - bx) * sx + (cy - by) * sy) / (HAMMER_LEN * HAMMER_LEN), 0, 1);
      const clr = Math.hypot(bx + sx * tt - cx, by + sy * tt - cy);
      const overlap = Math.max(0, 30 - clr) * 0.12;
      const cont = Math.abs(wrapAngle(phi - prev));
      const align = Math.abs(wrapAngle(phi - theta));

      let score;
      if (d >= GRIP_TO_HEAD) {
        score = align + overlap + cont * 0.05;
      } else {
        score = (maxd / ARM_REACH) * 0.7 + overlap + align * 0.05 + cont * 0.35;
      }

      if (maxd > reachMax) {
        if (maxd < fallbackScore) {
          fallbackScore = maxd;
          fallback = { phi, gx, gy, n0x, n0y, n1x, n1y, s0, s1 };
        }
        continue;
      }
      if (score < bestScore) {
        bestScore = score;
        best = { phi, gx, gy, n0x, n0y, n1x, n1y, s0, s1 };
      }
    }

    const chosen = best || fallback;
    hammerVisualAngle = chosen.phi;
    return chosen;
  }

  function drawPlayer(time) {
    const a = anchorPoint();
    const dx = hammer.x - a.x;
    const dy = hammer.y - a.y;
    const rodDist = Math.hypot(dx, dy) || 1;
    const ux = dx / rodDist;
    const uy = dy / rodDist;
    const speed = Math.hypot(hammer.vx, hammer.vy);
    const bodySpeed = Math.hypot(body.vx, body.vy);
    const strain = clamp((speed * 0.75 + bodySpeed * 0.55) / 1500, 0, 1);
    const scared = body.vy > 640 && !(lastContacts.body && lastContacts.body.ny < -0.42);
    const lean = clamp((body.vx * 0.75 + hammer.vx * 0.27) / 1500, -0.19, 0.19) +
      clamp((hammer.x - body.x) / ROD_LEN, -1, 1) * 0.045;

    const tx = body.x;
    const ty = body.y - 20;
    const tilt = lean * 0.52;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);
    const toWorld = (lx, ly) => ({ x: tx + lx * cosT - ly * sinT, y: ty + lx * sinT + ly * cosT });

    const sL = toWorld(-17, -41);
    const sR = toWorld(17, -41);

    // --- Rigid hammer + articulated arms ------------------------------------
    // The shaft (butt -> head) is always HAMMER_LEN long and the two hands sit
    // at fixed points on it. Only the shoulder/elbow IK moves; the hammer
    // never slides through the grip or stretches.
    const pose = solveHammerPose(a, sL, sR);
    const angle = pose.phi;
    const hvx = Math.cos(angle);
    const hvy = Math.sin(angle);
    const gripX = pose.gx;
    const gripY = pose.gy;
    const gripToHead = GRIP_TO_HEAD;
    const buttX = hammer.x - hvx * HAMMER_LEN;
    const buttY = hammer.y - hvy * HAMMER_LEN;
    const handHalf = HAND_GAP * 0.5;
    const hand0 = { x: pose.n0x, y: pose.n0y };
    const hand1 = { x: pose.n1x, y: pose.n1y };
    const proj0 = (pose.s0.x - a.x) * hvx + (pose.s0.y - a.y) * hvy;
    const proj1 = (pose.s1.x - a.x) * hvx + (pose.s1.y - a.y) * hvy;
    const farS = proj0 <= proj1 ? pose.s0 : pose.s1;
    const nearS = proj0 <= proj1 ? pose.s1 : pose.s0;
    const farHand = proj0 <= proj1 ? hand0 : hand1;
    const nearHand = proj0 <= proj1 ? hand1 : hand0;

    // Soft contact shadow under the cauldron.
    if (lastContacts.body && lastContacts.body.ny < -0.5) {
      softEllipse(body.x + 5, body.y + BODY_R - 1, 38, 8, '8,4,3', 0.4);
    }

    // The rigid hammer sits behind the torso so the long handle reads as
    // passing behind the body when the grip chokes up close to the head.
    drawPoleAndHammer(buttX, buttY, hvx, hvy, gripToHead, handHalf, angle);

    // --- Torso and head -----------------------------------------------------
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(tilt);

    // neck
    ctx.fillStyle = '#96603f';
    roundRectPath(ctx, -8.6, -64, 17.2, 24, 5.5);
    ctx.fill();
    ctx.fillStyle = 'rgba(58,29,16,0.32)';
    roundRectPath(ctx, 1.4, -62, 7.2, 21, 4);
    ctx.fill();
    // shadow under the jaw
    ctx.fillStyle = 'rgba(46,23,13,0.34)';
    ctx.beginPath();
    ctx.ellipse(0, -58, 9.4, 4.2, 0, 0, TAU);
    ctx.fill();

    // torso: stocky shoulders sloping into the neck
    const torsoGrad = ctx.createLinearGradient(-24, 0, 24, 0);
    torsoGrad.addColorStop(0, '#86583b');
    torsoGrad.addColorStop(0.2, '#c99769');
    torsoGrad.addColorStop(0.5, '#b9855b');
    torsoGrad.addColorStop(0.8, '#986846');
    torsoGrad.addColorStop(1, '#704830');
    const traceTorso = () => {
      ctx.beginPath();
      ctx.moveTo(-15, 14);
      ctx.bezierCurveTo(-20, 0, -24, -18, -23.5, -34);
      ctx.bezierCurveTo(-22.5, -43, -17, -48.5, -9.5, -50.5);
      ctx.quadraticCurveTo(0, -46, 9.5, -50.5);
      ctx.bezierCurveTo(17, -48.5, 22.5, -43, 23.5, -34);
      ctx.bezierCurveTo(24, -18, 20, 0, 15, 14);
      ctx.closePath();
    };
    traceTorso();
    ctx.fillStyle = torsoGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(61,30,18,0.62)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // torso shading: side planes, chest and shoulder masses
    ctx.save();
    traceTorso();
    ctx.clip();
    ctx.fillStyle = 'rgba(84,40,24,0.26)';
    ctx.beginPath();
    ctx.ellipse(17, -12, 9, 30, -0.08, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,214,170,0.14)';
    ctx.beginPath();
    ctx.ellipse(-13, -18, 7.5, 24, 0.1, 0, TAU);
    ctx.fill();
    // shadow under the chin / neck
    ctx.fillStyle = 'rgba(58,30,18,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, -46, 11, 6, 0, 0, TAU);
    ctx.fill();
    // collarbones and chest plane
    ctx.strokeStyle = 'rgba(92,50,32,0.4)';
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-21, -42.5);
    ctx.quadraticCurveTo(-13, -41.5, -4.5, -39.5);
    ctx.moveTo(4.5, -39.5);
    ctx.quadraticCurveTo(13, -41.5, 21, -42.5);
    ctx.moveTo(0, -37.5);
    ctx.lineTo(0, -25);
    ctx.moveTo(-17, -27);
    ctx.quadraticCurveTo(-9, -23.5, -1, -25.5);
    ctx.moveTo(1, -25.5);
    ctx.quadraticCurveTo(9, -23.5, 17, -27);
    ctx.stroke();
    // sparse chest hair
    ctx.strokeStyle = 'rgba(56,36,25,0.26)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const hxp = (seeded(i * 3.7 + 11) - 0.5) * 17;
      const hyp = -34.5 + seeded(i * 5.1 + 4) * 9;
      const bend = (seeded(i * 2.3 + 8) - 0.5) * 2.0;
      ctx.moveTo(hxp, hyp);
      ctx.quadraticCurveTo(hxp + bend, hyp + 1.5, hxp + bend * 0.4 - 0.5, hyp + 3.2);
    }
    ctx.stroke();
    ctx.restore();

    // --- Head ----------------------------------------------------------------
    const look = clamp(((hammer.x - body.x) / ROD_LEN) * 1.45, -1, 1);
    const hx = look * 2.2;
    const hy = -73.5;
    const blink = fract(time * 0.19 + 0.42) > 0.968;

    // Ears sit farther out on a wider skull.
    ctx.fillStyle = '#a87351';
    ctx.strokeStyle = 'rgba(64,32,20,0.7)';
    ctx.lineWidth = 1.4;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(hx + s * 17.1, hy + 1.6, 4.0, 5.6, s * 0.18, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(86,44,29,0.5)';
      ctx.beginPath();
      ctx.arc(hx + s * 17.0, hy + 1.6, 2.1, s > 0 ? -0.8 : Math.PI - 0.9, s > 0 ? 0.8 : Math.PI + 0.9);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(64,32,20,0.7)';
    }

    // Short brown hair on the crown and a close-cropped beard shadow. No long
    // sideburns, full cheeks of beard, or hanging moustache.
    const hairGrad = ctx.createLinearGradient(0, hy - 17, 0, hy + 8);
    hairGrad.addColorStop(0, '#4a3528');
    hairGrad.addColorStop(0.62, '#3b2a21');
    hairGrad.addColorStop(1, '#2a1d18');
    ctx.fillStyle = hairGrad;
    ctx.beginPath();
    ctx.moveTo(hx - 15.4, hy - 3.2);
    ctx.bezierCurveTo(hx - 16.2, hy - 10.6, hx - 12.2, hy - 17.2, hx - 4.2, hy - 18.5);
    ctx.bezierCurveTo(hx + 3.8, hy - 20.2, hx + 12.8, hy - 15.8, hx + 15.4, hy - 7.2);
    ctx.lineTo(hx + 15.1, hy - 1.2);
    ctx.quadraticCurveTo(hx + 9.2, hy - 7.2, hx + 1.2, hy - 7.8);
    ctx.quadraticCurveTo(hx - 7.8, hy - 8.2, hx - 15.4, hy - 3.2);
    ctx.closePath();
    ctx.fill();

    // Face: broad jaw and cheekbones, with a slightly heavier lower face than
    // the earlier rounded cartoon head.
    const faceGrad = ctx.createLinearGradient(hx - 12, hy - 16, hx + 15, hy + 18);
    faceGrad.addColorStop(0, '#e3b584');
    faceGrad.addColorStop(0.34, '#cf9b6c');
    faceGrad.addColorStop(0.72, '#b67b53');
    faceGrad.addColorStop(1, '#8d593d');
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.moveTo(hx - 14.8, hy - 8.4);
    ctx.bezierCurveTo(hx - 16.2, hy - 1.4, hx - 14.4, hy + 7.2, hx - 10.8, hy + 12.2);
    ctx.bezierCurveTo(hx - 7.2, hy + 17.2, hx - 2.8, hy + 19.0, hx + 0.6, hy + 18.4);
    ctx.bezierCurveTo(hx + 6.8, hy + 18.2, hx + 11.8, hy + 14.2, hx + 14.2, hy + 8.2);
    ctx.bezierCurveTo(hx + 16.4, hy + 1.6, hx + 15.5, hy - 7.8, hx + 12.2, hy - 12.4);
    ctx.bezierCurveTo(hx + 7.2, hy - 18.2, hx - 8.8, hy - 18.0, hx - 14.8, hy - 8.4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(66,32,20,0.62)';
    ctx.lineWidth = 1.55;
    ctx.stroke();

    // Close stubble, clipped to the jaw and lower cheek only.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(hx - 13.8, hy + 1.2);
    ctx.bezierCurveTo(hx - 11.8, hy + 10.2, hx - 7.2, hy + 16.2, hx + 0.2, hy + 17.2);
    ctx.bezierCurveTo(hx + 7.2, hy + 16.8, hx + 12.2, hy + 11.2, hx + 13.8, hy + 2.2);
    ctx.bezierCurveTo(hx + 8.2, hy + 5.2, hx - 7.2, hy + 5.0, hx - 13.8, hy + 1.2);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = 'rgba(47,34,27,0.22)';
    ctx.beginPath();
    ctx.moveTo(hx - 13.8, hy + 1.2);
    ctx.bezierCurveTo(hx - 11.8, hy + 10.2, hx - 7.2, hy + 16.2, hx + 0.2, hy + 17.2);
    ctx.bezierCurveTo(hx + 7.2, hy + 16.8, hx + 12.2, hy + 11.2, hx + 13.8, hy + 2.2);
    ctx.bezierCurveTo(hx + 8.2, hy + 5.2, hx - 7.2, hy + 5.0, hx - 13.8, hy + 1.2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(35,25,21,0.34)';
    for (let i = 0; i < 38; i++) {
      const rx = (seeded(i * 3.7 + 4) - 0.5) * 25;
      const ry = 2.4 + seeded(i * 5.3 + 8) * 14.2;
      ctx.fillRect(hx + rx, hy + ry, 0.75, 0.75);
    }
    ctx.restore();

    // Strong brow ridge and heavier nasal bridge.
    ctx.strokeStyle = 'rgba(103,58,37,0.38)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(hx - 7.2 + look, hy - 10.8);
    ctx.quadraticCurveTo(hx + look, hy - 12.2, hx + 7.2 + look, hy - 10.8);
    ctx.moveTo(hx - 5.8 + look, hy - 8.4);
    ctx.quadraticCurveTo(hx + look, hy - 9.4, hx + 5.8 + look, hy - 8.4);
    ctx.stroke();

    // Deep-set eyes with a heavy, low brow. The eyes are smaller and more
    // horizontally compressed than the previous character pass.
    const eyeY = hy - 1.8;
    const eyeGaze = look * 1.25;
    ctx.save();
    for (const s of [-1, 1]) {
      ctx.fillStyle = 'rgba(70,38,24,0.34)';
      ctx.beginPath();
      ctx.ellipse(hx + s * 6.2 + eyeGaze * 0.32, eyeY + 0.5, 4.5, 2.7, 0, 0, TAU);
      ctx.fill();
    }
    if (blink && !scared) {
      ctx.strokeStyle = '#352017';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx - 9.0 + eyeGaze, eyeY + 0.4);
      ctx.quadraticCurveTo(hx - 6.2 + eyeGaze, eyeY + 1.4, hx - 3.2 + eyeGaze, eyeY + 0.4);
      ctx.moveTo(hx + 3.2 + eyeGaze, eyeY + 0.4);
      ctx.quadraticCurveTo(hx + 6.2 + eyeGaze, eyeY + 1.4, hx + 9.0 + eyeGaze, eyeY + 0.4);
      ctx.stroke();
    } else {
      for (const s of [-1, 1]) {
        const ex = hx + s * 6.2 + eyeGaze;
        const eh = scared ? 2.2 : 1.55;
        ctx.fillStyle = 'rgba(245,235,217,0.92)';
        ctx.beginPath();
        ctx.ellipse(ex, eyeY, 2.65, eh, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#3a2416';
        ctx.beginPath();
        ctx.arc(ex + eyeGaze * 0.32, eyeY + 0.15, 1.22, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#120b08';
        ctx.beginPath();
        ctx.arc(ex + eyeGaze * 0.32, eyeY + 0.15, 0.65, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        ctx.beginPath();
        ctx.arc(ex + eyeGaze * 0.32 - 0.42, eyeY - 0.32, 0.36, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#382117';
        ctx.lineWidth = 1.25;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ex, eyeY + 0.55, 2.85, Math.PI * 1.12, Math.PI * 1.88);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Straight, low eyebrows rather than bushy tufts.
    ctx.lineCap = 'round';
    const browLift = scared ? 1.2 : 0;
    for (const s of [-1, 1]) {
      ctx.strokeStyle = '#3d2b22';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(hx + s * 10.2 + look * 0.55, hy - 7.6 + browLift);
      ctx.quadraticCurveTo(hx + s * 6.5 + look * 0.55, hy - 8.5 + browLift,
        hx + s * 2.5 + look, hy - (scared ? 8.2 : 6.8) + browLift * 0.35 + strain * 0.8);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(150,128,108,0.28)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(hx + s * 9.2 + look * 0.55, hy - 8.2 + browLift);
      ctx.quadraticCurveTo(hx + s * 6.2 + look * 0.55, hy - 8.9 + browLift,
        hx + s * 3.2 + look, hy - (scared ? 8.6 : 7.2) + browLift * 0.35 + strain * 0.8);
      ctx.stroke();
    }

    // Strong, slightly hooked nose with a defined bridge and small nostrils.
    const noseX = hx + look * 1.8;
    ctx.strokeStyle = 'rgba(255,226,190,0.3)';
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(noseX - 1.5, hy - 2.8);
    ctx.lineTo(noseX - 0.2, hy + 2.4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(86,47,31,0.82)';
    ctx.lineWidth = 1.55;
    ctx.beginPath();
    ctx.moveTo(noseX + 1.8, hy - 2.8);
    ctx.quadraticCurveTo(noseX + 4.2, hy + 1.4, noseX + 2.8, hy + 4.2);
    ctx.quadraticCurveTo(noseX + 1.2, hy + 5.3, noseX - 1.8, hy + 3.8);
    ctx.stroke();
    ctx.fillStyle = 'rgba(57,31,22,0.55)';
    ctx.beginPath();
    ctx.ellipse(noseX - 1.15, hy + 3.65, 0.85, 0.48, -0.25, 0, TAU);
    ctx.ellipse(noseX + 2.15, hy + 3.75, 0.8, 0.45, 0.25, 0, TAU);
    ctx.fill();

    // Close-cropped stubble on the upper lip and jaw, not a beard.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(hx - 11.8, hy + 2.2);
    ctx.bezierCurveTo(hx - 9.8, hy + 9.2, hx - 6.2, hy + 14.2, hx + 0.2, hy + 15.2);
    ctx.bezierCurveTo(hx + 6.2, hy + 14.8, hx + 10.2, hy + 10.2, hx + 11.8, hy + 2.2);
    ctx.bezierCurveTo(hx + 7.2, hy + 5.2, hx - 7.2, hy + 5.2, hx - 11.8, hy + 2.2);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = 'rgba(41,29,24,0.2)';
    ctx.fillRect(hx - 13, hy + 1, 26, 16);
    ctx.fillStyle = 'rgba(31,22,18,0.32)';
    for (let i = 0; i < 26; i++) {
      const sx = hx + (seeded(i * 3.1 + 5) - 0.5) * 20;
      const sy = hy + 3.2 + seeded(i * 4.7 + 2) * 10.8;
      ctx.fillRect(sx, sy, 0.7, 0.7);
    }
    ctx.restore();

    // Mouth sits low on the strong jaw; a thin moustache shadow above it.
    const mouthX = hx + look * 1.8;
    ctx.fillStyle = 'rgba(49,33,27,0.22)';
    ctx.beginPath();
    ctx.ellipse(mouthX, hy + 7.2, 7.2, 2.2, 0, 0, TAU);
    ctx.fill();
    if (scared || strain > 0.86) {
      ctx.fillStyle = '#2f1510';
      ctx.beginPath();
      ctx.ellipse(mouthX, hy + 10.2, 2.8, scared ? 2.25 : 1.65, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(166,98,72,0.72)';
      ctx.beginPath();
      ctx.ellipse(mouthX, hy + 11.8, 2.1, 0.72, 0, 0, TAU);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#351b13';
      ctx.lineWidth = 1.55;
      ctx.beginPath();
      ctx.moveTo(mouthX - 4.2, hy + 10.2 + strain * 0.3);
      ctx.quadraticCurveTo(mouthX, hy + 9.1 - strain * 0.65, mouthX + 4.2, hy + 10.2 + strain * 0.3);
      ctx.stroke();
    }
    ctx.restore();

    // --- Cauldron ------------------------------------------------------------
    ctx.save();
    ctx.translate(body.x, body.y);
    ctx.rotate(clamp(lean * 0.14, -0.045, 0.045));

    // ring handles on iron lugs, hanging from the rim
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(s * 39.5, -15.5);
      ctx.rotate(s * -0.12);
      // lug
      ctx.fillStyle = '#1b1e21';
      ctx.strokeStyle = '#08090a';
      ctx.lineWidth = 1.4;
      roundRectPath(ctx, s > 0 ? -4.2 : -5.6, -7.0, 9.6, 10.5, 3.2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(170,182,194,0.3)';
      roundRectPath(ctx, s > 0 ? -1.8 : -3.2, -5.8, 4.2, 2.4, 1.2);
      ctx.fill();
      // thick iron ring
      ctx.strokeStyle = '#0b0c0e';
      ctx.lineWidth = 6.0;
      ctx.beginPath();
      ctx.arc(s * 2.6, 3.4, 8.8, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = '#3d4248';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(s * 2.6, 3.4, 8.8, Math.PI * 0.5, Math.PI * 1.48);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(198,210,220,0.45)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(s * 2.6, 3.4, 8.8, Math.PI * 0.92, Math.PI * 1.3);
      ctx.stroke();
      ctx.restore();
    }

    // pot profile, shared by the fill and the clipped shading below: widest
    // at the belly, tucked in at the neck so it reads as a round cauldron
    const tracePot = () => {
      ctx.beginPath();
      ctx.moveTo(-39.5, -22);
      ctx.bezierCurveTo(-46.5, -10, -47.5, 8, -38.5, 22.5);
      ctx.bezierCurveTo(-33, 30.5, -26.5, 34.0, -18, 34.8);
      ctx.quadraticCurveTo(0, 37.2, 18, 34.8);
      ctx.bezierCurveTo(26.5, 34.0, 33, 30.5, 38.5, 22.5);
      ctx.bezierCurveTo(47.5, 8, 46.5, -10, 39.5, -22);
      ctx.closePath();
    };

    // dark cast iron with a cool steel sheen
    const potGrad = ctx.createLinearGradient(-46, 0, 46, 0);
    potGrad.addColorStop(0, '#171a1d');
    potGrad.addColorStop(0.13, '#41474e');
    potGrad.addColorStop(0.28, '#616971');
    potGrad.addColorStop(0.44, '#3e444b');
    potGrad.addColorStop(0.62, '#25292e');
    potGrad.addColorStop(0.81, '#131518');
    potGrad.addColorStop(1, '#0a0b0d');
    tracePot();
    ctx.fillStyle = potGrad;
    ctx.fill();
    ctx.strokeStyle = '#060708';
    ctx.lineWidth = 2;
    ctx.stroke();

    // clipped shading: bottom soot, reflected sky, warm sunset edge, dimples
    ctx.save();
    tracePot();
    ctx.clip();
    // soot gathering toward the base
    const baseShade = ctx.createLinearGradient(0, -18, 0, 37);
    baseShade.addColorStop(0, 'rgba(0,0,0,0)');
    baseShade.addColorStop(0.55, 'rgba(0,0,0,0.16)');
    baseShade.addColorStop(1, 'rgba(0,0,0,0.58)');
    ctx.fillStyle = baseShade;
    ctx.fillRect(-50, -24, 100, 64);
    // soft sky reflection on the lit flank
    ctx.save();
    ctx.translate(-22, 0);
    ctx.rotate(-0.07);
    ctx.scale(0.34, 1);
    const sheen = ctx.createRadialGradient(0, -1, 2, 0, -1, 27);
    sheen.addColorStop(0, 'rgba(210,226,240,0.3)');
    sheen.addColorStop(0.45, 'rgba(186,205,222,0.14)');
    sheen.addColorStop(1, 'rgba(186,205,222,0)');
    ctx.fillStyle = sheen;
    ctx.beginPath();
    ctx.arc(0, -1, 27, 0, TAU);
    ctx.fill();
    ctx.restore();
    // warm sunset bounce on the lower right
    ctx.save();
    ctx.translate(31, 12);
    ctx.scale(0.42, 1);
    const bounce = ctx.createRadialGradient(0, 0, 2, 0, 0, 18);
    bounce.addColorStop(0, 'rgba(232,150,90,0.22)');
    bounce.addColorStop(1, 'rgba(232,150,90,0)');
    ctx.fillStyle = bounce;
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, TAU);
    ctx.fill();
    ctx.restore();
    // subtle hammered cast-iron dimples
    for (let i = 0; i < 16; i++) {
      const px = (seeded(i * 3.3 + 2) - 0.5) * 68;
      const py = -12 + seeded(i * 5.7 + 7) * 42;
      const r = 0.8 + seeded(i * 7.1 + 3) * 1.1;
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.beginPath();
      ctx.ellipse(px, py, r, r * 0.72, 0.3, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(206,218,228,0.055)';
      ctx.beginPath();
      ctx.ellipse(px - 0.5, py - 0.7, r * 0.66, r * 0.4, 0.3, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // thick rolled rim, a little narrower than the belly
    const rimGrad = ctx.createLinearGradient(-42, 0, 42, 0);
    rimGrad.addColorStop(0, '#1b1f23');
    rimGrad.addColorStop(0.15, '#646c74');
    rimGrad.addColorStop(0.32, '#868f97');
    rimGrad.addColorStop(0.55, '#434950');
    rimGrad.addColorStop(0.8, '#1f2328');
    rimGrad.addColorStop(1, '#0c0e10');
    ctx.fillStyle = rimGrad;
    roundRectPath(ctx, -42, -29.5, 84, 13.5, 6.6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(5,6,7,0.92)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // bright top of the lip
    const lipGrad = ctx.createLinearGradient(-42, 0, 42, 0);
    lipGrad.addColorStop(0, 'rgba(214,226,236,0.18)');
    lipGrad.addColorStop(0.18, 'rgba(240,246,252,0.78)');
    lipGrad.addColorStop(0.5, 'rgba(202,214,226,0.34)');
    lipGrad.addColorStop(0.85, 'rgba(160,174,186,0.1)');
    lipGrad.addColorStop(1, 'rgba(120,132,144,0.04)');
    ctx.strokeStyle = lipGrad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-35.5, -26.2);
    ctx.lineTo(35, -26.2);
    ctx.stroke();

    // rolled lower edge of the lip
    ctx.strokeStyle = 'rgba(6,8,10,0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-38, -17.6);
    ctx.quadraticCurveTo(0, -16.2, 38, -17.6);
    ctx.stroke();
    ctx.restore();

    // --- Swing trail ---------------------------------------------------------
    if (swingTrail.length > 1) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 1; i < swingTrail.length; i++) {
        const p0 = swingTrail[i - 1];
        const p1 = swingTrail[i];
        const a = clamp(1 - p1.age / 0.24, 0, 1);
        ctx.strokeStyle = `rgba(255,213,146,${a * 0.16 * p1.hot})`;
        ctx.lineWidth = 4 + a * 12 * p1.hot;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Arms wrap over the handle in front of the body, fists closed on the
    // shaft at the two grip points.
    drawArm(farS, farHand, true);
    drawHand(farHand.x, farHand.y, angle, '#a97752', true);

    // near arm sits on top
    drawArm(nearS, nearHand, false);
    drawHand(nearHand.x, nearHand.y, angle, '#c69164', false);
  }

  function drawAimReticle(time) {
    if (!aim.active || state !== 'playing') return;
    const ax = aim.x;
    const ay = aim.y;
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.2);
    ctx.save();
    ctx.translate(ax, ay);
    softEllipse(0, 0, 20 + pulse * 2, 20 + pulse * 2, '255,196,104', 0.16);
    ctx.save();
    ctx.rotate(time * 0.55);
    ctx.strokeStyle = `rgba(255,232,188,${0.72 + pulse * 0.18})`;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, 11 + pulse * 1.4, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,232,188,0.82)';
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 16, Math.sin(a) * 16);
      ctx.lineTo(Math.cos(a) * 21, Math.sin(a) * 21);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffe7b6';
    ctx.beginPath();
    ctx.arc(0, 0, 2.3, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Screen-space UI drawn on the canvas: motes, off-screen arrow
  // ---------------------------------------------------------------------------
  const safe = { top: 0, bottom: 0, left: 0, right: 0 };
  let debugFreeze = false;

  function worldToScreen(wx, wy) {
    return {
      x: (wx - camera.x) * camera.zoom + viewW / 2,
      y: (wy - camera.y) * camera.zoom + viewH / 2,
    };
  }

  function drawAtmosphere(time, t) {
    ctx.save();
    const cool = smoothstep(clamp((t - 0.45) / 0.4, 0, 1));
    for (let i = 0; i < 30; i++) {
      const speedX = 0.004 + seeded(i * 2.3 + 0.1) * 0.011;
      const speedY = 0.006 + seeded(i * 4.9 + 7.2) * 0.012;
      const x = fract(seeded(i * 6.1 + 1.3) + time * speedX) * (viewW + 60) - 30;
      const y = fract(seeded(i * 8.7 + 3.9) + time * speedY) * (viewH + 50) - 25;
      const tw = 0.55 + 0.45 * Math.sin(time * (0.9 + seeded(i + 21) * 1.6) + i * 2.37);
      const a = (0.13 + seeded(i * 3.3 + 8) * 0.22) * tw;
      const r = 0.8 + seeded(i * 5.3 + 5) * 1.9;
      const col = cool > 0.5 ? [212, 228, 255] : [255, 216, 158];
      ctx.fillStyle = `rgba(${Math.round(lerp(255, col[0], cool))},${Math.round(lerp(216, col[1], cool))},${Math.round(lerp(158, col[2], cool))},${a})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      if (cool > 0.55 && i % 7 === 0) {
        ctx.strokeStyle = `rgba(220,234,255,${a * 0.8})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x - r * 2.6, y);
        ctx.lineTo(x + r * 2.6, y);
        ctx.moveTo(x, y - r * 2.6);
        ctx.lineTo(x, y + r * 2.6);
        ctx.stroke();
      }
    }
    ctx.restore();
  }



  function drawOffscreenIndicator() {
    if (state !== 'playing') return;
    const p = worldToScreen(body.x, body.y);
    const marginX = 34;
    const marginTop = safe.top + 76;
    const marginBottom = safe.bottom + 64;
    if (p.x >= marginX && p.x <= viewW - marginX && p.y >= marginTop && p.y <= viewH - marginBottom) return;
    const cx = viewW / 2;
    const cy = (marginTop + viewH - marginBottom) / 2;
    const halfW = Math.max(20, viewW / 2 - marginX);
    const halfH = Math.max(20, (viewH - marginTop - marginBottom) / 2);
    const vx = p.x - cx;
    const vy = p.y - cy;
    const scale = Math.min(
      Math.abs(vx) > 0.001 ? halfW / Math.abs(vx) : Infinity,
      Math.abs(vy) > 0.001 ? halfH / Math.abs(vy) : Infinity
    );
    const ix = cx + vx * scale;
    const iy = cy + vy * scale;
    const ang = Math.atan2(p.y - cy, p.x - cx);
    ctx.save();
    softEllipse(ix, iy, 30, 30, '255,190,86', 0.25);
    ctx.translate(ix, iy);
    ctx.fillStyle = 'rgba(22,13,9,0.86)';
    ctx.strokeStyle = 'rgba(255,224,174,0.65)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.rotate(ang);
    ctx.fillStyle = '#ffd37d';
    ctx.beginPath();
    ctx.moveTo(8.5, 0);
    ctx.lineTo(-4.5, -6);
    ctx.lineTo(-1.5, 0);
    ctx.lineTo(-4.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawFreeCameraPill() {
    if (state !== 'playing' || camera.mode !== 'manual') return;
    const label = 'Free camera';
    const tail = 'to follow';
    ctx.save();
    ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const labelW = ctx.measureText(label).width;
    const tailW = ctx.measureText(tail).width;
    const total = 14 + 10 + labelW + 12 + 22 + 8 + tailW + 14;
    const x = viewW / 2 - total / 2;
    const y = viewH - safe.bottom - 86;
    ctx.fillStyle = 'rgba(20,11,7,0.72)';
    ctx.strokeStyle = 'rgba(255,223,173,0.2)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, x, y, total, 28, 14);
    ctx.fill();
    ctx.stroke();
    // pulsing status dot
    const dotA = 0.65 + 0.35 * Math.sin(performance.now() * 0.006);
    ctx.fillStyle = `rgba(255,196,93,${dotA})`;
    ctx.beginPath();
    ctx.arc(x + 15, y + 14, 3, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffe2ae';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 24, y + 14.5);
    // target icon
    const icx = x + 24 + labelW + 12 + 9;
    const icy = y + 14;
    ctx.strokeStyle = '#ffd487';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(icx, icy, 4.6, 0, TAU);
    ctx.moveTo(icx - 7, icy);
    ctx.lineTo(icx - 5.2, icy);
    ctx.moveTo(icx + 5.2, icy);
    ctx.lineTo(icx + 7, icy);
    ctx.moveTo(icx, icy - 7);
    ctx.lineTo(icx, icy - 5.2);
    ctx.moveTo(icx, icy + 5.2);
    ctx.lineTo(icx, icy + 7);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,226,174,0.76)';
    ctx.font = '500 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(tail, icx + 13, y + 14.5);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  function render(now) {
    const time = now / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    drawBackground(time);
    drawCragLayer();

    ctx.save();
    ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);
    drawWorld(time);
    drawPlayer(time);
    drawParticles();
    drawAimReticle(time);
    ctx.restore();

    drawAtmosphere(time, skyAmount());
    drawOffscreenIndicator();
    drawFreeCameraPill();
  }

  // ---------------------------------------------------------------------------
  // Frame loop and wiring
  // ---------------------------------------------------------------------------
  let lastFrameStamp = 0;
  let accumulator = 0;

  function frame(now) {
    if (!lastFrameStamp) lastFrameStamp = now;
    let dt = (now - lastFrameStamp) / 1000;
    lastFrameStamp = now;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (dt > 0.1) dt = 0.1;

    if (state === 'playing' && !debugFreeze) {
      updatePointerAim();
      accumulator += dt;
      let guard = 0;
      while (accumulator >= FIXED_DT && guard < 10 && state === 'playing') {
        updatePlaying(FIXED_DT);
        accumulator -= FIXED_DT;
        guard++;
      }
      if (guard >= 10) accumulator = 0;
      if (state === 'playing') {
        updateCamera(dt);
        updateTrail(dt);
        shakeX = shake > 0.03 ? (Math.random() * 2 - 1) * shake : 0;
        shakeY = shake > 0.03 ? (Math.random() * 2 - 1) * shake * 0.8 : 0;
      }
    } else if (state === 'won') {
      simTime += dt;
      updateParticles(dt);
      shake = damp(shake, 0, 5, dt);
      shakeX = shake > 0.03 ? (Math.random() * 2 - 1) * shake : 0;
      shakeY = shake > 0.03 ? (Math.random() * 2 - 1) * shake * 0.8 : 0;
    }

    render(now);
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------------------
  // Initialisation & events
  // ---------------------------------------------------------------------------
  const safeProbe = document.createElement('div');
  safeProbe.setAttribute('aria-hidden', 'true');
  safeProbe.style.cssText =
    'position:fixed;left:0;bottom:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
    'padding-top:env(safe-area-inset-top,0px);padding-right:env(safe-area-inset-right,0px);' +
    'padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px);';
  document.body.appendChild(safeProbe);

  function readSafeInsets() {
    const cs = getComputedStyle(safeProbe);
    safe.top = parseFloat(cs.paddingTop) || 0;
    safe.right = parseFloat(cs.paddingRight) || 0;
    safe.bottom = parseFloat(cs.paddingBottom) || 0;
    safe.left = parseFloat(cs.paddingLeft) || 0;
  }

  function handleResize() {
    readSafeInsets();
    resizeCanvas();
  }

  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', () => {
    setTimeout(handleResize, 160);
    setTimeout(handleResize, 420);
  });

  ui.startBtn.addEventListener('click', startRun);
  ui.playAgainBtn.addEventListener('click', startRun);
  ui.restartBtn.addEventListener('click', startRun);
  ui.resumeBtn.addEventListener('click', resumeGame);

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'escape' || key === 'p') {
      if (state === 'playing') pauseGame();
      else if (state === 'paused') resumeGame();
      e.preventDefault();
    } else if (key === 'r') {
      if (state !== 'menu') startRun();
    } else if (key === 'c') {
      if (state === 'playing') recenterCamera();
    } else if (key === 'enter' || key === ' ') {
      if (state === 'menu' || state === 'won') {
        startRun();
        e.preventDefault();
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'playing') pauseGame();
  });
  document.addEventListener('dblclick', (e) => e.preventDefault());

  if (window.matchMedia && (window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0)) {
    const primary = document.getElementById('how-to-primary');
    if (primary) primary.textContent = 'Touch and drag';
  }

  resetPlayer();
  readSafeInsets();
  resizeCanvas();
  updateBestSummary();
  requestAnimationFrame(frame);

  // A small, non-intrusive handle used for testing and curious players.
  window.__gettingOverIt = {
    get state() { return state; },
    opening: () => openingAmount(),
    sky: () => skyAmount(),
    snapshot() {
      return {
        state,
        elapsed,
        falls,
        maxTier,
        currentTier,
        body: { x: body.x, y: body.y, vx: body.vx, vy: body.vy },
        hammer: { x: hammer.x, y: hammer.y, vx: hammer.vx, vy: hammer.vy },
        arm: { grabbed: arm.grabbed, gx: arm.gx, gy: arm.gy, gnx: arm.gnx, gny: arm.gny, tier: arm.gsolid ? arm.gsolid.tier : -1 },
        aim: { x: aim.x, y: aim.y, active: aim.active },
        camera: { x: camera.x, y: camera.y, zoom: camera.zoom, mode: camera.mode, baseZoom: camera.baseZoom },
        progress: clamp((START_CENTER_Y - body.y) / TOTAL_ELEV, 0, 1),
        elevationM: elevationMeters(),
        platforms: platforms.map((p) => ({ x: p.x, y: p.y, w: p.w, t: p.t, style: p.style, tier: p.tier })),
        goal: { ...GOAL },
      };
    },
    start() { startRun(); },
    teleport(x, y, vx = 0, vy = 0) {
      pointerAim.active = false;
      resetArm();
      body.x = x;
      body.y = y;
      const a = anchorPoint();
      hammer.x = a.x + Math.cos(-0.86) * ROD_LEN;
      hammer.y = a.y + Math.sin(-0.86) * ROD_LEN;
      // Resolve any overlap up front so the position-based solver does not
      // turn a deep embed into an enormous launch velocity.
      const rb = collideCircle(body.x, body.y, BODY_R);
      body.x = rb.x;
      body.y = rb.y;
      const rh = collideCircle(hammer.x, hammer.y, HAMMER_R);
      hammer.x = rh.x;
      hammer.y = rh.y;
      solveRod();
      const rb2 = collideCircle(body.x, body.y, BODY_R);
      body.x = rb2.x;
      body.y = rb2.y;
      body.vx = vx;
      body.vy = vy;
      hammer.vx = 0;
      hammer.vy = 0;
      aim.x = hammer.x;
      aim.y = hammer.y;
      aim.active = true;
      wasAirborne = false;
      airTime = 0;
      airPeakY = body.y;
      lastContacts.body = null;
      lastContacts.hammer = null;
      camera.x = body.x;
      camera.y = body.y - 40;
      clampCamera();
    },
    freeze(v = true) { debugFreeze = !!v; },
    setAim(x, y) {
      pointerAim.active = false;
      aimAtWorld(x, y);
      aim.active = true;
    },
    tick(seconds = 0.1) {
      const steps = Math.max(1, Math.round(seconds / FIXED_DT));
      for (let i = 0; i < steps && state === 'playing'; i++) {
        updatePlaying(FIXED_DT);
        updateCamera(FIXED_DT);
      }
      updateTrail(seconds);
      return this.snapshot();
    },
    latestPointer() { return latestPointerDebug; },
    // Test helper: run a list of [aimX, aimY, seconds] phases in world space.
    sim(phases, stepSec = 1 / 60) {
      pointerAim.active = false;
      for (const [x, y, secs] of phases) {
        aimAtWorld(x, y);
        aim.active = true;
        const steps = Math.max(1, Math.round(secs / stepSec));
        for (let i = 0; i < steps && state === 'playing'; i++) {
          updatePlaying(stepSec);
          updateCamera(stepSec);
        }
      }
      return this.snapshot();
    },
    // Test helper: same as sim(), but every aim is clamped to the visible
    // viewport (minus the HUD strip along the top), like a real finger.
    simScreen(phases, stepSec = 1 / 60) {
      pointerAim.active = false;
      const clampView = (wx, wy) => {
        const top = 96;
        const sx = clamp((wx - camera.x) * camera.zoom + viewW / 2, 10, viewW - 10);
        const sy = clamp((wy - camera.y) * camera.zoom + viewH / 2, top, viewH - 10);
        return {
          x: camera.x + (sx - viewW / 2) / camera.zoom,
          y: camera.y + (sy - viewH / 2) / camera.zoom,
        };
      };
      for (const [x, y, secs] of phases) {
        const steps = Math.max(1, Math.round(secs / stepSec));
        for (let i = 0; i < steps && state === 'playing'; i++) {
          const p = clampView(x, y);
          aimAtWorld(p.x, p.y);
          aim.active = true;
          updatePlaying(stepSec);
          updateCamera(stepSec);
        }
      }
      return this.snapshot();
    },
    stand(tier, settle = 0.9) {
      pointerAim.active = false;
      resetArm();
      if (tier <= 0) {
        body.x = START_X;
        body.y = START_CENTER_Y;
        body.vx = 0;
        body.vy = 0;
      } else {
        const p = platforms[Math.min(platforms.length, tier) - 1];
        body.x = p.x;
        body.y = p.y - BODY_R - 2;
        body.vx = 0;
        body.vy = 0;
      }
      const a = anchorPoint();
      hammer.x = a.x + Math.cos(-0.86) * ROD_LEN;
      hammer.y = a.y + Math.sin(-0.86) * ROD_LEN;
      hammer.vx = 0;
      hammer.vy = 0;
      const rb = collideCircle(body.x, body.y, BODY_R);
      body.x = rb.x;
      body.y = rb.y;
      const rh = collideCircle(hammer.x, hammer.y, HAMMER_R);
      hammer.x = rh.x;
      hammer.y = rh.y;
      solveRod();
      aim.x = hammer.x;
      aim.y = hammer.y;
      aim.active = true;
      camera.x = body.x;
      camera.y = body.y - 60;
      clampCamera();
      const steps = Math.max(1, Math.round(settle / FIXED_DT));
      for (let i = 0; i < steps && state === 'playing'; i++) {
        updatePlaying(FIXED_DT);
        updateCamera(FIXED_DT);
      }
      return this.snapshot();
    },
    // Test helper: drop the hammer at a world point (clamped to the rod and
    // resolved against the solids) so scripted climbs can start on the right
    // side of the chimney walls.
    placeHammer(x, y) {
      const a = anchorPoint();
      let dx = x - a.x, dy = y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > ROD_LEN) { dx = (dx / d) * ROD_LEN; dy = (dy / d) * ROD_LEN; }
      hammer.x = a.x + dx;
      hammer.y = a.y + dy;
      hammer.vx = 0;
      hammer.vy = 0;
      const rh = collideCircle(hammer.x, hammer.y, HAMMER_R);
      hammer.x = rh.x;
      hammer.y = rh.y;
      aim.x = hammer.x;
      aim.y = hammer.y;
      aim.active = true;
      resetArm();
      return this.snapshot();
    },
  };

  // __END__
})();
