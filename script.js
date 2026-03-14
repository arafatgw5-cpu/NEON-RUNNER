'use strict';
// =====================================================
//  NEON RUNNER  –  Cyberpunk Endless Runner Engine
//  v1.0  |  Pure HTML/CSS/JS, No Canvas / WebGL
// =====================================================

// ─────────────────────────────────────────────────────
//  UTILITIES
// ─────────────────────────────────────────────────────
const lerp  = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rand  = (min, max) => Math.random() * (max - min) + min;
const randInt = (min, max) => Math.floor(rand(min, max + 1));
const choose  = arr => arr[Math.floor(Math.random() * arr.length)];
const easeOutCubic  = t => 1 - Math.pow(1 - t, 3);
const easeInOutSine = t => -(Math.cos(Math.PI * t) - 1) / 2;

// ─────────────────────────────────────────────────────
//  DOM REFS
// ─────────────────────────────────────────────────────
const G = id => document.getElementById(id);
const D = {
  container:      G('game-container'),
  starsLayer:     G('stars-layer'),
  roadPlane:      G('road-plane'),
  objectsLayer:   G('objects-layer'),
  speedLines:     G('speed-lines'),
  playerWrap:     G('player-wrap'),
  playerIcon:     G('player-icon'),
  playerShadow:   G('player-shadow'),
  flashOverlay:   G('flash-overlay'),
  speedVignette:  G('speed-vignette'),
  distanceFill:   G('distance-fill'),
  scoreVal:       G('score-val'),
  coinsVal:       G('coins-val'),
  multVal:        G('mult-val'),
  startScreen:    G('start-screen'),
  gameoverScreen: G('gameover-screen'),
  startBtn:       G('start-btn'),
  restartBtn:     G('restart-btn'),
  finalScore:     G('final-score'),
  finalCoins:     G('final-coins'),
  bestScore:      G('best-score'),
  btnLeft:        G('btn-left'),
  btnRight:       G('btn-right'),
  btnJump:        G('btn-jump'),
  btnSlide:       G('btn-slide'),
};

// ─────────────────────────────────────────────────────
//  LAYOUT  (recomputed on resize)
// ─────────────────────────────────────────────────────
let VW, VH, HORIZON_Y, PLAYER_Y, LANE_SPREAD_NEAR, LANE_SPREAD_FAR, PW, PH;
const OBJ_W = 78, OBJ_H = 78;
const COIN_W = 38, COIN_H = 38;

function computeLayout() {
  VW = D.container.clientWidth;
  VH = D.container.clientHeight;
  HORIZON_Y       = VH * 0.35;
  PLAYER_Y        = VH * 0.79;
  LANE_SPREAD_NEAR = VW * 0.255;
  LANE_SPREAD_FAR  = VW * 0.012;
  PW = Math.round(clamp(VW * 0.135, 42, 56));
  PH = Math.round(PW * 1.16);
  const p = D.playerWrap.querySelector('#player');
  if (p) { p.style.width = PW + 'px'; p.style.height = PH + 'px'; }
}

// Pseudo-3D projection
// depth: 0 = horizon (far), 1 = player position (near)
// lane:  0 = left, 1 = center, 2 = right
function project(depth, lane) {
  const t  = clamp(depth, 0, 2);
  const lf = lane - 1; // -1 | 0 | 1
  const spread  = lerp(LANE_SPREAD_FAR, LANE_SPREAD_NEAR, t);
  const screenX = VW * 0.5 + lf * spread;
  const screenY = lerp(HORIZON_Y, PLAYER_Y, t);
  // Smoothstep for dramatic near-camera scale
  const st    = t * t * (3 - 2 * t);
  const scale = lerp(0.045, 1.0, st);
  const opacity = clamp(t * 4.5, 0, 1);
  return { screenX, screenY, scale, opacity };
}

