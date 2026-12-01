// Planned behaviour of the team colour-sorting conveyor, drawn in the colours of our Fusion 360 model.
// Green goes to the left box (flap 1), blue to the right box (flap 2), red rides to the end box.
{
  const cv = document.getElementById('conv');
  if (cv) {
  const ctx = cv.getContext('2d');
  const logEl = document.getElementById('conv-log');
  const autoBtn = document.getElementById('conv-auto');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const DW = 1000, DH = 420;                       // design units
  const BELT = {x0:70, x1:860, y0:166, y1:254};
  const FEED = 96, SENSOR = 300, SPEED = 72;
  const COL = {R:['#d8382e','#f0675d'], G:['#2f9e4e','#5cc779'], B:['#2563d9','#5b8ff0']};
  const NAME = {R:'RED', G:'GREEN', B:'BLUE'};
  const flaps = [
    {id:1, color:'G', px:540, py:258, closed:Math.PI, open:Math.PI*0.75, a:Math.PI, hitX:470, box:{x:420,y:36,w:150,h:96}},
    {id:2, color:'B', px:760, py:162, closed:Math.PI, open:Math.PI*1.25, a:Math.PI, hitX:690, box:{x:640,y:288,w:150,h:96}}
  ];
  const endBox = {x:872, y:150, w:106, h:120};
  const counts = {R:0, G:0, B:0};
  let cubes = [], queue = [], offset = 0, t = 0, auto = !reduce, sinceFeed = 9, visible = true, s = 1, ox = 0, oy = 0;

  const log = (msg) => {
    const li = document.createElement('li');
    li.textContent = t.toFixed(1) + ' s  ' + msg;
    logEl.prepend(li);
    while (logEl.children.length > 7) logEl.lastChild.remove();
  };
  const add = (c) => {
    if (cubes.some(k => k.state === 'belt' && k.x < FEED + 46)) return false;
    cubes.push({c, x:FEED, y:(BELT.y0+BELT.y1)/2, state:'belt', read:false, k:0});
    return true;
  };
  document.querySelectorAll('[data-cube]').forEach(b => b.addEventListener('click', () => {
    if (!add(b.dataset.cube)) log('feed busy, wait');
    if (!running) loop();
  }));
  autoBtn.addEventListener('click', () => { auto = !auto; autoBtn.setAttribute('aria-pressed', auto); autoBtn.textContent = auto ? 'Pause auto feed' : 'Start auto feed'; if (!running) loop(); });
  autoBtn.setAttribute('aria-pressed', auto); autoBtn.textContent = auto ? 'Pause auto feed' : 'Start auto feed';

  const resize = () => {
    const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
    cv.width = Math.round(r.width*d); cv.height = Math.round(r.height*d);
    s = Math.min(r.width/DW, r.height/DH); ox = (r.width - DW*s)/2; oy = (r.height - DH*s)/2;
    ctx.setTransform(d*s,0,0,d*s,d*ox,d*oy);
    draw();
  };
  const ro = new ResizeObserver(resize); ro.observe(cv);
  const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible && !running) loop(); }); io.observe(cv);

  const rr = (x,y,w,h,r,fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x,y,w,h,r); ctx.fill(); };

  function step(dt) {
    t += dt; offset = (offset + SPEED*dt) % 16; sinceFeed += dt;
    if (auto && sinceFeed > 1.7) { if (add('RGB'[Math.floor(Math.random()*3)])) sinceFeed = 0; }
    for (const k of cubes) {
      if (k.state === 'belt') {
        k.x += SPEED*dt;
        if (!k.read && k.x >= SENSOR) { k.read = true; queue.push(k); log('sensor ' + NAME[k.c] + ', queue ' + queue.map(q => q.c).join(' ')); }
        for (const f of flaps) if (k.c === f.color && k.x >= f.hitX && f.a !== f.closed) {
          k.state = 'divert'; k.from = [k.x, k.y]; k.f = f; k.k = 0; queue = queue.filter(q => q !== k);
          log('flap ' + f.id + ' pushes ' + NAME[k.c]);
        }
        if (k.x >= BELT.x1 - 6) { k.state = 'drop'; k.from = [k.x, k.y]; k.to = [endBox.x+endBox.w/2, endBox.y+endBox.h/2]; k.k = 0; queue = queue.filter(q => q !== k); }
      } else {
        k.k = Math.min(1, k.k + dt/0.7);
        const to = k.state === 'divert' ? [k.f.box.x+k.f.box.w/2 + 20, k.f.box.y+k.f.box.h/2] : k.to;
        const e = 1 - (1-k.k)**3;
        k.x = k.from[0] + (to[0]-k.from[0])*e; k.y = k.from[1] + (to[1]-k.from[1])*e;
        if (k.k >= 1) { k.done = true; counts[k.c]++; if (k.c === 'R') log('RED reached the end box'); }
      }
    }
    cubes = cubes.filter(k => !k.done);
    for (const f of flaps) {                       // open while a matching cube is approaching, close after it leaves
      const want = cubes.some(k => k.c === f.color && k.state === 'belt' && k.x > f.hitX - 150 && k.x < f.hitX + 10)
                || cubes.some(k => k.f === f && k.k < 0.5);
      const target = want ? f.open : f.closed;
      f.a += Math.sign(target - f.a) * Math.min(Math.abs(target - f.a), dt*4);
      if (want && !f.logged) { f.logged = true; log('flap ' + f.id + ' open (servo ' + f.id + ')'); }
      if (!want) f.logged = false;
    }
  }

  function draw() {
    ctx.clearRect(-ox/s, -oy/s, cv.width/s, cv.height/s);
    // boxes
    const box = (b, label, n, c) => {
      rr(b.x+5, b.y+7, b.w, b.h, 8, 'rgba(0,0,0,.12)');
      rr(b.x, b.y, b.w, b.h, 8, '#2a2b2f');
      rr(b.x+9, b.y+9, b.w-18, b.h-18, 4, '#3a3c41');
      ctx.fillStyle = c; ctx.fillRect(b.x+9, b.y+b.h-14, b.w-18, 5);
      ctx.fillStyle = '#f1f2f4'; ctx.font = '600 18px Archivo, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(label, b.x+16, b.y+30);
      ctx.font = '700 32px Archivo, sans-serif'; ctx.fillText(n, b.x+16, b.y+68);
    };
    box(flaps[0].box, 'Green box', counts.G, COL.G[0]);
    box(flaps[1].box, 'Blue box', counts.B, COL.B[0]);
    box(endBox, 'Red box', counts.R, COL.R[0]);
    // frame and belt
    rr(BELT.x0-22, BELT.y0-18, BELT.x1-BELT.x0+44, BELT.y1-BELT.y0+36, 22, 'rgba(0,0,0,.14)');
    rr(BELT.x0-26, BELT.y0-22, BELT.x1-BELT.x0+44, BELT.y1-BELT.y0+36, 22, '#1d1e21');
    ctx.save(); ctx.beginPath(); ctx.rect(BELT.x0, BELT.y0, BELT.x1-BELT.x0, BELT.y1-BELT.y0); ctx.clip();
    ctx.fillStyle = '#8f241d'; ctx.fillRect(BELT.x0, BELT.y0, BELT.x1-BELT.x0, BELT.y1-BELT.y0);
    for (let x = BELT.x0 - 16 + offset; x < BELT.x1; x += 16) {
      ctx.fillStyle = '#c9382e'; ctx.fillRect(x, BELT.y0, 13, BELT.y1-BELT.y0);
      ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(x, BELT.y0, 3, BELT.y1-BELT.y0);
    }
    ctx.restore();
    for (const x of [BELT.x0-6, BELT.x1+6]) { rr(x-9, BELT.y0-30, 18, BELT.y1-BELT.y0+60, 6, '#2b2c30'); }
    // sensor bridge
    rr(SENSOR-14, BELT.y0-34, 28, BELT.y1-BELT.y0+68, 5, '#2b2c30');
    const last = cubes.filter(k => k.read && k.x < SENSOR + 60).pop();
    ctx.fillStyle = last ? COL[last.c][1] : '#9aa3ad';
    ctx.beginPath(); ctx.arc(SENSOR, BELT.y0-18, 6, 0, 7); ctx.fill();
    // cubes
    for (const k of cubes) {
      const sz = k.state === 'belt' ? 34 : 34 - 8*k.k;
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(k.x - sz/2 + 4, k.y - sz/2 + 5, sz, sz);
      ctx.fillStyle = COL[k.c][0]; ctx.fillRect(k.x - sz/2, k.y - sz/2, sz, sz);
      ctx.fillStyle = COL[k.c][1]; ctx.fillRect(k.x - sz/2, k.y - sz/2, sz, 7);
    }
    // flaps on servos
    for (const f of flaps) {
      const L = 118, ex = f.px + Math.cos(f.a)*L, ey = f.py - Math.sin(f.a)*L;
      ctx.strokeStyle = '#e9ebee'; ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = '#55595f'; ctx.lineWidth = 2; ctx.stroke();
      rr(f.px-15, f.py-15, 30, 30, 5, '#16171a');
      ctx.fillStyle = '#e9ebee'; ctx.beginPath(); ctx.arc(f.px, f.py, 6, 0, 7); ctx.fill();
      ctx.fillStyle = '#6b7280'; ctx.font = '500 18px Archivo, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Servo ' + f.id, f.px + 34, f.py + (f.id === 1 ? 32 : -22));
    }
    ctx.fillStyle = '#6b7280'; ctx.textAlign = 'center'; ctx.font = '500 18px Archivo, sans-serif';
    ctx.fillText('Colour sensor', SENSOR, BELT.y1 + 54);
    ctx.fillText('Feed', FEED, BELT.y1 + 54);
    ctx.fillText('DC gear motor', BELT.x1 + 6, BELT.y1 + 54);
  }

  let running = false, last = 0;
  function loop() {
    running = true; last = performance.now();
    const f = (now) => {
      const dt = Math.min(0.05, (now - last)/1000); last = now;
      step(dt); draw();
      const busy = auto || cubes.length || flaps.some(x => x.a !== x.closed);
      if (visible && busy) requestAnimationFrame(f); else running = false;
    };
    requestAnimationFrame(f);
  }
  log('belt running');
  loop();
  }
}
