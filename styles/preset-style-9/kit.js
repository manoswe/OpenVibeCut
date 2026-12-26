/* Field Notes kit. The take is split into layers that stand at different depths, and one virtual camera moves through them.
 * Everything is drawn as a pure function of time, so any frame can be sought.
 *
 *   FIELD.build(document.getElementById('field'), timeline, {
 *     duration, accent, head: [x, y, r],       // middle of the face and half the height of the head, in take pixels
 *     camera: [{ t, zoom, x, y, yaw, roll, by }],   // by: 'cut' | 'whip' | 'push' | 'glide' ; x, y = the point it looks at
 *     light:  [{ t, room, blur, colour }],     // room 0 (black) to 1 (as filmed); blur in px; colour 0 to 1
 *     things: [{ use: 'word', from, to, ... }],
 *   });
 *   FIELD.define('name', (k, thing) => (t, p) => { ... });     // something drawn for this video
 *
 * Times are video seconds: the moment the word is said. */
(() => {
  const W = 1080, H = 1920, D = 1800, EDGE = 160, ROOM = -700, INK = '#fff8ee';
  const CSS = `
  @font-face { font-family:'Archivo Field'; src:url('assets/fonts/archivo-latin-wdth-normal.woff2') format('woff2'); font-weight:100 900; font-stretch:62% 125%; }
  #field, #field .fl { position:absolute; left:0; top:0; width:${W}px; height:${H}px; overflow:hidden; pointer-events:none; }
  #field { background:#0b0908; font-family:'Archivo Field',sans-serif; color:${INK}; }
  #field .plane, #field #front-take { position:absolute; left:0; top:0; transform-origin:0 0; max-width:none; }
  #field #front-take, #field #front-take video { width:${W}px; height:${H}px; }
  #field .free { position:absolute; left:0; top:0; transform-origin:0 0; will-change:transform; }
  #field .word { white-space:nowrap; font-weight:900; line-height:1; letter-spacing:-.035em; }
  #field canvas, #field svg { position:absolute; left:0; top:0; overflow:visible; }
  #field .shade { background:linear-gradient(transparent 50%, rgba(8,5,3,.42) 74%, rgba(8,5,3,.5)); }
  #field .edge { background:radial-gradient(120% 90% at 50% 42%, transparent 52%, rgba(8,5,3,.55)); }
  #field .grain { inset:-200px; width:auto; height:auto; opacity:.11; mix-blend-mode:overlay; }`;

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, p) => a + (b - a) * p;
  const EASE = {
    out: (p) => (p >= 1 ? 1 : 1 - 2 ** (-10 * p)),                                        // arrives
    move: (p) => (p < 0.5 ? 16 * p ** 5 : 1 - (-2 * p + 2) ** 5 / 2),                      // changes place
    glide: (p) => 0.5 - Math.cos(Math.PI * p) / 2,
    in: (p) => p ** 3,                                                                    // leaves
  };
  const run = (t, at, long, ease = 'out') => EASE[ease](clamp((t - at) / long));
  const el = (parent, cls, html = '', tag = 'div') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; parent.appendChild(e); return e; };
  const safe = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const rgba = (hex, a) => `rgba(${hex.slice(1).match(/../g).map((c) => parseInt(c, 16)).join(',')},${a})`;

  // How long each kind of move takes, and how it feels. `whip` smears; `push` creeps until the next move.
  const MOVES = { cut: [0, 'out'], whip: [0.42, 'move'], glide: [1.1, 'move'], push: [0, 'glide'] };

  /** The camera at time t. A push fills the time up to its own `t`; the other moves start just before it. */
  function cameraAt(keys, t) {
    let now = { zoom: 1, x: 540, y: 960, yaw: 0, roll: 0, ...keys[0] };
    for (let i = 1; i < keys.length; i++) {
      const k = { ...now, ...keys[i] }, by = keys[i].by ?? 'glide', [long, ease] = MOVES[by];
      const start = by === 'push' ? keys[i - 1].t + (MOVES[keys[i - 1].by]?.[0] ?? 0) * 0.5 : k.t - long * 0.5;
      const p = by === 'cut' ? +(t >= k.t) : run(t, start, by === 'push' ? Math.max(0.01, k.t - start) : long, ease);
      if (p <= 0) break;
      for (const f of ['zoom', 'x', 'y', 'yaw', 'roll']) now[f] = mix(now[f], k[f], p);
    }
    // A held breath: no tripod shot in the edit is ever perfectly still.
    now = { ...now, x: now.x + Math.sin(t * 1.1) * 4 + Math.sin(t * 2.3) * 2, y: now.y + Math.cos(t * 0.9) * 4, roll: now.roll + Math.sin(t * 0.7) * 0.12 };
    // The speaker's own picture ends at the edge of the frame, so the camera never looks past it.
    if (now.zoom >= 1) { const x = 540 - 540 / now.zoom, y = 960 - 960 / now.zoom; now.x = clamp(now.x, 540 - x, 540 + x); now.y = clamp(now.y, 960 - y, 960 + y); }
    return now;
  }
  /** Where a point of the scene lands on screen. z is towards the viewer; 0 is the speaker. */
  function project(cam, x, y, z = 0) {
    const s = D / Math.max(200, D / cam.zoom - z), turn = Math.sin((cam.yaw * Math.PI) / 180) * z;
    return { x: 540 + (x - cam.x + turn) * s, y: 960 + (y - cam.y) * s, s };
  }
  const steps = (keys, t, long = 0.35) => keys.slice(1).reduce((now, k) => { const p = run(t, k.t - 0.06, k.over ?? long, 'glide'); return p <= 0 ? now : { room: mix(now.room, k.room ?? now.room, p), blur: mix(now.blur, k.blur ?? now.blur, p), colour: mix(now.colour, k.colour ?? now.colour, p) }; }, { room: 1, blur: 0, colour: 1, ...keys[0] });

  const THINGS = {
    /** One huge word standing behind the speaker. It opens from condensed to as wide as the frame.
     *  { text, y, width, colour, z, wdth } : y is the middle of the letters. */
    word(k, d) {
      const box = el(k.back, 'free word', safe(d.text)), z = d.z ?? -260, wide = d.wdth ?? 100;
      Object.assign(box.style, { color: d.colour === 'accent' ? k.accent : d.colour ?? INK, fontSize: '200px' });
      const letters = d.text.length;
      return (t, p) => {
        const a = run(t, d.from, 0.7), stretch = mix(62, wide, a);
        box.style.fontStretch = `${stretch}%`;
        const size = 200 * ((d.width ?? 1000) / (box.offsetWidth || letters * 110)), at = k.level(d.y, z), rest = (D - z) / D, s = at.s * rest * (size / 200) * mix(0.86, 1, a);
        const w = box.offsetWidth, h = 200;
        box.style.opacity = clamp((t - d.from) / 0.12) * (1 - p.out);
        box.style.transform = `translate(${at.x - (w * s) / 2}px, ${at.y - (h * s) / 2 + (1 - a) * 260}px) scale(${s})`;
        box.style.filter = a < 0.98 ? `blur(${(1 - a) * 12}px)` : 'none';
      };
    },
    /** The word said, repeated up the wall behind the speaker, rows sliding against each other. One row is lit. { text, lit, rows } */
    wall(k, d) {
      const rows = Array.from({ length: d.rows ?? 9 }, () => el(k.back, 'free word', safe(d.text))), lit = d.lit ?? 1, gap = d.gap ?? 172;
      rows.forEach((r, i) => Object.assign(r.style, { fontSize: '200px', fontStretch: '62%', color: i === lit ? k.accent : INK }));
      return (t, p) => rows.forEach((r, i) => {
        const a = run(t, d.from + Math.abs(i - lit) * 0.045, 0.7), way = i % 2 ? 1 : -1, z = -320, at = k.at(540 + way * ((1 - a) * 1500 + (i === lit ? 0 : (t - d.from) * 26 - 30)), (d.y ?? 150) + i * gap, z);
        if (i === lit) at.x = k.level(0, z).x;
        const w = r.offsetWidth || 900, s = at.s * ((D - z) / D) * ((d.width ?? 1010) / w);
        r.style.opacity = (i === lit ? 1 : 0.13) * (1 - p.out);
        r.style.transform = `translate(${at.x - (w * s) / 2}px, ${at.y - 100 * s}px) scale(${s})`;
      });
    },
    /** A ring lying around the speaker, passing behind the shoulders and in front of the chest, and what travels on it.
     *  { y, r, items: [{ image or svg, size, at, angle, lift }] } : angle 90 is nearest the viewer, 270 is behind them. */
    orbit(k, d) {
      const R = d.r ?? 470, y = d.y ?? 1130, tilt = d.tilt ?? 0.2, spin = d.spin ?? 16;
      const pens = [k.back, k.front].map((l) => { const c = el(l, '', '', 'canvas'); c.width = W; c.height = H; return c.getContext('2d'); });
      const items = (d.items ?? []).map((item) => ({ ...item, nodes: [k.back, k.front].map((l) => el(l, 'free', item.svg ?? `<img src="${safe(item.image)}" alt="" style="display:block;width:${item.size}px">`)) }));
      const spot = (deg) => { const a = (deg * Math.PI) / 180, z = Math.sin(a) * R; return { x: 540 + Math.cos(a) * R, y: y + z * tilt, z }; };
      return (t, p) => {
        pens.forEach((g) => g.clearRect(0, 0, W, H));
        const drawn = run(t, d.from, 1.1), turn = (t - d.from) * spin, n = 180;
        for (let i = 0; i < n * drawn; i++) {
          const s = spot(250 - (i * 360) / n + turn * 0.6), long = i % 15 === 0, at = k.at(s.x, s.y, s.z), foot = k.at(s.x, s.y - (long ? 34 : 14), s.z), g = pens[+(s.z > 0)];
          g.globalAlpha = (long ? 1 : 0.55) * (1 - p.out) * mix(0.45, 1, (s.z + R) / (2 * R));
          g.strokeStyle = long ? k.accent : INK; g.lineWidth = (long ? 6 : 2.6) * at.s;
          g.beginPath(); g.moveTo(at.x, at.y); g.lineTo(foot.x, foot.y); g.stroke();
        }
        for (const item of items) {
          const a = run(t, item.at - 0.25, 1.15), here = t >= item.at - 0.25, s = spot(item.angle - (1 - a) * (item.sweep ?? 210) + (t - item.at) * spin * 0.8), at = k.at(s.x, s.y - (item.lift ?? 0), s.z), soft = clamp(-s.z / R) * 7;
          item.nodes.forEach((node, side) => {
            const seen = here && side === +(s.z > 0);
            node.style.opacity = seen ? clamp((t - item.at + 0.25) / 0.1) * (1 - p.out) : 0;
            if (!seen) return;
            const w = item.size, h = node.offsetHeight || w, tip = (item.tip ?? 0) + (1 - a) * -38 + Math.sin(t * 1.4 + item.angle) * 2.5;
            node.style.transform = `translate(${at.x}px, ${at.y}px) scale(${at.s * mix(0.5, 1, a)}) rotate(${tip}deg) translate(${-w / 2}px, ${-h / 2}px)`;
            node.style.filter = `blur(${soft}px) drop-shadow(0 34px 26px rgba(0,0,0,.5))`;
          });
        }
      };
    },
    /** Sixty marks round the head, lit one after another: time, a count, a limit. { r, fill: [start, end], x, y } */
    dial(k, d) {
      const c = el(k.back, '', '', 'canvas'), g = c.getContext('2d'); c.width = W; c.height = H;
      const [hx, hy] = k.head, R = d.r ?? 440, [a, b] = d.fill ?? [d.from, d.to], z = -200;
      return (t, p) => {
        g.clearRect(0, 0, W, H);
        const on = clamp((t - a) / (b - a)) * 60, open = run(t, d.from, 0.8);
        for (let i = 0; i < 60; i++) {
          const deg = ((i * 6 - 90 + (1 - open) * -70) * Math.PI) / 180, big = i % 5 === 0, lit = i < on, fresh = lit ? clamp(1 - (on - i) / 7) : 0, r = R * mix(0.7, 1, open), long = (big ? 74 : 44) + fresh * 46;
          const from = k.at(hx + Math.cos(deg) * r, hy + Math.sin(deg) * r, z), to = k.at(hx + Math.cos(deg) * (r + long), hy + Math.sin(deg) * (r + long), z);
          g.globalAlpha = open * (1 - p.out) * (lit ? 1 : 0.28); g.strokeStyle = lit ? k.accent : INK; g.lineWidth = (big ? 15 : 9) * from.s; g.lineCap = 'butt';
          g.beginPath(); g.moveTo(from.x, from.y); g.lineTo(to.x, to.y); g.stroke();
        }
      };
    },
    /** The room closes to a window on a bright page and the head breaks out of its top edge. Measuring lines draw along its sides.
     *  { word, across, down } : the times the two lines draw. The rest is done by the camera, at a zoom of about 0.8. */
    window(k, d) {
      const word = d.word && el(k.back, 'free word', safe(d.word)), svg = el(k.front, 'fl', `<svg width="${W}" height="${H}"></svg>`).firstChild, NS = 'http://www.w3.org/2000/svg';
      if (word) Object.assign(word.style, { fontSize: '200px', color: '#16110d', fontStretch: '125%' });
      const line = () => { const l = document.createElementNS(NS, 'path'); l.setAttribute('fill', 'none'); l.setAttribute('stroke', k.accent); l.setAttribute('stroke-width', 7); svg.appendChild(l); return l; };
      const across = line(), down = line();
      return (t, p) => {
        const w = k.win, a = run(t, (d.across ?? d.from) - 0.1, 0.7), b = run(t, (d.down ?? d.from + 0.5) - 0.1, 0.7), y = w.bottom + 46, x = w.right + 46, wide = (w.right - w.left) * a, tall = (w.bottom - w.top) * b;
        svg.style.opacity = (1 - p.out) * +(w.p > 0.6);
        across.setAttribute('d', a > 0.01 ? `M${w.left} ${y - 20}v40M${w.left} ${y}h${wide}m0 -20v40` : ''); down.setAttribute('d', b > 0.01 ? `M${x - 20} ${w.bottom}h40M${x} ${w.bottom}v${-tall}m-20 0h40` : '');
        if (!word) return;
        const q = run(t, d.at ?? d.from, 0.7), size = (d.width ?? 980) / (word.offsetWidth || 900), h = 200 * size;
        word.style.opacity = clamp((t - (d.at ?? d.from)) / 0.1) * (1 - p.out);
        word.style.transform = `translate(${540 - (word.offsetWidth * size) / 2}px, ${(d.y ?? 330) - h / 2 + (1 - q) * 240}px) scale(${size})`;
      };
    },
    /** Something drawn for this video, over the speaker. { html, x, y, z, move(t, node) } */
    piece(k, d) {
      const box = el(d.behind ? k.back : k.front, 'free', d.html);
      return (t, p) => {
        const at = k.at(d.x ?? 540, d.y ?? 1100, d.z ?? 160);
        box.style.opacity = 1 - p.out;
        box.style.transform = `translate(${at.x}px, ${at.y}px) scale(${at.s})`;
        d.move?.(t, box, k, p);
      };
    },
  };

  function build(root, tl, spec) {
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    const { accent = '#ff5a24', page = '#efe6d8', head = [540, 620, 300] } = spec, take = document.getElementById('front-take');
    const paper = el(root, 'fl'), room = el(root, 'fl', `<img class="plane" src="assets/plate.jpg" alt="" style="width:${W + 2 * EDGE}px">`), glow = el(root, 'fl'), back = el(root, 'fl'), who = el(root, 'fl'), shade = el(root, 'fl shade'), front = el(root, 'fl'), edge = el(root, 'fl edge');
    const grain = el(root, 'fl grain', '<svg width="1500" height="2400"><filter id="fg"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="4"/><feColorMatrix type="saturate" values="0"/></filter><rect width="1500" height="2400" filter="url(#fg)"/></svg>');
    const smear = el(root, '', '<svg width="0" height="0"><filter id="fsmear" color-interpolation-filters="sRGB" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="0 0"/></filter></svg>').querySelector('feGaussianBlur');
    who.appendChild(take); paper.style.background = page;
    const plane = room.firstChild, k = { back, front, accent, head, el, run, mix, clamp, ink: INK, win: { p: 0 } };
    const win = spec.things.find((d) => d.use === 'window'), light = spec.light ?? [{ t: 0 }];
    const things = spec.things.map((d) => { if (!THINGS[d.use]) throw new Error(`Field Notes: nothing called "${d.use}"`); return { ...d, draw: THINGS[d.use](k, d) }; });

    const draw = (t) => {
      const cam = cameraAt(spec.camera, t), was = cameraAt(spec.camera, t - 1 / 60), next = cameraAt(spec.camera, t + 1 / 60), l = steps(light, t);
      k.cam = cam; k.at = (x, y, z) => project(cam, x, y, z);
      k.level = (y, z) => { const at = project(cam, 540, y, z); return { ...at, x: 540 + (at.x - 540) * 0.35 }; }; // words fill the frame, so they turn less
      const cut = spec.camera.some((c) => c.by === 'cut' && Math.abs(c.t - t) < 1 / 50);
      const sx = cut ? 0 : Math.abs(next.x - was.x) * cam.zoom, sy = cut ? 0 : Math.abs(next.y - was.y) * cam.zoom, rush = cut ? 0 : Math.abs(next.zoom - was.zoom) * 60;
      const bx = clamp(sx * 0.2 + rush * 0.1, 0, 9), by = clamp(sy * 0.2 + rush * 0.1, 0, 9), moving = bx + by > 2.2;
      if (moving) smear.setAttribute('stdDeviation', `${bx.toFixed(2)} ${by.toFixed(2)}`);

      const p0 = project(cam, 0, 0, 0), rest = (D - ROOM) / D, r0 = project(cam, 540 - (540 + EDGE) * rest, 960 - (960 + EDGE) * rest, ROOM);
      take.style.transform = `translate(${p0.x}px, ${p0.y}px) scale(${p0.s})`;
      plane.style.transform = `translate(${r0.x}px, ${r0.y}px) scale(${r0.s * rest})`;

      const wp = win ? run(t, win.from - 0.22, 0.6, 'move') * (1 - run(t, win.to - 0.22, 0.5, 'move')) : 0;
      const box = { p: wp, left: Math.max(0, p0.x) * wp, right: mix(W, Math.min(W, p0.x + W * p0.s), wp), top: (win?.top ?? 520) * wp, bottom: mix(H, win?.bottom ?? 1500, wp) };
      k.win = box; paper.style.opacity = +(wp > 0.002);
      room.style.clipPath = wp ? `inset(${box.top}px ${W - box.right}px ${H - box.bottom}px ${box.left}px)` : 'none';
      who.style.clipPath = wp ? `inset(0 ${W - box.right}px ${H - box.bottom}px ${box.left}px)` : 'none';
      if (wp) { // the window is the take's own frame, so the room is laid exactly under it
        const s = p0.s; const f = mix(r0.s * rest, s, wp);
        plane.style.transform = `translate(${mix(r0.x, p0.x - EDGE * s, wp)}px, ${mix(r0.y, p0.y - EDGE * s, wp)}px) scale(${f})`;
      }
      const lit = mix(l.room, 1, wp), soft = l.blur * (1 - wp);
      plane.style.filter = `brightness(${lit}) saturate(${mix(0.35, 1, l.colour)}) blur(${(soft + (moving ? Math.max(bx, by) * 0.5 : 0)) / (r0.s * rest)}px)`;
      const [hx, hy] = [k.at(head[0], head[1], -300).x, k.at(head[0], head[1], -300).y];
      glow.style.background = `radial-gradient(760px 900px at ${hx}px ${hy}px, ${rgba(accent, 0.44)}, transparent 75%)`;
      glow.style.opacity = clamp((0.62 - lit) * 2) * (1 - wp);
      take.style.filter = `${moving ? 'url(#fsmear) ' : ''}contrast(${mix(1.05, 1.12, 1 - lit)}) saturate(${mix(0.8, 1.02, l.colour)}) brightness(${mix(0.93, 1.02, lit)})`;
      who.style.filter = wp > 0.5 ? 'none' : 'drop-shadow(0 0 30px rgba(0,0,0,.45))';
      for (const thing of things) {
        const p = { out: thing.to >= spec.duration ? 0 : run(t, thing.to - (thing.leave ?? 0.18), thing.leave ?? 0.18, 'in') }, seen = t >= thing.from - 0.3 && t < thing.to;
        thing.draw(seen ? t : -1, seen ? p : { out: 1 });
      }
      shade.style.opacity = 1 - wp; edge.style.opacity = 1 - wp;
      for (const layer of [room, glow, back, who, front]) layer.style.transform = `rotate(${cam.roll * (1 - wp)}deg) scale(${1 + Math.abs(cam.roll * (1 - wp)) * 0.018})`;
      const tick = Math.floor(t * 15);
      grain.style.transform = `translate(${(tick * 73) % 190}px, ${(tick * 131) % 190}px)`;
    };
    const clock = { t: 0 };
    tl.to(clock, { t: spec.duration, duration: spec.duration, ease: 'none', onUpdate: () => draw(clock.t) }, 0);
    document.fonts.load("900 200px 'Archivo Field'").then(() => draw(clock.t));
    draw(0);
  }

  window.FIELD = { build, define: (name, make) => { THINGS[name] = make; }, things: () => Object.keys(THINGS) };
})();
