// Browser model of my Robot_detect follow_human node.
// A pinhole camera on the robot turns the person's position into a YOLO-style bounding box,
// then the same proportional controller as follow_human.py turns the box into /cmd_vel,
// and the differential-drive equations from cmdvel_to_motorcommand.py turn that into wheel speeds.
{
  const sim = document.getElementById('sim'), cam = document.getElementById('cam');
  if (sim && cam) {
  const sx = sim.getContext('2d'), cx = cam.getContext('2d');
  const out = {area:document.getElementById('o-area'), err:document.getElementById('o-err'), v:document.getElementById('o-v'),
               w:document.getElementById('o-w'), wl:document.getElementById('o-wl'), wr:document.getElementById('o-wr'), log:document.getElementById('o-log')};

  // follow_human.py parameters
  const TARGET_AREA = 0.15, CENTER_X = 320, LIN_K = 0.3, ANG_K = 0.3, STOP_T = 0.03, PX_DEAD = 20;
  // cmdvel_to_motorcommand.py parameters
  const WHEEL_BASE = 0.29, WHEEL_R = 0.035;
  // camera and person model
  const IMG_W = 640, IMG_H = 480, FOV = 62 * Math.PI / 180, F = (IMG_W/2) / Math.tan(FOV/2);
  const CAM_H = 0.15, PERSON_H = 1.7, PERSON_W = 0.45;

  const st = {rx:-1.2, ry:-0.4, rth:0.25, px:1.4, py:0.6, v:0, w:0, box:null, trail:[], drag:false, paused:false};
  let W = 0, H = 0, ppm = 100, C = {};

  const probe = document.createElement('span'); probe.style.display = 'none'; document.body.appendChild(probe);
  const readColors = () => { for (const k of ['floor','floor-grid','floor-major','x','y','z','box','robot','ink','muted']) { probe.style.color = 'var(--'+k+')'; C[k] = getComputedStyle(probe).color; } };
  const fit = (c, ctx) => { const r = c.getBoundingClientRect(), d = devicePixelRatio || 1; c.width = Math.round(r.width*d); c.height = Math.round(r.height*d); ctx.setTransform(d,0,0,d,0,0); return r; };
  const resize = () => { const r = fit(sim, sx); W = r.width; H = r.height; ppm = Math.max(60, Math.min(150, W/6.5)); fit(cam, cx); readColors(); };
  const ro = new ResizeObserver(resize); ro.observe(sim); ro.observe(cam);
  const mo = new MutationObserver(readColors); mo.observe(document.documentElement, {attributes:true, attributeFilter:['data-theme','class']});

  const toScreen = (x, y) => [W/2 + x*ppm, H/2 - y*ppm];
  const toWorld = (X, Y) => [(X - W/2)/ppm, (H/2 - Y)/ppm];

  // drag the person
  const pick = (e) => { const r = sim.getBoundingClientRect(); return toWorld(e.clientX - r.left, e.clientY - r.top); };
  sim.addEventListener('pointerdown', e => { const [x,y] = pick(e); if (Math.hypot(x-st.px, y-st.py) < 0.5) { st.drag = true; sim.setPointerCapture(e.pointerId); } else { st.px = x; st.py = y; } });
  sim.addEventListener('pointermove', e => { if (st.drag) { [st.px, st.py] = pick(e); } });
  for (const ev of ['pointerup','pointercancel']) sim.addEventListener(ev, () => st.drag = false);
  sim.addEventListener('keydown', e => {
    const d = {ArrowUp:[0,.1], ArrowDown:[0,-.1], ArrowLeft:[-.1,0], ArrowRight:[.1,0]}[e.key];
    if (d) { e.preventDefault(); st.px += d[0]; st.py += d[1]; }
  });
  document.getElementById('f-reset').addEventListener('click', () => { Object.assign(st, {rx:-1.2, ry:-0.4, rth:0.25, px:1.4, py:0.6, trail:[]}); });
  const pauseBtn = document.getElementById('f-pause');
  pauseBtn.addEventListener('click', () => { st.paused = !st.paused; pauseBtn.textContent = st.paused ? 'Resume' : 'Pause'; pauseBtn.setAttribute('aria-pressed', st.paused); });

  // camera: project the person into a bounding box, clipped to the image like YOLO's output
  function detect() {
    const dx = st.px - st.rx, dy = st.py - st.ry;
    const fwd = dx*Math.cos(st.rth) + dy*Math.sin(st.rth);
    const left = -dx*Math.sin(st.rth) + dy*Math.cos(st.rth);
    if (fwd < 0.3) return null;
    const xc = CENTER_X - F * left / fwd, bw = F * PERSON_W / fwd;
    let x1 = xc - bw/2, x2 = xc + bw/2, y1 = IMG_H/2 - F*(PERSON_H - CAM_H)/fwd, y2 = IMG_H/2 + F*CAM_H/fwd;
    x1 = Math.max(0, x1); x2 = Math.min(IMG_W, x2); y1 = Math.max(0, y1); y2 = Math.min(IMG_H, y2);
    if (x2 - x1 < 8 || y2 - y1 < 8) return null;
    return {x1, y1, x2, y2, xc:(x1+x2)/2, w:x2-x1, h:y2-y1, raw:{xc, bw, fwd}};
  }

  // follow_human.py, line for line
  function control(box) {
    if (!box) return [0, 0, 'No human detected — stopping'];
    const area = (box.w * box.h) / (IMG_W * IMG_H), err = box.xc - CENTER_X;
    let w = Math.abs(err) > PX_DEAD ? -ANG_K * err : 0;
    const diff = TARGET_AREA - area;
    let v = Math.abs(diff) > STOP_T ? LIN_K * diff * 100 : 0;
    v = Math.max(Math.min(v, 0.3), -0.3); w = Math.max(Math.min(w, 0.6), -0.6);
    return [v, w, `Tracking human: area=${area.toFixed(3)}, err_x=${err.toFixed(1)}, v=${v.toFixed(2)}, w=${w.toFixed(2)}`, area, err];
  }

  const f2 = (n) => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(2);
  let acc = 0, lastMsg = '';
  function step(dt) {
    st.box = detect();
    acc += dt;
    if (acc >= 0.1) {                      // the detector publishes at about 10 Hz
      acc = 0;
      const [v, w, msg, area, err] = control(st.box);
      st.v = v; st.w = w;
      out.area.textContent = area === undefined ? '—' : area.toFixed(3);
      out.err.textContent = err === undefined ? '—' : err.toFixed(1) + ' px';
      out.v.textContent = f2(v) + ' m/s'; out.w.textContent = f2(w) + ' rad/s';
      out.wl.textContent = f2((v - WHEEL_BASE/2*w)/WHEEL_R) + ' rad/s';
      out.wr.textContent = f2((v + WHEEL_BASE/2*w)/WHEEL_R) + ' rad/s';
      if (msg !== lastMsg) { out.log.textContent = msg; lastMsg = msg; }
    }
    if (!st.paused) {
      st.rth += st.w*dt; st.rx += st.v*Math.cos(st.rth)*dt; st.ry += st.v*Math.sin(st.rth)*dt;
      const hw = W/2/ppm - 0.2, hh = H/2/ppm - 0.2;
      st.rx = Math.max(-hw, Math.min(hw, st.rx)); st.ry = Math.max(-hh, Math.min(hh, st.ry));
      const p = st.trail[st.trail.length-1];
      if (!p || Math.hypot(p[0]-st.rx, p[1]-st.ry) > 0.02) st.trail.push([st.rx, st.ry]);
      if (st.trail.length > 600) st.trail.shift();
    }
  }

  function drawTop() {
    sx.fillStyle = C.floor; sx.fillRect(0,0,W,H);
    const grid = (step, col, lw) => { sx.strokeStyle = col; sx.lineWidth = lw; sx.beginPath(); const s = step*ppm;
      for (let x = (W/2) % s; x < W; x += s) { sx.moveTo(x,0); sx.lineTo(x,H); }
      for (let y = (H/2) % s; y < H; y += s) { sx.moveTo(0,y); sx.lineTo(W,y); } sx.stroke(); };
    grid(0.25, C['floor-grid'], 1); grid(1, C['floor-major'], 1.2);
    // camera field of view
    const [RX, RY] = toScreen(st.rx, st.ry), L = 9*ppm;
    sx.fillStyle = C.z; sx.globalAlpha = 0.13; sx.beginPath(); sx.moveTo(RX, RY);
    sx.lineTo(RX + Math.cos(st.rth + FOV/2)*L, RY - Math.sin(st.rth + FOV/2)*L);
    sx.lineTo(RX + Math.cos(st.rth - FOV/2)*L, RY - Math.sin(st.rth - FOV/2)*L); sx.fill(); sx.globalAlpha = 1;
    // target distance ring: where the box area equals 0.15
    const dT = Math.sqrt((F*PERSON_W) * (F*PERSON_H) / (IMG_W*IMG_H*TARGET_AREA));
    const [PX, PY] = toScreen(st.px, st.py);
    sx.setLineDash([5,5]); sx.strokeStyle = C.muted; sx.lineWidth = 1; sx.beginPath(); sx.arc(PX, PY, dT*ppm, 0, 7); sx.stroke(); sx.setLineDash([]);
    // trail
    if (st.trail.length > 1) { sx.strokeStyle = C.z; sx.lineWidth = 2; sx.globalAlpha = .6; sx.beginPath();
      st.trail.forEach((p,i) => { const [X,Y] = toScreen(p[0], p[1]); i ? sx.lineTo(X,Y) : sx.moveTo(X,Y); }); sx.stroke(); sx.globalAlpha = 1; }
    // person, top view
    sx.fillStyle = 'rgba(0,0,0,.18)'; sx.beginPath(); sx.ellipse(PX+3, PY+4, .26*ppm, .16*ppm, 0, 0, 7); sx.fill();
    sx.fillStyle = '#3d5a80'; sx.beginPath(); sx.ellipse(PX, PY, .24*ppm, .14*ppm, 0, 0, 7); sx.fill();
    sx.fillStyle = '#e0b48a'; sx.beginPath(); sx.arc(PX, PY, .1*ppm, 0, 7); sx.fill();
    if (st.box) { sx.strokeStyle = C.box; sx.lineWidth = 2; sx.strokeRect(PX - .32*ppm, PY - .32*ppm, .64*ppm, .64*ppm); }
    // robot, 0.25 m long with two wheels and casters (robot_core.xacro)
    sx.save(); sx.translate(RX, RY); sx.rotate(-st.rth);
    const l = .25*ppm, w = .2*ppm;
    sx.fillStyle = 'rgba(0,0,0,.2)'; sx.fillRect(-l/2+3, -w/2+4, l, w);
    sx.fillStyle = C.robot; sx.fillRect(-l/2, -w/2, l, w);
    sx.fillStyle = '#111'; for (const s of [-1,1]) sx.fillRect(-.035*ppm, s*(w/2) - (s>0 ? 0 : .025*ppm), .07*ppm, .025*ppm);
    sx.fillStyle = '#8a9099'; sx.fillRect(l/2 - .05*ppm, -.025*ppm, .05*ppm, .05*ppm);  // camera
    sx.restore();
    for (const [a, col] of [[st.rth, C.x], [st.rth + Math.PI/2, C.y]]) { sx.strokeStyle = col; sx.lineWidth = 2.5; sx.beginPath(); sx.moveTo(RX,RY); sx.lineTo(RX + Math.cos(a)*.22*ppm, RY - Math.sin(a)*.22*ppm); sx.stroke(); }
    sx.fillStyle = C.ink; sx.font = '600 13px Archivo, sans-serif'; sx.textAlign = 'center';
    sx.fillText('Drag me', PX, PY + .45*ppm);
  }

  function drawCam() {
    const r = cam.getBoundingClientRect(), k = r.width / IMG_W;
    cx.fillStyle = '#c9ccd0'; cx.fillRect(0, 0, r.width, r.height/2);
    cx.fillStyle = '#9a9ea4'; cx.fillRect(0, r.height/2, r.width, r.height/2);
    const b = st.box;
    if (b) {
      const {xc, bw, fwd} = b.raw, top = IMG_H/2 - F*(PERSON_H - CAM_H)/fwd, bot = IMG_H/2 + F*CAM_H/fwd, hgt = bot - top;
      cx.save(); cx.scale(k, k); cx.beginPath(); cx.rect(0,0,IMG_W,IMG_H); cx.clip();
      cx.fillStyle = '#e0b48a'; cx.beginPath(); cx.arc(xc, top + hgt*0.07, hgt*0.065, 0, 7); cx.fill();
      cx.fillStyle = '#3d5a80'; cx.fillRect(xc - bw*0.45, top + hgt*0.14, bw*0.9, hgt*0.42);
      cx.fillStyle = '#2b3445'; cx.fillRect(xc - bw*0.33, top + hgt*0.56, bw*0.28, hgt*0.44); cx.fillRect(xc + bw*0.05, top + hgt*0.56, bw*0.28, hgt*0.44);
      cx.restore();
      cx.strokeStyle = C.box; cx.lineWidth = 2; cx.strokeRect(b.x1*k, b.y1*k, b.w*k, b.h*k);
      cx.fillStyle = C.box; cx.font = '600 12px Archivo, sans-serif'; const tw = cx.measureText('person').width + 10;
      cx.fillRect(b.x1*k, Math.max(0, b.y1*k - 18), tw, 18); cx.fillStyle = '#fff'; cx.textAlign = 'left'; cx.fillText('person', b.x1*k + 5, Math.max(0, b.y1*k - 18) + 13);
    }
    cx.strokeStyle = 'rgba(255,255,255,.55)'; cx.setLineDash([4,4]); cx.beginPath(); cx.moveTo(r.width/2, 0); cx.lineTo(r.width/2, r.height); cx.stroke(); cx.setLineDash([]);
  }

  let last = performance.now(), visible = true;
  const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; }); io.observe(sim);
  const loop = (now) => { const dt = Math.min(0.05, (now - last)/1000); last = now; if (visible && W) { step(dt); drawTop(); drawCam(); } requestAnimationFrame(loop); };
  readColors(); requestAnimationFrame(loop);
  }
}