// ─────────────────────────────────────────────────────
//  GAME STATE
// ─────────────────────────────────────────────────────
const GS = {
  phase:       'start',  // 'start' | 'playing' | 'dying' | 'dead'
  running:     false,
  score:       0,
  coins:       0,
  multiplier:  1,
  distance:    0,
  bestScore:   0,
  speed:       0,          // depth-units / second
  targetSpeed: 0.55,
  roadScrollY: 0,
  spawnTimer:  0,
  spawnInterval: 2000,
  slowMo:      false,
  slowMoTimer: 0,
};

// ─────────────────────────────────────────────────────
//  PLAYER STATE
// ─────────────────────────────────────────────────────
const PL = {
  lane: 1, targetLane: 1,
  x: 0, laneStartX: 0, laneTargetX: 0, laneProgress: 1.0,
  jumpY: 0, isJumping: false, jumpTimer: 0,
  JUMP_DUR: 600, JUMP_H: 0,
  isSliding: false, slideTimer: 0, SLIDE_DUR: 680,
  scaleX: 1, scaleY: 1, tilt: 0,
  invincible: false, invTimer: 0, INV_DUR: 1600,
  blinkOn: true, blinkTimer: 0,
  bouncePhase: 0, bounceY: 0,
};

// ─────────────────────────────────────────────────────
//  OBJECT POOLS
// ─────────────────────────────────────────────────────
const obstaclePool = [];
const coinPool     = [];
const particlePool = [];
const POOL_OBS  = 14;
const POOL_COIN = 28;
const POOL_PART = 45;

function mkObstacleEl() {
  const el = document.createElement('div');
  el.className = 'obstacle';
  el.innerHTML = '<div class="obs-body"></div>';
  el.style.display = 'none';
  D.objectsLayer.appendChild(el);
  return el;
}
function mkCoinEl() {
  const el = document.createElement('div');
  el.className = 'coin';
  el.innerHTML = '<div class="coin-inner">★</div>';
  el.style.display = 'none';
  D.objectsLayer.appendChild(el);
  return el;
}
function mkParticleEl() {
  const el = document.createElement('div');
  el.className = 'particle';
  el.style.display = 'none';
  D.objectsLayer.appendChild(el);
  return el;
}

function initPools() {
  for (let i = 0; i < POOL_OBS;  i++) obstaclePool.push({ el: mkObstacleEl(),  active: false, depth: 0, lane: 1, type: 'full' });
  for (let i = 0; i < POOL_COIN; i++) coinPool.push(    { el: mkCoinEl(),      active: false, depth: 0, lane: 1, collected: false });
  for (let i = 0; i < POOL_PART; i++) particlePool.push({ el: mkParticleEl(), active: false, x: 0, y: 0, vx: 0, vy: 0, life: 1, maxLife: 0.6, color: '#ffd700' });
}

function getFreeObs()  { return obstaclePool.find(o => !o.active)  || null; }
function getFreeCoin() { return coinPool.find(o => !o.active)      || null; }
function getFreePart() { return particlePool.find(p => !p.active)  || null; }

// ─────────────────────────────────────────────────────
//  SPAWNING
// ─────────────────────────────────────────────────────
const OBS_TYPES_EASY   = ['low','high','high','full'];
const OBS_TYPES_MED    = ['low','high','full','full','full'];
const OBS_TYPES_HARD   = ['low','high','full','full','full','full'];

function spawnObstacle(lane, type) {
  const obj = getFreeObs();
  if (!obj) return;
  obj.active = true;
  obj.depth  = 0;
  obj.lane   = lane;
  obj.type   = type;
  obj.el.dataset.type = type;
  obj.el.style.display = 'block';
  obj.el.style.opacity = '1';
}

function spawnCoin(lane, depth = 0) {
  const obj = getFreeCoin();
  if (!obj) return;
  obj.active    = true;
  obj.depth     = depth;
  obj.lane      = lane;
  obj.collected = false;
  obj.el.style.display = 'block';
  obj.el.style.opacity = '1';
  obj.el.style.transition = '';
}

