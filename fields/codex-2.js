// Aurora. A tilted dipole with a finite polar cap and depth-sorted flux curtains.
export function createField(canvas) {
  const ctx = canvas.getContext('2d');
  const { sin, cos, PI, sqrt, abs, min } = Math;
  let seed = 64832;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const TAU = 2 * PI;
  const assets = [];
  function surface(n) {
    const c = document.createElement('canvas');
    c.width = c.height = n;
    assets.push(c);
    return c.getContext('2d');
  }
  // Bake the glows and brushed metal once, including at reduced motion.
  function halo(rgb) {
    const c = surface(256),
      g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [p, a] of [
      [0, 1],
      [0.1, 0.75],
      [0.28, 0.36],
      [0.55, 0.115],
      [1, 0],
    ])
      g.addColorStop(p, 'rgba(' + rgb + ',' + a + ')');
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
    return c.canvas;
  }
  const cyan = halo('28,189,255'),
    violet = halo('114,43,255'),
    blue = halo('21,69,255'),
    white = halo('205,250,255');
  function glow(sprite, x, y, r, alpha) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, x - r, y - r, 2 * r, 2 * r);
  }
  const foil = surface(420);
  for (let i = 0; i < 45000; i++) {
    foil.fillStyle = rand() < 0.45 ? '#070c19' : '#cce6ff';
    foil.globalAlpha = 0.125 * rand();
    foil.fillRect(rand() * 420, rand() * 420, 1 + rand() ** 4 * 48, rand() * 1.8);
  }
  function facet(a, b, c, stops, rim) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.lineTo(...c);
    ctx.closePath();
    const g = ctx.createLinearGradient(...a, ...b);
    for (const [p, color] of stops) g.addColorStop(p, color);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.clip();
    ctx.save();
    ctx.globalAlpha = 0.56;
    ctx.translate(...b);
    ctx.rotate(Math.atan2(c[1] - b[1], c[0] - b[0]));
    ctx.drawImage(foil.canvas, -186, -200, 394, 400);
    ctx.restore();
    const edge = ctx.createLinearGradient(...a, ...c);
    edge.addColorStop(0, '#edfeff');
    edge.addColorStop(0.48, '#5586af55');
    edge.addColorStop(1, rim);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 2.35;
    ctx.stroke();
    ctx.restore();
  }
  function core(t, turn, tilt, gap, twist) {
    ctx.save();
    ctx.rotate(twist);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    const u = cos(turn) * 104,
      v = sin(turn) * 104;
    const L = [-u, -v * tilt],
      F = [-v, u * tilt],
      R = [u, v * tilt],
      B = [v, -u * tilt];
    const a = [0, -101],
      b = [0, 101],
      shine = 0.46 + 0.24 * sin(0.67 * t);
    // Recessed, internally illuminated equator between two crystal halves.
    ctx.beginPath();
    ctx.moveTo(...L);
    ctx.lineTo(...B);
    ctx.lineTo(...R);
    ctx.lineTo(F[0], F[1] + gap + 1);
    ctx.closePath();
    ctx.fillStyle = '#103bf4';
    ctx.fill();
    ctx.save();
    ctx.translate(0, gap);
    facet(
      b,
      L,
      F,
      [
        [0, '#9168ff'],
        [0.34, '#14225c'],
        [0.83, '#030412'],
        [1, '#203ca8'],
      ],
      '#929cff',
    );
    facet(
      b,
      F,
      R,
      [
        [0, '#6040a8'],
        [0.17, '#2a3764'],
        [0.68, '#0a1230'],
        [0.95, '#1e458e'],
        [1, '#4eacfd'],
      ],
      '#5079db',
    );
    ctx.restore();
    ctx.save();
    ctx.translate(0, -gap);
    facet(
      a,
      L,
      F,
      [
        [0, '#bafaff'],
        [shine * 0.54, '#5689b4'],
        [shine, '#f5fcff'],
        [1, '#48618a'],
      ],
      '#a0d9ff',
    );
    facet(
      a,
      F,
      R,
      [
        [0, '#5acffd'],
        [shine * 0.4, '#1f4672'],
        [shine, '#111d3b'],
        [0.91, '#36486d'],
        [1, '#102455'],
      ],
      '#dfefff',
    );
    ctx.restore();
    ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath();
    ctx.moveTo(L[0], L[1] - gap);
    ctx.lineTo(F[0], F[1] - gap);
    ctx.lineTo(R[0], R[1] - gap);
    ctx.lineTo(R[0], R[1] + gap);
    ctx.lineTo(F[0], F[1] + gap);
    ctx.lineTo(L[0], L[1] + gap);
    ctx.closePath();
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(...L);
    ctx.lineTo(...F);
    ctx.lineTo(...R);
    for (const [width, ink] of [
      [gap * 2, '#1430bec0'],
      [gap, '#0c8aff'],
      [1.9, '#f3fdff'],
    ]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = ink;
      ctx.stroke();
    }
    ctx.restore();
    glow(cyan, F[0], F[1], 48, 0.84);
    glow(white, F[0], F[1], 10, 0.92);
    for (const pole of [-1, 1]) {
      const y = (100 + gap) * pole;
      glow(pole < 0 ? cyan : violet, 0, y, 65, 0.8);
      glow(white, 0, y, 12, 0.95);
    }
    ctx.restore();
  }

  // Bundle nearby trajectories, with azimuth supplying depth and parallax.
  const streams = Array.from({ length: 340 }, (_, i) => {
    const group = Math.floor(i / 2) % 10;
    const side = i % 2 ? 1 : -1;
    const phase = group * 2.39996;
    const spread = rand() - 0.5;
    const k = (group * 7) % 10;
    return {
      side,
      phase,
      spread,
      cap: rand() * 13,
      radius: 166 + k * 21 + spread * 45,
      azimuth: 0.17 + 1.24 * sin(phase) + spread * 0.27,
      speed: 0.055 + 0.082 * rand(),
      start: rand(),
      intensity: 0.1 + rand() ** 2,
      foreground: group === 4 || group === 7 || group === 8,
    };
  });
  const dots = Array.from({ length: 2300 }, () => {
    const phi = TAU * rand(),
      r = sqrt(rand());
    return [cos(phi) * 432 * r, sin(phi) * 245 * r, rand() * TAU, rand() ** 3 * (1 - r ** 3)];
  });
  const count = 80;
  const points = new Float32Array((count + 1) * 2);
  const angles = Array.from({ length: count + 1 }, (_, j) => {
    const q = (j / count - 0.5) * PI,
      c = cos(q);
    return [q, c, sin(q), c ** 1.24, sin(2 * q), cos(3 * q)];
  });
  const mask = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  mask.addColorStop(0, 'white');
  mask.addColorStop(0.79, 'white');
  mask.addColorStop(1, 'transparent');
  const idle = { x: 0, y: 0, power: 0 };
  function draw(t, angle, pointer = idle, density = 10500, spacing = 99) {
    const { x: px, y: py, power } = pointer;
    const twist = angle + 0.145 + 0.068 * sin(0.35 * t) + px * 0.0004 * power;
    const s = sin(twist),
      c = cos(twist);
    const breadth = 1 - 0.43 * s * s,
      gap = 5 + sin(1.45 * t) * 1.45 + power * 4;
    const eye = 0.12 * sin(t * 0.35) + 0.00078 * px * power;
    const level = (spacing - 99) / 100;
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
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'lighter';
    glow(blue, 0, 0, 276, 0.5);
    glow(cyan, 88 * s, -88 * c, 149, 0.28);
    glow(violet, -110 * s, 110 * c, 168, 0.41);
    const northX = 100 * s,
      northY = -100 * c;
    const colors = ctx.createLinearGradient(
      1.42 * northX,
      1.42 * northY,
      -1.42 * northX,
      -1.42 * northY,
    );
    for (const [v, h] of [
      [0, '#57e7ff'],
      [0.32, '#3180ff'],
      [0.58, '#3655ff'],
      [0.84, '#8449ff'],
      [1, '#c57aff'],
    ])
      colors.addColorStop(v, h);
    ctx.strokeStyle = colors;
    const motes = Array.from({ length: 6 }, () => new Path2D());
    // Tangent at a mote is the vector sum of its two pole contributions and the probe.
    for (const [x, y, p, r] of dots) {
      const u = x - northX,
        v = y - northY,
        l = x + northX,
        m = y + northY;
      const a = u * u + v * v + 180,
        b = l * l + m * m + 180;
      const an = 1 / (a * sqrt(a)),
        bn = 1 / (b * sqrt(b));
      const dx = x - px,
        dy = y - py,
        d = dx * dx + dy * dy + 650;
      const f = power / (d * sqrt(d));
      const vx = u * an - l * bn + dx * f,
        vy = v * an - m * bn + dy * f;
      const mag = 1 / sqrt(vx * vx + vy * vy + 1e-17);
      const flare = min(1, (2800 * power) / d);
      const path = motes[min(5, Math.floor((r * 0.7 + flare) * 6))];
      const offset = 9 * sin(t * 0.4 + p),
        len = 1 + 2 * r + 6 * flare;
      path.moveTo(x + vx * mag * offset, y + vy * mag * offset);
      path.lineTo(x + vx * mag * (offset + len), y + vy * mag * (offset + len));
    }
    motes.forEach((path, k) => {
      ctx.globalAlpha = 0.085 + k * 0.117;
      ctx.lineWidth = 0.82 + k * 0.27;
      ctx.stroke(path);
    });
    const n = Math.min(streams.length, Math.round(density / 42));
    for (const front of [false, true]) {
      if (front)
        core(
          t,
          0.33 + 0.145 * cos(0.57 * t) + eye,
          0.33 + 0.08 * sin(0.55 * t) + py * 0.00044 * power,
          gap,
          twist,
        );
      const ink = Array.from({ length: 6 }, () => new Path2D());
      const tails = Array.from({ length: 5 }, () => new Path2D());
      for (let i = 0; i < n; i++) {
        const stream = streams[i];
        if (stream.foreground !== front) continue;
        const { side, radius, phase, spread, azimuth, cap, intensity, start, speed } = stream;
        const az = azimuth + eye + 0.16 * sin(t * 0.39 + phase);
        const w = radius * breadth * (1 + level * 0.23);
        const bend = 0.13 * sin(0.67 * t + phase) + spread * 0.14;
        const path = ink[Math.floor(intensity * 5)];
        for (let j = 0; j <= count; j++) {
          const [q, h, v, e, double, trip] = angles[j];
          const longitude = az + double * (0.38 + spread * 0.35) + trip * bend;
          const z = sin(longitude);
          const width = front
            ? phase > 18
              ? 0.27 + 0.49 * cos(longitude + 0.72 + q * 0.22)
              : 0.16 + 0.85 * abs(cos(longitude))
            : 0.57 + 0.43 * abs(cos(longitude));
          const u = side * (w * e * width + cap * v * v * 0.72);
          const high = front && phase > 18;
          const l =
            v *
              (101 +
                gap -
                cap +
                (radius * (high ? 0.45 : 0.72) + 24 * level) * h * (1 - 0.31 * abs(s))) +
            h * radius * (high ? 0.07 : 0.19) * z;
          let x = c * u - s * l,
            y = s * u + c * l;
          if (power > 0.001) {
            const dx = x - px,
              dy = y - py,
              d = dx * dx + dy * dy + 1050;
            const field = (power * min(1, h * 6) * 3500) / d;
            x += (-dx * 0.42 - dy * 0.56) * field;
            y += (-dy * 0.42 + dx * 0.56) * field;
          }
          points[j * 2] = x;
          points[j * 2 + 1] = y;
          if (j === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
        }
        // Sample moving heads and four curved segments of their afterglow.
        for (let k = 0; k < 3; k++) {
          const pos = ((start + t * speed + k / 3) % 1) * count;
          const step = 0.47 + intensity * 0.5;
          let lastX, lastY;
          for (let m = 0; m < 6; m++) {
            const point = pos - (m === 0 ? 0 : m === 1 ? 0.16 : (m - 1) * step);
            if (point < 0) break;
            const j = Math.floor(point) * 2,
              f = point % 1;
            const x = points[j] + (points[j + 2] - points[j]) * f,
              y = points[j + 1] + (points[j + 3] - points[j + 1]) * f;
            if (m > 0) {
              tails[m - 1].moveTo(lastX, lastY);
              tails[m - 1].lineTo(x, y);
            }
            lastX = x;
            lastY = y;
          }
        }
      }
      ctx.strokeStyle = colors;
      ink.forEach((path, k) => {
        ctx.globalAlpha = (front ? 0.67 : 1) * (0.036 + 0.011 * k * k);
        ctx.lineWidth = 0.65 + k * 0.115;
        ctx.stroke(path);
        if (k > 2) {
          ctx.globalAlpha *= 0.23;
          ctx.lineWidth = 6;
          ctx.stroke(path);
        }
      });
      for (let k = 4; k >= 0; k--) {
        ctx.lineWidth = k === 0 ? 1.83 : 1.26;
        ctx.globalAlpha = [0.93, 0.68, 0.38, 0.18, 0.071][k] * (front ? 0.84 : 1);
        ctx.strokeStyle = k === 0 ? '#d5eeff' : colors;
        ctx.stroke(tails[k]);
      }
    }
    if (power > 0.001) {
      glow(cyan, px, py, 57, power * 0.57);
      glow(white, px, py, 8, power);
    }
    ctx.globalCompositeOperation = 'destination-in';
    ctx.globalAlpha = 1;
    ctx.scale(445, 266);
    ctx.fillStyle = mask;
    ctx.fillRect(-1.1, -1.1, 2.2, 2.2);
    ctx.restore();
  }
  return {
    draw,
    destroy() {
      for (const c of assets) c.width = c.height = 0;
    },
  };
}
