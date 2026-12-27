// Graphics for short clips. The recording is never swapped for a slide: it closes to a window, the graphic builds in the room
// that opens above it, and the window opens to the whole frame again. The room takes its light from the footage or from the style.
// Colours and type come from the clip's own style. Loaded before runtime.js, which hands these its helpers.
// A frame is 1280 units tall; every one is a pure function of time. Nothing here invents content.
(() => {
  window.RVFX_CLIP = (kit) => {
    const { ramp, clamp, mk } = kit;
    const SANS = '"Inter Variable", Inter, "Helvetica Neue", Arial, sans-serif', SERIF = '"Instrument Serif", "Times New Roman", serif', WIDE = '"Archivo Variable", "Arial Black", sans-serif';
    const expo = (p) => (p >= 1 ? 1 : 1 - 2 ** (-10 * clamp(p))), both = (p) => { p = clamp(p); return p < 0.5 ? 8 * p ** 4 : 1 - (-2 * p + 2) ** 4 / 2; }, mixed = (a, b, p) => a + (b - a) * p;
    const LABEL = ['500', SANS, -0.03];
    /** One entry for each clip style: the room, how a figure is set, and the one lit colour. `room` is a colour, or the footage itself out of focus. */
    const SKINS = {
      'editors-cut': { room: '#030402', light: [[0.08, 1.02, 0.85, 'rgba(132,220,20,.62)'], [1.05, 0.5, 0.6, 'rgba(120,200,20,.2)']], lit: ['#EEF79A', '#D8FC44', '#AEFC1C'], glow: 'rgba(156,255,26,.55)', figure: ['italic 400', SERIF, -0.02, 1.22, 0.022], label: LABEL },
      'night-class': { room: 0.3, light: [[0.5, 0.1, 0.9, 'rgba(232,150,52,.2)']], lit: ['#FFE3A8', '#F5B04A', '#E8892B'], glow: 'rgba(245,150,40,.5)', figure: ['italic 400', SERIF, -0.02, 1.22, 0.02], label: LABEL },
      'field-notes': { room: 0.34, light: [], lit: ['#ff6a30', '#ff5a24', '#ff4d14'], glow: '', figure: ['850 expanded', WIDE, -0.045, 0.8, 0], label: ['600', SANS, -0.03], melt: true, ticks: true },
      'soft-focus': { room: 0.6, light: [], lit: ['#ffffff', '#ffffff', '#ffffff'], glow: '', figure: ['800', SANS, -0.065, 0.96, 0], label: ['400', SANS, -0.03], melt: true },
      'studio-gold': { room: '#070503', light: [[0.5, 0.32, 0.75, 'rgba(255,184,0,.17)']], lit: ['#FFE27A', '#FFC81A', '#FFB300'], glow: 'rgba(255,190,20,.5)', figure: ['800', SANS, -0.06, 0.94, 0], label: LABEL },
    };
    const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x).split('|').map((s) => s.trim()));
    /** The second an entry arrives: its own when it was given one, else in turn. */
    const due = (given, i, first = 0.55, gap = 0.6) => (given !== undefined && given !== '' && Number.isFinite(Number(given)) ? Math.max(0.3, Number(given)) : first + i * gap);

    const face = (g, px, [weight, family, tight]) => { const wide = weight.endsWith('expanded'); g.font = `${wide ? weight.split(' ')[0] : weight} ${px}px ${family}`; g.fontStretch = wide ? 'expanded' : 'normal'; g.letterSpacing = `${tight * px}px`; };
    const width = (g, s, px, type) => { g.save(); face(g, px, type); const w = g.measureText(s).width; g.restore(); return w; };
    /** Words that come into focus as they rise. `lit` sets them in the style's light, else white. */
    function put(g, e, skin, s, x, y, px, type, { lit = false, align = 'left', max = 0, alpha = 1, p = 1, colour = '#fff' } = {}) {
      if (p <= 0 || alpha <= 0) return { wide: 0, px };
      if (max) px = Math.min(px, (px * max) / Math.max(1, width(g, s, px, type)));
      const wide = width(g, s, px, type), q = expo(p);
      g.save(); face(g, px, type); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
      g.translate(align === 'center' ? x - wide / 2 : align === 'right' ? x - wide : x, y + (1 - q) * px * 0.32);
      g.globalAlpha *= alpha * clamp(p * 3);
      if (q < 0.97) g.filter = `blur(${(1 - q) * 14 * e.px}px)`;
      let fill = colour;
      if (lit) { fill = g.createLinearGradient(0, -px * 0.74, 0, px * 0.12); skin.lit.forEach((c, i) => fill.addColorStop(i / 2, c)); }
      const strokes = type[4] ? px * type[4] : 0;
      const ink = () => { g.fillStyle = fill; g.fillText(s, 0, 0); if (strokes) { g.strokeStyle = fill; g.lineWidth = strokes; g.lineJoin = 'round'; g.strokeText(s, 0, 0); } };
      if (lit && skin.glow) { g.save(); g.shadowColor = skin.glow; g.shadowBlur = px * 0.42 * e.px; ink(); g.restore(); }
      ink(); g.restore();
      return { wide, px };
    }
    function rows(g, s, px, type, max, most = 3) {
      g.save(); face(g, px, type);
      const lines = [''];
      for (const w of String(s).split(/\s+/)) { const next = `${lines.at(-1)} ${w}`.trim(); if (g.measureText(next).width > max && lines.at(-1)) lines.push(w); else lines[lines.length - 1] = next; }
      // The same number of lines, as even as they go, so no word is left alone on the last one.
      for (let room = max * 0.96; lines.length > 1 && lines.length <= most && room > max * 0.5; room -= max * 0.04) {
        const next = [''];
        for (const w of String(s).split(/\s+/)) { const longer = `${next.at(-1)} ${w}`.trim(); if (g.measureText(longer).width > room && next.at(-1)) next.push(w); else next[next.length - 1] = longer; }
        if (next.length > lines.length) break;
        lines.splice(0, lines.length, ...next);
      }
      g.restore();
      return lines.slice(0, most);
    }
    /** "Up to 80x" as what stands before the figure, the figure and what follows it. A range counts by its last figure. */
    function figure(s) {
      const m = /^(.*?)(\d[\d,]*(?:\.\d+)?)([^\d]*)$/.exec(String(s ?? ''));
      return m ? { before: m[1], n: Number(m[2].replaceAll(',', '')), places: (m[2].split('.')[1] ?? '').length, commas: m[2].includes(','), after: m[3] } : null;
    }
    function counted(s, p) {
      const f = figure(s);
      if (!f || p >= 1 || /\d/.test(f.before)) return String(s);
      const n = (f.n * p).toFixed(f.places);
      return f.before + (f.commas ? Number(n).toLocaleString('en-US') : n) + f.after;
    }

    /** Where things go. `box` is the graphic's, `speaker` the window; the captions run between the two. */
    function plan(e, skin) {
      const wide = e.W > 1280, full = /^(yes|full|whole)/i.test(String(e.c.full ?? ''));
      if (full) return { wide, box: wide ? [e.W * 0.14, 190, e.W * 0.72, 760] : [52, 190, 616, 620], speaker: null, big: 1.12 };
      if (wide) return { wide, box: [110, 230, e.W * 0.5 - 200, 720], speaker: skin.melt ? [e.W * 0.46, 0, e.W * 0.54, 1280, 0] : [e.W * 0.54, 150, e.W * 0.42, 980, 44], big: 1.3 };
      return { wide, box: [48, 92, 624, 428], speaker: skin.melt ? [0, 560, e.W, 720, 0] : [32, 690, e.W - 64, 562, 46], big: 1 };
    }

    /** The room the graphic stands in: a colour, or the footage thrown far out of focus and turned down, with the style's light in it. */
    let small;
    function room(g, e, skin, v) {
      if (typeof skin.room === 'number' && v) {
        small ??= mk(24, 42); small.width = Math.round((24 * e.W) / 720); const s = small.getContext('2d');
        s.filter = 'blur(2px) saturate(1.25)'; s.drawImage(v.image, ...v.whole, -2, -2, small.width + 4, 46); s.filter = 'none';
        g.fillStyle = '#060607'; g.fillRect(0, 0, e.W, 1280);
        g.save(); g.globalAlpha *= skin.room; g.imageSmoothingQuality = 'high'; g.filter = `blur(${26 * e.px}px)`; g.drawImage(small, -60, -60, e.W + 120, 1400); g.restore();
      } else { g.fillStyle = typeof skin.room === 'string' ? skin.room : '#0a0a0b'; g.fillRect(0, 0, e.W, 1280); }
      // The light drifts a little, so the room is never a still.
      for (const [x, y, r, colour] of skin.light) {
        const cx = (x + 0.03 * Math.sin(e.t * 0.7)) * e.W, cy = y * 1280 + 14 * Math.cos(e.t * 0.6), k = g.createRadialGradient(cx, cy, 0, cx, cy, r * 900);
        k.addColorStop(0, colour); k.addColorStop(1, colour.replace(/[\d.]+\)$/, '0)')); g.fillStyle = k; g.fillRect(0, 0, e.W, 1280);
      }
    }

    /** The recording: the part of it on screen now, and the part its window shows, close on the face. */
    function footage(e, [, , w, h]) {
      const image = e.video ?? e.base, vw = image?.videoWidth || image?.naturalWidth || image?.width, vh = image?.videoHeight || image?.naturalHeight || image?.height;
      if (!vw) return null;
      const from = e.video && e.view ? e.view : [0, 0, vw, vh], [fx, fy] = e.video && e.face ? e.face : e.video ? [0.5, 0.35] : [e.head.x / e.W, (e.head.y + 60) / 1280];
      const n = e.aim ? Math.max(w / vw, h / vh, (w * e.aim[2]) / vw) : Math.max(w / vw, h / vh) * (e.video && vw > vh ? 1.22 : 1), sw = w / n, sh = h / n, [cx, cy] = e.aim ?? [fx, fy + 0.04];
      return { image, whole: from, close: [clamp(cx * vw - sw / 2, 0, vw - sw), clamp(cy * vh - sh * (e.aim ? 0.5 : 0.42), 0, vh - sh), sw, sh] };
    }
    let sheet;
    function speaker(g, e, skin, v, to, p) {
      const [x, y, w, h, r] = to.map((n, i) => mixed([0, 0, e.W, 1280, 0][i], n, p)), src = v.close.map((n, i) => mixed(v.whole[i], n, p));
      if (!skin.melt) {
        g.save(); g.beginPath(); g.roundRect(x, y, w, h, r); g.clip(); if (e.grade) g.filter = e.grade; g.drawImage(v.image, ...src, x, y, w, h); g.restore();
        return;
      }
      // No window: the picture's upper edge melts into the room.
      sheet ??= mk(1, 1); sheet.width = Math.round(w * e.px); sheet.height = Math.round(h * e.px);
      const s = sheet.getContext('2d'); if (e.grade) s.filter = e.grade; s.drawImage(v.image, ...src, 0, 0, sheet.width, sheet.height); s.filter = 'none';
      const wide = e.W > 1280, k = wide ? s.createLinearGradient(0, 0, sheet.width * 0.3, 0) : s.createLinearGradient(0, 0, 0, sheet.height * 0.3);
      k.addColorStop(0, `rgba(0,0,0,${1 - p})`); k.addColorStop(1, '#000'); s.globalCompositeOperation = 'destination-in'; s.fillStyle = k; s.fillRect(0, 0, sheet.width, sheet.height); s.globalCompositeOperation = 'source-over';
      g.drawImage(sheet, x, y, w, h);
    }
    const title = (g, e, s, box, big) => { if (e.c.title) put(g, e, s, e.c.title, box[0], box[1] + 26 * big, 30 * big, s.label, { alpha: 0.72, max: box[2], p: ramp(e.t, 0.3, 0.9) }); return e.c.title ? 58 * big : 0; };

    const devices = {
      /** One figure, as large as the frame allows. A share is also a dial of a hundred marks, lit as far as the share goes. */
      'clip-number'(g, e, s, [x, y, w, h], big) {
        const value = String(e.c.value ?? ''), at = due(e.c.at?.[0] ?? undefined, 0, 0.5), p = ramp(e.t, at, at + 0.8), f = figure(value);
        const share = f && /^\s*(%|percent)/i.test(f.after) && f.n > 0 && f.n <= 100 && !/\d/.test(f.before);
        const lines = e.c.label ? rows(g, e.c.label, 35 * big, s.label, w * 0.86, 2) : [], cx = x + w / 2, foot = y + h - (lines.length - 1) * 42 * big - 6;
        if (share || s.ticks) {
          const cy = foot - 66 * big, r = Math.min(w * 0.47, h * 0.76), lit = share ? f.n / 100 : 1, turn = expo(ramp(e.t, at - 0.25, at + 1.1));
          for (let i = 0; i <= 100; i++) {
            const a = Math.PI * (1 + i / 100), on = i / 100 <= lit * turn, seen = expo(ramp(e.t, 0.25 + i * 0.004, 0.75 + i * 0.004)), long = (i % 10 ? 20 : 34) * big;
            g.save(); g.globalAlpha *= seen * (on ? 1 : 0.26); g.strokeStyle = on ? s.lit[1] : '#fff'; g.lineWidth = (i % 10 ? 2.6 : 4) * big; g.lineCap = 'round'; if (on && s.glow) { g.shadowColor = s.glow; g.shadowBlur = 12 * e.px; }
            g.beginPath(); g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.lineTo(cx + Math.cos(a) * (r - long), cy + Math.sin(a) * (r - long)); g.stroke(); g.restore();
          }
          put(g, e, s, counted(value, expo(p)), cx, cy - 4, 210 * big * s.figure[3], s.figure, { lit: true, align: 'center', max: r * 1.5, p });
        } else put(g, e, s, counted(value, expo(p)), cx, foot - 74 * big, 330 * big * s.figure[3], s.figure, { lit: true, align: 'center', max: w, p });
        lines.forEach((l, i) => put(g, e, s, l, cx, foot + i * 42 * big, 35 * big, s.label, { align: 'center', p: ramp(e.t, at + 0.2 + i * 0.07, at + 0.75 + i * 0.07) }));
      },

      /** Two to five figures of the same kind as columns standing on one floor. Small whole amounts are built from that many storeys, so they can be counted. */
      'clip-compare'(g, e, s, box, big) {
        const [x, y, w, h] = box, items = list(e.c.rows).slice(0, 5), top = title(g, e, s, box, big), sizes = items.map((r) => figure(r[1])?.n ?? 0), most = Math.max(...sizes, 1e-6);
        const starred = items.findIndex((r) => r[0].startsWith('*')), hero = starred >= 0 ? starred : items.length - 1, gap = 14 * big, each = (w - gap * (items.length - 1)) / items.length;
        const names = items.map(([n]) => rows(g, n.replace(/^\*\s*/, ''), 25 * big, s.label, each, 3)), foot = y + h - Math.max(...names.map((n) => n.length)) * 29 * big - 4, room_ = foot - y - top - 82 * big, storeys = most <= 40;
        items.forEach(([, value = '', when], i) => {
          const at = due(when, i), p = ramp(e.t, at, at + 0.85), q = expo(p), left = x + i * (each + gap), tall = Math.max(6, (sizes[i] / most) * room_), up = tall * q, main = i === hero;
          names[i].forEach((l, k) => put(g, e, s, l, left + each / 2, foot + (31 + k * 28) * big, 25 * big, s.label, { align: 'center', alpha: main ? 1 : 0.74, p: ramp(e.t, Math.min(at, 0.4 + i * 0.09), Math.min(at, 0.4 + i * 0.09) + 0.5) }));
          if (p <= 0) return;
          g.save();
          let fill;
          if (main) { fill = g.createLinearGradient(0, foot - tall, 0, foot); fill.addColorStop(0, s.lit[1]); fill.addColorStop(1, s.lit[2]); if (s.glow) { g.shadowColor = s.glow; g.shadowBlur = 34 * e.px; } }
          else { fill = g.createLinearGradient(0, foot - tall, 0, foot); fill.addColorStop(0, 'rgba(255,255,255,.5)'); fill.addColorStop(1, 'rgba(255,255,255,.16)'); }
          g.fillStyle = fill;
          if (storeys) {
            const unit = room_ / most, slit = Math.min(5 * big, unit * 0.2);
            for (let k = 0; k < Math.ceil(sizes[i]); k++) { const part = Math.min(1, sizes[i] - k), seen = expo(ramp(e.t, at + (k / most) * 0.7, at + (k / most) * 0.7 + 0.35)); if (seen <= 0) continue; g.globalAlpha = seen; g.beginPath(); g.roundRect(left, foot - (k + part) * unit + slit - (1 - seen) * 22, each, Math.max(1.5, part * unit - slit), Math.min(5 * big, unit * 0.22)); g.fill(); }
          } else { g.beginPath(); g.roundRect(left, foot - up, each, up, 8 * big); g.fill(); }
          g.restore();
          put(g, e, s, counted(value, q), left + each / 2, foot - tall - 16 * big, (main ? 92 : 62) * big * s.figure[3], s.figure, { lit: main, align: 'center', max: each * (main ? 1.12 : 1), p });
        });
      },

      /** How one or two things moved between two moments. The last one said takes the corner the line leaves free. */
      'clip-trend'(g, e, s, box, big) {
        const [x, y, w, h] = box, items = list(e.c.rows).slice(0, 3), [from = '', to = ''] = String(e.c.span ?? '').split('|').map((v) => v.trim()), top = title(g, e, s, box, big);
        const ends = items.map((r) => [figure(r[1])?.n ?? 0, figure(r[2])?.n ?? 0]), most = Math.max(...ends.flat(), 1e-6), hero = items.length - 1, foot = y + h - 44 * big, high = foot - y - top - 26 * big, right = x + w;
        for (const [t, at, align] of [[from, x, 'left'], [to, right, 'right']]) put(g, e, s, t, at, foot + 40 * big, 27 * big, s.label, { alpha: 0.7, align, p: ramp(e.t, 0.35, 0.9) });
        items.forEach(([name, , last = '', when], i) => {
          const at = due(when, i, 0.6, 1), p = ramp(e.t, at, at + 1.1), q = both(p), main = i === hero, [a, b] = ends[i].map((v) => foot - 12 - (v / most) * high), curve = (k) => a + (b - a) * k ** 2.6;
          if (p <= 0) return;
          const X = (u) => x + 8 + (w - 16) * u, line = () => { g.beginPath(); for (let k = 0; k <= 70; k++) { const u = (q * k) / 70; g.lineTo(X(u), curve(u)); } };
          g.save();
          if (main) { const under = g.createLinearGradient(0, b, 0, foot); under.addColorStop(0, `${s.lit[1]}55`); under.addColorStop(1, `${s.lit[1]}00`); line(); g.lineTo(X(q), foot - 8); g.lineTo(X(0), foot - 8); g.closePath(); g.fillStyle = under; g.fill(); }
          g.strokeStyle = main ? s.lit[1] : 'rgba(255,255,255,.62)'; g.lineWidth = (main ? 8 : 5) * big; g.lineCap = g.lineJoin = 'round'; if (main && s.glow) { g.shadowColor = s.glow; g.shadowBlur = 26 * e.px; }
          line(); g.stroke(); g.beginPath(); g.arc(X(q), curve(q), (main ? 13 : 8) * big, 0, 7); g.fillStyle = main ? '#fff' : 'rgba(255,255,255,.9)'; g.fill(); g.restore();
          if (main) {
            put(g, e, s, last, x - 4, y + top + 142 * big, 168 * big * s.figure[3], s.figure, { lit: true, max: w * 0.74, p: ramp(e.t, at + 0.35, at + 1.1) });
            put(g, e, s, name, x, y + top + 188 * big, 33 * big, s.label, { max: w * 0.6, p: ramp(e.t, at + 0.15, at + 0.7) });
          } else {
            // Once the last one is on its way, the quiet line's words step back and leave it the frame.
            const step = 1 - 0.45 * expo(ramp(e.t, due(items[hero][3], hero, 0.6, 1), due(items[hero][3], hero, 0.6, 1) + 0.6)), ly = Math.min(a, b) - 26 * big;
            put(g, e, s, name, x, ly, 33 * big, s.label, { alpha: step, max: w * 0.56, p: ramp(e.t, at + 0.1, at + 0.6) });
            if (hero !== i && e.t < due(items[hero][3], hero, 0.6, 1) + 0.5) put(g, e, s, last, right, ly, 60 * big * s.figure[3], s.figure, { align: 'right', alpha: 1 - ramp(e.t, due(items[hero][3], hero, 0.6, 1), due(items[hero][3], hero, 0.6, 1) + 0.4), max: w * 0.36, p: ramp(e.t, at + 0.5, at + 1) });
          }
        });
      },

      /** Points in the order they are said. The one being said is large and lit; those before it step back up the page. */
      'clip-steps'(g, e, s, box, big) {
        const [x, y, w, h] = box, items = list(e.c.rows).slice(0, 5), top = title(g, e, s, box, big), times = items.map((r, i) => due(r[1], i, 0.5, 0.9)), foot = y + h - 20 * big;
        items.forEach(([name], i) => {
          const p = ramp(e.t, times[i], times[i] + 0.6);
          if (p <= 0) return;
          // How many have come after it, moving smoothly.
          const after = times.slice(i + 1).reduce((n, t) => n + expo(ramp(e.t, t, t + 0.6)), 0), size = mixed(104, 50, clamp(after)) * big * s.figure[3], base = foot - (after > 0 ? 92 * big * clamp(after) + 62 * big * Math.max(0, after - 1) : 0);
          if (base < y + top) return;
          put(g, e, s, name, x, base, size, s.figure, { lit: after < 0.5, max: w, alpha: 1 - 0.5 * clamp(after), p });
        });
      },

      /** A term the speaker uses, large, with what it means in plain words. */
      'clip-term'(g, e, s, [x, y, w, h], big) {
        const at = due(e.c.at?.[0], 0, 0.4), then = Math.max(at + 0.4, due(e.c.at?.[1], 0, at + 0.7)), said = String(e.c.word ?? '').split(/\s+/), n = said.length > 2 ? 2 : 1;
        // Split where the two lines come out nearest in length, then each is set as wide as the frame allows.
        let cut = said.length; if (n === 2) { let best = Infinity; for (let i = 1; i < said.length; i++) { const d = Math.abs(said.slice(0, i).join(' ').length - said.slice(i).join(' ').length); if (d < best) { best = d; cut = i; } } }
        const name = [said.slice(0, cut).join(' '), said.slice(cut).join(' ')].filter(Boolean), px = Math.min(...name.map((l) => (150 * big * s.figure[3] * w) / Math.max(w, width(g, l, 150 * big * s.figure[3], s.figure)))), mean = rows(g, e.c.meaning ?? '', 37 * big, s.label, w * 0.94, 3);
        const tall = name.length * px * 0.92 + 30 * big + mean.length * 46 * big;
        let base = y + (h - tall) / 2 + px * 0.74;
        name.forEach((l, i) => put(g, e, s, l, x + w / 2, base + i * px * 0.92, px, s.figure, { lit: i === name.length - 1, align: 'center', p: ramp(e.t, at + i * 0.12, at + 0.7 + i * 0.12) }));
        base += (name.length - 1) * px * 0.92 + 70 * big;
        mean.forEach((l, i) => put(g, e, s, l, x + w / 2, base + i * 46 * big, 37 * big, s.label, { align: 'center', p: ramp(e.t, then + i * 0.08, then + 0.6 + i * 0.08) }));
      },

      /** A real picture of the thing being talked about, opening in the room. */
      'clip-picture'(g, e, s, [x, y, w, h], big) {
        const image = e.items[0], iw = image?.naturalWidth || image?.width || 0, ih = image?.naturalHeight || image?.height || 0;
        if (!iw) return;
        const p = expo(ramp(e.t, 0.2, 1)), bw = w * mixed(0.82, 1, p), bh = h * mixed(0.7, 1, p), k = Math.max(bw / iw, bh / ih) * (1.16 - 0.1 * expo(e.t / e.d)), sw = bw / k, sh = bh / k;
        g.save(); g.globalAlpha *= clamp(p * 2); g.beginPath(); g.roundRect(x + (w - bw) / 2, y + (h - bh) / 2, bw, bh, 38 * big); g.clip(); if (e.grade) g.filter = e.grade;
        g.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x + (w - bw) / 2, y + (h - bh) / 2, bw, bh); g.restore();
      },
    };

    function draw(id, g, e) {
      const own = SKINS[e.skin] ?? SKINS['editors-cut'], s = /^#[0-9a-f]{6}$/i.test(e.c.colour ?? '') ? { ...own, lit: [e.c.colour, e.c.colour, e.c.colour], glow: own.glow && `${e.c.colour}88` } : own;
      const L = plan(e, s), [before, after] = e.joined ?? [false, false], p = (before ? 1 : both(e.t / 0.62)) * (after ? 1 : 1 - both((e.t - (e.d - 0.5)) / 0.5)), v = footage(e, L.speaker ?? [0, 0, e.W, 1280]);
      if (!v) return;
      room(g, e, s, v);
      // The graphic leaves a moment before the window opens again.
      const gone = after ? 0 : ramp(e.t, e.d - 0.5, e.d - 0.2);
      if (gone < 1) { g.save(); g.globalAlpha = 1 - gone; g.translate(0, -26 * gone); devices[id](g, e, s, L.box, L.big); g.restore(); }
      if (L.speaker) speaker(g, e, s, v, L.speaker, p);
      else if (p < 1) { g.save(); g.globalAlpha = 1 - p; speaker(g, e, { ...s, melt: false }, v, [e.W * 0.06, 77, e.W * 0.88, 1126, 60], p); g.restore(); }
    }
    return {
      draw: Object.fromEntries(Object.keys(devices).map((id) => [id, (g, e) => draw(id, g, e)])),
      /** How far the running captions move while one of these is up, as a share of the height: into the gap between the graphic and the speaker. */
      lift(id, content, skin, t, d, tall, joined = [false, false]) {
        if (!devices[id] || !tall || /^(yes|full|whole)/i.test(String(content.full ?? ''))) return 0;
        return -0.245 * (joined[0] ? 1 : both(t / 0.62)) * (joined[1] ? 1 : 1 - both((t - (d - 0.5)) / 0.5));
      },
    };
  };
})();