function spawnWave(now) {
  const sc   = GS.score;
  const types = sc > 3000 ? OBS_TYPES_HARD : sc > 1200 ? OBS_TYPES_MED : OBS_TYPES_EASY;

  // 1 or 2 obstacle lanes  (never block ALL 3)
  const numObs = sc > 800 && Math.random() < 0.38 ? 2 : 1;
  const lanes  = [0, 1, 2].sort(() => Math.random() - 0.5);
  const obsLanes  = lanes.slice(0, numObs);
  const safeLanes = lanes.slice(numObs);

  obsLanes.forEach(l => spawnObstacle(l, choose(types)));

  // coin row in a safe lane 65% of the time
  if (Math.random() < 0.65 && safeLanes.length > 0) {
    const cl  = choose(safeLanes);
    const sz  = randInt(3, 5);
    for (let i = 0; i < sz; i++) spawnCoin(cl, -(i * 0.10));
  }

  GS.spawnInterval = Math.max(650, 2300 - GS.speed * 720);
  GS.spawnTimer    = now + GS.spawnInterval;
}

// ─────────────────────────────────────────────────────
//  PARTICLES
// ─────────────────────────────────────────────────────
function spawnParticles(sx, sy, color, count = 9) {
  for (let i = 0; i < count; i++) {
    const p = getFreePart();
    if (!p) break;
    const angle = (i / count) * Math.PI * 2 + rand(-0.4, 0.4);
    const spd   = rand(90, 210);
    p.active   = true;
    p.x        = sx;
    p.y        = sy;
    p.vx       = Math.cos(angle) * spd;
    p.vy       = Math.sin(angle) * spd - 60;
    p.life     = 1.0;
    p.maxLife  = rand(0.35, 0.85);
    p.color    = color;
    const sz   = rand(3, 7).toFixed(1) + 'px';
    p.el.style.cssText = `display:block;width:${sz};height:${sz};border-radius:50%;background:${color};box-shadow:0 0 6px ${color},0 0 12px ${color};`;
  }
}

function updateParticles(dt) {
  const s = dt / 1000;
  particlePool.forEach(p => {
    if (!p.active) return;
    p.life -= s / p.maxLife;
    if (p.life <= 0) { p.active = false; p.el.style.display = 'none'; return; }
    p.x  += p.vx * s;
    p.y  += p.vy * s;
    p.vy += 320 * s; // gravity
    p.el.style.transform = `translate(${p.x}px,${p.y}px)`;
    p.el.style.opacity   = p.life;
  });
}

// ─────────────────────────────────────────────────────
//  ENVIRONMENT  (stars + speed lines)
// ─────────────────────────────────────────────────────
function initStars() {
  const style = document.createElement('style');
  style.textContent = `
    @keyframes tw{from{opacity:.1;transform:scale(.7)}to{opacity:.95;transform:scale(1.3)}}
  `;
  document.head.appendChild(style);

  for (let i = 0; i < 130; i++) {
    const s    = document.createElement('div');
    s.className = 'star';
    const sz   = rand(0.7, 2.8);
    s.style.cssText = `
      width:${sz}px;height:${sz}px;
      left:${rand(0,100)}%;top:${rand(0,36)}%;
      opacity:${rand(0.15,0.85)};
      animation:tw ${rand(1.2,4.5)}s ease-in-out ${rand(0,3)}s infinite alternate;
    `;
    D.starsLayer.appendChild(s);
  }
}

const sLines = [];
function initSpeedLines() {
  for (let i = 0; i < 20; i++) {
    const el = document.createElement('div');
    el.className = 'speed-line';
    D.speedLines.appendChild(el);
    const side = i % 2 === 0 ? 'L' : 'R';
    sLines.push({
      el,
      side,
      y:     rand(28, 82),
      x:     side === 'L' ? rand(105,130) : rand(-30,-5),
      w:     rand(5, 22),
      spd:   rand(2.5, 6),
      alpha: rand(0.2, 0.65),
    });
  }
}

