export function createField(canvas) {
  const ctx = canvas.getContext('2d');
  const TAU = Math.PI * 2;
  const MAX_GRAINS = 13300;
  const BUCKETS = 30; // 24 fine metallic needle buckets + 6 sculpted metallic flake/glint buckets

  // Isolated deterministic PRNG (Mulberry32)
  let rngState = 0x436f726f;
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

  // Offscreen brushed black-titanium / magnetite cleavage texture for the 3D crystal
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
      gCtx.globalAlpha = rand() * (bright ? 0.22 : 0.34);
      const len = Math.pow(rand(), 3.0) * 64 + 1.8;
      const h = rand() * 1.1 + 0.35;
      gCtx.fillRect(x, y, len, h);
    }
    gCtx.globalAlpha = 0.11;
    gCtx.strokeStyle = '#edf6ff';
    gCtx.lineWidth = 0.75;
    for (let i = 0; i < 34; i++) {
      const y = rand() * 256;
      gCtx.beginPath();
      gCtx.moveTo(0, y);
      gCtx.lineTo(256, y + (rand() - 0.5) * 5);
      gCtx.stroke();
    }
  }

  // Pre-rendered atmospheric radial glow sprites (soft ambient light only — no rings/lines)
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

  // Solar Amber / Molten Gold pole atmosphere
  const glowAmber = makeGlowSprite([
    [0, 'rgba(255, 224, 158, 0.64)'],
    [0.24, 'rgba(248, 152, 54, 0.32)'],
    [0.56, 'rgba(184, 78, 22, 0.11)'],
    [1, 'rgba(110, 34, 8, 0)'],
  ]);

  // Glacial Ice-Blue / Arctic Cyan pole atmosphere
  const glowIce = makeGlowSprite([
    [0, 'rgba(202, 244, 255, 0.62)'],
    [0.24, 'rgba(66, 174, 255, 0.32)'],
    [0.56, 'rgba(26, 86, 218, 0.11)'],
    [1, 'rgba(12, 38, 126, 0)'],
  ]);

  // Incandescent core light shining between polished crystal cleavage plates
  const glowCore = makeGlowSprite([
    [0, 'rgba(255, 252, 244, 0.96)'],
    [0.22, 'rgba(255, 222, 164, 0.56)'],
    [0.52, 'rgba(126, 206, 255, 0.24)'],
    [1, 'rgba(38, 108, 220, 0)'],
  ]);

  // Quiet obsidian shadow sanctuary behind the crystal silhouette
  const glowQuiet = makeGlowSprite([
    [0, 'rgba(5, 7, 11, 0.94)'],
    [0.44, 'rgba(7, 9, 14, 0.72)'],
    [0.74, 'rgba(9, 11, 15, 0.26)'],
    [1, 'rgba(9, 11, 15, 0)'],
  ]);

  // Stratified R2 low-discrepancy metallic grain cloud (so every density 1000..13300
  // has balanced blue-noise coverage across +/-432 x +/-252 with zero gaps or banding)
  const hx = new Float32Array(MAX_GRAINS);
  const hy = new Float32Array(MAX_GRAINS);
  const gSize = new Float32Array(MAX_GRAINS);
  const gMass = new Float32Array(MAX_GRAINS); // per-grain inertial mass variance
  const gCosJ = new Float32Array(MAX_GRAINS);
  const gSinJ = new Float32Array(MAX_GRAINS);
  const gPhase = new Float32Array(MAX_GRAINS);
  const gTint = new Float32Array(MAX_GRAINS);
  const gKind = new Uint8Array(MAX_GRAINS); // 0 = fine needle, 1 = specular flake, 2 = spark dust

  // Live inertial physics state per grain (displacement from home, velocity, smoothed orientation, gleam)
  const ox = new Float32Array(MAX_GRAINS);
  const oy = new Float32Array(MAX_GRAINS);
  const vx = new Float32Array(MAX_GRAINS);
  const vy = new Float32Array(MAX_GRAINS);
  const dirX = new Float32Array(MAX_GRAINS);
  const dirY = new Float32Array(MAX_GRAINS);
  const gleam = new Float32Array(MAX_GRAINS);
  const hasDir = new Uint8Array(MAX_GRAINS);

  const G_R2 = 1.324717957244746;
  const A1 = 1 / G_R2;
  const A2 = 1 / (G_R2 * G_R2);

  for (let i = 0; i < MAX_GRAINS; i++) {
    const u1 = (0.5 + A1 * (i + 1)) % 1;
    const u2 = (0.5 + A2 * (i + 1)) % 1;
    const r = Math.sqrt(clamp(u1 + (rand() - 0.5) * 0.018, 0.002, 0.998));
    const th = TAU * (u2 + (rand() - 0.5) * 0.016);
    hx[i] = 430 * r * Math.cos(th);
    hy[i] = 250 * r * Math.sin(th);
    gSize[i] = rand();
    gMass[i] = 0.65 + rand() * 0.85; // lighter dust scatters further, heavier grains glide slower
    const jitter = (rand() - 0.5) * 0.20;
    gCosJ[i] = Math.cos(jitter);
    gSinJ[i] = Math.sin(jitter);
    gPhase[i] = rand() * TAU;
    gTint[i] = rand();
    const kRoll = rand();
    gKind[i] = kRoll < 0.72 ? 0 : kRoll < 0.92 ? 1 : 2;
  }

  // Zero-GC intrusive linked-list buckets for batched metallic needles, flakes, and glints
  const segBuf = new Float32Array(MAX_GRAINS * 4);
  const segNext = new Int32Array(MAX_GRAINS);
  const bucketHead = new Int32Array(BUCKETS);

  // Frame-rate-independent clock & smooth crystal response state
  let lastTime = null;
  let smoothCharge = 0;
  let smoothPtrX = 0;
  let smoothPtrY = 0;
  let smoothPtrPower = 0;

  // ---------------------------------------------------------------------------
  // POLISHED 3D MAGNETITE OCTAHEDRON (Charged Cleavage Seam + Release Recoil)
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

  const vx3 = new Float64Array(6);
  const vy3 = new Float64Array(6);
  const vz3 = new Float64Array(6);

  function drawPolishedCrystal(t, cosA, sinA, px, py, pp, charge, pulse, age) {
    const L = 104;
    const R = 74;
    const focal = 660;

    // Release recoil & flash energy right after the user lets go
    const releaseFlash = pulse > 0.001 && Number.isFinite(age) && age >= 0 && age < 1.2
      ? pulse * Math.exp(-age * 4.2)
      : 0;
    const releaseRingBounce = pulse > 0.001 && Number.isFinite(age) && age >= 0 && age < 1.0
      ? pulse * Math.exp(-age * 5.2) * Math.cos(age * 14.0) * 2.4
      : 0;

    // Subtle charge tremor when holding down
    const tremor = charge * charge * 1.45;
    const tremX = tremor * Math.sin(t * 37.0 + 0.5);
    const tremY = tremor * Math.cos(t * 43.0 + 1.1);

    // Stately levitating 4-facet showcase pose + subtle 3D magnetic lean toward pointer
    const spin = 0.84 + 0.28 * Math.sin(t * 0.42);
    const nutation = 0.36 + 0.068 * Math.cos(t * 0.36);
    const pTiltU = pp * clamp((px * cosA + py * sinA) / 420, -1, 1) * 0.16;
    const pTiltV = pp * clamp((-px * sinA + py * cosA) / 280, -1, 1) * 0.22;

    const pitch = nutation + pTiltV;
    const yaw = 0.13 * Math.sin(t * 0.30 + 0.35) + pTiltU;

    const cSpin = Math.cos(spin);
    const sSpin = Math.sin(spin);
    const cPitch = Math.cos(pitch);
    const sPitch = Math.sin(pitch);
    const cYaw = Math.cos(yaw);
    const sYaw = Math.sin(yaw);

    const rawX = [L, -L, 0, 0, 0, 0];
    const rawY = [0, 0, R, 0, -R, 0];
    const rawZ = [0, 0, 0, R, 0, -R];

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

      vx3[i] = x * cosA - y * sinA + tremX;
      vy3[i] = x * sinA + y * cosA + tremY;
      vz3[i] = z;
    }

    function project(wx, wy, wz) {
      const s = focal / (focal - wz);
      return [wx * s, wy * s];
    }

    const northTip = project(vx3[0], vy3[0], vz3[0]);
    const southTip = project(vx3[1], vy3[1], vz3[1]);

    // 1. Quiet dark obsidian halo around the crystal so its silhouette pops cleanly
    ctx.save();
    ctx.globalAlpha = 0.94;
    ctx.drawImage(glowQuiet, -152, -152, 304, 304);

    // 2. Internal bi-polar plasma core (calm ember/ice gleam at rest; blazes while charging!)
    ctx.globalCompositeOperation = 'lighter';
    const energy = clamp(charge * 1.15 + releaseFlash * 1.35, 0, 1.8);
    const coreScale = 1 + energy * 0.42 + 0.05 * Math.sin(t * 2.1);

    ctx.globalAlpha = clamp(0.46 + energy * 0.42, 0, 0.96);
    ctx.drawImage(glowAmber, northTip[0] * 0.36 - 72 * coreScale, northTip[1] * 0.36 - 72 * coreScale, 144 * coreScale, 144 * coreScale);
    ctx.globalAlpha = clamp(0.44 + energy * 0.40, 0, 0.96);
    ctx.drawImage(glowIce, southTip[0] * 0.36 - 72 * coreScale, southTip[1] * 0.36 - 72 * coreScale, 144 * coreScale, 144 * coreScale);
    ctx.globalAlpha = clamp(0.55 + energy * 0.45, 0, 1.0);
    ctx.drawImage(glowCore, -56 * coreScale, -56 * coreScale, 112 * coreScale, 112 * coreScale);
    ctx.restore();

    // Studio key light + warm amber North rim + glacial ice South rim
    const kLen = Math.hypot(-0.56, -0.68, 0.64);
    const kX = -0.56 / kLen, kY = -0.68 / kLen, kZ = 0.64 / kLen;
    const nLen = Math.hypot(cosA, sinA, 0.34);
    const nX = cosA / nLen, nY = sinA / nLen, nZ = 0.34 / nLen;
    const sX = -cosA / nLen, sY = -sinA / nLen, sZ = 0.34 / nLen;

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

    // 3. Render polished 3D facets with subtle cleavage fissure that opens wide on charge
    for (let vi = 0; vi < visible.length; vi++) {
      const { f, i0, i1, i2, nx, ny, nz, cx, cy, cz } = visible[vi];
      const isNorthShard = f < 4;

      // Sleek tight precision fissure at rest (~3.6px), opens dramatically up to ~11px while charging!
      const lift = Math.max(
        1.8,
        3.6 + 0.85 * Math.sin(t * 1.05 + f * 1.65) + charge * 7.6 + releaseRingBounce,
      );
      const inset = 0.026 + charge * 0.024;

      const idxArr = [i0, i1, i2];
      const front2 = [null, null, null];
      const back2 = [null, null, null];

      for (let k = 0; k < 3; k++) {
        const idx = idxArr[k];
        const bx = vx3[idx] + (cx - vx3[idx]) * inset;
        const by = vy3[idx] + (cy - vy3[idx]) * inset;
        const bz = vz3[idx] + (cz - vz3[idx]) * inset;

        front2[k] = project(bx + nx * lift, by + ny * lift, bz + nz * lift);
        back2[k] = project(bx + nx * (lift - 3.6), by + ny * (lift - 3.6), bz + nz * (lift - 3.6));
      }

      // Backlit metallic slab thickness edge catching internal core light
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(back2[0][0], back2[0][1]);
      ctx.lineTo(back2[1][0], back2[1][1]);
      ctx.lineTo(back2[2][0], back2[2][1]);
      ctx.closePath();
      const edgeGlow = clamp(0.66 + energy * 0.34, 0.6, 1.0);
      ctx.fillStyle = isNorthShard
        ? `rgba(255, 196, 108, ${edgeGlow.toFixed(3)})`
        : `rgba(116, 218, 255, ${edgeGlow.toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = isNorthShard
        ? `rgba(255, 238, 196, ${edgeGlow.toFixed(3)})`
        : `rgba(214, 246, 255, ${edgeGlow.toFixed(3)})`;
      ctx.lineWidth = 1.25 + energy * 0.5;
      ctx.stroke();
      ctx.restore();

      // Deep polished obsidian-to-platinum PBR-style shading
      const diffKey = Math.max(0, nx * kX + ny * kY + nz * kZ);
      const keyCurve = Math.pow(diffKey, 1.15);
      const diffNorth = Math.max(0, nx * nX + ny * nY + nz * nZ);
      const diffSouth = Math.max(0, nx * sX + ny * sY + nz * sZ);

      const hx = kX, hy = kY, hz = kZ + 1;
      const hLen = Math.hypot(hx, hy, hz) || 1;
      const spec = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hLen), 18);
      const fresnel = Math.pow(1 - clamp(nz, 0, 1), 2.0);

      const r = clamp(
        10 + keyCurve * 170 + diffNorth * 72 + diffSouth * 14 + spec * 136 + fresnel * (isNorthShard ? 52 : 18) + energy * (isNorthShard ? 28 : 10),
        8,
        252,
      );
      const g = clamp(
        16 + keyCurve * 186 + diffNorth * 44 + diffSouth * 52 + spec * 138 + fresnel * (isNorthShard ? 36 : 48) + energy * 22,
        12,
        253,
      );
      const b = clamp(
        34 + keyCurve * 206 + diffNorth * 16 + diffSouth * 102 + spec * 140 + fresnel * (isNorthShard ? 20 : 84) + energy * (isNorthShard ? 10 : 32),
        24,
        255,
      );

      const rTop = clamp(r * (isNorthShard ? 1.22 : 1.06) + (isNorthShard ? 22 : 6), 12, 254);
      const gTop = clamp(g * (isNorthShard ? 1.16 : 1.18) + (isNorthShard ? 14 : 18), 16, 254);
      const bTop = clamp(b * (isNorthShard ? 1.04 : 1.26) + (isNorthShard ? 4 : 28), 28, 255);

      const rBot = clamp(r * 0.46 + 4, 6, 198);
      const gBot = clamp(g * 0.52 + 8, 10, 214);
      const bBot = clamp(b * 0.68 + 18, 20, 238);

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

      // Anisotropic brushed magnetite metal grain across both lit and dark faces
      ctx.save();
      ctx.translate(p1[0], p1[1]);
      ctx.rotate(Math.atan2(p2[1] - p1[1], p2[0] - p1[0]));
      ctx.globalAlpha = 0.25 + keyCurve * 0.17;
      ctx.drawImage(grainTex, -150, -140, 320, 280);
      ctx.restore();

      // Polar internal bounce light along cleavage edges (intensifies when charged)
      const bounceBoost = 1 + energy * 0.85;
      const bounceGrad = ctx.createLinearGradient(midBaseX, midBaseY, p0[0], p0[1]);
      if (isNorthShard) {
        bounceGrad.addColorStop(0, `rgba(255, 182, 86, ${(0.30 * bounceBoost).toFixed(3)})`);
        bounceGrad.addColorStop(0.45, 'rgba(255, 160, 68, 0.05)');
        bounceGrad.addColorStop(1, `rgba(255, 218, 148, ${(0.18 * bounceBoost).toFixed(3)})`);
      } else {
        bounceGrad.addColorStop(0, `rgba(96, 210, 255, ${(0.30 * bounceBoost).toFixed(3)})`);
        bounceGrad.addColorStop(0.45, 'rgba(64, 152, 255, 0.05)');
        bounceGrad.addColorStop(1, `rgba(176, 238, 255, ${(0.18 * bounceBoost).toFixed(3)})`);
      }
      ctx.fillStyle = bounceGrad;
      ctx.fill();

      // Polished studio specular reflection sweep
      const sheenShift = Math.sin(t * 0.58 + f * 1.15) * 26;
      const sg = ctx.createLinearGradient(
        p0[0] - 34 + sheenShift,
        p0[1] - 34,
        midBaseX + 34 + sheenShift,
        midBaseY + 34,
      );
      const sheenA = 0.10 + keyCurve * 0.18 + spec * 0.34;
      sg.addColorStop(0, 'rgba(240, 248, 255, 0)');
      sg.addColorStop(0.46, `rgba(240, 248, 255, ${(sheenA * 0.65).toFixed(3)})`);
      sg.addColorStop(0.54, `rgba(255, 255, 255, ${sheenA.toFixed(3)})`);
      sg.addColorStop(1, 'rgba(210, 236, 255, 0)');
      ctx.fillStyle = sg;
      ctx.fill();
      ctx.restore();

      // Razor-crisp beveled edge highlights
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.closePath();

      const rimGrad = ctx.createLinearGradient(midBaseX, midBaseY, p0[0], p0[1]);
      const rimAlpha = clamp(0.36 + keyCurve * 0.44 + fresnel * 0.22 + energy * 0.22, 0.34, 0.98);
      if (isNorthShard) {
        rimGrad.addColorStop(0, `rgba(255, 206, 128, ${rimAlpha.toFixed(3)})`);
        rimGrad.addColorStop(0.5, `rgba(255, 238, 206, ${(rimAlpha * 0.85).toFixed(3)})`);
        rimGrad.addColorStop(1, `rgba(255, 246, 222, ${rimAlpha.toFixed(3)})`);
      } else {
        rimGrad.addColorStop(0, `rgba(128, 220, 255, ${rimAlpha.toFixed(3)})`);
        rimGrad.addColorStop(0.5, `rgba(206, 242, 255, ${(rimAlpha * 0.84).toFixed(3)})`);
        rimGrad.addColorStop(1, `rgba(228, 250, 255, ${rimAlpha.toFixed(3)})`);
      }
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 1.2 + energy * 0.35;
      ctx.lineJoin = 'bevel';
      ctx.stroke();
      ctx.restore();
    }

    // 4. Subtle polar tip glints & radiant central cleavage light bloom
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const tipBoost = 1 + energy * 0.65;
    ctx.globalAlpha = clamp(0.46 * tipBoost, 0, 0.92);
    ctx.drawImage(glowAmber, northTip[0] * 1.03 - 26 * tipBoost, northTip[1] * 1.03 - 26 * tipBoost, 52 * tipBoost, 52 * tipBoost);
    ctx.globalAlpha = clamp(0.44 * tipBoost, 0, 0.92);
    ctx.drawImage(glowIce, southTip[0] * 1.03 - 26 * tipBoost, southTip[1] * 1.03 - 26 * tipBoost, 52 * tipBoost, 52 * tipBoost);

    // Central cleavage light bloom (pulses brightly while charging or right at release!)
    const coreR = 24 + charge * 26 + releaseFlash * 38;
    ctx.globalAlpha = clamp(0.32 + charge * 0.52 + releaseFlash * 0.68, 0, 1.0);
    ctx.drawImage(glowCore, -coreR, -coreR, coreR * 2, coreR * 2);
    ctx.restore();
  }

  // 6 dual-temperature metallic grain tiers:
  // 0: Deep Forged Bronze, 1: Solar Amber, 2: Molten Gold-White
  // 3: Deep Obsidian Cobalt, 4: Glacial Cyan, 5: Frost-Ice White
  const TIER_COLORS = ['#8f3b16', '#ef9034', '#ffdf9a', '#1e46a8', '#52c2ff', '#eaf8ff'];
  const LEVEL_ALPHAS = [0.13, 0.30, 0.55, 0.88];
  const LEVEL_WIDTHS = [0.76, 0.98, 1.24, 1.54];

  function draw(time, angle, pointer, density, spacing) {
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    if (!w || !h) return;

    const t = Number.isFinite(time) ? time : 0;
    const baseAngle = Number.isFinite(angle) ? angle : -0.58;
    const ptr = pointer || {};
    const px = Number.isFinite(ptr.x) ? ptr.x : 0;
    const py = Number.isFinite(ptr.y) ? ptr.y : 0;
    const pp = Number.isFinite(ptr.power) ? clamp(ptr.power, 0, 1) : 0;
    const rawCharge = Number.isFinite(ptr.charge) ? clamp(ptr.charge, 0, 1) : 0;
    const pulse = Number.isFinite(ptr.pulse) ? clamp(ptr.pulse, 0, 1) : 0;
    const age = Number.isFinite(ptr.age) ? ptr.age : Infinity;
    const isStill = Boolean(ptr.still);
    const count = clamp(Math.round(Number.isFinite(density) ? density : 10500), 1000, MAX_GRAINS);
    const poleRaw = clamp(Number.isFinite(spacing) ? spacing : 99, 45, 168);

    // Frame-rate-independent dt from supplied time
    let dt = 0;
    if (lastTime !== null && t > lastTime) {
      dt = Math.min(0.05, t - lastTime);
    }
    lastTime = t;
    const simDt = isStill ? 0 : dt;

    // Smooth crystal pointer/charge tracking (instant when still or dt === 0)
    if (simDt > 0) {
      const kSm = 1 - Math.exp(-12 * simDt);
      smoothCharge += (rawCharge - smoothCharge) * kSm;
      smoothPtrX += (px - smoothPtrX) * kSm;
      smoothPtrY += (py - smoothPtrY) * kSm;
      smoothPtrPower += (pp - smoothPtrPower) * kSm;
    } else {
      smoothCharge = rawCharge;
      smoothPtrX = px;
      smoothPtrY = py;
      smoothPtrPower = pp;
    }

    ctx.setTransform(w / 900, 0, 0, h / 540, w * 0.5, h * 0.5);
    ctx.clearRect(-450, -270, 900, 540);

    const effAngle = baseAngle + 0.036 * Math.sin(t * 0.42);
    const cosA = Math.cos(effAngle);
    const sinA = Math.sin(effAngle);
    const vertFactor = Math.abs(sinA);
    const pole = poleRaw * (1 - 0.12 * vertFactor * smoothstep(95, 168, poleRaw));
    const pole2 = pole * pole;
    const northX = pole * cosA;
    const northY = pole * sinA;
    const southX = -northX;
    const southY = -northY;

    // -------------------------------------------------------------------------
    // LAYER 1: Soft Dual-Temperature Polar Light Atmosphere (no rings/lines)
    // -------------------------------------------------------------------------
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const auraR = 200 + (pole - 45) * 0.30 + smoothCharge * 24;
    ctx.globalAlpha = 0.84 + smoothCharge * 0.12;
    ctx.drawImage(glowAmber, northX - auraR, northY - auraR, auraR * 2, auraR * 2);
    ctx.globalAlpha = 0.82 + smoothCharge * 0.12;
    ctx.drawImage(glowIce, southX - auraR, southY - auraR, auraR * 2, auraR * 2);

    // Subtle localized warmth/ice sheen under active pointer (no reticle or ring!)
    if (smoothPtrPower > 0.01 && Math.hypot(smoothPtrX / 445, smoothPtrY / 265) < 1.12) {
      const pU = smoothPtrX * cosA + smoothPtrY * sinA;
      const pAura = 78 + smoothCharge * 24;
      ctx.globalAlpha = smoothPtrPower * (0.34 + smoothCharge * 0.22);
      ctx.drawImage(pU >= 0 ? glowAmber : glowIce, smoothPtrX - pAura, smoothPtrY - pAura, pAura * 2, pAura * 2);
    }
    ctx.restore();

    // -------------------------------------------------------------------------
    // LAYER 2: Living Inertial Metallic Grain Cloud (Zero Lines, Zero Rings)
    // -------------------------------------------------------------------------
    // Traveling shockwave parameters centered strictly at crystal (0, 0)
    const waveActive = pulse > 0.002 && age >= 0 && age < 2.2;
    const waveR = waveActive ? 44 + age * 430 : -999;
    const waveBand = waveActive ? 25 + age * 22 : 1;
    const invTwoBand2 = 1 / (2 * waveBand * waveBand);
    const waveStr = waveActive ? pulse * Math.exp(-age * 1.48) : 0;

    // Frame-rate-independent inertial integration constants:
    // Slightly overdamped (damp = 3.9, returnK = 2.6 -> zeta = 1.21 > 1)
    // so displaced grains drift smoothly and serenely home with ZERO rubber-band bounce!
    const velDamp = simDt > 0 ? Math.exp(-3.9 * simDt) : 1;
    const glowDecay = simDt > 0 ? Math.exp(-3.1 * simDt) : 1;
    const dirSlew = simDt > 0 ? 1 - Math.exp(-9.5 * simDt) : 1;
    const returnK = 2.6;

    const hasPtr = pp > 0.002;
    const ptrReach2 = 178 * 178;
    const waveClock = t * 1.08;
    const poleScale = 1 / Math.max(58, pole);

    bucketHead.fill(-1);

    for (let i = 0; i < count; i++) {
      const homeX = hx[i];
      const homeY = hy[i];
      const mass = gMass[i];
      const invMass = 1 / mass;

      // Current grain world coordinates
      let x, y;
      let localGlow = 0;
      let shockCrest = 0;

      if (simDt > 0) {
        // --- LIVE INERTIAL PARTICLE PHYSICS ---
        let curOx = ox[i];
        let curOy = oy[i];
        let curVx = vx[i];
        let curVy = vy[i];
        x = homeX + curOx;
        y = homeY + curOy;

        // Gentle spring acceleration back toward home position (zero rubber-band bounce)
        let ax = -returnK * curOx;
        let ay = -returnK * curOy;

        // 1. Local magnetic pointer attraction (soft tapering pull toward cursor — no blob, no empty hole)
        if (hasPtr) {
          const dx = px - x;
          const dy = py - y;
          const d2 = dx * dx + dy * dy;
          if (d2 < ptrReach2) {
            const d = Math.sqrt(d2) + 1e-4;
            const falloff = 1 - d / 178;
            const f2 = falloff * falloff;
            const ux = dx / d;
            const uy = dy / d;
            const pullMag = pp * (1 + rawCharge * 0.35) * 235 * f2 * smoothstep(8, 54, d) * invMass;
            const swirlMag = pp * 82 * f2 * smoothstep(6, 40, d) * invMass;
            ax += ux * pullMag - uy * swirlMag;
            ay += uy * pullMag + ux * swirlMag;
            localGlow = Math.max(localGlow, pp * f2 * (0.64 + rawCharge * 0.30));
          }
        }

        // 2. Hold-to-charge inward magnetic tension toward the crystal (0, 0)
        if (rawCharge > 0.005) {
          const r0 = Math.hypot(x, y) + 1e-4;
          if (r0 > 74 && r0 < 330) {
            const cEnv = smoothstep(74, 132, r0) * smoothstep(330, 145, r0);
            const cPull = rawCharge * 88 * cEnv * invMass;
            ax -= (x / r0) * cPull;
            ay -= (y / r0) * cPull;
            localGlow = Math.max(localGlow, rawCharge * cEnv * 0.32);
          }
        }

        // 3. Traveling shockwave radiating from crystal (0, 0) — pure particle motion & flash!
        if (waveStr > 0.004) {
          const r0 = Math.hypot(x, y) + 1e-4;
          const dWave = r0 - waveR;
          const c2 = dWave * dWave * invTwoBand2;
          if (c2 < 5.5) {
            shockCrest = Math.exp(-c2) * waveStr;
            const blast = shockCrest * 1450 * invMass;
            const rx = x / r0;
            const ry = y / r0;
            const shear = (gTint[i] - 0.5) * 0.26;
            ax += (rx - ry * shear) * blast;
            ay += (ry + rx * shear) * blast;
            localGlow = Math.max(localGlow, shockCrest * 1.45);
          }
        }

        // Semi-implicit Euler with exact exponential velocity damping (frame-rate independent!)
        curVx = (curVx + ax * simDt) * velDamp;
        curVy = (curVy + ay * simDt) * velDamp;

        const spd2 = curVx * curVx + curVy * curVy;
        if (spd2 > 220000) {
          const sCap = 469 / Math.sqrt(spd2);
          curVx *= sCap;
          curVy *= sCap;
        }
        curOx += curVx * simDt;
        curOy += curVy * simDt;
        const disp2 = curOx * curOx + curOy * curOy;
        if (disp2 > 16900) {
          const dCap = 130 / Math.sqrt(disp2);
          curOx *= dCap;
          curOy *= dCap;
        }

        ox[i] = curOx;
        oy[i] = curOy;
        vx[i] = curVx;
        vy[i] = curVy;

        let gVal = gleam[i] * glowDecay;
        if (localGlow > gVal) gVal = localGlow;
        gleam[i] = gVal;
        localGlow = gVal;

        x = homeX + curOx;
        y = homeY + curOy;
      } else {
        // --- STILL / REDUCED-MOTION / TIME=0 INSTANT EQUILIBRIUM RESPONSE ---
        let sx = isStill ? homeX : homeX + ox[i];
        let sy = isStill ? homeY : homeY + oy[i];

        if (hasPtr) {
          const dx = px - sx;
          const dy = py - sy;
          const d2 = dx * dx + dy * dy;
          if (d2 < ptrReach2) {
            const d = Math.sqrt(d2) + 1e-4;
            const falloff = 1 - d / 178;
            const f2 = falloff * falloff;
            const pullDist = pp * (1 + rawCharge * 0.40) * 30 * f2 * smoothstep(26, 62, d) * invMass;
            sx += (dx / d) * pullDist;
            sy += (dy / d) * pullDist;
            localGlow = Math.max(localGlow, pp * f2 * (0.62 + rawCharge * 0.30));
          }
        }

        if (rawCharge > 0.005) {
          const r0 = Math.hypot(sx, sy) + 1e-4;
          if (r0 > 74 && r0 < 330) {
            const cEnv = smoothstep(74, 132, r0) * smoothstep(330, 145, r0);
            sx -= (sx / r0) * rawCharge * 15 * cEnv * invMass;
            sy -= (sy / r0) * rawCharge * 15 * cEnv * invMass;
            localGlow = Math.max(localGlow, rawCharge * cEnv * 0.34);
          }
        }

        if (waveStr > 0.004) {
          const r0 = Math.hypot(sx, sy) + 1e-4;
          const dWave = r0 - waveR;
          const c2 = dWave * dWave * invTwoBand2;
          if (c2 < 5.5) {
            shockCrest = Math.exp(-c2) * waveStr;
            const push = shockCrest * 36 * invMass;
            sx += (sx / r0) * push;
            sy += (sy / r0) * push;
            localGlow = Math.max(localGlow, shockCrest * 1.45);
          }
        }

        x = sx;
        y = sy;
      }

      // Edge-safe elliptical fade (guarantees zero clipping even during peak shockwave!)
      const env = Math.hypot(x / 434, y / 254);
      if (env >= 0.995) continue;
      const envFade = smoothstep(0.995, 0.56, env);

      // Dipole-aligned coordinates
      const u = x * cosA + y * sinA;
      const v = -x * sinA + y * cosA;

      // Carve a refined quiet obsidian halo around the crystal's flanks while allowing
      // rich polar tufts right at the North (gold) & South (ice) crystal tips!
      const coreDist = Math.hypot(u / 106, v / 88);
      const quietMask = smoothstep(0.70, 1.32, coreDist);
      if (quietMask < 0.04) continue;

      // Exact analytical 2D dipole field vector + Chebyshev dipole stream-function arch bands!
      const duN = u - pole;
      const duS = u + pole;
      const v2 = v * v + 220;
      const rN2 = duN * duN + v2;
      const rS2 = duS * duS + v2;
      const rN = Math.sqrt(rN2);
      const rS = Math.sqrt(rS2);
      const invN = 1 / (rN2 * rN);
      const invS = 1 / (rS2 * rS);
      const bu = duN * invN - duS * invS;
      const bv = v * (invN - invS);

      let bx = bu * cosA - bv * sinA;
      let by = bu * sinA + bv * cosA;

      // Local pointer magnetic orientation pull (aligns grains organically toward cursor)
      if (hasPtr) {
        const mx = x - px;
        const my = y - py;
        const md2 = mx * mx + my * my + 700;
        if (md2 < 40000) {
          const mInv = (pp * 0.65) / (md2 * Math.sqrt(md2));
          bx += (mx + my * 0.22) * mInv;
          by += (my - mx * 0.22) * mInv;
        }
      }

      const mag = Math.hypot(bx, by);
      if (mag < 1e-11) continue;
      const invM = 1 / mag;
      let tx = bx * invM;
      let ty = by * invM;

      // Apply per-grain natural angular jitter (no trig calls)
      const cj = gCosJ[i];
      const sj = gSinJ[i];
      let targetDx = tx * cj - ty * sj;
      let targetDy = tx * sj + ty * cj;

      // During live shockwave crest, briefly align/kick grain orientation slightly with radial blast
      if (shockCrest > 0.08) {
        const r0 = Math.hypot(x, y) + 1e-4;
        const blend = clamp(shockCrest * 0.55, 0, 0.55);
        targetDx = targetDx * (1 - blend) + (x / r0) * blend;
        targetDy = targetDy * (1 - blend) + (y / r0) * blend;
        const tLen = Math.hypot(targetDx, targetDy) || 1;
        targetDx /= tLen;
        targetDy /= tLen;
      }

      // Smooth inertial grain orientation slew (prevents jerky snapping; instant when still)
      let nx, ny;
      if (simDt > 0 && hasDir[i]) {
        let cxD = dirX[i];
        let cyD = dirY[i];
        // Shortest-arc nematic alignment (filings have 180-degree symmetry!)
        if (cxD * targetDx + cyD * targetDy < 0) {
          targetDx = -targetDx;
          targetDy = -targetDy;
        }
        nx = cxD + (targetDx - cxD) * dirSlew;
        ny = cyD + (targetDy - cyD) * dirSlew;
        const nLen = Math.hypot(nx, ny) || 1;
        nx /= nLen;
        ny /= nLen;
        dirX[i] = nx;
        dirY[i] = ny;
      } else {
        nx = targetDx;
        ny = targetDy;
        dirX[i] = nx;
        dirY[i] = ny;
        hasDir[i] = 1;
      }

      // Exact 2D dipole stream function cos(psi) via dot product -> Chebyshev T_6(cos(psi))
      // Gives organic self-assembled iron-filing arch ridges WITHOUT drawing any lines!
      const cPsi = clamp((u * u - pole2 + v * v) / (rN * rS + 1e-6), -1, 1);
      const c3 = 4 * cPsi * cPsi * cPsi - 3 * cPsi;
      const archWave = 0.5 + 0.5 * (2 * c3 * c3 - 1); // 0..1 across 3 natural dipole arch bands per side
      const archRidge = 0.54 + 0.46 * archWave * archWave;

      const flux = clamp(Math.log1p(mag * 46000) * 0.35, 0, 1);
      const pol = (invN - invS) / (invN + invS + 1e-12); // +1 Solar Gold North, -1 Glacial Ice South
      const shimmer = Math.sin(gPhase[i] + waveClock - u * 0.016);
      const size = gSize[i];
      const lobe = clamp(Math.abs(u) * poleScale * 0.68 + 0.42, 0.42, 1.0);

      const alpha =
        envFade *
        quietMask *
        archRidge *
        (0.16 + 0.52 * size + 0.22 * flux + 0.10 * shimmer + localGlow * 0.68) *
        (0.64 + 0.36 * lobe);
      if (alpha < 0.095) continue;

      const tint = gTint[i];
      const warmSide = pol + (tint - 0.5) * 0.38 > 0;
      let tier;
      if (warmSide) {
        if (localGlow > 0.38 || (flux > 0.54 && tint > 0.60) || (archWave > 0.86 && size > 0.72)) {
          tier = 2; // Molten Gold-White glint
        } else if (tint > 0.26 || flux > 0.34 || archWave > 0.58) {
          tier = 1; // Solar Amber
        } else {
          tier = 0; // Deep Forged Bronze
        }
      } else {
        if (localGlow > 0.38 || (flux > 0.54 && tint > 0.62) || (archWave > 0.86 && size > 0.72)) {
          tier = 5; // Frost-Ice White glint
        } else if (tint > 0.26 || flux > 0.34 || archWave > 0.58) {
          tier = 4; // Glacial Cyan
        } else {
          tier = 3; // Deep Obsidian Cobalt
        }
      }

      const kind = gKind[i];
      // Subtle living micro-breath drift along local tangent when not still
      const slide = isStill ? 0 : shimmer * (1.8 + flux * 1.4);
      const gxPos = x + nx * slide;
      const gyPos = y + ny * slide;

      if (kind === 0) {
        // Fine metallic micro-needle
        const len =
          (1.25 + size * size * 4.5) *
          (0.64 + flux * 0.48 + archWave * 0.22 + localGlow * 0.40) *
          (0.72 + envFade * 0.28);
        const level = Math.min(3, (alpha * 3.85) | 0);
        const o = i * 4;
        segBuf[o] = gxPos - nx * len;
        segBuf[o + 1] = gyPos - ny * len;
        segBuf[o + 2] = gxPos + nx * len;
        segBuf[o + 3] = gyPos + ny * len;

        const bIdx = level * 6 + tier;
        segNext[i] = bucketHead[bIdx];
        bucketHead[bIdx] = i;
      } else {
        // Chunky specular metallic flake (kind 1) or pinpoint dust glint (kind 2)
        const isFlake = kind === 1;
        const len = isFlake
          ? (1.75 + size * 2.8) * (0.72 + flux * 0.38 + localGlow * 0.44)
          : 0.35 + size * 0.35;
        const o = i * 4;
        segBuf[o] = gxPos - nx * len;
        segBuf[o + 1] = gyPos - ny * len;
        segBuf[o + 2] = gxPos + nx * len;
        segBuf[o + 3] = gyPos + ny * len;

        // Route bright flakes to dedicated wide chisel buckets (24..29), dimmer flakes/glints to crisp needle buckets
        const bIdx = isFlake && alpha >= 0.40 ? 24 + tier : Math.min(3, (alpha * 4.2) | 0) * 6 + tier;
        segNext[i] = bucketHead[bIdx];
        bucketHead[bIdx] = i;
      }
    }

    // Draw batched metallic micro-needles & pinpoint glints (buckets 0..23)
    ctx.lineCap = 'round';
    for (let bIdx = 0; bIdx < 24; bIdx++) {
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

    // Draw chunky sculpted specular metallic flakes (buckets 24..29) in 6 fast chisel passes
    ctx.lineCap = 'butt';
    ctx.lineWidth = 2.2;
    ctx.globalAlpha = 0.86;
    for (let tier = 0; tier < 6; tier++) {
      let head = bucketHead[24 + tier];
      if (head === -1) continue;
      ctx.strokeStyle = TIER_COLORS[tier];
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
    // LAYER 3: Polished 3D Magnetite Octahedron (Charges on Hold, Recoils on Release)
    // -------------------------------------------------------------------------
    drawPolishedCrystal(
      t,
      cosA,
      sinA,
      smoothPtrX,
      smoothPtrY,
      smoothPtrPower,
      smoothCharge,
      pulse,
      age,
    );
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
