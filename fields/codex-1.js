// Polar drift. Each meridian carries a stream of charged particles.
export function createField(canvas) {
  const ctx = canvas.getContext('2d');
  let seed = 1909;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const { sin, cos, PI, sqrt, abs } = Math;
  const tau = PI * 2;

  // Fine, directional cuts in a brushed metal surface.
  const foil = document.createElement('canvas');
  foil.width = foil.height = 480;
  const fc = foil.getContext('2d');
  for (let i = 0; i < 39000; i++) {
    fc.fillStyle = random() < 0.52 ? '#040a19' : '#d1e6ff';
    fc.globalAlpha = 0.16 * random();
    fc.fillRect(random() * 480, random() * 480, 1 + 75 * random() ** 3, random() * 1.5);
  }
  function bloom(x, y, r, rgb, a = 1) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [t, p] of [
      [0, 1],
      [0.16, 0.62],
      [0.44, 0.19],
      [1, 0],
    ])
      g.addColorStop(t, 'rgba(' + rgb + ',' + p * a + ')');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Prism faces use different reflection gradients with an illuminated bevel.
  function prism(t, turn, tilt, joint) {
    const top = [0, -106],
      bottom = [0, 106];
    function vertex(i) {
      const v = turn + (i * PI) / 2;
      return [105 * cos(v), 105 * sin(v) * tilt];
    }
    const left = vertex(2),
      front = vertex(1),
      right = vertex(0);
    function face(a, b, c, stops) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.lineTo(...c);
      ctx.closePath();
      ctx.fillStyle = '#0a172c';
      ctx.fill();
      ctx.clip();
      const grad = ctx.createLinearGradient(...a, ...b);
      stops.forEach(([offset, color]) => grad.addColorStop(offset, color));
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.save();
      ctx.translate(...b);
      ctx.rotate(Math.atan2(c[1] - b[1], c[0] - b[0]));
      ctx.globalAlpha = 0.44;
      ctx.drawImage(foil, -190, -184, 380, 368);
      ctx.restore();
      const rim = ctx.createLinearGradient(...a, ...c);
      rim.addColorStop(0, '#f3fbff');
      rim.addColorStop(0.48, '#9bd2ff50');
      rim.addColorStop(1, '#d7f5ff');
      ctx.strokeStyle = rim;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }
    const spec = 0.48 + 0.14 * sin(t * 0.62);
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(0, dir * joint);
      if (dir < 0) {
        face(top, left, front, [
          [0, '#b6e8ff'],
          [spec, '#ecf4ff'],
          [1, '#4f688b'],
        ]);
        face(top, front, right, [
          [0, '#8eafd1'],
          [spec, '#334569'],
          [1, '#0a1930'],
        ]);
      } else {
        face(bottom, left, front, [
          [0, '#224d91'],
          [spec, '#030a13'],
          [1, '#102548'],
        ]);
        face(bottom, front, right, [
          [0, '#1a3a63'],
          [spec, '#566d94'],
          [1, '#0d213e'],
        ]);
      }
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath();
    ctx.moveTo(...left);
    ctx.lineTo(...front);
    ctx.lineTo(...right);
    for (const [color, w] of [
      ['#1657ff33', 16],
      ['#236bffa8', 7],
      ['#93ecff', 2],
    ]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.stroke();
    }
    bloom(...front, 32, '40,137,255', 0.74);
  }
  const dust = Array.from({ length: 1900 }, () => {
    const a = tau * random(),
      r = sqrt(random());
    return [cos(a) * r * 424, sin(a) * r * 258, random() ** 3, random() * tau, 1 - r];
  });
  const strands = Array.from({ length: 280 }, (_, i) => {
    const family = Math.floor(i / 2) % 7;
    const v = random();
    return {
      side: i % 2 ? 1 : -1,
      radius: 138 + family * 37 + 26 * v,
      phase: random() * tau,
      twist: (random() - 0.5) * 0.45 + family * 0.18,
      speed: 0.048 + 0.051 * random(),
      light: random(),
      offset: random(),
      color: ['#386aff', '#478aff', '#90ccff', '#696fff', '#50dbff', '#cfedff'][i % 6],
    };
  });
  function draw(t, angle, pointer, density = 10500, spacing = 99) {
    const { x: px, y: py, power } = pointer;
    const twist = angle + 0.29 + 0.05 * sin(0.38 * t);
    const w = cos(twist),
      h = sin(twist);
    const yaw = 0.32 + 0.14 * sin(t * 0.45) - px * 0.0005 * power;
    const tilt = 0.3 + 0.09 * cos(t * 0.52) + py * 0.00046 * power;
    const joint = 3.1 + 1.35 * sin(t * 1.4) + power * 2;
    const pole = 106 + joint + (spacing - 99) * 0.4;
    // Rotate the dipole inside an elliptical aperture, even in portrait layouts.
    const scale = 1 - 0.45 * abs(sin(twist));
    const axisX = sin(twist),
      axisY = cos(twist);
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
    ctx.scale(1.5, 1);
    bloom(0, 0, 246, '13,50,160', 0.66);
    ctx.scale(1 / 1.5, 1);
    ctx.fillStyle = '#86bfff';
    for (const [x, y, r, phase, fade] of dust) {
      ctx.globalAlpha = (0.62 + 0.38 * sin(t * 0.74 + phase)) * fade * r;
      ctx.fillRect(x + sin(t * 0.17 + phase) * 7, y + cos(t * 0.2 + phase) * 6, 1 + r, 1 + r);
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    const segments = 72,
      points = new Float32Array((segments + 1) * 2);
    for (let i = 0; i < Math.floor((200 * density) / 10500); i++) {
      const { radius, side, phase, twist: spin, speed, color, light, offset } = strands[i];
      const azimuth = spin + 0.165 * sin(phase + t * 0.28);
      const depth = cos(azimuth);
      const spread = radius * (0.92 + 0.085 * sin(phase + t * 0.32));
      const height = (0.76 + 0.16 * cos(azimuth * 2.1)) * spread * 0.72;
      for (let j = 0; j <= segments; j++) {
        const q = PI * (j / segments - 0.5);
        const c = cos(q),
          s = sin(q);
        const u = side * spread * c * sqrt(c) * (0.59 + 0.46 * depth);
        const v = s * (pole + c * height) + c * spread * 0.17 * sin(azimuth * 3 + q + t * 0.24);
        let x = w * u - axisX * v,
          y = h * u * scale + axisY * v;
        if (power > 0.001) {
          const dx = x - px,
            dy = y - py,
            d2 = dx * dx + dy * dy;
          const f = (power * 3650) / (d2 + 1700);
          x += f * (dx - dy * 0.47);
          y += f * (dy + dx * 0.47);
        }
        points[j * 2] = x;
        points[j * 2 + 1] = y;
      }
      ctx.beginPath();
      for (let j = 0; j <= segments; j++) ctx.lineTo(points[j * 2], points[j * 2 + 1]);
      ctx.globalAlpha = 0.055 + 0.24 * light ** 4;
      ctx.lineWidth = 0.52 + 0.7 * light;
      ctx.strokeStyle = color;
      ctx.stroke();
      // Fast, bright heads with fading wakes along the flux loops.
      const count = 8;
      ctx.beginPath();
      for (let k = 0; k < count; k++) {
        const p = ((t * speed + offset + k / count) % 1) * (segments - 1);
        const j = Math.floor(p) * 2;
        const dx = points[j + 2] - points[j],
          dy = points[j + 3] - points[j + 1];
        const x = points[j] + dx * (p % 1),
          y = points[j + 1] + dy * (p % 1);
        const length = 0.08 + 0.44 * light ** 2;
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx * length, y + dy * length);
      }
      ctx.globalAlpha = 0.25 + light * 0.65;
      ctx.lineWidth = 0.65 + light * 1.05;
      ctx.strokeStyle = i % 4 === 0 ? '#e0f6ff' : color;
      ctx.stroke();
    }
    ctx.save();
    ctx.rotate(twist);
    for (const side of [-1, 1]) {
      bloom(0, side * pole, 89, '25,96,255', 0.76);
      bloom(0, side * pole, 34, '94,208,255', 0.75);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    ctx.moveTo(0, -106);
    ctx.lineTo(-105 * cos(yaw), -105 * sin(yaw) * tilt);
    ctx.lineTo(0, 106);
    ctx.lineTo(105 * cos(yaw), 105 * sin(yaw) * tilt);
    ctx.closePath();
    ctx.fillStyle = '#081734';
    ctx.fill();
    prism(t, yaw, tilt, joint);
    ctx.restore();
    if (power > 0.001) {
      bloom(px, py, 49, '38,127,255', power * 0.8);
      bloom(px, py, 6, '185,248,255', power);
    }
    ctx.restore();
  }
  return { draw };
}