function updateSpeedLines(dt) {
  const mult = GS.speed / 0.55;
  sLines.forEach(ln => {
    const move = ln.spd * mult * dt / 16;
    if (ln.side === 'L') {
      ln.x -= move;
      if (ln.x + ln.w < -30) { ln.x = rand(108, 135); ln.y = rand(28, 84); ln.w = rand(5,22); }
    } else {
      ln.x += move;
      if (ln.x > 132) { ln.x = rand(-34,-6); ln.y = rand(28, 84); ln.w = rand(5,22); }
    }
    const dir = ln.side === 'L' ? '270deg' : '90deg';
    ln.el.style.cssText = `
      position:absolute;height:1px;
      top:${ln.y}%;left:${ln.x}%;width:${ln.w}%;
      opacity:${ln.alpha * clamp(mult, 0.1, 1.2)};
      background:linear-gradient(${dir},rgba(0,229,255,0),rgba(0,229,255,.55),rgba(0,229,255,0));
      pointer-events:none;
    `;
  });
}

// ─────────────────────────────────────────────────────
//  INPUT
// ─────────────────────────────────────────────────────
const IN = { cooldown: 160, lastL:0, lastR:0, lastJ:0, lastS:0 };

function doLeft()  { if (!GS.running) return; const n=performance.now(); if(n-IN.lastL>IN.cooldown){IN.lastL=n;moveLeft();} }
function doRight() { if (!GS.running) return; const n=performance.now(); if(n-IN.lastR>IN.cooldown){IN.lastR=n;moveRight();} }
function doJump()  { if (!GS.running) return; const n=performance.now(); if(n-IN.lastJ>IN.cooldown){IN.lastJ=n;jump();} }
function doSlide() { if (!GS.running) return; const n=performance.now(); if(n-IN.lastS>IN.cooldown){IN.lastS=n;slide();} }

function initKeyboard() {
  document.addEventListener('keydown', e => {
    switch (e.key) {
      case 'ArrowLeft':  case 'a': case 'A': e.preventDefault(); doLeft();  break;
      case 'ArrowRight': case 'd': case 'D': e.preventDefault(); doRight(); break;
      case 'ArrowUp':    case 'w': case 'W': case ' ': e.preventDefault(); doJump();  break;
      case 'ArrowDown':  case 's': case 'S': e.preventDefault(); doSlide(); break;
      case 'Enter':
        if (GS.phase === 'start') startGame();
        else if (GS.phase === 'dead') restartGame();
        break;
    }
  });
}

let tStart = null;
function initTouch() {
  const c = D.container;
  c.addEventListener('touchstart', e => {
    e.preventDefault();
    tStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  }, { passive: false });

  c.addEventListener('touchend', e => {
    e.preventDefault();
    if (!tStart) return;
    const dx = e.changedTouches[0].clientX - tStart.x;
    const dy = e.changedTouches[0].clientY - tStart.y;

    if (!GS.running) {
      if (GS.phase === 'start') startGame();
      else if (GS.phase === 'dead') restartGame();
      tStart = null; return;
    }
    const dist = Math.hypot(dx, dy);
    if (dist < 14) { tStart = null; return; }

    if (Math.abs(dx) > Math.abs(dy)) {
      dx > 0 ? doRight() : doLeft();
    } else {
      dy < 0 ? doJump() : doSlide();
    }
    tStart = null;
  }, { passive: false });

  c.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
}

function initTouchBtns() {
  const add = (el, fn) => {
    el.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); fn(); }, { passive: false });
    el.addEventListener('mousedown',  e => { e.stopPropagation(); fn(); });
  };
  add(D.btnLeft,  doLeft);
  add(D.btnRight, doRight);
  add(D.btnJump,  doJump);
  add(D.btnSlide, doSlide);
}

