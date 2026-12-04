export function camera(location, width, height, left = 0) {
  const scale = height / location.height;
  const visible = width / scale, maxLeft = Math.max(0, location.width - visible);
  return { scale, maxLeft, left: Math.max(0, Math.min(maxLeft, left)), pad: Math.max(0, (width - location.width * scale) / 2) };
}

export function drawOrder(a, b) {
  return (a.layer ?? 0) - (b.layer ?? 0) || (a.depth ?? a.y) - (b.depth ?? b.y) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function inside(points, x, y) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = points[i], [c, d] = points[j];
    if (((b > y) !== (d > y)) && x < (c - a) * (y - b) / (d - b) + a) hit = !hit;
  }
  return hit;
}

export function hit(obj, worldX, worldY, tolerance=0) {
  const [u, v] = obj.anchor ?? [0.5, 1], angle = -(obj.rotation ?? 0) * Math.PI / 180;
  const dx = worldX - obj.x, dy = worldY - obj.y, s = obj.scale ?? 1;
  const x = (dx * Math.cos(angle) - dy * Math.sin(angle)) / s + u * obj.width;
  const y = (dx * Math.sin(angle) + dy * Math.cos(angle)) / s + v * obj.height;
  const r = obj.region ?? { x: 0, y: 0, width: obj.width, height: obj.height };
  const pad=tolerance/s;
  if(!r.polygon)return x>=r.x-pad && x<=r.x+r.width+pad && y>=r.y-pad && y<=r.y+r.height+pad;
  if(inside(r.polygon,x,y))return true;
  if(!pad)return false;
  return r.polygon.some(([a,b],i)=>{
    const [c,d]=r.polygon[(i+1)%r.polygon.length],dx=c-a,dy=d-b,len=dx*dx+dy*dy;
    const t=len?Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/len)):0;
    return Math.hypot(x-a-dx*t,y-b-dy*t)<=pad;
  });
}

export function pick(objects, enabled, cam, x, y, padding=0) {
  const wx = (x - cam.pad) / cam.scale + cam.left, wy = y / cam.scale;
  const rank=(a,b)=>(b.hitPriority??0)-(a.hitPriority??0)||drawOrder(b,a);
  const eligible=objects.filter(o=>enabled.includes(o.id));
  return eligible.filter(o=>hit(o,wx,wy)).sort(rank)[0]?.id ??
    (padding?eligible.filter(o=>hit(o,wx,wy,padding/cam.scale)).sort(rank)[0]?.id:undefined);
}
