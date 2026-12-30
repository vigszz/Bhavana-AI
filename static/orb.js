motion.checked = matchMedia("(prefers-reduced-motion:reduce)").matches;
const c = sky.getContext("2d"),
  tau = Math.PI * 2,
  S = Math.sin,
  C = Math.cos;
let last = -100,
  t = 0;
function draw(time) {
  requestAnimationFrame(draw);
  if (time - last < 45) return;
  last = time;
  if (!motion.checked) t += busy ? 0.09 : listening || typing ? 0.05 : 0.019;
  if (analyser) {
    analyser.getByteFrequencyData(freq);
    level = freq.slice(1, 45).reduce((x, y) => x + y, 0) / 11220;
  } else level *= 0.9;
  if (motion.checked) level = 0;
  let w = sky.clientWidth,
    h = sky.clientHeight,
    r = h * (0.28 + level * 0.085 + 0.009 * S(t * 2));
  if (sky.width != w * 2 || sky.height != h * 2) {
    sky.width = w * 2;
    sky.height = h * 2;
  }
  c.setTransform(2, 0, 0, 2, w, h);
  c.clearRect(-w, -h, w * 2, h * 2);
  c.globalCompositeOperation = "lighter";
  c.lineWidth = 1.1;
  for (let j = 0; j < 70; j++) {
    c.beginPath();
    let a = j / 69;
    for (let x = -w / 2; x <= w / 2; x += 5)
      c.lineTo(
        x,
        11 +
          S(x / 113 + t * 0.6 + a * 2) * 22 +
          S(x / 66 - a * 2 + t * 0.5) * 14 +
          (a - 0.5) * 52 * C(x / 157 + t * 0.3),
      );
    c.strokeStyle = "rgba(124,111,244,.11)";
    c.stroke();
  }
  for (let i = 1; i < 190; i++) {
    c.fillStyle = "rgba(183,176,255," + (0.24 + 0.21 * S(i + t)) + ")";
    c.fillRect((S(i * 513) * w) / 2, S(i * 72) * h * 0.41, 1.3, 1.3);
  }
  c.scale(r, r);
  let g = c.createRadialGradient(0, 0, 0, 0, 0, 1.68);
  ["#21174b", "#271855", "#382575", "#25175366", "#0000"].forEach((v, i) =>
    g.addColorStop(i / 4, v),
  );
  c.fillStyle = g;
  c.fillRect(-2, -2, 4, 4);
  for (let j = 0; j < 180; j++) {
    let a = j / 180;
    c.beginPath();
    for (let i = 0; i <= 180; i++) {
      let q = (i * tau) / 180,
        v =
          0.77 +
          0.18 * C(q * 2 + a * 4 + t) +
          0.09 * S(q * 3 - a * 5 + t * 0.7) +
          0.05 * C(q * 4 + a * 3 + t);
      c.lineTo(v * C(q), v * S(q) + 0.16 * S(a * 5 + q + t));
    }
    c.lineWidth = 0.005;
    c.strokeStyle =
      a < 0.42
        ? "rgba(85,224,255,.22)"
        : a < 0.76
          ? "rgba(146,100,255,.24)"
          : "rgba(255,157,221,.24)";
    c.stroke();
  }
}
requestAnimationFrame(draw);