// ─────────────────────────────────────────────────────
//  PLAYER CONTROLS
// ─────────────────────────────────────────────────────
function moveLeft() {
  if (PL.targetLane <= 0) return;
  PL.laneStartX   = PL.x;
  PL.targetLane--;
  PL.laneTargetX  = (PL.targetLane - 1) * LANE_SPREAD_NEAR;
  PL.laneProgress = 0;
  PL.tilt         = -14;
}
function moveRight() {
  if (PL.targetLane >= 2) return;
  PL.laneStartX   = PL.x;
  PL.targetLane++;
  PL.laneTargetX  = (PL.targetLane - 1) * LANE_SPREAD_NEAR;
  PL.laneProgress = 0;
  PL.tilt         = 14;
}
function jump() {
  if (PL.isJumping) return;
  if (PL.isSliding) { PL.isSliding = false; PL.slideTimer = 0; PL.scaleY = 1; PL.scaleX = 1; }
  PL.isJumping  = true;
  PL.jumpTimer  = 0;
  PL.JUMP_H     = VH * 0.155;
  D.playerIcon.textContent = '▲';
}
function slide() {
  if (PL.isJumping) { PL.jumpTimer = PL.JUMP_DUR * 0.62; return; } // fast fall
  if (PL.isSliding) return;
  PL.isSliding  = true;
  PL.slideTimer = 0;
  PL.scaleY     = 0.52;
  PL.scaleX     = 1.28;
  D.playerIcon.textContent = '◆';
}

// ─────────────────────────────────────────────────────
//  PLAYER UPDATE
// ─────────────────────────────────────────────────────
function updatePlayer(dt) {
  // Lane switch tween
  if (PL.laneProgress < 1) {
    PL.laneProgress = Math.min(1, PL.laneProgress + dt / 175);
    PL.x = lerp(PL.laneStartX, PL.laneTargetX, easeOutCubic(PL.laneProgress));
    if (PL.laneProgress > 0.5) PL.lane = PL.targetLane;
  } else {
    PL.lane = PL.targetLane;
    PL.x    = PL.laneTargetX;
  }
  PL.tilt = lerp(PL.tilt, 0, dt / 90);

  // Jump
  if (PL.isJumping) {
    PL.jumpTimer = Math.min(PL.jumpTimer + dt, PL.JUMP_DUR);
    const t = PL.jumpTimer / PL.JUMP_DUR;
    PL.jumpY = PL.JUMP_H * Math.sin(t * Math.PI);
    // Stretch up, squash on land
    const st = 1 + 0.22 * Math.sin(t * Math.PI * 1.4);
    PL.scaleY = st;
    PL.scaleX = 2 - st;
    if (PL.jumpTimer >= PL.JUMP_DUR) {
      PL.isJumping = false;
      PL.jumpY     = 0;
      PL.scaleY    = 0.78;
      PL.scaleX    = 1.22;
      D.playerIcon.textContent = '▲';
      setTimeout(() => { PL.scaleY = 1; PL.scaleX = 1; }, 85);
    }
  }

  // Slide
  if (PL.isSliding) {
    PL.slideTimer = Math.min(PL.slideTimer + dt, PL.SLIDE_DUR);
    if (PL.slideTimer >= PL.SLIDE_DUR) {
      PL.isSliding = false;
      PL.scaleY = 1; PL.scaleX = 1;
      D.playerIcon.textContent = '▲';
    }
  }

  // Idle run bounce
  if (!PL.isJumping && !PL.isSliding) {
    PL.bouncePhase += dt * 0.0072 * (GS.speed / 0.55);
    PL.bounceY = Math.abs(Math.sin(PL.bouncePhase)) * 3.5;
    if (PL.laneProgress >= 1) {
      PL.scaleY = lerp(PL.scaleY, 1, dt / 120);
      PL.scaleX = lerp(PL.scaleX, 1, dt / 120);
    }
  }

  // Invincibility blink
  if (PL.invincible) {
    PL.invTimer  -= dt;
    PL.blinkTimer += dt;
    if (PL.blinkTimer > 75) {
      PL.blinkOn    = !PL.blinkOn;
      PL.blinkTimer = 0;
      D.playerWrap.style.opacity = PL.blinkOn ? '0.25' : '1';
    }
    if (PL.invTimer <= 0) {
      PL.invincible = false;
      D.playerWrap.style.opacity = '1';
    }
  }

  // Apply transform to player wrap
  const cx = VW * 0.5 + PL.x;
  const cy = PLAYER_Y - PL.jumpY - PL.bounceY;
  D.playerWrap.style.transform = `translate(${cx - PW / 2}px,${cy - PH}px) scaleX(${PL.scaleX.toFixed(3)}) scaleY(${PL.scaleY.toFixed(3)}) rotateZ(${(PL.tilt * 0.28).toFixed(2)}deg)`;

  // Shadow scales with jump height
  const shadowAlpha = 0.28 * (1 - PL.jumpY / (PL.JUMP_H || 1) * 0.7);
  const shadowW     = PW * 0.85 * (1 - PL.jumpY / (PL.JUMP_H || 1) * 0.4);
  D.playerShadow.style.cssText = `
    position:absolute;bottom:-6px;left:50%;
    transform:translateX(-50%);
    width:${shadowW.toFixed(1)}px;height:8px;
    background:rgba(0,229,255,${shadowAlpha.toFixed(3)});
    border-radius:50%;filter:blur(4px);
  `;
}

