/** Build the 1-2-3 plot once per warning and chart frame. Work east and down (−north),
 * in metres. Between each pair of danger circles draw their two common outer tangents;
 * the swept area is the union of the discs and the strips between them. */
const plots = new WeakMap();
const NM = 1852;
export function cycloneMarks(session) {
  const chart = session.cyclone?.chart;
  if (!chart) return null;
  const saved = plots.get(chart);
  if (saved?.frame === session.projection) return saved;
  const area = new Path2D(), rings = new Path2D(), tangents = new Path2D(), track = new Path2D();
  const points = chart.points.map((p) => {
    const [x, n] = session.projection.toEN(p.lat, p.lon);
    return { x, y: -n, r: p.radius * NM, label: p.label, radius: `${p.radius} NM` };
  });
  let a;
  for (const b of points) {
    rings.moveTo(b.x + b.r, b.y); rings.arc(b.x, b.y, b.r, 0, 2 * Math.PI);
    if (a) {
      track.lineTo(b.x, b.y);
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d > Math.abs(a.r - b.r)) {
        const bearing = Math.atan2(dy, dx), offset = Math.acos((a.r - b.r) / d);
        const x = Math.cos(bearing - offset), y = Math.sin(bearing - offset);
        const u = Math.cos(bearing + offset), v = Math.sin(bearing + offset);
        area.moveTo(a.x + x * a.r, a.y + y * a.r); area.lineTo(b.x + x * b.r, b.y + y * b.r);
        area.lineTo(b.x + u * b.r, b.y + v * b.r); area.lineTo(a.x + u * a.r, a.y + v * a.r); area.closePath();
        tangents.moveTo(a.x + x * a.r, a.y + y * a.r); tangents.lineTo(b.x + x * b.r, b.y + y * b.r);
        tangents.moveTo(a.x + u * a.r, a.y + v * a.r); tangents.lineTo(b.x + u * b.r, b.y + v * b.r);
      }
    } else track.moveTo(b.x, b.y);
    a = b;
  }
  area.addPath(rings);
  const marks = { frame: session.projection, points, area, track, rings, tangents };
  plots.set(chart, marks);
  return marks;
}

const dash = [0, 0], solid = [];
export function drawCyclone(ctx, plot, P, view, w, h) {
  const scale = view.scale, rot = view.rot * Math.PI / 180, cos = Math.cos(rot), sin = Math.sin(rot);
  ctx.save();
  ctx.translate(w / 2, h / 2); ctx.rotate(-rot); ctx.scale(1 / scale, 1 / scale); ctx.translate(-view.ce, view.cn);
  ctx.fillStyle = ctx.strokeStyle = P.CHMGD;
  ctx.globalAlpha = 0.12; ctx.fill(plot.area); ctx.globalAlpha = 1;
  ctx.lineWidth = 1.5 * scale; ctx.stroke(plot.tangents);
  dash[0] = 5 * scale; dash[1] = 3 * scale; ctx.setLineDash(dash);
  ctx.lineWidth = scale; ctx.stroke(plot.rings);
  ctx.setLineDash(solid); ctx.lineWidth = 2 * scale; ctx.stroke(plot.track);
  ctx.restore();
  ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.strokeStyle = P.DEPDW; ctx.lineWidth = 3; ctx.lineJoin = 'round';
  for (const p of plot.points) {
    const dx = p.x - view.ce, dy = p.y + view.cn;
    const x = w / 2 + (dx * cos + dy * sin) / scale, y = h / 2 + (dy * cos - dx * sin) / scale;
    if (x < -80 || x > w || y < -25 || y > h + 25) continue;
    ctx.fillStyle = P.CHMGD;
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    // Put the two lines together on the side away from the first leg and own ship.
    const top = y + (plot.points[0].y > plot.points[3].y ? 18 : -20);
    ctx.fillStyle = P.UINFD;
    ctx.font = 'bold 12px sans-serif'; ctx.strokeText(p.label, x + 7, top); ctx.fillText(p.label, x + 7, top);
    ctx.font = '11px sans-serif'; ctx.strokeText(p.radius, x + 7, top + 12); ctx.fillText(p.radius, x + 7, top + 12);
  }
  ctx.restore();
}
