// Stardust. A charge-responsive cloud of free metallic grains in a rotating dipole.
export function createField(canvas) {
  const ctx = canvas.getContext('2d');
  const { sin, cos, PI, sqrt, min, max, abs, exp } = Math;
  let seed = 519792;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const noise = () => random() + random() + random() - 1.5;
  const surfaces = [];
  function surface(size) {
    const s = document.createElement('canvas');
    s.width = s.height = size;
    surfaces.push(s);
    return s.getContext('2d');
  }
  function light(color) {
    const c = surface(160),
      g = c.createRadialGradient(80, 80, 0, 80, 80, 80);
    for (const [p, a] of [
      [0, 1],
      [0.12, 0.69],
      [0.34, 0.31],
      [0.66, 0.07],
      [1, 0],
    ])
      g.addColorStop(p, 'rgba(' + color + ',' + a + ')');
    c.fillStyle = g;
    c.fillRect(0, 0, 160, 160);
    return c.canvas;
  }
  const blue = light('40,91,255'),
    ice = light('111,222,255'),
    white = light('220,243,255'),
    violet = light('98,49,245');
  function glow(sprite, x, y, r, a) {
    ctx.globalAlpha = a;
    ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  }
  const metal = surface(480);
  for (let i = 0; i < 68000; i++) {
    metal.globalAlpha = 0.055 + 0.155 * random();
    metal.fillStyle = random() > 0.52 ? '#b3c9e2' : '#020617';
    metal.fillRect(random() * 480, random() * 480, 1 + random() ** 5 * 62, random() * 1.2);
  }
  // The projected faces catch a moving softbox reflection at different angles.
  function crystal(t, angle, charge, flash) {
    const turn = 0.39 + 0.24 * sin(0.36 * t);
    const tilt = 0.31 + 0.12 * sin(0.32 * t + 1);
    const u = cos(turn) * 113,
      v = sin(turn) * 113;
    const apex = [0, -119],
      base = [0, 119],
      left = [-u, -v * tilt],
      right = [u, v * tilt],
      front = [-v, u * tilt];
    const spec = 0.41 + 0.19 * cos(t * 0.57);
    ctx.save();
    ctx.translate(0, 4 * sin(t * 0.8));
    ctx.rotate(angle * 0.34 - 0.025 + 0.058 * sin(0.59 * t));
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    function face(a, b, c, stops) {
      const gradient = ctx.createLinearGradient(...a, ...b);
      for (const [ratio, col] of stops) gradient.addColorStop(ratio, col);
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.lineTo(...c);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.save();
      ctx.translate(...b);
      ctx.rotate(Math.atan2(c[1] - b[1], c[0] - b[0]));
      ctx.globalAlpha = 0.42;
      ctx.drawImage(metal.canvas, -157, -185, 360, 370);
      ctx.restore();
      const rim = ctx.createLinearGradient(...b, ...c);
      rim.addColorStop(0, '#76caff');
      rim.addColorStop(0.24, '#ffffff4a');
      rim.addColorStop(0.7, '#7cc7ff30');
      rim.addColorStop(1, '#ffffff');
      ctx.strokeStyle = rim;
      ctx.lineWidth = 2;
      ctx.stroke();
      const shine = ctx.createLinearGradient(0, -108, 0, 114);
      shine.addColorStop(0, '#bbfaff');
      shine.addColorStop(0.5, '#4878ff42');
      shine.addColorStop(1, '#9264ff');
      ctx.fillStyle = shine;
      ctx.globalAlpha = min(1, charge * 0.92 + flash);
      ctx.fill();
      ctx.restore();
    }
    face(apex, left, front, [
      [0, '#f5fdff'],
      [0.19, '#bce3f9'],
      [spec, '#6a87b1'],
      [0.78, '#c4dbea'],
      [1, '#ffffff'],
    ]);
    face(apex, front, right, [
      [0, '#8bceff'],
      [0.26, '#223559'],
      [spec + 0.07, '#0b1528'],
      [0.92, '#415e86'],
      [1, '#92c1df'],
    ]);
    face(base, left, front, [
      [0, '#5b6ce9'],
      [0.27, '#293456'],
      [0.66, '#101825'],
      [1, '#5475b7'],
    ]);
    face(base, front, right, [
      [0, '#2841b8'],
      [spec * 0.7, '#142245'],
      [0.72, '#040915'],
      [1, '#0c1e4c'],
    ]);
    ctx.globalCompositeOperation = 'lighter';
    glow(ice, ...apex, 40 + charge * 37, 0.69);
    glow(white, ...apex, 11, 0.97);
    glow(violet, ...base, 50 + charge * 31, 0.9);
    glow(white, ...base, 7, 0.9);
    glow(ice, ...front, 28, 0.52 + charge * 0.42);
    glow(white, ...front, 6, 1);
    glow(blue, 0, 0, 130, charge * 0.5 + flash * 0.36);
    ctx.restore();
  }
  // Diffuse background, two broad counterposed plumes, and sparse foreground chips.
  const grains = Array.from({ length: 13300 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const band = random();
    let x, y, z;
    if (band < 0.74) {
      const sweep = random();
      const a = -1.59 + sweep * 3.9;
      const width = 31 + 55 * sin(PI * sweep) ** 2;
      const r = 102 + sweep * 114 + noise() * width + 28 * sin(5 * sweep);
      x = side * (r * cos(a) * 1.59 + noise() * 14);
      y = side * (r * sin(a) + noise() * 26);
      z = noise() * 87;
    } else {
      const a = random() * PI * 2,
        d = sqrt(random());
      x = 419 * d * cos(a);
      y = 257 * d * sin(a);
      z = noise() * 140;
    }
    const size = random();
    return {
      x,
      y,
      z,
      mass: 0.7 + random() * 0.68,
      phase: random() * 2 * PI,
      size: 0.67 + size * size * 2.09 + (size > 0.992 ? random() * 2.6 : 0),
      spark: random(),
      shade: random(),
      side,
      dx: 0,
      dy: 0,
      vx: 0,
      vy: 0,
    };
  });
  const palette = ['#377bff', '#61beff', '#befaff', '#524cfe', '#9273ff', '#bdaaff', '#f3f7ff'];
  // Keep subpixel glints out of the vector paths. Reuse storage when the density changes.
  const bins = new Int32Array(42),
    next = new Int32Array(grains.length);
  const coords = new Float32Array(3 * grains.length);
  let previous;
  function draw(t, angle, p, density = 10500, spacing = 99) {
    const dt = previous === undefined || t < previous ? 0 : min(t - previous, 0.066);
    const clear = p.still || t < previous;
    previous = t;
    const charge = p.charge || 0;
    const pulse = p.pulse || 0,
      age = p.age ?? Infinity;
    const impact = pulse * max(0, 1 - age * 3.4) ** 2;
    const roll = angle + 0.29 + 0.045 * sin(0.46 * t),
      s = sin(roll),
      c = cos(roll);
    const scale = 1 + (spacing - 99) * 0.004;
    const wave = age * 440 + 54;
    const fade = exp(-5.4 * dt);
    ctx.setTransform(
      canvas.width / 900,
      0,
      0,
      canvas.height / 540,
      canvas.width / 2,
      canvas.height / 2,
    );
    ctx.clearRect(-450, -270, 900, 540);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(blue, 0, 0, 260, 0.47 + charge * 0.28);
    glow(ice, -46, -92, 131, 0.21 + charge * 0.25);
    glow(violet, 51, 97, 162, 0.48 + charge * 0.18);
    bins.fill(-1);
    const highlights = [];
    for (let i = 0; i < density; i++) {
      const g = grains[i];
      const flow = t * (0.18 + 0.035 * g.mass);
      const a = g.phase + flow;
      const u = g.x + 15 * sin(a) + 10 * cos(0.022 * g.y + t * 0.27);
      const v = g.y + 9 * cos(a * 1.19) + 13 * sin(g.x * 0.02 + t * 0.24);
      const twist =
        0.082 * sin(a * 0.42 + u * 0.022 + v * 0.017) +
        0.105 * cos(0.026 * v + u * 0.007 + 0.38 * t);
      const x0 = (u * c - v * s * 1.5 + v * twist) * scale;
      const y0 = (v * c + (u * s) / 1.5 - u * twist) * scale;
      const x = x0 + g.z * 0.125 * sin(0.21 * t + g.phase),
        y = y0 + g.z * 0.075 * cos(0.32 * t);
      const r = sqrt(x * x + y * y) + 1;
      const rx = p.x - x,
        ry = p.y - y;
      const reach = max(0, 1 - (rx * rx + ry * ry) / 16900);
      const pull = p.power * reach * reach;
      const wavefront = pulse ? max(0, 1 - abs(r - wave) / 55) : 0;
      const push = wavefront * wavefront * pulse;
      if (clear) {
        g.dx = g.dy = g.vx = g.vy = 0;
      } else if (dt > 0) {
        // Damped spring toward local equilibrium plus a short outward impulse.
        const spin = g.phase + t * 1.6;
        const mx = rx - g.dx + 14 * cos(spin),
          my = ry - g.dy + 14 * sin(spin);
        const strength = ((52 + 77 * g.spark) * pull) / g.mass;
        const radial = (4100 * push - 1.9 * r * charge * (1.25 - g.spark * 0.55)) / (r * g.mass);
        g.vx = (g.vx + dt * ((mx - my * 0.23) * strength + x * radial - g.dx * 26)) * fade;
        g.vy = (g.vy + dt * ((my + mx * 0.23) * strength + y * radial - g.dy * 26)) * fade;
        g.dx += g.vx * dt;
        g.dy += g.vy * dt;
      }
      const X = x + (p.still ? 0.78 * pull * rx : g.dx),
        Y = y + (p.still ? 0.78 * pull * ry : g.dy);
      const aperture = 1 - (X * X) / (439 * 439) - (Y * Y) / (260 * 260);
      if (aperture <= 0) continue;
      const edge = min(1, aperture * 3.5);
      const light = sin(g.phase * 4 + t * (1.5 + g.mass) + g.x * 0.046);
      const glint = max(0, light) ** 12;
      const illum = min(1, pull * 0.43 + push + 0.47 * charge);
      const value = (0.19 + g.spark * 0.61 + 0.43 * glint + illum) * edge;
      if (value < 0.095) continue;
      const tone = g.shade + illum * 0.58 + glint * 0.21;
      const color =
        tone > 0.96
          ? 6
          : g.side === 1
            ? tone > 0.69
              ? 2
              : tone > 0.34
                ? 1
                : 0
            : tone > 0.78
              ? 5
              : tone > 0.4
                ? 4
                : 3;
      const size = g.size * (0.68 + 0.28 * glint + 0.23 * g.spark + 0.42 * illum);
      const bin = color * 6 + min(5, Math.floor(value * 5.8));
      next[i] = bins[bin];
      bins[bin] = i;
      coords[i * 3] = X;
      coords[i * 3 + 1] = Y;
      coords[i * 3 + 2] = size;
      if (size > 2.8 && g.spark > 0.66 && value > 0.54) highlights.push([X, Y, size, edge, g.side]);
    }
    bins.forEach((head, i) => {
      if (head < 0) return;
      ctx.fillStyle = palette[Math.floor(i / 6)];
      ctx.globalAlpha = ((i % 6) + 1) / 6;
      ctx.beginPath();
      for (let j = head; j !== -1; j = next[j]) {
        const X = coords[j * 3],
          Y = coords[j * 3 + 1],
          size = coords[j * 3 + 2];
        if (size < 1.7) ctx.fillRect(X, Y, size, size);
        else {
          ctx.moveTo(X - size * 0.68, Y);
          ctx.lineTo(X + size * 0.21, Y - size * 0.69);
          ctx.lineTo(X + size * 0.6, Y + size * 0.08);
          ctx.lineTo(X - size * 0.12, Y + size * 0.57);
          ctx.closePath();
        }
      }
      ctx.fill();
    });
    for (const [x, y, r, opacity, side] of highlights) {
      glow(side > 0 ? ice : violet, x, y, r * 4, 0.58 * opacity);
      glow(white, x, y, r * 0.93, 0.78 * opacity);
    }
    glow(ice, p.x, p.y, 62, 0.23 * p.power);
    crystal(t, angle, charge, impact);
    ctx.restore();
  }
  return {
    draw,
    destroy() {
      for (const s of surfaces) s.width = s.height = 0;
    },
  };
}