// ─────────────────────────────────────────────────────
//  OBJECTS UPDATE + RENDER
// ─────────────────────────────────────────────────────
function updateObjects(dt) {
  const ds   = dt / 1000;
  const tScale = GS.slowMo ? 0.28 : 1.0;
  const adv  = GS.speed * ds * tScale;

  obstaclePool.forEach(obj => {
    if (!obj.active) return;
    obj.depth += adv;

    if (obj.depth > 1.35) {
      obj.active = false;
      obj.el.style.display = 'none';
      return;
    }

    const p  = project(obj.depth, obj.lane);
    const w  = OBJ_W;
    const h  = OBJ_H;
    const tx = p.screenX - w / 2;
    const ty = p.screenY - h;        // bottom of element at screenY
    obj.el.style.transform   = `translate(${tx.toFixed(1)}px,${ty.toFixed(1)}px) scale(${p.scale.toFixed(4)})`;
    obj.el.style.opacity     = p.opacity;
    obj.el.style.zIndex      = obj.depth > 0.88 ? '90' : Math.floor(obj.depth * 55);
  });

  coinPool.forEach(obj => {
    if (!obj.active) return;
    obj.depth += adv;

    if (obj.depth > 1.35) { obj.active = false; obj.el.style.display = 'none'; return; }
    if (obj.depth < 0)    return; // not yet at horizon

    const p  = project(obj.depth, obj.lane);
    const w  = COIN_W;
    const h  = COIN_H;
    const floatOff = Math.sin(obj.depth * 12 + performance.now() * 0.003) * 4 * p.scale;
    const tx = p.screenX - w / 2;
    const ty = p.screenY - h * 1.6 - floatOff;
    obj.el.style.transform   = `translate(${tx.toFixed(1)}px,${ty.toFixed(1)}px) scale(${p.scale.toFixed(4)})`;
    if (!obj.collected) obj.el.style.opacity = p.opacity;
    obj.el.style.zIndex = Math.floor(obj.depth * 55);
  });
}

// ─────────────────────────────────────────────────────
//  COLLISION DETECTION
// ─────────────────────────────────────────────────────
function checkCollisions() {
  if (!GS.running || GS.phase === 'dying') return;

  // Obstacles
  obstaclePool.forEach(obj => {
    if (!obj.active)                            return;
    if (obj.depth < 0.84 || obj.depth > 1.04)  return;
    if (PL.lane !== obj.lane)                   return;
    if (PL.invincible)                          return;

    // Jump clears 'low', slide clears 'high'
    if (obj.type === 'low'  && PL.isJumping && PL.jumpY > 24) return;
    if (obj.type === 'high' && PL.isSliding)                   return;

    onHit(obj);
  });

  // Coins
  coinPool.forEach(obj => {
    if (!obj.active || obj.collected)          return;
    if (obj.depth < 0.78 || obj.depth > 1.08) return;
    if (PL.lane !== obj.lane)                  return;
    onCoinCollect(obj);
  });
}

function onHit(obs) {
  obs.active = false;
  obs.el.style.display = 'none';

  GS.phase   = 'dying';
  GS.running = false;

  triggerFlash('rgba(255,20,55,0.5)', 350);
  triggerShake(14, 600);

  GS.slowMo      = true;
  GS.slowMoTimer = 550;

  setTimeout(endGame, 650);
}

