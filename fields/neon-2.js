export function createField(canvas) {
  const ctx = canvas.getContext('2d');
  const TAU = Math.PI * 2;
  const MAX_GRAINS = 13300;
  const BUCKETS = 24; // 6 bi-polar color tiers x 4 alpha/width levels
  const MAX_STEPS = 176;

  // Isolated deterministic PRNG (Mulberry32)
  let rngState = 0x536f6c61;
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

  // Offscreen anisotropic brushed magnetite / black-titanium texture
  const grainTex = document.createElement('canvas');
  grainTex.width = 256;
  grainTex.height = 256;
  const gCtx = grainTex.getContext('2d');
  if (gCtx) {
    for (let i = 0; i < 16000; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const bright = rand() > 0.45;
      gCtx.fillStyle = bright ? '#ffffff' : '#02040a';
      gCtx.globalAlpha = rand() * (bright ? 0.24 : 0.34);
      const len = Math.pow(rand(), 3.0) * 66 + 1.8;
      const h = rand() * 1.15 + 0.35;
      gCtx.fillRect(x, y, len, h);
    }
    gCtx.globalAlpha = 0.11;
    gCtx.strokeStyle = '#e8f4ff';
    gCtx.lineWidth = 0.75;
    for (let i = 0; i < 34; i++) {
      const y = rand() * 256;
      gCtx.beginPath();
      gCtx.moveTo(0, y);
      gCtx.lineTo(256, y + (rand() - 0.5) * 6);
      gCtx.stroke();
    }
  }

  // Pre-rendered radial glow sprites (zero per-frame gradient allocations for blooms)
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

  // North pole: Solar Amber / Molten Gold
  const glowAmber = makeGlowSprite([
    [0, 'rgba(255, 232, 178, 0.72)'],
    [0.24, 'rgba(255, 162, 62, 0.40)'],
    [0.56, 'rgba(196, 86, 26, 0.14)'],
    [1, 'rgba(120, 38, 10, 0)'],
  ]);

  // South pole: Glacial Ice-Blue / Arctic Cyan
  const glowIce = makeGlowSprite([
    [0, 'rgba(210, 246, 255, 0.70)'],
    [0.24, 'rgba(72, 182, 255, 0.38)'],
    [0.56, 'rgba(28, 92, 224, 0.14)'],
    [1, 'rgba(14, 42, 130, 0)'],
  ]);

  // Incandescent white-gold/pearl singularity glow for crystal rift core
  const glowCore = makeGlowSprite([
    [0, 'rgba(255, 252, 242, 0.95)'],
    [0.22, 'rgba(255, 224, 168, 0.52)'],
    [0.52, 'rgba(126, 206, 255, 0.22)'],
    [1, 'rgba(40, 110, 220, 0)'],
  ]);

  // Deep obsidian sanctuary shadow carving quiet negative space around the crystal
  const glowQuiet = makeGlowSprite([
    [0, 'rgba(5, 7, 11, 0.94)'],
    [0.44, 'rgba(7, 9, 14, 0.74)'],
    [0.74, 'rgba(9, 11, 15, 0.28)'],
    [1, 'rgba(9, 11, 15, 0)'],
  ]);

  // Stratified low-discrepancy (R2) coronal dust & windblown micro-filings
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
    const x = 426 * r * Math.cos(th);
    const y = 248 * r * Math.sin(th);
    gx[i] = x;
    gy[i] = y;
    gFade[i] = smoothstep(1.0, 0.54, r);
    gSize[i] = rand();
    const jitter = (rand() - 0.5) * 0.20;
    gCosJ[i] = Math.cos(jitter);
    gSinJ[i] = Math.sin(jitter);
    gPhase[i] = rand() * TAU;
    gTint[i] = rand();
  }

  // Zero-GC intrusive linked-list buckets for batched micro-filing strokes
  const segBuf = new Float32Array(MAX_GRAINS * 4);
  const segNext = new Int32Array(MAX_GRAINS);
  const bucketHead = new Int32Array(BUCKETS);

  // Pre-allocated streamline integration buffers
  const lineX = new Float32Array(MAX_STEPS);
  const lineY = new Float32Array(MAX_STEPS);
  const lineFade = new Float32Array(MAX_STEPS);

  // Organized coronal loop groups (3 sculpted plasma bundles per side = unmistakable
  // long-exposure solar-corona silhouette even on small mobile viewports)
  const bundles = [
    // Inner luminous corona bundle (tight high-energy arches framing the quiet core)
    { angles: [2.14, 2.25, 2.36], veilW: 7.5, strandW: 1.45, veilA: 0.068, speed: 0.20, fgIdx: 1 },
    // Mid dominant solar-storm bundle (primary sweeping plasma ribbons)
    { angles: [1.62, 1.72, 1.82, 1.92], veilW: 11.0, strandW: 1.65, veilA: 0.075, speed: 0.16, fgIdx: 2 },
    // Outer sweeping coronal halo bundle
    { angles: [1.24, 1.34, 1.44], veilW: 9.0, strandW: 1.22, veilA: 0.052, speed: 0.13, fgIdx: -1 },
  ];

  const shells = [];
  for (let b = 0; b < bundles.length; b++) {
    const bd = bundles[b];
    for (let a = 0; a < bd.angles.length; a++) {
      for (let side = -1; side <= 1; side += 2) {
        const idx = shells.length;
        shells.push({
          bundle: b,
          isLeader: a === Math.floor(bd.angles.length / 2),
          theta: bd.angles[a] * side,
          side,
          veilW: bd.veilW,
          strandW: bd.strandW * (a === 1 ? 1.12 : 0.88),
          veilA: bd.veilA,
          speed: bd.speed + (a % 3) * 0.024 + (side > 0 ? 0.01 : 0),
          phase: (idx * 0.317 + b * 0.23) % 1,
          fg: b === 1 && ((a === 1 && side === 1) || (a === 2 && side === -1)),
        });
      }
    }
  }

  // Soft curved coronal solar-wind streamers on North (amber) and South (ice-blue) poles
  const streamers = [
    { dir: 1, off: -0.62, phase: 0.14, speed: 0.24 },
    { dir: 1, off: -0.24, phase: 0.56, speed: 0.27 },
    { dir: 1, off: 0.24, phase: 0.32, speed: 0.26 },
    { dir: 1, off: 0.62, phase: 0.78, speed: 0.23 },
    { dir: -1, off: -0.62, phase: 0.42, speed: 0.24 },
    { dir: -1, off: -0.24, phase: 0.86, speed: 0.27 },
    { dir: -1, off: 0.24, phase: 0.19, speed: 0.26 },
    { dir: -1, off: 0.62, phase: 0.64, speed: 0.23 },
  ];

  // Saved foreground plasma ribbons arching gracefully over the crystal's polar shoulders
  const fgLines = [];
  for (let i = 0; i < 4; i++) {
    fgLines.push({
      x: new Float32Array(MAX_STEPS),
      y: new Float32Array(MAX_STEPS),
      fade: new Float32Array(MAX_STEPS),
      n: 0,
      phase: 0,
      speed: 0,
      strandW: 1.4,
    });
  }

  // Analytical 2D dipole + tactile magnetic probe vector field (zero allocations)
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
      const md2 = mx * mx + my * my + 500;
      const mInv = (pp * 0.92) / (md2 * Math.sqrt(md2));
      bx += (mx + my * 0.18) * mInv;
      by += (my - mx * 0.18) * mInv;
    }
    const mag = Math.hypot(bx, by);
    fieldOut[0] = bx;
    fieldOut[1] = by;
    fieldOut[2] = mag;
    fieldOut[3] = (invN - invS) / (invN + invS + 1e-12);
  }

  // RK2 streamline integrator with smooth elliptical envelope fade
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
      const env = Math.hypot(x / 428, y / 248);
      if (env > 1.0 && i > 4) break;
      outX[n] = x;
      outY[n] = y;
      outFade[n] = smoothstep(0.99, 0.56, env);
      n++;

      if (i > 6 && targetX !== null) {
        const tx = x - targetX;
        const ty = y - targetY;
        if (tx * tx + ty * ty < 225) break;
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

  // Edge-safe progressive alpha ribbon stroke: breaks smoothly into fade bands so
  // curves dissolve into transparency before ever touching +/-432x252 at ANY angle.
  function strokeFadedPolyline(arrX, arrY, arrFade, n, strokeStyle, lineWidth, baseAlpha) {
    if (n < 2 || baseAlpha <= 0.002) return;
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;

    const bands = [
      [0.52, 1.01, 1.0],
      [0.20, 0.52, 0.48],
      [0.03, 0.20, 0.16],
    ];
    for (let bi = 0; bi < 3; bi++) {
      const lo = bands[bi][0];
      const hi = bands[bi][1];
      const mult = bands[bi][2];
      let hasSeg = false;
      ctx.beginPath();
      for (let i = 0; i < n - 1; i++) {
        const fMid = (arrFade[i] + arrFade[i + 1]) * 0.5;
        if (fMid >= lo && fMid < hi) {
          ctx.moveTo(arrX[i], arrY[i]);
          ctx.lineTo(arrX[i + 1], arrY[i + 1]);
          hasSeg = true;
        }
      }
      if (hasSeg) {
        ctx.globalAlpha = baseAlpha * mult;
        ctx.stroke();
      }
    }
  }

  // Long-exposure curved solar-plasma flare pulse gliding from Amber North -> Ice-Blue South
  function drawPlasmaPulse(arrX, arrY, arrFade, n, headFrac, spanFrac, strength, haloGrad) {
    if (n < 6) return;
    const headIdx = headFrac * (n - 1);
    const spanPts = Math.max(6, spanFrac * (n - 1));
    const startIdx = Math.max(0, Math.floor(headIdx - spanPts));
    const endIdx = Math.min(n - 1, Math.ceil(headIdx));
    if (endIdx - startIdx < 2) return;

    const midIdx = Math.min(n - 1, Math.max(0, Math.round((startIdx + endIdx) * 0.5)));
    const envFade = arrFade[midIdx];
    if (envFade < 0.06) return;

    const temp = clamp(midIdx / Math.max(1, n - 1), 0, 1);

    // Pass 1: Wide soft solar-corona bloom wake
    ctx.beginPath();
    ctx.moveTo(arrX[startIdx], arrY[startIdx]);
    for (let i = startIdx + 1; i <= endIdx; i++) ctx.lineTo(arrX[i], arrY[i]);
    ctx.strokeStyle = haloGrad;
    ctx.lineWidth = 6.8;
    ctx.globalAlpha = 0.16 * envFade * strength;
    ctx.stroke();

    // Pass 2: Bright mid plasma body (front 75%)
    const midStart = Math.max(startIdx, Math.floor(headIdx - spanPts * 0.74));
    if (endIdx - midStart >= 1) {
      ctx.beginPath();
      ctx.moveTo(arrX[midStart], arrY[midStart]);
      for (let i = midStart + 1; i <= endIdx; i++) ctx.lineTo(arrX[i], arrY[i]);
      ctx.strokeStyle = haloGrad;
      ctx.lineWidth = 2.8;
      ctx.globalAlpha = 0.46 * envFade * strength;
      ctx.stroke();
    }

    // Pass 3: White-hot incandescent leading core (front 45%)
    const coreStart = Math.max(startIdx, Math.floor(headIdx - spanPts * 0.46));
    if (endIdx - coreStart >= 1) {
      ctx.beginPath();
      ctx.moveTo(arrX[coreStart], arrY[coreStart]);
      for (let i = coreStart + 1; i <= endIdx; i++) ctx.lineTo(arrX[i], arrY[i]);
      ctx.strokeStyle = temp < 0.48 ? '#fff4dc' : '#ebfaff';
      ctx.lineWidth = 1.35;
      ctx.globalAlpha = 0.88 * envFade * strength;
      ctx.stroke();
    }

    // Pass 4: Leading coronal crest flare
    const hFade = arrFade[endIdx] * strength;
    if (hFade > 0.12) {
      const hx = arrX[endIdx];
      const hy = arrY[endIdx];
      ctx.fillStyle = temp < 0.48 ? '#fff7e6' : '#f2fbff';
      ctx.globalAlpha = 0.94 * hFade;
      ctx.beginPath();
      ctx.arc(hx, hy, 1.85, 0, TAU);
      ctx.fill();
    }
  }

  // Subtle bi-polar magnetic axis instrument ticks & equatorial ring ticks
  function drawPolarMarkers(cosA, sinA, pole) {
    ctx.save();
    ctx.lineWidth = 0.9;
    const tickStart = Math.max(126, pole + 20);
    for (let side = -1; side <= 1; side += 2) {
      for (let ti = 0; ti < 3; ti++) {
        const d = tickStart + ti * 26;
        const tx = side * d * cosA;
        const ty = side * d * sinA;
        const env = Math.hypot(tx / 404, ty / 232);
        if (env >= 0.92) continue;
        const f = smoothstep(0.92, 0.50, env);
        const w = (5.2 - ti * 1.3) * f;
        ctx.strokeStyle = side > 0 ? '#ffd089' : '#8fdcff';
        ctx.globalAlpha = (0.36 - ti * 0.09) * f;
        ctx.beginPath();
        ctx.moveTo(tx - sinA * w, ty + cosA * w);
        ctx.lineTo(tx + sinA * w, ty - cosA * w);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // SIGNATURE CENTERPIECE: Fractured, Levitating Metallic Magnetite Octahedron
  // 8 triangular obsidian-platinum shards levitating along their cleavage normals
  // around an incandescent bi-polar plasma core (Solar Amber <-> Glacial Ice).
  // ---------------------------------------------------------------------------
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

  // 4 tiny levitating metallic cleavage micro-slivers hovering CLEANLY OUTSIDE
  // the crystal's silhouette in the quiet halo (never overlapping front facets)
  const SLIVERS = [
    { u: 0.46, v: 1.24, z: 0.18, size: 9.5, phase: 0.4, warm: true },
    { u: -0.44, v: -1.24, z: 0.22, size: 9.0, phase: 2.3, warm: false },
    { u: 0.72, v: -1.06, z: -0.10, size: 7.5, phase: 4.1, warm: true },
    { u: -0.74, v: 1.04, z: -0.12, size: 7.2, phase: 1.2, warm: false },
  ];

  const vx3 = new Float64Array(6);
  const vy3 = new Float64Array(6);
  const vz3 = new Float64Array(6);

  function drawFracturedCrystal(t, effAngle, cosA, sinA, px, py, pp) {
    const L = 104;
    const R = 74;
    const focal = 660;

    // Stately levitating 4-facet showcase pose + responsive 3D magnetic torque toward pointer
    const spin = 0.84 + 0.30 * Math.sin(t * 0.44);
    const nutation = 0.36 + 0.072 * Math.cos(t * 0.37);
    const pTiltU = pp * clamp((px * cosA + py * sinA) / 420, -1, 1) * 0.16;
    const pTiltV = pp * clamp((-px * sinA + py * cosA) / 280, -1, 1) * 0.22;

    const pitch = nutation + pTiltV;
    const yaw = 0.13 * Math.sin(t * 0.31 + 0.35) + pTiltU;

    const cSpin = Math.cos(spin);
    const sSpin = Math.sin(spin);
    const cPitch = Math.cos(pitch);
    const sPitch = Math.sin(pitch);
    const cYaw = Math.cos(yaw);
    const sYaw = Math.sin(yaw);

    const rawX = [L, -L, 0, 0, 0, 0];
    const rawY = [0, 0, R, 0, -R, 0];
    const rawZ = [0, 0, 0, R, 0, -R];

    function transformPoint(lx, ly, lz, out) {
      let x = lx;
      let y = ly * cSpin - lz * sSpin;
      let z = ly * sSpin + lz * cSpin;

      const x1 = x * cYaw + z * sYaw;
      const z1 = -x * sYaw + z * cYaw;
      x = x1;
      z = z1;

      const y2 = y * cPitch - z * sPitch;
      const z2 = y * sPitch + z * cPitch;
      y = y2;
      z = z2;

      out[0] = x * cosA - y * sinA;
      out[1] = x * sinA + y * cosA;
      out[2] = z;
    }

    const tmpP = [0, 0, 0];
    for (let i = 0; i < 6; i++) {
      transformPoint(rawX[i], rawY[i], rawZ[i], tmpP);
      vx3[i] = tmpP[0];
      vy3[i] = tmpP[1];
      vz3[i] = tmpP[2];
    }

    function project(wx, wy, wz) {
      const s = focal / (focal - wz);
      return [wx * s, wy * s];
    }

    const northTip = project(vx3[0], vy3[0], vz3[0]);
    const southTip = project(vx3[1], vy3[1], vz3[1]);

    // 1. Quiet obsidian sanctuary halo carving clear negative space around the crystal
    ctx.save();
    ctx.globalAlpha = 0.94;
    ctx.drawImage(glowQuiet, -158, -158, 316, 316);

    // 2. Radiant bi-polar internal plasma core shining out between the fractured shards
    ctx.globalCompositeOperation = 'lighter';
    const corePulse = 1 + 0.08 * Math.sin(t * 2.1) + pp * 0.22;
    const nCoreX = northTip[0] * 0.34;
    const nCoreY = northTip[1] * 0.34;
    const sCoreX = southTip[0] * 0.34;
    const sCoreY = southTip[1] * 0.34;

    ctx.globalAlpha = 0.72 * clamp(corePulse, 0.9, 1.25);
    ctx.drawImage(glowAmber, nCoreX - 78, nCoreY - 78, 156, 156);
    ctx.globalAlpha = 0.68 * clamp(corePulse, 0.9, 1.25);
    ctx.drawImage(glowIce, sCoreX - 78, sCoreY - 78, 156, 156);
    ctx.globalAlpha = 0.85;
    ctx.drawImage(glowCore, -62 * corePulse, -62 * corePulse, 124 * corePulse, 124 * corePulse);

    // Subtle volumetric light beams escaping along the cleavage axes behind the shards
    const rayGradN = ctx.createLinearGradient(0, 0, northTip[0] * 1.15, northTip[1] * 1.15);
    rayGradN.addColorStop(0, 'rgba(255, 240, 200, 0.45)');
    rayGradN.addColorStop(0.65, 'rgba(255, 174, 76, 0.18)');
    rayGradN.addColorStop(1, 'rgba(255, 140, 40, 0)');
    ctx.strokeStyle = rayGradN;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(northTip[0] * 1.08, northTip[1] * 1.08);
    ctx.stroke();

    const rayGradS = ctx.createLinearGradient(0, 0, southTip[0] * 1.15, southTip[1] * 1.15);
    rayGradS.addColorStop(0, 'rgba(220, 248, 255, 0.42)');
    rayGradS.addColorStop(0.65, 'rgba(72, 186, 255, 0.18)');
    rayGradS.addColorStop(1, 'rgba(40, 120, 240, 0)');
    ctx.strokeStyle = rayGradS;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(southTip[0] * 1.08, southTip[1] * 1.08);
    ctx.stroke();
    ctx.restore();

    // Lighting vectors: crisp studio key + warm amber North rim + glacial ice South rim
    const kLen = Math.hypot(-0.58, -0.68, 0.62);
    const kX = -0.58 / kLen, kY = -0.68 / kLen, kZ = 0.62 / kLen;
    const nLen = Math.hypot(cosA, sinA, 0.34);
    const nX = cosA / nLen, nY = sinA / nLen, nZ = 0.34 / nLen;
    const sX = -cosA / nLen, sY = -sinA / nLen, sZ = 0.34 / nLen;

    // Collect visible front-facing fractured shards and sort back-to-front
    const visible = [];
    for (let f = 0; f < 8; f++) {
      const i0 = OCT_FACES[f][0];
      const i1 = OCT_FACES[f][1];
      const i2 = OCT_FACES[f][2];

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
      if (facing <= 0) continue;
      visible.push({ f, i0, i1, i2, nx, ny, nz, cx, cy, cz });
    }

    visible.sort((a, b) => a.cz - b.cz);

    // 3. Render each levitating fractured metallic facet with backlit thickness bevel
    for (let vi = 0; vi < visible.length; vi++) {
      const { f, i0, i1, i2, nx, ny, nz, cx, cy, cz } = visible[vi];
      const isNorthShard = f < 4;

      // Levitation gap: clean architectural cleavage rift that breathes and opens subtly on pointer
      const lift = 6.4 + 1.5 * Math.sin(t * 1.15 + f * 1.65) + pp * 4.4;
      const inset = 0.042; // slight shard chamfer for razor-clean light channels

      const idxArr = [i0, i1, i2];
      const front2 = [null, null, null];
      const back2 = [null, null, null];

      for (let k = 0; k < 3; k++) {
        const idx = idxArr[k];
        // Slight inset toward face centroid + outward levitation along face normal
        const bx = vx3[idx] + (cx - vx3[idx]) * inset;
        const by = vy3[idx] + (cy - vy3[idx]) * inset;
        const bz = vz3[idx] + (cz - vz3[idx]) * inset;

        const fx = bx + nx * lift;
        const fy = by + ny * lift;
        const fz = bz + nz * lift;
        front2[k] = project(fx, fy, fz);

        // Recessed inner metallic slab thickness catching incandescent core light
        const rx = bx + nx * (lift - 4.2);
        const ry = by + ny * (lift - 4.2);
        const rz = bz + nz * (lift - 4.2);
        back2[k] = project(rx, ry, rz);
      }

      // Draw glowing backlit slab thickness edge facing the internal core
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(back2[0][0], back2[0][1]);
      ctx.lineTo(back2[1][0], back2[1][1]);
      ctx.lineTo(back2[2][0], back2[2][1]);
      ctx.closePath();
      ctx.fillStyle = isNorthShard ? 'rgba(255, 192, 102, 0.78)' : 'rgba(110, 214, 255, 0.76)';
      ctx.fill();
      ctx.strokeStyle = isNorthShard ? 'rgba(255, 232, 184, 0.85)' : 'rgba(206, 244, 255, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();

      // Multi-light PBR-inspired obsidian-to-platinum metallic shading with rich dark-face depth
      const diffKey = Math.max(0, nx * kX + ny * kY + nz * kZ);
      const keyCurve = Math.pow(diffKey, 1.18);
      const diffNorth = Math.max(0, nx * nX + ny * nY + nz * nZ);
      const diffSouth = Math.max(0, nx * sX + ny * sY + nz * sZ);

      const hx = kX, hy = kY, hz = kZ + 1;
      const hLen = Math.hypot(hx, hy, hz) || 1;
      const spec = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hLen), 16);
      const fresnel = Math.pow(1 - clamp(nz, 0, 1), 2.1);

      // Rich deep metallic blue-obsidian base so shadowed facets have lustrous depth, never flat mud
      const r = clamp(
        10 + keyCurve * 166 + diffNorth * 68 + diffSouth * 14 + spec * 128 + fresnel * (isNorthShard ? 46 : 18),
        8,
        250,
      );
      const g = clamp(
        16 + keyCurve * 182 + diffNorth * 42 + diffSouth * 48 + spec * 130 + fresnel * (isNorthShard ? 32 : 44),
        12,
        252,
      );
      const b = clamp(
        32 + keyCurve * 202 + diffNorth * 16 + diffSouth * 96 + spec * 134 + fresnel * (isNorthShard ? 18 : 78),
        22,
        255,
      );

      // Rich tonal gradient across each facet from bright beveled apex to deep obsidian base
      const rTop = clamp(r * (isNorthShard ? 1.24 : 1.06) + (isNorthShard ? 24 : 6), 12, 254);
      const gTop = clamp(g * (isNorthShard ? 1.16 : 1.18) + (isNorthShard ? 14 : 18), 16, 254);
      const bTop = clamp(b * (isNorthShard ? 1.04 : 1.26) + (isNorthShard ? 4 : 28), 26, 255);

      const rBot = clamp(r * 0.48 + 4, 6, 196);
      const gBot = clamp(g * 0.54 + 8, 10, 212);
      const bBot = clamp(b * 0.68 + 18, 20, 236);

      const p0 = front2[0];
      const p1 = front2[1];
      const p2 = front2[2];
      const midBaseX = (p1[0] + p2[0]) * 0.5;
      const midBaseY = (p1[1] + p2[1]) * 0.5;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.closePath();

      const faceGrad = ctx.createLinearGradient(midBaseX, midBaseY, p0[0], p0[1]);
      faceGrad.addColorStop(0, `rgb(${rBot | 0},${gBot | 0},${bBot | 0})`);
      faceGrad.addColorStop(0.55, `rgb(${r | 0},${g | 0},${b | 0})`);
      faceGrad.addColorStop(1, `rgb(${rTop | 0},${gTop | 0},${bTop | 0})`);
      ctx.fillStyle = faceGrad;
      ctx.fill();

      ctx.clip();

      // Brushed magnetite cleavage texture (visible even across dark facets for sculptural depth)
      ctx.save();
      ctx.translate(p1[0], p1[1]);
      ctx.rotate(Math.atan2(p2[1] - p1[1], p2[0] - p1[0]));
      ctx.globalAlpha = 0.28 + keyCurve * 0.18;
      ctx.drawImage(grainTex, -150, -140, 320, 280);
      ctx.restore();

      // Internal plasma bounce reflection along the equatorial cleavage edge (warm or cool)
      const bounceGrad = ctx.createLinearGradient(midBaseX, midBaseY, p0[0], p0[1]);
      if (isNorthShard) {
        bounceGrad.addColorStop(0, 'rgba(255, 178, 86, 0.34)');
        bounceGrad.addColorStop(0.45, 'rgba(255, 160, 68, 0.06)');
        bounceGrad.addColorStop(1, 'rgba(255, 210, 140, 0.18)');
      } else {
        bounceGrad.addColorStop(0, 'rgba(96, 206, 255, 0.34)');
        bounceGrad.addColorStop(0.45, 'rgba(64, 152, 255, 0.06)');
        bounceGrad.addColorStop(1, 'rgba(170, 234, 255, 0.18)');
      }
      ctx.fillStyle = bounceGrad;
      ctx.fill();

      // Gliding studio specular reflection band across each facet
      const sheenShift = Math.sin(t * 0.62 + f * 1.15) * 26;
      const sg = ctx.createLinearGradient(
        p0[0] - 36 + sheenShift,
        p0[1] - 36,
        midBaseX + 36 + sheenShift,
        midBaseY + 36,
      );
      const sheenA = 0.08 + keyCurve * 0.16 + spec * 0.32;
      sg.addColorStop(0, 'rgba(240, 248, 255, 0)');
      sg.addColorStop(0.46, `rgba(240, 248, 255, ${(sheenA * 0.65).toFixed(3)})`);
      sg.addColorStop(0.54, `rgba(255, 255, 255, ${sheenA.toFixed(3)})`);
      sg.addColorStop(1, 'rgba(210, 236, 255, 0)');
      ctx.fillStyle = sg;
      ctx.fill();
      ctx.restore();

      // Crisp bi-polar beveled facet rim (brighter along backlit cleavage ridges)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.closePath();

      const rimGrad = ctx.createLinearGradient(midBaseX, midBaseY, p0[0], p0[1]);
      const rimAlpha = clamp(0.38 + keyCurve * 0.44 + fresnel * 0.22, 0.34, 0.94);
      if (isNorthShard) {
        rimGrad.addColorStop(0, `rgba(255, 204, 128, ${rimAlpha.toFixed(3)})`);
        rimGrad.addColorStop(0.5, `rgba(255, 236, 204, ${(rimAlpha * 0.85).toFixed(3)})`);
        rimGrad.addColorStop(1, `rgba(255, 244, 218, ${rimAlpha.toFixed(3)})`);
      } else {
        rimGrad.addColorStop(0, `rgba(128, 218, 255, ${rimAlpha.toFixed(3)})`);
        rimGrad.addColorStop(0.5, `rgba(202, 240, 255, ${(rimAlpha * 0.82).toFixed(3)})`);
        rimGrad.addColorStop(1, `rgba(224, 248, 255, ${rimAlpha.toFixed(3)})`);
      }
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 1.25;
      ctx.lineJoin = 'bevel';
      ctx.stroke();
      ctx.restore();
    }

    // 4. 4 Levitating metallic micro-slivers hovering cleanly outside the crystal silhouette
    for (let si = 0; si < SLIVERS.length; si++) {
      const sl = SLIVERS[si];
      const bob = Math.sin(t * 1.25 + sl.phase) * 5.0;
      const expand = 1 + pp * 0.12;
      const lx = sl.u * L * expand;
      const ly = sl.v * R * expand + bob;
      const lz = sl.z * R;
      // Place directly in crystal-aligned screen-plane frame so slivers stay outside the silhouette
      const wx = lx * cosA - ly * sinA;
      const wy = lx * sinA + ly * cosA;
      const sp = project(wx, wy, lz);
      const rot = effAngle + (sl.v > 0 ? 0.48 : -0.48) + 0.28 * Math.sin(t * 0.65 + sl.phase);
      const sz = sl.size * (focal / (focal - lz));

      ctx.save();
      ctx.translate(sp[0], sp[1]);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(sz, 0);
      ctx.lineTo(-sz * 0.62, -sz * 0.40);
      ctx.lineTo(-sz * 0.32, sz * 0.44);
      ctx.closePath();
      const sGrad = ctx.createLinearGradient(-sz, -sz * 0.4, sz, sz * 0.4);
      if (sl.warm) {
        sGrad.addColorStop(0, '#141824');
        sGrad.addColorStop(0.55, '#594c48');
        sGrad.addColorStop(1, '#e8cda8');
      } else {
        sGrad.addColorStop(0, '#0d182d');
        sGrad.addColorStop(0.55, '#3b5a8a');
        sGrad.addColorStop(1, '#bfe6ff');
      }
      ctx.fillStyle = sGrad;
      ctx.fill();
      ctx.strokeStyle = sl.warm ? 'rgba(255, 214, 148, 0.88)' : 'rgba(156, 228, 255, 0.88)';
      ctx.lineWidth = 0.95;
      ctx.stroke();
      ctx.restore();
    }

    // 5. Crisp polar eruption glints & central rift light bloom
    function drawGlint(x, y, radius, alpha, isAmber) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.52;
      ctx.drawImage(isAmber ? glowAmber : glowIce, x - radius * 2.6, y - radius * 2.6, radius * 5.2, radius * 5.2);
      ctx.strokeStyle = isAmber ? '#fff3d6' : '#e8f9ff';
      ctx.lineWidth = 0.9;
      ctx.globalAlpha = alpha * 0.9;
      ctx.beginPath();
      ctx.moveTo(x - radius, y);
      ctx.lineTo(x + radius, y);
      ctx.moveTo(x, y - radius);
      ctx.lineTo(x, y + radius);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x, y, 1.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    drawGlint(northTip[0] * 1.05, northTip[1] * 1.05, 8.5 + Math.sin(t * 2.2) * 1.2, 0.86, true);
    drawGlint(southTip[0] * 1.05, southTip[1] * 1.05, 8.0 + Math.cos(t * 1.9) * 1.1, 0.84, false);

    // Subtle radiant singularity bloom shining right through the central rift intersection
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.42 + 0.08 * Math.sin(t * 2.4) + pp * 0.16;
    ctx.drawImage(glowCore, -28, -28, 56, 56);
    ctx.restore();
  }

  // Tactile dual-temperature magnetic probe reticle at pointer
  function drawPointerProbe(px, py, pp, cosA, sinA, pole, t) {
    if (pp <= 0.005) return;
    if (Math.hypot(px / 442, py / 262) > 1.14) return;

    // Color probe gently toward local magnetic hemisphere while staying white-hot at center
    const u = px * cosA + py * sinA;
    const warmBias = u >= 0;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = pp * 0.56;
    ctx.drawImage(warmBias ? glowAmber : glowIce, px - 64, py - 64, 128, 128);
    ctx.globalAlpha = pp * 0.34;
    ctx.drawImage(glowCore, px - 36, py - 36, 72, 72);
    ctx.restore();

    sampleField(px, py, cosA, sinA, pole, 0, 0, 0);
    const localAng = Math.atan2(fieldOut[1], fieldOut[0]);

    ctx.save();
    ctx.translate(px, py);

    const rOuter = 20 + (1 - pp) * 12;
    ctx.strokeStyle = warmBias ? '#ffdfa6' : '#c6f0ff';
    ctx.lineWidth = 0.9;
    ctx.globalAlpha = pp * 0.52;
    ctx.rotate(t * 0.48);
    for (let q = 0; q < 4; q++) {
      const a0 = q * (TAU / 4) + 0.24;
      ctx.beginPath();
      ctx.arc(0, 0, rOuter, a0, a0 + 0.82);
      ctx.stroke();
    }

    ctx.rotate(localAng - t * 0.48);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.05;
    ctx.globalAlpha = pp * 0.82;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(15, 0);
    ctx.moveTo(-8, 0);
    ctx.lineTo(-15, 0);
    ctx.stroke();

    ctx.fillStyle = '#fff9eb';
    ctx.globalAlpha = pp * 0.96;
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // 6 bi-polar micro-filing tiers:
  // 0: Deep Ember, 1: Solar Amber, 2: Molten Gold, 3: Deep Cobalt, 4: Glacial Cyan, 5: Ice Pearl
  const TIER_COLORS = ['#9e4018', '#f29236', '#ffda8e', '#1f47a8', '#4dbdff', '#e6f7ff'];
  const LEVEL_ALPHAS = [0.09, 0.22, 0.42, 0.72];
  const LEVEL_WIDTHS = [0.72, 0.92, 1.12, 1.32];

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
    const poleRaw = clamp(Number.isFinite(spacing) ? spacing : 99, 45, 168);

    ctx.setTransform(w / 900, 0, 0, h / 540, w * 0.5, h * 0.5);
    ctx.clearRect(-450, -270, 900, 540);

    const effAngle = baseAngle + 0.038 * Math.sin(t * 0.42);
    const cosA = Math.cos(effAngle);
    const sinA = Math.sin(effAngle);

    // Subtle aspect-aware pole reach compression when rotated near vertical so coronal
    // loops stay majestically framed inside 900x540 without clipping at any angle.
    const vertFactor = Math.abs(sinA);
    const pole = poleRaw * (1 - 0.14 * vertFactor * smoothstep(95, 168, poleRaw));
    const northX = pole * cosA;
    const northY = pole * sinA;
    const southX = -northX;
    const southY = -northY;

    // -------------------------------------------------------------------------
    // LAYER 1: Dual-Temperature Solar-Storm Atmospheric Corona
    // -------------------------------------------------------------------------
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const auraR = 205 + (pole - 45) * 0.28;
    ctx.globalAlpha = 0.88;
    ctx.drawImage(glowAmber, northX - auraR, northY - auraR, auraR * 2, auraR * 2);
    ctx.globalAlpha = 0.86;
    ctx.drawImage(glowIce, southX - auraR, southY - auraR, auraR * 2, auraR * 2);
    ctx.restore();

    // -------------------------------------------------------------------------
    // LAYER 2: Windblown Bi-Polar Coronal Micro-Filings (Quiet Sanctuary Carved)
    // -------------------------------------------------------------------------
    bucketHead.fill(-1);
    const waveClock = t * 1.18;
    const hasPtr = pp > 0.002;
    const poleScale = 1 / Math.max(58, pole);

    for (let i = 0; i < count; i++) {
      const x = gx[i];
      const y = gy[i];
      const fade = gFade[i];
      if (fade < 0.025) continue;

      const u = x * cosA + y * sinA;
      const v = -x * sinA + y * cosA;

      // Carve quieter dark space around the central crystal silhouette so the
      // fractured octahedron & bold plasma loops read cleanly even on mobile!
      const coreDist = Math.hypot(u / 108, v / 92);
      const quietMask = smoothstep(0.72, 1.38, coreDist);
      if (quietMask < 0.04) continue;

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
        const mInv = (pp * 0.92) / (md2 * Math.sqrt(md2));
        bx += (mx + my * 0.18) * mInv;
        by += (my - mx * 0.18) * mInv;
        if (md2 < 26000) {
          pGlow = pp * Math.exp(-md2 / 7200);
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

      const flux = clamp(Math.log1p(mag * 42000) * 0.34, 0, 1);
      const pol = (invN - invS) / (invN + invS + 1e-12); // +1 Amber North, -1 Ice South
      const shimmer = Math.sin(gPhase[i] + waveClock - u * 0.018);
      const size = gSize[i];
      const lobe = clamp(Math.abs(u) * poleScale * 0.68 + 0.38, 0.38, 1.0);

      // Refined filing visibility so ribbons stay primary while filings add silky texture
      const alpha =
        fade *
        quietMask *
        (0.11 + 0.44 * size + 0.18 * flux + 0.09 * shimmer + pGlow * 0.50) *
        (0.62 + 0.38 * lobe);
      if (alpha < 0.085) continue;

      const level = Math.min(3, (alpha * 4.0) | 0);
      const tint = gTint[i];

      // Distinct solar-amber vs glacial-ice hemisphere coloring with organic equatorial blend
      const warmSide = pol + (tint - 0.5) * 0.36 > 0;
      let tier;
      if (warmSide) {
        if (pGlow > 0.30 || (flux > 0.52 && tint > 0.62)) {
          tier = 2; // Molten Gold spark
        } else if (tint > 0.30 || flux > 0.34) {
          tier = 1; // Solar Amber body
        } else {
          tier = 0; // Deep Ember dust
        }
      } else {
        if (pGlow > 0.30 || (flux > 0.52 && tint > 0.64)) {
          tier = 5; // Ice Pearl spark
        } else if (tint > 0.28 || flux > 0.34) {
          tier = 4; // Glacial Cyan body
        } else {
          tier = 3; // Deep Cobalt dust
        }
      }

      const len =
        (1.0 + size * size * 4.1) *
        (0.64 + flux * 0.54 + pGlow * 0.32) *
        (0.70 + fade * 0.30);
      const slide = shimmer * (2.3 + flux * 1.8);

      const o = i * 4;
      segBuf[o] = x + vx * (slide - len);
      segBuf[o + 1] = y + vy * (slide - len);
      segBuf[o + 2] = x + vx * (slide + len);
      segBuf[o + 3] = y + vy * (slide + len);

      const bIdx = level * 6 + tier;
      segNext[i] = bucketHead[bIdx];
      bucketHead[bIdx] = i;
    }

    ctx.lineCap = 'round';
    for (let bIdx = 0; bIdx < BUCKETS; bIdx++) {
      let head = bucketHead[bIdx];
      if (head === -1) continue;
      const level = (bIdx / 6) | 0;
      const tier = bIdx % 6;
      ctx.strokeStyle = TIER_COLORS[tier];
      ctx.lineWidth = LEVEL_WIDTHS[level];
      ctx.globalAlpha = LEVEL_ALPHAS[level];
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
    // LAYER 3: Organized Long-Exposure Solar-Corona Plasma Ribbons & Flares
    // -------------------------------------------------------------------------
    const launchR = 14;
    let fgCount = 0;
    const breath = Math.sin(t * 0.52) * 0.025;

    // Shared bi-polar long-exposure plasma gradients (Molten Amber -> Pearl -> Ice Cyan)
    const ribbonGrad = ctx.createLinearGradient(northX, northY, southX, southY);
    ribbonGrad.addColorStop(0.0, '#ffb44c');
    ribbonGrad.addColorStop(0.28, '#f59842');
    ribbonGrad.addColorStop(0.50, '#d8cae8');
    ribbonGrad.addColorStop(0.72, '#5cc2ff');
    ribbonGrad.addColorStop(1.0, '#38a6ff');

    const pulseHaloGrad = ctx.createLinearGradient(northX, northY, southX, southY);
    pulseHaloGrad.addColorStop(0, '#ff9a38');
    pulseHaloGrad.addColorStop(0.42, '#ffcf86');
    pulseHaloGrad.addColorStop(0.62, '#86d6ff');
    pulseHaloGrad.addColorStop(1, '#32a8ff');

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const allowFg = pole >= 80;

    for (let s = 0; s < shells.length; s++) {
      const sh = shells[s];
      // Slight angle adjustment when rotated vertically keeps outer loops inside +/-248
      const vertPull = vertFactor * (sh.bundle === 2 ? 0.14 : sh.bundle === 1 ? 0.07 : 0);
      const launchAng = effAngle + sh.theta + (sh.side > 0 ? vertPull : -vertPull) + breath * sh.side;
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
      if (n < 6) continue;

      if (allowFg && sh.fg && fgCount < fgLines.length) {
        const slot = fgLines[fgCount++];
        slot.x.set(lineX.subarray(0, n));
        slot.y.set(lineY.subarray(0, n));
        slot.fade.set(lineFade.subarray(0, n));
        slot.n = n;
        slot.phase = sh.phase;
        slot.speed = sh.speed;
        slot.strandW = sh.strandW;
        continue;
      }

      // Pass 1: Velvety long-exposure plasma veil (strong mobile & thumbnail readability)
      if (sh.isLeader) {
        strokeFadedPolyline(lineX, lineY, lineFade, n, ribbonGrad, sh.veilW * 1.12, sh.veilA * 1.38);
      }

      // Pass 2: Crisp luminous plasma filament strand
      strokeFadedPolyline(
        lineX,
        lineY,
        lineFade,
        n,
        ribbonGrad,
        sh.strandW,
        sh.isLeader ? 0.56 : 0.30,
      );

      // Pass 3: Bold curved solar-flare plasma pulses gliding North -> South
      const p1 = (sh.phase + t * sh.speed) % 1;
      drawPlasmaPulse(
        lineX,
        lineY,
        lineFade,
        n,
        p1,
        sh.isLeader ? 0.27 : 0.21,
        sh.isLeader ? 1.0 : 0.74,
        pulseHaloGrad,
      );
      if (sh.isLeader && n > 34) {
        const p2 = (sh.phase + 0.52 + t * sh.speed) % 1;
        drawPlasmaPulse(
          lineX,
          lineY,
          lineFade,
          n,
          p2,
          0.21,
          0.76,
          pulseHaloGrad,
        );
      }
    }

    // Soft open bi-polar solar-wind streamers (amber from North, ice-blue from South)
    for (let si = 0; si < streamers.length; si++) {
      const st = streamers[si];
      const isNorth = st.dir > 0;
      const baseX = isNorth ? northX : southX;
      const baseY = isNorth ? northY : southY;
      const launchAng = effAngle + (isNorth ? 0 : Math.PI) + st.off + breath;
      const sx = baseX + Math.cos(launchAng) * launchR;
      const sy = baseY + Math.sin(launchAng) * launchR;

      const n = traceStreamline(
        sx,
        sy,
        st.dir,
        6.4,
        34,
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
      const sGrad = ctx.createLinearGradient(sx, sy, endX, endY);
      if (isNorth) {
        sGrad.addColorStop(0, 'rgba(255, 198, 108, 0.48)');
        sGrad.addColorStop(0.55, 'rgba(232, 118, 42, 0.16)');
        sGrad.addColorStop(1, 'rgba(180, 66, 20, 0)');
      } else {
        sGrad.addColorStop(0, 'rgba(148, 228, 255, 0.48)');
        sGrad.addColorStop(0.55, 'rgba(54, 146, 255, 0.16)');
        sGrad.addColorStop(1, 'rgba(24, 72, 200, 0)');
      }

      strokeFadedPolyline(lineX, lineY, lineFade, n, sGrad, 4.2, 0.10);
      strokeFadedPolyline(lineX, lineY, lineFade, n, sGrad, 1.15, 0.46);

      const head = isNorth ? (st.phase + t * st.speed) % 1 : 1 - ((st.phase + t * st.speed) % 1);
      drawPlasmaPulse(lineX, lineY, lineFade, n, head, 0.25, 0.54, sGrad);
    }
    ctx.restore();

    drawPolarMarkers(cosA, sinA, pole);

    // -------------------------------------------------------------------------
    // LAYER 4: Fractured, Levitating 3D Magnetite Octahedron with Radiant Core
    // -------------------------------------------------------------------------
    drawFracturedCrystal(t, effAngle, cosA, sinA, px, py, pp);

    // -------------------------------------------------------------------------
    // LAYER 5: Foreground Volumetric Plasma Veil (wraps gracefully in 3D)
    // -------------------------------------------------------------------------
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let fi = 0; fi < fgCount; fi++) {
      const slot = fgLines[fi];
      strokeFadedPolyline(slot.x, slot.y, slot.fade, slot.n, ribbonGrad, 6.8, 0.068);
      strokeFadedPolyline(slot.x, slot.y, slot.fade, slot.n, ribbonGrad, slot.strandW, 0.38);
      const pHead = (slot.phase + t * slot.speed) % 1;
      drawPlasmaPulse(slot.x, slot.y, slot.fade, slot.n, pHead, 0.24, 0.90, pulseHaloGrad);
    }
    ctx.restore();

    // -------------------------------------------------------------------------
    // LAYER 6: Tactile Magnetic Probe Reticle (when pointer.power > 0)
    // -------------------------------------------------------------------------
    drawPointerProbe(px, py, pp, cosA, sinA, pole, t);
  }

  function destroy() {
    grainTex.width = 0;
    grainTex.height = 0;
    glowAmber.width = 0;
    glowAmber.height = 0;
    glowIce.width = 0;
    glowIce.height = 0;
    glowCore.width = 0;
    glowCore.height = 0;
    glowQuiet.width = 0;
    glowQuiet.height = 0;
  }

  return { draw, destroy };
}
