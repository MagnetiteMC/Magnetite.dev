export function createField(canvas) {
  const ctx = canvas.getContext('2d');
  const TAU = Math.PI * 2;
  const MAX_GRAINS = 13300;
  const BUCKETS = 20; // 5 color tiers x 4 alpha/width levels
  const MAX_STEPS = 176;

  // Isolated deterministic PRNG (Mulberry32)
  let rngState = 0x4d61676e;
  function rand() {
    rngState = (rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // Offscreen brushed magnetite cleavage texture for 3D crystal faces
  const grainTex = document.createElement('canvas');
  grainTex.width = 256;
  grainTex.height = 256;
  const gCtx = grainTex.getContext('2d');
  if (gCtx) {
    for (let i = 0; i < 15000; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const bright = rand() > 0.48;
      gCtx.fillStyle = bright ? '#ffffff' : '#03060d';
      gCtx.globalAlpha = rand() * (bright ? 0.20 : 0.30);
      const len = Math.pow(rand(), 3.2) * 62 + 1.5;
      const h = rand() * 1.1 + 0.35;
      gCtx.fillRect(x, y, len, h);
    }
    gCtx.globalAlpha = 0.085;
    gCtx.strokeStyle = '#d8eeff';
    gCtx.lineWidth = 0.75;
    for (let i = 0; i < 28; i++) {
      const y = rand() * 256;
      gCtx.beginPath();
      gCtx.moveTo(0, y);
      gCtx.lineTo(256, y + (rand() - 0.5) * 7);
      gCtx.stroke();
    }
  }

  // Pre-rendered radial glow sprites for smooth, zero-allocation volumetric bloom
  function makeGlowSprite(stops) {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 160;
    const s = c.getContext('2d');
    if (s) {
      const grad = s.createRadialGradient(80, 80, 0, 80, 80, 80);
      for (let i = 0; i < stops.length; i++) {
        grad.addColorStop(stops[i][0], stops[i][1]);
      }
      s.fillStyle = grad;
      s.fillRect(0, 0, 160, 160);
    }
    return c;
  }

  const glowNorth = makeGlowSprite([
    [0, 'rgba(138, 226, 255, 0.54)'],
    [0.28, 'rgba(56, 134, 255, 0.28)'],
    [0.62, 'rgba(24, 72, 188, 0.10)'],
    [1, 'rgba(14, 38, 120, 0)'],
  ]);

  const glowSouth = makeGlowSprite([
    [0, 'rgba(104, 152, 255, 0.48)'],
    [0.3, 'rgba(46, 84, 214, 0.25)'],
    [0.64, 'rgba(28, 50, 154, 0.09)'],
    [1, 'rgba(14, 24, 82, 0)'],
  ]);

  const glowWarm = makeGlowSprite([
    [0, 'rgba(255, 214, 168, 0.50)'],
    [0.32, 'rgba(232, 152, 92, 0.18)'],
    [0.68, 'rgba(140, 74, 48, 0.04)'],
    [1, 'rgba(90, 40, 20, 0)'],
  ]);

  const glowShadow = makeGlowSprite([
    [0, 'rgba(4, 6, 11, 0.88)'],
    [0.46, 'rgba(6, 8, 14, 0.58)'],
    [0.78, 'rgba(8, 10, 16, 0.18)'],
    [1, 'rgba(9, 11, 15, 0)'],
  ]);

  // Stratified low-discrepancy (R2 quasirandom) micro-filings so every density
  // prefix 1000..13300 covers the 432x254 ellipse with crisp blue-noise balance.
  const gx = new Float32Array(MAX_GRAINS);
  const gy = new Float32Array(MAX_GRAINS);
  const gFade = new Float32Array(MAX_GRAINS);
  const gSize = new Float32Array(MAX_GRAINS);
  const gCosJ = new Float32Array(MAX_GRAINS);
  const gSinJ = new Float32Array(MAX_GRAINS);
  const gPhase = new Float32Array(MAX_GRAINS);
  const gTint = new Float32Array(MAX_GRAINS);

  const G_R2 = 1.324717957244746;
  const A1 = 1 / G_R2;
  const A2 = 1 / (G_R2 * G_R2);

  for (let i = 0; i < MAX_GRAINS; i++) {
    const u1 = (0.5 + A1 * (i + 1)) % 1;
    const u2 = (0.5 + A2 * (i + 1)) % 1;
    const r = Math.sqrt(clamp(u1 + (rand() - 0.5) * 0.018, 0.001, 0.999));
    const th = TAU * (u2 + (rand() - 0.5) * 0.016);
    const x = 432 * r * Math.cos(th);
    const y = 254 * r * Math.sin(th);
    gx[i] = x;
    gy[i] = y;
    gFade[i] = smoothstep(1.0, 0.56, r);
    gSize[i] = rand();
    const jitter = (rand() - 0.5) * 0.22;
    gCosJ[i] = Math.cos(jitter);
    gSinJ[i] = Math.sin(jitter);
    gPhase[i] = rand() * TAU;
    gTint[i] = rand();
  }

  // Zero-GC typed-array intrusive linked list for batched micro-filing strokes
  const segBuf = new Float32Array(MAX_GRAINS * 4);
  const segNext = new Int32Array(MAX_GRAINS);
  const bucketHead = new Int32Array(BUCKETS);

  // Pre-allocated streamline trace buffers
  const lineX = new Float32Array(MAX_STEPS);
  const lineY = new Float32Array(MAX_STEPS);
  const lineFade = new Float32Array(MAX_STEPS);

  // Calibrated dipole shell launch angles (radians from outward North pole axis)
  // Angles ~1.12..2.72 form sweeping closed butterfly dipole loops connecting N -> S;
  // inner angles arc tightly near the crystal, outer angles sweep majestically across the ellipse.
  const shells = [];
  const shellAngles = [
    1.04, 1.18, 1.33, 1.49, 1.66, 1.84, 2.02, 2.20, 2.38, 2.55, 2.71,
  ];
  for (let s = 0; s < shellAngles.length; s++) {
    const baseTh = shellAngles[s];
    for (let side = -1; side <= 1; side += 2) {
      const idx = shells.length;
      shells.push({
        theta: baseTh * side,
        side,
        speed: 0.15 + (s % 4) * 0.032 + (side > 0 ? 0.012 : 0),
        phase: (idx * 0.371 + 0.18) % 1,
        warm: s === 3 || s === 7,
        fg: (s === 2 && side === 1) || (s === 3 && side === -1),
        weight: s < 3 ? 0.78 : s < 8 ? 0.96 : 1.05,
      });
    }
  }

  // Symmetrical outer polar arches (soft fanning crowns on BOTH North & South poles)
  const plumes = [
    { dir: 1, off: -0.78, phase: 0.15, speed: 0.22 },
    { dir: 1, off: -0.44, phase: 0.58, speed: 0.25 },
    { dir: 1, off: 0.0, phase: 0.34, speed: 0.24 },
    { dir: 1, off: 0.44, phase: 0.76, speed: 0.25 },
    { dir: 1, off: 0.78, phase: 0.42, speed: 0.22 },
    { dir: -1, off: -0.78, phase: 0.65, speed: 0.22 },
    { dir: -1, off: -0.44, phase: 0.22, speed: 0.25 },
    { dir: -1, off: 0.0, phase: 0.84, speed: 0.24 },
    { dir: -1, off: 0.44, phase: 0.48, speed: 0.25 },
    { dir: -1, off: 0.78, phase: 0.11, speed: 0.22 },
  ];

  // Foreground flux arcs rendered over the crystal's polar shoulders
  const fgLines = [];
  for (let i = 0; i < 4; i++) {
    fgLines.push({
      x: new Float32Array(MAX_STEPS),
      y: new Float32Array(MAX_STEPS),
      fade: new Float32Array(MAX_STEPS),
      n: 0,
      phase: 0,
      speed: 0,
      warm: false,
    });
  }

  // Analytical 2D magnetic dipole + tactile pointer probe vector field
  const fieldOut = new Float64Array(4);
  function sampleField(x, y, cosA, sinA, pole, px, py, pp) {
    const u = x * cosA + y * sinA;
    const v = -x * sinA + y * cosA;
    const duN = u - pole;
    const duS = u + pole;
    const v2 = v * v + 220;
    const rN2 = duN * duN + v2;
    const rS2 = duS * duS + v2;
    const invN = 1 / (rN2 * Math.sqrt(rN2));
    const invS = 1 / (rS2 * Math.sqrt(rS2));
    const bu = duN * invN - duS * invS;
    const bv = v * (invN - invS);
    let bx = bu * cosA - bv * sinA;
    let by = bu * sinA + bv * cosA;
    if (pp > 0.001) {
      const mx = x - px;
      const my = y - py;
      const md2 = mx * mx + my * my + 520;
      const mInv = (pp * 0.88) / (md2 * Math.sqrt(md2));
      bx += (mx + my * 0.16) * mInv;
      by += (my - mx * 0.16) * mInv;
    }
    const mag = Math.hypot(bx, by);
    fieldOut[0] = bx;
    fieldOut[1] = by;
    fieldOut[2] = mag;
    fieldOut[3] = (invN - invS) / (invN + invS + 1e-12);
  }

  // RK2 streamline integrator
  function traceStreamline(
    sx,
    sy,
    sign,
    stepLen,
    maxSteps,
    cosA,
    sinA,
    pole,
    px,
    py,
    pp,
    targetX,
    targetY,
    outX,
    outY,
    outFade,
  ) {
    let x = sx;
    let y = sy;
    let n = 0;
    for (let i = 0; i < maxSteps; i++) {
      const env = Math.hypot(x / 434, y / 254);
      if (env > 1.01 && i > 4) break;
      outX[n] = x;
      outY[n] = y;
      outFade[n] = smoothstep(1.0, 0.56, env);
      n++;

      if (i > 6 && targetX !== null) {
        const tx = x - targetX;
        const ty = y - targetY;
        if (tx * tx + ty * ty < 196) break;
      }

      sampleField(x, y, cosA, sinA, pole, px, py, pp);
      const m1 = fieldOut[2];
      if (m1 < 1e-11) break;
      const dx1 = (fieldOut[0] / m1) * sign;
      const dy1 = (fieldOut[1] / m1) * sign;

      const mx = x + dx1 * stepLen * 0.5;
      const my = y + dy1 * stepLen * 0.5;
      sampleField(mx, my, cosA, sinA, pole, px, py, pp);
      const m2 = fieldOut[2];
      if (m2 < 1e-11) break;
      const dx2 = (fieldOut[0] / m2) * sign;
      const dy2 = (fieldOut[1] / m2) * sign;

      x += dx2 * stepLen;
      y += dy2 * stepLen;
    }
    return n;
  }

  // Smoothly stroked continuous flux curve with soft halo + crisp luminous thread
  function strokeFluxRibbon(arrX, arrY, arrFade, n, strokeStyle, weight, haloAlpha, coreAlpha) {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < n; i++) {
      if (arrFade[i] > 0.04) {
        if (!started) {
          ctx.moveTo(arrX[i], arrY[i]);
          started = true;
        } else {
          ctx.lineTo(arrX[i], arrY[i]);
        }
      } else {
        started = false;
      }
    }
    if (!started && n < 2) return;

    ctx.strokeStyle = strokeStyle;
    if (haloAlpha > 0) {
      ctx.lineWidth = 3.2 * weight;
      ctx.globalAlpha = haloAlpha;
      ctx.stroke();
    }
    ctx.lineWidth = 0.92 * weight;
    ctx.globalAlpha = coreAlpha;
    ctx.stroke();
  }

  // Luminous travelling comet pulse gliding along a traced flux curve
  function drawFluxPulse(arrX, arrY, arrFade, n, headFrac, spanFrac, warm, strength) {
    if (n < 6) return;
    const headIdx = headFrac * (n - 1);
    const spanPts = Math.max(4, spanFrac * (n - 1));
    const startIdx = Math.max(0, Math.floor(headIdx - spanPts));
    const endIdx = Math.min(n - 1, Math.ceil(headIdx));
    if (endIdx - startIdx < 2) return;

    const midIdx = Math.min(n - 1, Math.max(0, Math.round((startIdx + endIdx) * 0.5)));
    const envFade = arrFade[midIdx];
    if (envFade < 0.05) return;

    // Soft bloom tail
    ctx.beginPath();
    ctx.moveTo(arrX[startIdx], arrY[startIdx]);
    for (let i = startIdx + 1; i <= endIdx; i++) {
      ctx.lineTo(arrX[i], arrY[i]);
    }
    ctx.strokeStyle = warm ? '#f2a868' : '#4ca8ff';
    ctx.lineWidth = 3.4;
    ctx.globalAlpha = 0.18 * envFade * strength;
    ctx.stroke();

    // Bright front core
    const coreStart = Math.max(startIdx, Math.floor(headIdx - spanPts * 0.55));
    if (endIdx - coreStart >= 1) {
      ctx.beginPath();
      ctx.moveTo(arrX[coreStart], arrY[coreStart]);
      for (let i = coreStart + 1; i <= endIdx; i++) {
        ctx.lineTo(arrX[i], arrY[i]);
      }
      ctx.strokeStyle = warm ? '#ffe6c6' : '#e4f7ff';
      ctx.lineWidth = 1.25;
      ctx.globalAlpha = 0.74 * envFade * strength;
      ctx.stroke();
    }

    // Crisp leading spark bead
    const hFade = arrFade[endIdx] * strength;
    if (hFade > 0.1) {
      ctx.fillStyle = warm ? '#fff2de' : '#f2fbff';
      ctx.globalAlpha = 0.88 * hFade;
      ctx.beginPath();
      ctx.arc(arrX[endIdx], arrY[endIdx], 1.4, 0, TAU);
      ctx.fill();
    }
  }

  // Analytical Apollonian equipotential contours orthogonal to the 2D dipole field
  function drawEquipotentials(cosA, sinA, pole, px, py, pp, t) {
    const kList = [1.45, 1.92, 2.68, 3.9];
    const segs = 64;
    ctx.save();
    ctx.lineWidth = 0.78;
    ctx.setLineDash([4, 6]);
    ctx.lineDashOffset = -t * 7.2;

    for (let side = -1; side <= 1; side += 2) {
      const isNorth = side > 0;
      for (let ki = 0; ki < kList.length; ki++) {
        const k = kList[ki];
        const k2 = k * k;
        const cu = (side * pole * (k2 + 1)) / (k2 - 1);
        const rad = (pole * 2 * k) / (k2 - 1);
        if (rad > 280) continue;

        ctx.strokeStyle = isNorth ? '#7ecaff' : '#6b90f0';
        ctx.globalAlpha = (0.17 - ki * 0.024) * (isNorth ? 1.0 : 0.88);

        let penDown = false;
        ctx.beginPath();
        for (let s = 0; s <= segs; s++) {
          const a = (s / segs) * TAU;
          const u = cu + Math.cos(a) * rad;
          const v = Math.sin(a) * rad;
          let wx = u * cosA - v * sinA;
          let wy = u * sinA + v * cosA;

          if (pp > 0.002) {
            const dx = wx - px;
            const dy = wy - py;
            const d2 = dx * dx + dy * dy + 1600;
            const push = (pp * 440) / d2;
            wx += dx * push;
            wy += dy * push;
          }

          const env = Math.hypot(wx / 412, wy / 240);
          if (env < 0.94) {
            if (!penDown) {
              ctx.moveTo(wx, wy);
              penDown = true;
            } else {
              ctx.lineTo(wx, wy);
            }
          } else {
            penDown = false;
          }
        }
        ctx.stroke();
      }
    }

    // Whisper-fine equatorial neutral plane dashed guide & polar meridian ticks
    ctx.setLineDash([2.5, 7.5]);
    ctx.lineDashOffset = t * 4.5;
    ctx.strokeStyle = '#6f8ec9';
    ctx.globalAlpha = 0.14;
    ctx.beginPath();
    ctx.moveTo(-sinA * 185, cosA * 185);
    ctx.lineTo(sinA * 185, -cosA * 185);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.lineWidth = 0.85;
    const tickStart = Math.max(118, pole + 16);
    for (let side = -1; side <= 1; side += 2) {
      for (let ti = 0; ti < 3; ti++) {
        const d = tickStart + ti * 26;
        const tx = side * d * cosA;
        const ty = side * d * sinA;
        const env = Math.hypot(tx / 408, ty / 236);
        if (env >= 0.94) continue;
        const f = smoothstep(0.94, 0.52, env);
        const w = (5.5 - ti * 1.4) * f;
        ctx.strokeStyle = side > 0 ? '#a2e2ff' : '#7a9cf2';
        ctx.globalAlpha = (0.38 - ti * 0.1) * f;
        ctx.beginPath();
        ctx.moveTo(tx - sinA * w, ty + cosA * w);
        ctx.lineTo(tx + sinA * w, ty - cosA * w);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Sculptural 3D Magnetite Octahedron
  const OCT_FACES = [
    [0, 2, 3],
    [0, 3, 4],
    [0, 4, 5],
    [0, 5, 2],
    [1, 3, 2],
    [1, 4, 3],
    [1, 5, 4],
    [1, 2, 5],
  ];

  const vx3 = new Float64Array(6);
  const vy3 = new Float64Array(6);
  const vz3 = new Float64Array(6);
  const px2 = new Float64Array(6);
  const py2 = new Float64Array(6);

  function drawCrystal(t, cosA, sinA, px, py, pp) {
    const L = 108;
    const R = 78;

    // Levitating 4-facet sculptural pose with smooth magnetic nutation and pointer torque
    const spin = 0.86 + 0.32 * Math.sin(t * 0.46);
    const nutation = 0.36 + 0.075 * Math.cos(t * 0.39);
    const pTiltU = pp * clamp((px * cosA + py * sinA) / 420, -1, 1) * 0.15;
    const pTiltV = pp * clamp((-px * sinA + py * cosA) / 280, -1, 1) * 0.20;

    const pitch = nutation + pTiltV;
    const yaw = 0.14 * Math.sin(t * 0.33 + 0.4) + pTiltU;

    const cSpin = Math.cos(spin);
    const sSpin = Math.sin(spin);
    const cPitch = Math.cos(pitch);
    const sPitch = Math.sin(pitch);
    const cYaw = Math.cos(yaw);
    const sYaw = Math.sin(yaw);

    const rawX = [L, -L, 0, 0, 0, 0];
    const rawY = [0, 0, R, 0, -R, 0];
    const rawZ = [0, 0, 0, R, 0, -R];

    const focal = 660;
    for (let i = 0; i < 6; i++) {
      let x = rawX[i];
      let y = rawY[i] * cSpin - rawZ[i] * sSpin;
      let z = rawY[i] * sSpin + rawZ[i] * cSpin;

      const x1 = x * cYaw + z * sYaw;
      const z1 = -x * sYaw + z * cYaw;
      x = x1;
      z = z1;

      const y2 = y * cPitch - z * sPitch;
      const z2 = y * sPitch + z * cPitch;
      y = y2;
      z = z2;

      const wx = x * cosA - y * sinA;
      const wy = x * sinA + y * cosA;
      const wz = z;

      vx3[i] = wx;
      vy3[i] = wy;
      vz3[i] = wz;

      const persp = focal / (focal - wz);
      px2[i] = wx * persp;
      py2[i] = wy * persp;
    }

    // Obsidian ambient occlusion shadow behind crystal + subtle polarized tip blooms
    ctx.save();
    ctx.globalAlpha = 0.90;
    ctx.drawImage(glowShadow, -142, -142, 284, 284);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.36;
    ctx.drawImage(glowNorth, px2[0] - 56, py2[0] - 56, 112, 112);
    ctx.globalAlpha = 0.28;
    ctx.drawImage(glowSouth, px2[1] - 54, py2[1] - 54, 108, 108);
    ctx.restore();

    // Dramatic studio lighting for crisp obsidian-to-platinum facet contrast
    const kLen = Math.hypot(-0.62, -0.70, 0.56);
    const kX = -0.62 / kLen, kY = -0.70 / kLen, kZ = 0.56 / kLen;
    const nLen = Math.hypot(cosA, sinA, 0.28);
    const nX = cosA / nLen, nY = sinA / nLen, nZ = 0.28 / nLen;
    const wLen = Math.hypot(0.66, 0.62, 0.24);
    const wX = 0.66 / wLen, wY = 0.62 / wLen, wZ = 0.24 / wLen;

    const visible = [];
    for (let f = 0; f < 8; f++) {
      const i0 = OCT_FACES[f][0];
      const i1 = OCT_FACES[f][1];
      const i2 = OCT_FACES[f][2];

      const ax = px2[i1] - px2[i0];
      const ay = py2[i1] - py2[i0];
      const bx = px2[i2] - px2[i0];
      const by = py2[i2] - py2[i0];
      const area2d = ax * by - ay * bx;

      const e1x = vx3[i1] - vx3[i0], e1y = vy3[i1] - vy3[i0], e1z = vz3[i1] - vz3[i0];
      const e2x = vx3[i2] - vx3[i0], e2y = vy3[i2] - vy3[i0], e2z = vz3[i2] - vz3[i0];
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const nMag = Math.hypot(nx, ny, nz) || 1;
      nx /= nMag;
      ny /= nMag;
      nz /= nMag;

      const cx = (vx3[i0] + vx3[i1] + vx3[i2]) / 3;
      const cy = (vy3[i0] + vy3[i1] + vy3[i2]) / 3;
      const cz = (vz3[i0] + vz3[i1] + vz3[i2]) / 3;
      if (nx * cx + ny * cy + nz * cz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }

      const facing = nx * -cx + ny * -cy + nz * (focal - cz);
      if (facing <= 0 || Math.abs(area2d) < 1) continue;
      visible.push({ f, i0, i1, i2, nx, ny, nz, cz });
    }

    visible.sort((a, b) => a.cz - b.cz);

    for (let vi = 0; vi < visible.length; vi++) {
      const { f, i0, i1, i2, nx, ny, nz } = visible[vi];
      const isNorthFace = f < 4;

      const diffKey = Math.max(0, nx * kX + ny * kY + nz * kZ);
      const keyCurve = Math.pow(diffKey, 1.25); // deepens shadows for crisp obsidian look
      const diffNorth = Math.max(0, nx * nX + ny * nY + nz * nZ);
      const diffWarm = Math.max(0, nx * wX + ny * wY + nz * wZ);

      const hx = kX, hy = kY, hz = kZ + 1;
      const hLen = Math.hypot(hx, hy, hz) || 1;
      const spec = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hLen), 16);
      const fresnel = Math.pow(1 - clamp(nz, 0, 1), 2.4);

      const r = clamp(
        7 + keyCurve * 172 + diffNorth * 18 + diffWarm * 48 + spec * 130 + fresnel * 20,
        6,
        248,
      );
      const g = clamp(
        12 + keyCurve * 192 + diffNorth * 46 + diffWarm * 30 + spec * 134 + fresnel * 34,
        10,
        252,
      );
      const b = clamp(
        26 + keyCurve * 214 + diffNorth * 84 + diffWarm * 18 + spec * 136 + fresnel * 62,
        18,
        255,
      );

      const rTop = clamp(r * (isNorthFace ? 1.18 : 0.78) + (isNorthFace ? 14 : 0), 7, 252);
      const gTop = clamp(g * (isNorthFace ? 1.18 : 0.80) + (isNorthFace ? 20 : 0), 11, 254);
      const bTop = clamp(b * (isNorthFace ? 1.16 : 0.86) + (isNorthFace ? 22 : 4), 20, 255);

      const rBot = clamp(r * 0.62, 5, 224);
      const gBot = clamp(g * 0.65, 8, 232);
      const bBot = clamp(b * 0.74, 16, 245);

      const midBaseX = (px2[i1] + px2[i2]) * 0.5;
      const midBaseY = (py2[i1] + py2[i2]) * 0.5;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(px2[i0], py2[i0]);
      ctx.lineTo(px2[i1], py2[i1]);
      ctx.lineTo(px2[i2], py2[i2]);
      ctx.closePath();

      const faceGrad = ctx.createLinearGradient(midBaseX, midBaseY, px2[i0], py2[i0]);
      faceGrad.addColorStop(0, `rgb(${rBot | 0},${gBot | 0},${bBot | 0})`);
      faceGrad.addColorStop(1, `rgb(${rTop | 0},${gTop | 0},${bTop | 0})`);
      ctx.fillStyle = faceGrad;
      ctx.fill();

      ctx.clip();

      // Anisotropic brushed magnetite cleavage grain aligned to equatorial edge
      ctx.save();
      ctx.translate(px2[i1], py2[i1]);
      ctx.rotate(Math.atan2(py2[i2] - py2[i1], px2[i2] - px2[i1]));
      ctx.globalAlpha = 0.22 + keyCurve * 0.18;
      ctx.drawImage(grainTex, -150, -140, 320, 280);
      ctx.restore();

      // Gliding specular reflection band on sunlit facets
      if (diffKey > 0.20 || spec > 0.06) {
        const sheenShift = Math.sin(t * 0.65 + f * 1.1) * 24;
        const sg = ctx.createLinearGradient(
          px2[i0] - 40 + sheenShift,
          py2[i0] - 40,
          midBaseX + 40 + sheenShift,
          midBaseY + 40,
        );
        sg.addColorStop(0, 'rgba(235, 248, 255, 0)');
        sg.addColorStop(0.46, `rgba(235, 248, 255, ${(0.08 + spec * 0.28).toFixed(3)})`);
        sg.addColorStop(0.54, `rgba(255, 255, 255, ${(0.12 + spec * 0.34).toFixed(3)})`);
        sg.addColorStop(1, 'rgba(200, 232, 255, 0)');
        ctx.fillStyle = sg;
        ctx.fill();
      }

      // Warm forged-copper studio bounce on lower-right shadow facets
      if (diffWarm > 0.28 && diffKey < 0.48) {
        const wg = ctx.createLinearGradient(px2[i1], py2[i1], px2[i0], py2[i0]);
        wg.addColorStop(0, `rgba(244, 174, 114, ${(diffWarm * 0.28).toFixed(3)})`);
        wg.addColorStop(0.6, 'rgba(244, 174, 114, 0)');
        ctx.fillStyle = wg;
        ctx.fill();
      }

      ctx.restore();

      // Razor-crisp beveled edge highlights
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(px2[i0], py2[i0]);
      ctx.lineTo(px2[i1], py2[i1]);
      ctx.lineTo(px2[i2], py2[i2]);
      ctx.closePath();

      const edgeGrad = ctx.createLinearGradient(px2[i1], py2[i1], px2[i0], py2[i0]);
      const edgeBright = clamp(0.24 + keyCurve * 0.58 + fresnel * 0.30, 0.20, 0.90);
      edgeGrad.addColorStop(0, `rgba(148, 198, 255, ${(edgeBright * 0.42).toFixed(3)})`);
      edgeGrad.addColorStop(0.5, `rgba(220, 240, 255, ${(edgeBright * 0.72).toFixed(3)})`);
      edgeGrad.addColorStop(
        1,
        isNorthFace
          ? `rgba(205, 246, 255, ${edgeBright.toFixed(3)})`
          : `rgba(155, 192, 255, ${(edgeBright * 0.62).toFixed(3)})`,
      );
      ctx.strokeStyle = edgeGrad;
      ctx.lineWidth = 1.15;
      ctx.lineJoin = 'bevel';
      ctx.stroke();
      ctx.restore();
    }

    // Subtle precision metallic pinpoints at polar apexes and sunlit front vertex
    function drawPinpointGlint(x, y, radius, alpha, warmTint) {
      if (alpha < 0.04) return;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.42;
      ctx.drawImage(warmTint ? glowWarm : glowNorth, x - radius * 2.4, y - radius * 2.4, radius * 4.8, radius * 4.8);
      ctx.strokeStyle = warmTint ? '#fff1dc' : '#e8f8ff';
      ctx.lineWidth = 0.85;
      ctx.globalAlpha = alpha * 0.85;
      ctx.beginPath();
      ctx.moveTo(x - radius, y);
      ctx.lineTo(x + radius, y);
      ctx.moveTo(x, y - radius);
      ctx.lineTo(x, y + radius);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x, y, 1.35, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    drawPinpointGlint(px2[0], py2[0], 7.5 + Math.sin(t * 2.1) * 1.1, 0.74, false);
    drawPinpointGlint(px2[1], py2[1], 5.5 + Math.cos(t * 1.7) * 0.9, 0.45, true);

    let bestV = 2;
    for (let i = 3; i <= 5; i++) {
      if (vz3[i] > vz3[bestV]) bestV = i;
    }
    const frontFactor = clamp((vz3[bestV] - 24) / 54, 0, 1);
    if (frontFactor > 0.2) {
      drawPinpointGlint(px2[bestV], py2[bestV], 5.5 * frontFactor + 2, frontFactor * 0.46, false);
    }
  }

  // Minimalist scientific magnetic probe reticle at pointer
  function drawPointerProbe(px, py, pp, cosA, sinA, pole, t) {
    if (pp <= 0.005) return;
    const env = Math.hypot(px / 440, py / 260);
    if (env > 1.15) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = pp * 0.48;
    ctx.drawImage(glowWarm, px - 60, py - 60, 120, 120);
    ctx.globalAlpha = pp * 0.28;
    ctx.drawImage(glowNorth, px - 42, py - 42, 84, 84);
    ctx.restore();

    sampleField(px, py, cosA, sinA, pole, 0, 0, 0);
    const localAng = Math.atan2(fieldOut[1], fieldOut[0]);

    ctx.save();
    ctx.translate(px, py);

    const rOuter = 20 + (1 - pp) * 12;
    ctx.strokeStyle = '#ffdcb8';
    ctx.lineWidth = 0.85;
    ctx.globalAlpha = pp * 0.46;
    ctx.rotate(t * 0.45);
    for (let q = 0; q < 4; q++) {
      const a0 = q * (TAU / 4) + 0.22;
      ctx.beginPath();
      ctx.arc(0, 0, rOuter, a0, a0 + 0.85);
      ctx.stroke();
    }

    ctx.rotate(localAng - t * 0.45);
    ctx.strokeStyle = '#e8f6ff';
    ctx.lineWidth = 1.0;
    ctx.globalAlpha = pp * 0.76;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(14.5, 0);
    ctx.moveTo(-8, 0);
    ctx.lineTo(-14.5, 0);
    ctx.stroke();

    ctx.fillStyle = '#fff3e2';
    ctx.globalAlpha = pp * 0.94;
    ctx.beginPath();
    ctx.arc(0, 0, 2.1, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Bucket styles: 5 rich color tiers x 4 opacity/width levels
  const TIER_COLORS = ['#22428f', '#3d77f2', '#70c8ff', '#dcf1ff', '#f3b780'];
  const LEVEL_ALPHAS = [0.12, 0.30, 0.52, 0.84];
  const LEVEL_WIDTHS = [0.74, 0.94, 1.14, 1.36];

  function draw(time, angle, pointer, density, spacing) {
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    if (!w || !h) return;

    const t = Number.isFinite(time) ? time : 0;
    const baseAngle = Number.isFinite(angle) ? angle : -0.58;
    const px = pointer && Number.isFinite(pointer.x) ? pointer.x : 0;
    const py = pointer && Number.isFinite(pointer.y) ? pointer.y : 0;
    const pp = pointer && Number.isFinite(pointer.power) ? clamp(pointer.power, 0, 1) : 0;
    const count = clamp(Math.round(Number.isFinite(density) ? density : 10500), 1000, MAX_GRAINS);
    const pole = clamp(Number.isFinite(spacing) ? spacing : 99, 45, 168);

    ctx.setTransform(w / 900, 0, 0, h / 540, w * 0.5, h * 0.5);
    ctx.clearRect(-450, -270, 900, 540);

    const effAngle = baseAngle + 0.042 * Math.sin(t * 0.42);
    const cosA = Math.cos(effAngle);
    const sinA = Math.sin(effAngle);
    const northX = pole * cosA;
    const northY = pole * sinA;
    const southX = -northX;
    const southY = -northY;

    // -------------------------------------------------------------------------
    // LAYER 1: Dual-Pole Atmospheric Aura (feathered cleanly inside +/-440x260)
    // -------------------------------------------------------------------------
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const auraR = 192 + (pole - 45) * 0.30;
    ctx.globalAlpha = 0.86;
    ctx.drawImage(glowNorth, northX - auraR, northY - auraR, auraR * 2, auraR * 2);
    ctx.globalAlpha = 0.84;
    ctx.drawImage(glowSouth, southX - auraR, southY - auraR, auraR * 2, auraR * 2);
    ctx.globalAlpha = 0.22 + 0.05 * Math.sin(t * 0.7);
    ctx.drawImage(glowWarm, -120, -120, 240, 240);
    ctx.restore();

    // -------------------------------------------------------------------------
    // LAYER 2: Apollonian Equipotential Contours & Polar Axis Ticks
    // -------------------------------------------------------------------------
    drawEquipotentials(cosA, sinA, pole, px, py, pp, t);

    // -------------------------------------------------------------------------
    // LAYER 3: Stratified Ferromagnetic Micro-Filings (Zero-GC Batched Pass)
    // -------------------------------------------------------------------------
    bucketHead.fill(-1);
    const poleSqScale = 1 / Math.max(55, pole);
    const waveClock = t * 1.12;
    const hasPtr = pp > 0.002;

    for (let i = 0; i < count; i++) {
      const x = gx[i];
      const y = gy[i];
      const fade = gFade[i];
      if (fade < 0.025) continue;

      const u = x * cosA + y * sinA;
      const v = -x * sinA + y * cosA;
      const duN = u - pole;
      const duS = u + pole;
      const v2 = v * v + 220;
      const rN2 = duN * duN + v2;
      const rS2 = duS * duS + v2;
      const invN = 1 / (rN2 * Math.sqrt(rN2));
      const invS = 1 / (rS2 * Math.sqrt(rS2));
      const bu = duN * invN - duS * invS;
      const bv = v * (invN - invS);

      let bx = bu * cosA - bv * sinA;
      let by = bu * sinA + bv * cosA;
      let pGlow = 0;

      if (hasPtr) {
        const mx = x - px;
        const my = y - py;
        const md2 = mx * mx + my * my + 480;
        const mInv = (pp * 0.88) / (md2 * Math.sqrt(md2));
        bx += (mx + my * 0.16) * mInv;
        by += (my - mx * 0.16) * mInv;
        if (md2 < 24000) {
          pGlow = pp * Math.exp(-md2 / 6800);
        }
      }

      const mag = Math.hypot(bx, by);
      if (mag < 1e-11) continue;
      const invM = 1 / mag;
      const nx = bx * invM;
      const ny = by * invM;

      const cj = gCosJ[i];
      const sj = gSinJ[i];
      const vx = nx * cj - ny * sj;
      const vy = nx * sj + ny * cj;

      const flux = clamp(Math.log1p(mag * 46000) * 0.34, 0, 1);
      const pol = (invN - invS) / (invN + invS + 1e-12);
      const shimmer = Math.sin(gPhase[i] + waveClock - u * 0.017);
      const size = gSize[i];
      const lobe = clamp(Math.abs(u) * poleSqScale * 0.72 + 0.35, 0.35, 1.0);

      const alpha =
        fade *
        (0.17 + 0.56 * size + 0.16 * flux + 0.11 * shimmer + pGlow * 0.42) *
        (0.62 + 0.38 * lobe);
      if (alpha < 0.09) continue;

      const level = Math.min(3, (alpha * 3.8) | 0);
      const tint = gTint[i];

      let tier;
      if (pGlow > 0.34 && tint > 0.42) {
        tier = 4;
      } else if (flux > 0.68 && tint > 0.86) {
        tier = 4;
      } else if (flux > 0.50 && tint + shimmer * 0.12 > 0.66) {
        tier = 3;
      } else if (pol > 0.10 && tint > 0.36) {
        tier = 2;
      } else if (tint > 0.28 || flux > 0.38) {
        tier = 1;
      } else {
        tier = 0;
      }

      const len = (0.95 + size * size * 4.35) * (0.64 + flux * 0.52 + pGlow * 0.28) * (0.72 + fade * 0.28);
      const slide = shimmer * (2.4 + flux * 1.9);

      const o = i * 4;
      segBuf[o] = x + vx * (slide - len);
      segBuf[o + 1] = y + vy * (slide - len);
      segBuf[o + 2] = x + vx * (slide + len);
      segBuf[o + 3] = y + vy * (slide + len);

      const bIdx = level * 5 + tier;
      segNext[i] = bucketHead[bIdx];
      bucketHead[bIdx] = i;
    }

    ctx.lineCap = 'round';
    for (let bIdx = 0; bIdx < BUCKETS; bIdx++) {
      let head = bucketHead[bIdx];
      if (head === -1) continue;
      const level = (bIdx / 5) | 0;
      const tier = bIdx % 5;
      ctx.strokeStyle = TIER_COLORS[tier];
      ctx.lineWidth = LEVEL_WIDTHS[level];
      ctx.globalAlpha = LEVEL_ALPHAS[level] * (tier === 4 ? 0.92 : 1.0);
      ctx.beginPath();
      while (head !== -1) {
        const o = head * 4;
        ctx.moveTo(segBuf[o], segBuf[o + 1]);
        ctx.lineTo(segBuf[o + 2], segBuf[o + 3]);
        head = segNext[head];
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // -------------------------------------------------------------------------
    // LAYER 4: Continuous RK2 Dipole Flux Ribbons & Travelling Induction Pulses
    // -------------------------------------------------------------------------
    const launchR = 13;
    let fgCount = 0;
    const breath = Math.sin(t * 0.55) * 0.022;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let s = 0; s < shells.length; s++) {
      const sh = shells[s];
      const launchAng = effAngle + sh.theta + breath * sh.side;
      const sx = northX + Math.cos(launchAng) * launchR;
      const sy = northY + Math.sin(launchAng) * launchR;

      const n = traceStreamline(
        sx,
        sy,
        1,
        6.8,
        MAX_STEPS,
        cosA,
        sinA,
        pole,
        px,
        py,
        pp,
        southX,
        southY,
        lineX,
        lineY,
        lineFade,
      );
      if (n < 5) continue;

      if (sh.fg && fgCount < fgLines.length) {
        const slot = fgLines[fgCount++];
        slot.x.set(lineX.subarray(0, n));
        slot.y.set(lineY.subarray(0, n));
        slot.fade.set(lineFade.subarray(0, n));
        slot.n = n;
        slot.phase = sh.phase;
        slot.speed = sh.speed;
        slot.warm = sh.warm;
        continue;
      }

      const grad = ctx.createLinearGradient(northX, northY, southX, southY);
      if (sh.warm) {
        grad.addColorStop(0, 'rgba(154, 230, 255, 0.52)');
        grad.addColorStop(0.5, 'rgba(244, 180, 124, 0.34)');
        grad.addColorStop(1, 'rgba(92, 136, 250, 0.44)');
      } else {
        grad.addColorStop(0, 'rgba(140, 228, 255, 0.54)');
        grad.addColorStop(0.48, 'rgba(78, 146, 255, 0.28)');
        grad.addColorStop(1, 'rgba(84, 126, 245, 0.46)');
      }

      strokeFluxRibbon(
        lineX,
        lineY,
        lineFade,
        n,
        grad,
        sh.weight,
        0.10 * sh.weight,
        0.78 * sh.weight,
      );

      const p1 = (sh.phase + t * sh.speed) % 1;
      drawFluxPulse(lineX, lineY, lineFade, n, p1, 0.22, sh.warm, sh.weight);
      if (n > 40) {
        const p2 = (sh.phase + 0.5 + t * sh.speed) % 1;
        drawFluxPulse(lineX, lineY, lineFade, n, p2, 0.16, false, sh.weight * 0.65);
      }
    }

    // Symmetrical outer polar crowns on both North and South poles
    for (let pi = 0; pi < plumes.length; pi++) {
      const pl = plumes[pi];
      const baseX = pl.dir > 0 ? northX : southX;
      const baseY = pl.dir > 0 ? northY : southY;
      const launchAng = effAngle + (pl.dir > 0 ? 0 : Math.PI) + pl.off + breath;
      const sx = baseX + Math.cos(launchAng) * launchR;
      const sy = baseY + Math.sin(launchAng) * launchR;

      const n = traceStreamline(
        sx,
        sy,
        pl.dir,
        6.8,
        58,
        cosA,
        sinA,
        pole,
        px,
        py,
        pp,
        null,
        null,
        lineX,
        lineY,
        lineFade,
      );
      if (n < 5) continue;

      const endX = lineX[n - 1];
      const endY = lineY[n - 1];
      const pGrad = ctx.createLinearGradient(sx, sy, endX, endY);
      pGrad.addColorStop(0, pl.dir > 0 ? 'rgba(164, 236, 255, 0.44)' : 'rgba(128, 168, 255, 0.42)');
      pGrad.addColorStop(0.55, 'rgba(68, 130, 255, 0.16)');
      pGrad.addColorStop(1, 'rgba(42, 82, 210, 0)');

      strokeFluxRibbon(lineX, lineY, lineFade, n, pGrad, 0.84, 0.06, 0.72);

      const head = pl.dir > 0 ? (pl.phase + t * pl.speed) % 1 : 1 - ((pl.phase + t * pl.speed) % 1);
      drawFluxPulse(lineX, lineY, lineFade, n, head, 0.25, pl.dir < 0 && pi % 2 === 1, 0.62);
    }
    ctx.restore();

    // -------------------------------------------------------------------------
    // LAYER 5: Sculptural 3D Magnetite Octahedron Crystal
    // -------------------------------------------------------------------------
    drawCrystal(t, cosA, sinA, px, py, pp);

    // -------------------------------------------------------------------------
    // LAYER 6: Volumetric Foreground Flux Veil (arches across crystal shoulders)
    // -------------------------------------------------------------------------
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let fi = 0; fi < fgCount; fi++) {
      const slot = fgLines[fi];
      const grad = ctx.createLinearGradient(northX, northY, southX, southY);
      grad.addColorStop(0, 'rgba(170, 240, 255, 0.36)');
      grad.addColorStop(0.5, slot.warm ? 'rgba(248, 196, 140, 0.26)' : 'rgba(104, 178, 255, 0.22)');
      grad.addColorStop(1, 'rgba(98, 144, 255, 0.30)');

      strokeFluxRibbon(slot.x, slot.y, slot.fade, slot.n, grad, 0.92, 0.08, 0.72);

      const pHead = (slot.phase + t * slot.speed) % 1;
      drawFluxPulse(slot.x, slot.y, slot.fade, slot.n, pHead, 0.20, slot.warm, 0.85);
    }
    ctx.restore();

    // -------------------------------------------------------------------------
    // LAYER 7: Tactile Magnetic Probe Reticle (active when pointer.power > 0)
    // -------------------------------------------------------------------------
    drawPointerProbe(px, py, pp, cosA, sinA, pole, t);
  }

  function destroy() {
    grainTex.width = 0;
    grainTex.height = 0;
    glowNorth.width = 0;
    glowNorth.height = 0;
    glowSouth.width = 0;
    glowSouth.height = 0;
    glowWarm.width = 0;
    glowWarm.height = 0;
    glowShadow.width = 0;
    glowShadow.height = 0;
  }

  return { draw, destroy };
}