function onCoinCollect(coin) {
  coin.collected = true;
  coin.el.style.transition = 'opacity 0.14s ease';
  coin.el.style.opacity    = '0';
  setTimeout(() => { coin.active = false; coin.el.style.display = 'none'; coin.el.style.transition = ''; }, 150);

  // Particles at coin's current screen position
  const p = project(coin.depth, coin.lane);
  spawnParticles(p.screenX, p.screenY, '#ffd700', 9);

  GS.coins++;
  GS.score += 10 * GS.multiplier;

  // Combo: every 5 coins → multiplier up
  if (GS.coins % 5 === 0) {
    GS.multiplier = Math.min(GS.multiplier + 1, 8);
    showComboPopup(p.screenX, p.screenY);
  }

  updateHUD();
}

// ─────────────────────────────────────────────────────
//  SCREEN FX
// ─────────────────────────────────────────────────────
let _shakeVal = 0;
let _shakeTimer = null;
let _flashTimer  = null;

function triggerShake(intensity, duration) {
  _shakeVal = intensity;
  if (_shakeTimer) clearTimeout(_shakeTimer);
  _shakeTimer = setTimeout(() => { _shakeVal = 0; D.container.style.transform = ''; }, duration);
}

function updateShake() {
  if (_shakeVal < 0.5) return;
  _shakeVal *= 0.86;
  const sx = (Math.random() - 0.5) * _shakeVal * 2;
  const sy = (Math.random() - 0.5) * _shakeVal * 2;
  D.container.style.transform = `translate(${sx.toFixed(2)}px,${sy.toFixed(2)}px)`;
}

function triggerFlash(color, dur) {
  D.flashOverlay.style.background = color;
  D.flashOverlay.style.opacity    = '1';
  if (_flashTimer) clearTimeout(_flashTimer);
  _flashTimer = setTimeout(() => { D.flashOverlay.style.opacity = '0'; }, dur * 0.28);
}

