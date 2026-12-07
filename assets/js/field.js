/*
 * 2D Canvas background field renderer (used when a non-WebGL field is selected,
 * or as a fallback if WebGL2 is unavailable).
 *
 * Lazily initializes buffers only when active so it incurs zero memory or CPU
 * cost while the default WebGL2 Glyph Wind field is running.
 */
(() => {
  "use strict";

  const FIELDS = window.SITE_FIELDS;
  const DEFAULT_FIELD = "manifold";
  const FRAME_INTERVAL = 31;
  const FIELD_TIME_SCALE = .72;
  const TONES = 6;
  const KNEE = .62;
  const BAYER = [
    0, 32, 8, 40, 2, 34, 10, 42,
    48, 16, 56, 24, 50, 18, 58, 26,
    12, 44, 4, 36, 14, 46, 6, 38,
    60, 28, 52, 20, 62, 30, 54, 22,
    3, 35, 11, 43, 1, 33, 9, 41,
    51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37,
    63, 31, 55, 23, 61, 29, 53, 21
  ].map((value) => (value + .5) / 64);

  /* Containers whose actual rendered text lines gently dim the 2D field beneath. */
  const TEXT_CONTAINERS = ".index-main, .side-notes";
  const TEXT_FLOOR = .40;

  const clamp01 = (value) => Math.min(1, Math.max(0, value));
  const smoothstep = (edge0, edge1, value) => {
    const amount = clamp01((value - edge0) / (edge1 - edge0));
    return amount * amount * (3 - 2 * amount);
  };
  const mix = (a, b, amount) => a + (b - a) * amount;

  function parseRgb(value) {
    const channels = value.match(/[\d.]+/g);
    return channels && channels.length >= 3 ? channels.slice(0, 3).map(Number) : [110, 130, 150];
  }

  function rgbString([r, g, b]) {
    return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
  }

  function mixRgb(a, b, amount) {
    return [mix(a[0], b[0], amount), mix(a[1], b[1], amount), mix(a[2], b[2], amount)];
  }

  function currentFieldName() {
    const requested = document.documentElement.dataset.field;
    return FIELDS[requested] ? requested : DEFAULT_FIELD;
  }

  function is2DActive() {
    return document.documentElement.dataset.field !== "wind" || Boolean(window.glyphWindFallback);
  }

  function createField(canvas) {
    const context = canvas.getContext("2d", { alpha: true });
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    let initialized = false;
    let dpr = 1;
    let width = 0;
    let height = 0;
    let cell = 1;
    let columns = 0;
    let rows = 0;
    let aspect = 1;

    let values = new Float32Array(0);
    let relief = new Float32Array(0);
    let mask = new Float32Array(0);
    let disturbances = new Float32Array(0);
    let offsetsX = new Float32Array(0);
    let offsetsY = new Float32Array(0);

    let taps = [];
    let pointer = null;

    let palette = null;
    let atlas = null;
    let atlasField = null;
    let zones = [];
    let layoutDirty = true;
    let scrollTimer = 0;

    let frame = 0;
    let lastPaint = 0;

    const interactive = () => !reducedMotion.matches && !document.hidden && is2DActive();

    window.addEventListener("pointerdown", (event) => {
      if (!interactive() || event.button !== 0 || event.target.closest("a, button, input, select, textarea")) return;
      const angle = pointer?.angle ?? -.3;
      const born = performance.now() / 1000;
      taps.push({
        x: event.clientX,
        y: event.clientY,
        angle,
        born,
        travel: currentFieldName() === "terrain" ? buildTravel(event.clientX, event.clientY, born * FIELD_TIME_SCALE) : null
      });
      taps = taps.slice(-5);
    }, { passive: true });

    window.addEventListener("pointermove", (event) => {
      if (!interactive() || event.pointerType !== "mouse") return;
      const now = performance.now() / 1000;
      const next = { x: event.clientX, y: event.clientY, born: now };
      next.angle = pointer ? Math.atan2(next.y - pointer.y, next.x - pointer.x) : -.3;
      pointer = next;
    }, { passive: true });

    function clearInteractions() {
      taps = [];
      pointer = null;
    }
    window.addEventListener("site-field-change", clearInteractions);
    reducedMotion.addEventListener("change", clearInteractions);
    document.addEventListener("visibilitychange", clearInteractions);

    /* ---- Palette and atlas ------------------------------------------------ */

    function readPalette() {
      const style = window.getComputedStyle(canvas);
      palette = {
        shadow: parseRgb(style.getPropertyValue("--field-shadow")),
        tone: parseRgb(style.getPropertyValue("--field-tone")),
        light: parseRgb(style.getPropertyValue("--field-light"))
      };
    }

    function toneColor(index) {
      const amount = index / (TONES - 1);
      return amount < .5
        ? mixRgb(palette.shadow, palette.tone, amount * 2)
        : mixRgb(palette.tone, palette.light, (amount - .5) * 2);
    }

    function buildAtlas(glyphs, colorAt, alphaAt, fontScale = .95) {
      const sheet = document.createElement("canvas");
      sheet.width = cell * glyphs.length;
      sheet.height = cell * TONES;
      const sheetContext = sheet.getContext("2d");
      sheetContext.font = `500 ${Math.round(cell * fontScale)}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      sheetContext.textAlign = "center";
      sheetContext.textBaseline = "middle";

      for (let tone = 0; tone < TONES; tone += 1) {
        sheetContext.fillStyle = rgbString(colorAt(tone));
        for (let level = 0; level < glyphs.length; level += 1) {
          sheetContext.globalAlpha = alphaAt(level, tone);
          sheetContext.fillText(glyphs[level], (level + .5) * cell, (tone + .5) * cell + cell * .04);
        }
      }
      return sheet;
    }

    function rebuildAtlas(field) {
      if (!palette) readPalette();
      atlas = buildAtlas(
        field.glyphs,
        toneColor,
        (level, tone) => .45 + .55 * (level / (field.glyphs.length - 1)) * (.6 + .4 * tone / (TONES - 1))
      );
      atlasField = field;
    }

    /* ---- Geometry & readability mask -------------------------------------- */

    function resize() {
      if (!is2DActive()) return;
      clearInteractions();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.round(window.innerWidth * dpr);
      height = Math.round(window.innerHeight * dpr);
      canvas.width = width;
      canvas.height = height;
      cell = Math.round((FIELDS[currentFieldName()].cellCss || (window.innerWidth < 700 ? 10 : 11)) * dpr);
      columns = Math.ceil(width / cell);
      rows = Math.ceil(height / cell);
      aspect = width / Math.max(1, height);

      const count = columns * rows;
      if (values.length !== count) {
        values = new Float32Array(count);
        relief = new Float32Array(count);
        mask = new Float32Array(count);
        disturbances = new Float32Array(count);
        offsetsX = new Float32Array(count);
        offsetsY = new Float32Array(count);
      }
      readPalette();
      atlasField = null;
      layoutDirty = true;
      initialized = true;
    }

    function invalidateLayout() {
      if (!initialized || !is2DActive()) return;
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => { layoutDirty = true; }, 60);
    }

    function collectTextBoxes(root, out) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const raw = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.nodeValue || !node.nodeValue.trim()) continue;
        if (node.parentElement?.closest(".visually-hidden")) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
          if (r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < window.innerHeight) {
            raw.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
          }
        }
      }
      raw.sort((a, b) => (Math.abs(a.top - b.top) < 5 ? a.left - b.left : a.top - b.top));
      for (const r of raw) {
        const prev = out[out.length - 1];
        if (prev && Math.abs(prev.top - r.top) < 5 && r.left <= prev.right + 16) {
          prev.right = Math.max(prev.right, r.right);
          prev.top = Math.min(prev.top, r.top);
          prev.bottom = Math.max(prev.bottom, r.bottom);
        } else {
          out.push({ ...r });
        }
      }
    }

    function readLayout() {
      const boxes = [];
      document.querySelectorAll(TEXT_CONTAINERS).forEach((el) => collectTextBoxes(el, boxes));
      zones = boxes.map((r) => ({
        left: (r.left - 3) * dpr,
        right: (r.right + 3) * dpr,
        top: (r.top - 2) * dpr,
        bottom: (r.bottom + 2) * dpr,
        floor: TEXT_FLOOR
      }));

      for (let row = 0; row < rows; row += 1) {
        const py = (row + .5) * cell;
        for (let column = 0; column < columns; column += 1) {
          const px = (column + .5) * cell;
          let visible = 1;
          for (const zone of zones) {
            const cx = (zone.left + zone.right) / 2;
            const cy = (zone.top + zone.bottom) / 2;
            const halfW = (zone.right - zone.left) / 2;
            const halfH = (zone.bottom - zone.top) / 2;
            const dx = Math.max(0, Math.abs(px - cx) - halfW);
            const dy = Math.max(0, Math.abs(py - cy) - halfH);
            const fade = smoothstep(0, 14 * dpr, Math.hypot(dx, dy));
            visible = Math.min(visible, mix(zone.floor, 1, fade));
          }
          mask[row * columns + column] = visible;
        }
      }
      layoutDirty = false;
    }

    /* ---- Field sampling & interactions ------------------------------------ */

    function buildTravel(x, y, time) {
      const step = 28;
      const w = Math.ceil(width / dpr / step) + 1;
      const h = Math.ceil(height / dpr / step) + 1;
      const altitude = new Float32Array(w * h);
      const distance = new Float32Array(w * h).fill(Infinity);
      const out = { value: new Float32Array(1), relief: new Float32Array(1) };

      for (let row = 0; row < h; row += 1) {
        for (let col = 0; col < w; col += 1) {
          FIELDS.terrain.sample(col * step * dpr / height, row * step * dpr / height, time, out, 0);
          altitude[row * w + col] = out.relief[0];
        }
      }

      const heap = [];
      function push(id, cost) {
        let i = heap.length;
        heap.push([id, cost]);
        while (i > 0) {
          const parent = (i - 1) >> 1;
          if (heap[parent][1] <= cost) break;
          heap[i] = heap[parent];
          i = parent;
        }
        heap[i] = [id, cost];
      }
      function pop() {
        const first = heap[0];
        const end = heap.pop();
        if (heap.length) {
          let i = 0;
          while (i * 2 + 1 < heap.length) {
            let child = i * 2 + 1;
            if (child + 1 < heap.length && heap[child + 1][1] < heap[child][1]) child += 1;
            if (heap[child][1] >= end[1]) break;
            heap[i] = heap[child];
            i = child;
          }
          heap[i] = end;
        }
        return first;
      }

      const origin = Math.min(h - 1, Math.max(0, Math.round(y / step))) * w
        + Math.min(w - 1, Math.max(0, Math.round(x / step)));
      distance[origin] = 0;
      push(origin, 0);

      while (heap.length) {
        const [id, cost] = pop();
        if (cost > distance[id] + .001) continue;
        const col = id % w;
        const row = Math.floor(id / w);
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if ((!dx && !dy) || col + dx < 0 || col + dx >= w || row + dy < 0 || row + dy >= h) continue;
            const next = (row + dy) * w + col + dx;
            const run = step * Math.hypot(dx, dy);
            const rise = (altitude[next] - altitude[id]) * 1400 / run;
            const candidate = cost + run * (1 + Math.abs(rise) * .45 + rise * rise * .3);
            if (candidate < distance[next]) {
              distance[next] = candidate;
              push(next, candidate);
            }
          }
        }
      }
      return { w, h, step, distance };
    }

    function travelAt(map, x, y) {
      const gx = Math.max(0, Math.min(map.w - 1.001, x / map.step));
      const gy = Math.max(0, Math.min(map.h - 1.001, y / map.step));
      const col = Math.floor(gx);
      const row = Math.floor(gy);
      const i = row * map.w + col;
      return mix(
        mix(map.distance[i], map.distance[i + 1], gx - col),
        mix(map.distance[i + map.w], map.distance[i + map.w + 1], gx - col),
        gy - row
      );
    }

    function sampleInteractions(now) {
      if (taps.length) taps = taps.filter((tap) => now - tap.born < 4);
      disturbances.fill(0);
      offsetsX.fill(0);
      offsetsY.fill(0);
      if (!taps.length) return;

      const variant = currentFieldName();
      const cx = width / dpr * .70;
      const cy = height / dpr * .48;

      for (let row = 0; row < rows; row += 1) {
        const y = (row + .5) * cell / dpr;
        for (let column = 0; column < columns; column += 1) {
          const i = row * columns + column;
          if (mask[i] < .02) continue;
          const x = (column + .5) * cell / dpr;
          let energy = 0;
          let ox = 0;
          let oy = 0;

          for (const tap of taps) {
            const age = now - tap.born;
            const envelope = (1 - Math.exp(-age * 16)) * Math.exp(-age * 1.15);
            const dx = x - tap.x;
            const dy = y - tap.y;

            if (variant === "terrain" && tap.travel) {
              const travel = travelAt(tap.travel, x, y);
              const radius = 360 * (1 - Math.exp(-age / 1.55));
              const q = (travel - radius) / 34;
              if (Math.abs(q) > 3.5) continue;
              const decay = Math.exp(-age * .85 - travel / 420) / Math.sqrt(1 + travel / 100);
              const pulse = (1 - 1.4 * q * q) * Math.exp(-q * q) * decay;
              const gx = travelAt(tap.travel, x + 8, y) - travelAt(tap.travel, x - 8, y);
              const gy = travelAt(tap.travel, x, y + 8) - travelAt(tap.travel, x, y - 8);
              const norm = Math.max(1, Math.hypot(gx, gy));
              ox += gx / norm * pulse * 22;
              oy += gy / norm * pulse * 22;
              energy += pulse * .7;
            } else if (variant === "manifold") {
              const radius = Math.hypot(dx, dy);
              const angle = Math.atan2(dy, dx);
              const bloom = Math.exp(-Math.pow((radius - age * 75) / 95, 2)) * envelope;
              const curl = Math.sin(angle * 3 + radius / 60 - age * 2) * bloom;
              ox -= dy / Math.max(1, radius) * curl * 28;
              oy += dx / Math.max(1, radius) * curl * 28;
              energy += curl * .45;
            } else if (variant === "vortex") {
              const tx = tap.x - cx;
              const ty = (tap.y - cy) * 1.06;
              const originR = Math.hypot(tx, ty);
              const originA = Math.atan2(ty, tx);
              const vx = x - cx;
              const vy = (y - cy) * 1.06;
              const radius = Math.hypot(vx, vy);
              const angle = Math.atan2(vy, vx);
              const arrivalR = Math.max(24, originR - age * 60);
              const arrivalA = originA + age * 1.4;
              const angular = Math.atan2(Math.sin(angle - arrivalA), Math.cos(angle - arrivalA));
              const packet = Math.exp(
                -Math.pow((radius - arrivalR) / 75, 2) - Math.pow(angular / (.45 + age * .16), 2)
              ) * envelope;
              const wave = Math.cos((radius - arrivalR) / 30) * packet;
              ox -= vy / Math.max(1, radius) * wave * 22;
              oy += vx / Math.max(1, radius) * wave * 22;
              energy += wave * .45;
            } else {
              const c = Math.cos(tap.angle);
              const sn = Math.sin(tap.angle);
              const u = dx * c + dy * sn - age * 150;
              const v = -dx * sn + dy * c;
              const jet = Math.exp(-u * u / 18000 - v * v / 1600) * envelope;
              ox -= c * jet * 65;
              oy -= sn * jet * 65;
              energy += jet * .4;
            }
          }

          disturbances[i] = Math.max(-.4, Math.min(.65, energy));
          const displacementScale = 140 / Math.max(140, Math.hypot(ox, oy));
          offsetsX[i] = ox * displacementScale * dpr;
          offsetsY[i] = oy * displacementScale * dpr;
        }
      }
    }

    function sampleField(field, time) {
      const scale = 1 / height;
      const out = { value: values, relief, impulse: 0 };
      for (let row = 0; row < rows; row += 1) {
        const y = (row + .5) * cell * scale;
        for (let column = 0; column < columns; column += 1) {
          const i = row * columns + column;
          out.impulse = disturbances[i];
          field.sample(
            ((column + .5) * cell + offsetsX[i]) * scale,
            y + offsetsY[i] * scale,
            time,
            out,
            i,
            aspect
          );
          relief[i] += disturbances[i] * .35;
        }
      }
    }

    function drawField(field, time) {
      const lightX = Math.cos(time * .11);
      const lightY = Math.sin(time * .11);
      const levels = field.glyphs.length;

      for (let row = 0; row < rows; row += 1) {
        const up = Math.max(0, row - 1) * columns;
        const down = Math.min(rows - 1, row + 1) * columns;
        for (let column = 0; column < columns; column += 1) {
          const index = row * columns + column;
          const visible = mask[index];
          if (visible < .02) continue;

          const left = relief[row * columns + Math.max(0, column - 1)];
          const right = relief[row * columns + Math.min(columns - 1, column + 1)];
          const gx = right - left;
          const gy = relief[down + column] - relief[up + column];
          const shade = clamp01(.5 + (gx * lightX + gy * lightY) * field.lightGain);

          let value = values[index] * (.65 + shade * .7) + disturbances[index] * (field === FIELDS.terrain ? .18 : .25);
          value *= visible;
          if (value > KNEE) value = KNEE + (value - KNEE) * .38;

          const threshold = BAYER[(row & 7) * 8 + (column & 7)];
          const level = Math.floor(Math.pow(Math.max(0, value), .85) * levels + (threshold - .5) * .9);
          if (level < 1) continue;

          const tone = Math.min(TONES - 1, Math.floor(clamp01(shade * .7 + value * .45) * TONES));

          let glyph = Math.min(levels - 1, level - 1);
          if (field.symbolic && level > 2) {
            glyph = 3 + ((column * 73 + row * 41 + Math.floor(time * .10 + (column * 17 + row * 31) % 97 / 97)) % (levels - 3));
          }
          if (field.directional) {
            const octant = Math.round(Math.atan2(gy, gx) / (Math.PI / 4)) & 3;
            glyph = field.strokeOffsets[octant] + Math.min(1, level >> 2);
          }

          context.drawImage(
            atlas,
            glyph * cell,
            tone * cell,
            cell,
            cell,
            Math.round(column * cell + offsetsX[index] * .18 * visible),
            Math.round(row * cell + offsetsY[index] * .18 * visible),
            cell,
            cell
          );
        }
      }
    }

    function paint(time) {
      const field = FIELDS[currentFieldName()];
      if (atlasField !== field) rebuildAtlas(field);

      sampleInteractions(performance.now() / 1000);
      sampleField(field, time);
      context.clearRect(0, 0, width, height);
      drawField(field, time);
    }

    /* ---- Loop ------------------------------------------------------------ */

    function tick(timestamp) {
      frame = window.requestAnimationFrame(tick);
      if (timestamp - lastPaint < FRAME_INTERVAL) return;
      lastPaint = timestamp;
      if (layoutDirty) readLayout();
      paint(timestamp / 1000 * FIELD_TIME_SCALE);
    }

    function start() {
      window.cancelAnimationFrame(frame);
      if (document.hidden || !is2DActive()) return;
      const desiredCell = Math.round((FIELDS[currentFieldName()].cellCss || (window.innerWidth < 700 ? 10 : 11)) * Math.min(window.devicePixelRatio || 1, 2));
      if (!initialized || cell !== desiredCell) resize();
      if (reducedMotion.matches) {
        if (layoutDirty) readLayout();
        paint(0);
        return;
      }
      frame = window.requestAnimationFrame(tick);
    }

    function stop() {
      window.cancelAnimationFrame(frame);
    }

    return { resize, start, stop, invalidateLayout, readPalette, rebuild: () => { atlasField = null; } };
  }

  function initialize() {
    const canvas = document.querySelector("[data-field-canvas]");
    if (!canvas || !FIELDS) return;

    const field = createField(canvas);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let resizeTimer = 0;

    window.addEventListener("resize", () => {
      if (!is2DActive()) return;
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => { field.resize(); field.start(); }, 120);
    }, { passive: true });

    document.addEventListener("scroll", field.invalidateLayout, { passive: true, capture: true });
    window.addEventListener("site-theme-change", () => {
      if (!is2DActive()) return;
      field.readPalette();
      field.rebuild();
      field.start();
    });
    window.addEventListener("site-field-change", field.start);
    reducedMotion.addEventListener("change", field.start);
    document.addEventListener("visibilitychange", () => (document.hidden ? field.stop() : field.start()));

    if (is2DActive()) field.start();
  }

  initialize();
})();