function showComboPopup(sx, sy) {
  const el = document.createElement('div');
  el.className   = 'combo-popup';
  el.textContent = `×${GS.multiplier} COMBO!`;
  el.style.left  = sx + 'px';
  el.style.top   = (sy - 20) + 'px';
  D.container.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

// ─────────────────────────────────────────────────────
//  SPEED & SCORE
// ─────────────────────────────────────────────────────
function updateSpeed(dt) {
  // Score from distance
  GS.score    += GS.speed * dt * 0.055;
  GS.distance += GS.speed * dt;

  // Speed curve
  const prog        = GS.score / 9000;
  const burstBonus  = Math.floor(GS.score / 500) * 0.038;
  GS.targetSpeed    = clamp(0.55 + Math.min(prog, 1) * 1.45 + burstBonus, 0.55, 2.4);

  GS.speed = lerp(GS.speed, GS.targetSpeed, dt / 2200);

  // Slow motion cooldown
  if (GS.slowMo) {
    GS.slowMoTimer -= dt;
    if (GS.slowMoTimer <= 0) GS.slowMo = false;
  }

  // Road scroll
  GS.roadScrollY += GS.speed * dt * 0.11;
  if (GS.roadScrollY > 66) GS.roadScrollY -= 66;
  D.roadPlane.style.backgroundPositionY = `${GS.roadScrollY.toFixed(2)}px, 0px`;

  // Distance progress bar (cycles every 400 distance units)
  const cycle = (GS.distance % 400) / 400;
  D.distanceFill.style.width = (cycle * 100).toFixed(2) + '%';

  // Speed vignette
  const sn = clamp((GS.speed - 0.55) / 1.85, 0, 1);
  D.speedVignette.style.opacity = (sn * 0.82).toFixed(3);
}

// ─────────────────────────────────────────────────────
//  HUD
// ─────────────────────────────────────────────────────
let _lastSc = -1, _lastCo = -1, _lastMu = -1;
function updateHUD() {
  const sc = Math.floor(GS.score);
  if (sc !== _lastSc) { D.scoreVal.textContent = sc; _lastSc = sc; }
  if (GS.coins !== _lastCo) { D.coinsVal.textContent = GS.coins; _lastCo = GS.coins; }
  if (GS.multiplier !== _lastMu) { D.multVal.textContent = '×' + GS.multiplier; _lastMu = GS.multiplier; }
}

// ─────────────────────────────────────────────────────
//  GAME FLOW
// ─────────────────────────────────────────────────────
function startGame() {
  D.startScreen.classList.add('hidden');

  GS.phase       = 'playing';
  GS.running     = true;
  GS.score       = 0;
  GS.coins       = 0;
  GS.multiplier  = 1;
  GS.distance    = 0;
  GS.speed       = 0.22;
  GS.targetSpeed = 0.55;
  GS.roadScrollY = 0;
  GS.spawnTimer  = 0;
  GS.slowMo      = false;

  // Reset player
  PL.lane = PL.targetLane = 1;
  PL.x = PL.laneStartX = PL.laneTargetX = 0;
  PL.laneProgress = 1;
  PL.jumpY = 0; PL.isJumping = false; PL.jumpTimer = 0;
  PL.isSliding = false; PL.slideTimer = 0;
  PL.scaleX = PL.scaleY = 1;
  PL.tilt = 0;
  PL.invincible = false; PL.invTimer = 0;
  PL.bouncePhase = 0; PL.bounceY = 0;
  D.playerWrap.style.opacity = '1';
  D.playerIcon.textContent   = '▲';

  // Clear pools
  obstaclePool.forEach(o => { o.active = false; o.el.style.display = 'none'; });
  coinPool.forEach(o     => { o.active = false; o.el.style.display = 'none'; });
  particlePool.forEach(p => { p.active = false; p.el.style.display = 'none'; });

  _lastSc = _lastCo = _lastMu = -1;
  updateHUD();
}

function endGame() {
  GS.running = false;
  GS.phase   = 'dead';

  const sc = Math.floor(GS.score);
  if (sc > GS.bestScore) {
    GS.bestScore = sc;
    try { localStorage.setItem('nr_best', sc); } catch(e) {}
  }

  D.finalScore.textContent = sc;
  D.finalCoins.textContent = GS.coins;
  D.bestScore.textContent  = GS.bestScore;

  setTimeout(() => D.gameoverScreen.classList.remove('hidden'), 380);
}

function restartGame() {
  D.gameoverScreen.classList.add('hidden');
  setTimeout(startGame, 200);
}

// ─────────────────────────────────────────────────────
//  MAIN LOOP
// ─────────────────────────────────────────────────────
let _last = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = _last ? Math.min(now - _last, 50) : 16;
  _last = now;

  if (!GS.running) return;

  updateSpeed(dt);

  // Spawning
  if (now > GS.spawnTimer) spawnWave(now);

  updateObjects(dt);
  updateParticles(dt);
  updatePlayer(dt);
  checkCollisions();
  updateShake();
  updateSpeedLines(dt);
  updateHUD();
}

// ─────────────────────────────────────────────────────
//  INIT
// ─────────────────────────────────────────────────────
function init() {
  try { GS.bestScore = parseInt(localStorage.getItem('nr_best')) || 0; } catch(e) {}

  computeLayout();
  initStars();
  initSpeedLines();
  initPools();
  initKeyboard();
  initTouch();
  initTouchBtns();

  // Buttons
  D.startBtn.addEventListener('click',   startGame);
  D.restartBtn.addEventListener('click', restartGame);

  // Resize
  window.addEventListener('resize', () => {
    computeLayout();
    PL.laneTargetX = (PL.targetLane - 1) * LANE_SPREAD_NEAR;
    PL.x           = PL.laneTargetX;
    if (!GS.running) {
      const cx = VW * 0.5;
      const cy = PLAYER_Y;
      D.playerWrap.style.transform = `translate(${cx - PW / 2}px,${cy - PH}px)`;
    }
  });

  // Initial player placement
  const cx0 = VW * 0.5;
  const cy0 = PLAYER_Y;
  D.playerWrap.style.transform = `translate(${cx0 - PW / 2}px,${cy0 - PH}px)`;

  requestAnimationFrame(loop);
}

init();