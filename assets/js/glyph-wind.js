/*
 * Glyph wind — adapted from Henry Fan's MIT-licensed Background Lab.
 * https://github.com/Henry-fan88/claude-code-background
 * License: ../licenses/glyph-wind-MIT.txt. Original noise and atlas shaders;
 * site-specific lifecycle, palette, readability, and interaction integration.
 */
(() => {
  "use strict";

  const vertex = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 viewport, cellSize, gridOrigin, pane;
uniform int columns, sequence[64], sequenceLength;
uniform float seed, clockTime, wallTime, reveal, fillRate, changeRate;
uniform vec4 flow, bending, textureShape, activity;
uniform vec4 quiet;
uniform int zoneCount;
uniform vec4 zones[64];
uniform float tail, sweep, evolve;
uniform int tapCount, wakeCount;
uniform vec4 taps[6], wakes[48];
uniform vec4 glass[4];
uniform float glassStrength[4];
uniform int glassCount, hoverGlass;
out vec2 atlasUV;
out float luminance, blue;
const vec2 corners[6]=vec2[6](vec2(0,0),vec2(1,0),vec2(1,1),vec2(0,0),vec2(1,1),vec2(0,1));
float hash(vec2 p){return fract(sin(dot(p,vec2(127.13,311.77))+seed*.017)*43758.31);}
float noise(vec2 p){
  vec2 base=floor(p), q=fract(p);q=q*q*(3.-2.*q);
  return mix(mix(hash(base),hash(base+vec2(1,0)),q.x),mix(hash(base+vec2(0,1)),hash(base+vec2(1)),q.x),q.y);
}
float cloud(vec2 p,float age){
  float sum=0., weight=.5, total=0.;
  for(int k=0;k<4;k++){
    vec2 drift=age*vec2(.019+float(k)*.007,-.013-float(k)*.004);
    sum+=weight*noise(p+drift+float(k)*13.37);total+=weight;
    p=mat2(1.74,-.58,.58,1.74)*p+vec2(7.9,21.2);weight*=mix(.35,.65,textureShape.x);
  }
  return sum/total;
}
void main(){
  int row=gl_InstanceID/columns, col=gl_InstanceID-row*columns;
  vec2 cell=vec2(col,row);
  vec2 pixel=gridOrigin+(cell+.5)*cellSize;
  vec2 p=pixel*pane/viewport;
  if(hash(cell+19.)>fillRate){gl_Position=vec4(2,2,0,1);atlasUV=vec2(0);luminance=0.;blue=0.;return;}
  float age=clockTime*evolve;
  vec2 dir=vec2(cos(flow.x),sin(flow.x));
  vec2 across=vec2(-dir.y,dir.x);
  vec2 bend=vec2(noise(p/bending.y+age*.012),noise(p/bending.y+vec2(21.3,-age*.009)))-.5;
  vec2 shifted=p+bend*bending.x*2.;
  vec2 q=vec2(dot(shifted,dir)-clockTime*flow.y,dot(shifted,across));
  vec2 eddy=vec2(noise(q/(flow.w*1.2)+age*.014),noise(q/(flow.w*.8)+vec2(7.2,-age*.01)))-.5;
  q+=eddy*flow.w*textureShape.z*1.2;
  float field=cloud(q/flow.zw,age);
  float threads=1.-smoothstep(0.,.28,abs(noise(q/vec2(140.,30.)+age*.008)-.5));
  field+=textureShape.w*.1*(threads-.5)+sweep*.08*cos(q.x/max(pane.x*.17,120.));
  float threshold=.28+bending.z*.4-tail*.035;
  float band=mix(.19,.045,textureShape.y);
  float lit=pow(smoothstep(threshold-band,threshold+band,field),2.);
  lit*=mix(1.,.32+.68*threads,bending.w);
  float warmth=0.;
  for(int j=0;j<48;j++){
    if(j>=wakeCount)break;
    float t=max(0.,wallTime-wakes[j].z),radius=50.+40.*t;
    float heat=(1.-exp(-t/.05))*exp(-t/.65);
    warmth+=wakes[j].w*heat*exp(-dot(p-wakes[j].xy,p-wakes[j].xy)/(radius*radius));
  }
  warmth=1.-exp(-1.5*warmth);
  lit=mix(lit,max(lit,.7*cloud(q/vec2(35.,22.),age)),warmth);
  float glow=0.,push=0.;
  for(int j=0;j<6;j++){
    if(j>=tapCount)break;
    float t=max(0.,wallTime-taps[j].z),radius=620.*(1.-exp(-t/1.3)),width=85.+60.*t;
    vec2 offset=p-taps[j].xy;
    float distance=abs(length(offset)-radius);
    float ring=exp(-4.*distance*distance/(width*width));
    float envelope=(1.-exp(-t/.05))*exp(-t/1.0)*abs(taps[j].w);
    glow+=ring*envelope;push+=ring*envelope*.75;
  }
  vec2 center=(p-vec2(pane.x*.5,pane.y*quiet.w))/quiet.xy;
  float calm=1.-(1.-quiet.z)*exp(-.9*dot(center,center));
  for(int z=0;z<64;z++){
    if(z>=zoneCount)break;
    vec2 c=(zones[z].xy+zones[z].zw)*.5;
    vec2 halfSize=(zones[z].zw-zones[z].xy)*.5;
    vec2 d=max(vec2(0.),abs(p-c)-halfSize);
    float fade=smoothstep(0.,14.,length(d));
    calm=min(calm,mix(.42,1.,fade));
  }
  vec2 refractShift=vec2(0.);
  float lensScale=1.;
  float caustic=0.;
  for(int g=0;g<4;g++){
    if(g>=glassCount)break;
    float gs=glassStrength[g];
    if(gs<.002)continue;
    vec2 gc=(glass[g].xy+glass[g].zw)*.5;
    vec2 gh=(glass[g].zw-glass[g].xy)*.5;
    vec2 rel=p-gc;
    vec2 qg=abs(rel)-gh;
    float sdf=length(max(qg,0.))+min(max(qg.x,qg.y),0.);
    if(sdf<0.){
      /* Strictly interior liquid glass lens: fades smoothly to zero at the exact boundary so glyphs never jump off the edges. */
      float inside=smoothstep(0.,-12.,sdf);
      vec2 radial=rel/max(1.,length(rel));
      refractShift+=radial*(inside*1.4)*gs;
      lensScale+=(inside*.11)*gs;
      caustic+=(inside*.14)*gs;
      if(g==hoverGlass)calm=mix(calm,.52,inside*gs);
    }
  }
  float shown=max(reveal,clamp(warmth+push,0.,1.));
  luminance=(min(1.,lit+push)+activity.x)*(calm+caustic)*shown;
  blue=glow*activity.y*calm;
  int stepIndex=int(floor(clockTime*changeRate*(.6+.8*hash(cell+9.))+hash(cell)*50.+push*5.));
  int glyph=sequence[(int(hash(cell+77.)*997.)+stepIndex)%sequenceLength];
  vec2 corner=corners[gl_VertexID];
  atlasUV=(vec2(glyph%16,glyph/16)+corner)/vec2(16.,6.);
  vec2 location=gridOrigin+(cell+.5+(corner-.5)*lensScale)*cellSize;
  location+=(vec2(sin(age*.3+p.y*.018),cos(age*.2+p.x*.013))*warmth*2.5+refractShift)*viewport/pane;
  gl_Position=vec4(location/viewport*vec2(2.,-2.)+vec2(-1.,1.),0,1);
}`;

  const fragment = `#version 300 es
precision highp float;
uniform sampler2D atlas;
uniform vec3 inkColor,glowColor;
uniform float inkOpacity,friction;
in vec2 atlasUV;
in float luminance,blue;
out vec4 color;
void main(){
  float coverage=texture(atlas,atlasUV).a;
  if(coverage<.001)discard;
  float shading=mix(1.,.7+.3*coverage,friction);
  float alpha=coverage*clamp(luminance*inkOpacity*shading/3.+blue*.85,0.,1.);
  vec3 rgb=mix(inkColor,glowColor,smoothstep(.04,.3,blue));
  color=vec4(rgb*alpha,alpha);
}`;

  const original = document.querySelector("[data-field-canvas]");
  if (!original) return;

  const canvas = document.createElement("canvas");
  canvas.className = "field-canvas glyph-wind";
  canvas.setAttribute("aria-hidden", "true");
  original.after(canvas);

  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const MAX_ZONES = 64;
  const MAX_WAKES = 48;
  const MAX_TAPS = 6;

  /* Pre-allocated uniform upload buffers (zero per-frame allocations). */
  const zoneBuf = new Float32Array(MAX_ZONES * 4);
  const wakeBuf = new Float32Array(MAX_WAKES * 4);
  const tapBuf = new Float32Array(MAX_TAPS * 4);
  const glassBuf = new Float32Array(4 * 4);
  const glassStrengthBuf = new Float32Array(4);

  let gl = null;
  let program = null;
  let texture = null;
  let initialized = false;
  let failed = false;
  let lost = false;

  let frame = 0;
  let resizeTimer = 0;
  let width = 0;
  let height = 0;
  let scale = 1;
  let time = 22;
  let last = 0;
  let painted = 0;
  let zoneCount = 0;
  let staticGlassCount = 0;
  let hoveredGlass = null;
  let hoverStrength = 0;
  let hoverRect = null;
  let hoverTargetRect = null;
  let previewStrength = 0;
  let previewRect = null;
  let taps = [];
  let wakes = [];
  let pointer = null;
  let layoutDirty = true;

  const uniforms = new Map();
  const now = () => performance.now() / 1000;
  const active = () => !failed && document.documentElement.dataset.field === "wind";

  const loc = (name) => {
    if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name));
    return uniforms.get(name);
  };
  const one = (n, v) => gl.uniform1f(loc(n), v);
  const integer = (n, v) => gl.uniform1i(loc(n), v);
  const two = (n, x, y) => gl.uniform2f(loc(n), x, y);
  const four = (n, ...v) => gl.uniform4f(loc(n), ...v);

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(message);
    }
    return shader;
  }

  function uploadAtlas() {
    const atlas = document.createElement("canvas");
    atlas.width = 16 * 26;
    atlas.height = 6 * 52;
    const ctx = atlas.getContext("2d");
    ctx.font = "400 36px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    for (let i = 0; i < 96; i += 1) {
      ctx.fillText(String.fromCharCode(32 + i), (i % 16 + .5) * 26, (Math.floor(i / 16) + .5) * 52);
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  }

  function setup() {
    uniforms.clear();
    const vs = compile(gl.VERTEX_SHADER, vertex);
    const fs = compile(gl.FRAGMENT_SHADER, fragment);
    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
    gl.useProgram(program);

    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    integer("atlas", 0);
    uploadAtlas();

    const chars = ".:;+-=*/<>[]{}()01abcdefxyz";
    const sequence = new Int32Array(64);
    [...chars].forEach((c, i) => { sequence[i] = c.charCodeAt(0) - 32; });
    gl.uniform1iv(loc("sequence"), sequence);
    integer("sequenceLength", chars.length);

    initialized = true;
    resize();
  }

  function ensureInitialized() {
    if (initialized || failed) return initialized;
    try {
      gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: false,
        premultipliedAlpha: true,
        powerPreference: "low-power"
      });
      if (!gl) throw new Error("WebGL2 unavailable");
      setup();
      return true;
    } catch (error) {
      console.warn("Glyph wind renderer unavailable:", error);
      fallback();
      return false;
    }
  }

  function resize() {
    if (!initialized || lost) return;
    const nextWidth = innerWidth;
    const nextHeight = innerHeight;
    const nextScale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(8000000 / Math.max(1, nextWidth * nextHeight)));
    if (nextWidth === width && nextHeight === height && Math.abs(nextScale - scale) < .01) return;
    width = nextWidth;
    height = nextHeight;
    scale = nextScale;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    layoutDirty = true;
    refresh();
  }

  /* Collect tight line-boxes around actual rendered characters only, merging
     adjacent inline runs on the same line without spanning empty block gaps. */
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
        if (r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < height) {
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
    document.querySelectorAll(".index-main, .side-notes").forEach((el) => collectTextBoxes(el, boxes));
    zoneCount = Math.min(MAX_ZONES, boxes.length);
    for (let i = 0; i < zoneCount; i += 1) {
      const r = boxes[i];
      const offset = i * 4;
      zoneBuf[offset] = r.left - 3;
      zoneBuf[offset + 1] = r.top - 2;
      zoneBuf[offset + 2] = r.right + 3;
      zoneBuf[offset + 3] = r.bottom + 2;
    }

    /* Static liquid glass surfaces (header, footer); hovered item is animated smoothly per frame. */
    staticGlassCount = 0;
    const glassEls = [
      document.querySelector(".index-page .site-header"),
      document.querySelector(".index-page .site-credit-footer")
    ];
    for (const el of glassEls) {
      if (!el || staticGlassCount >= 3) continue;
      const r = el.getBoundingClientRect();
      if (r.right <= r.left || r.bottom <= r.top || r.bottom <= 0 || r.top >= height) continue;
      const offset = staticGlassCount * 4;
      glassBuf[offset] = r.left;
      glassBuf[offset + 1] = r.top;
      glassBuf[offset + 2] = r.right;
      glassBuf[offset + 3] = r.bottom;
      glassStrengthBuf[staticGlassCount] = 1;
      staticGlassCount += 1;
    }
    if (hoveredGlass) {
      const r = hoveredGlass.getBoundingClientRect();
      if (r.right > r.left && r.bottom > r.top) {
        hoverTargetRect = [r.left, r.top, r.right, r.bottom];
        if (!hoverRect || hoverStrength < .02) hoverRect = [...hoverTargetRect];
      }
    }
    layoutDirty = false;
  }

  function packVec4(list, buf) {
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const offset = i * 4;
      buf[offset] = item[0];
      buf[offset + 1] = item[1];
      buf[offset + 2] = item[2];
      buf[offset + 3] = item[3];
    }
  }

  function draw() {
    if (!initialized || lost || !active()) return;
    if (layoutDirty) readLayout();

    const wall = now();
    const dark = document.documentElement.dataset.theme === "midnight-navy";

    if (taps.length) taps = taps.filter((t) => wall - t[2] < 4);
    if (wakes.length) wakes = wakes.filter((w) => wall - w[2] < 2.4);

    gl.useProgram(program);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    two("viewport", canvas.width, canvas.height);
    two("pane", width, height);
    two("cellSize", 6.5 * scale, 13 * scale);
    two("gridOrigin", 0, 0);
    integer("columns", Math.ceil(width / 6.5));
    one("seed", 3197);
    one("clockTime", time);
    one("wallTime", wall);
    one("reveal", 1);
    one("fillRate", .96);
    one("changeRate", .32);
    four("flow", .48, 27, 470, 150);
    four("bending", 105, 360, .49, .4);
    four("textureShape", .62, .72, .8, .65);
    four("quiet", 250, 150, 1, .45);
    four("activity", .025, dark ? .23 : .13, 0, 0);
    one("tail", .4);
    one("sweep", .3);
    one("evolve", 1.5);
    one("friction", .6);

    let totalGlass = staticGlassCount;
    let hoverGlassIndex = -1;
    if (hoverRect && hoverStrength > .003 && totalGlass < 4) {
      hoverGlassIndex = totalGlass;
      const offset = totalGlass * 4;
      glassBuf[offset] = hoverRect[0];
      glassBuf[offset + 1] = hoverRect[1];
      glassBuf[offset + 2] = hoverRect[2];
      glassBuf[offset + 3] = hoverRect[3];
      glassStrengthBuf[totalGlass] = hoverStrength;
      totalGlass += 1;
    }
    if (previewRect && previewStrength > .003 && totalGlass < 4) {
      const offset = totalGlass * 4;
      glassBuf[offset] = previewRect[0];
      glassBuf[offset + 1] = previewRect[1];
      glassBuf[offset + 2] = previewRect[2];
      glassBuf[offset + 3] = previewRect[3];
      glassStrengthBuf[totalGlass] = previewStrength;
      totalGlass += 1;
    }

    integer("zoneCount", zoneCount);
    if (zoneCount) gl.uniform4fv(loc("zones"), zoneBuf, 0, zoneCount * 4);
    integer("glassCount", totalGlass);
    integer("hoverGlass", hoverGlassIndex);
    if (totalGlass) {
      gl.uniform4fv(loc("glass"), glassBuf, 0, totalGlass * 4);
      gl.uniform1fv(loc("glassStrength"), glassStrengthBuf, 0, totalGlass);
    }
    integer("tapCount", taps.length);
    if (taps.length) {
      packVec4(taps, tapBuf);
      gl.uniform4fv(loc("taps"), tapBuf, 0, taps.length * 4);
    }
    integer("wakeCount", wakes.length);
    if (wakes.length) {
      packVec4(wakes, wakeBuf);
      gl.uniform4fv(loc("wakes"), wakeBuf, 0, wakes.length * 4);
    }

    gl.uniform3fv(loc("inkColor"), dark ? [.30, .56, .72] : [.27, .40, .49]);
    gl.uniform3fv(loc("glowColor"), dark ? [.42, .76, .95] : [.19, .41, .55]);
    one("inkOpacity", dark ? .70 : .46);

    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, Math.ceil(width / 6.5) * Math.ceil(height / 13));
  }

  function tick(ms) {
    frame = 0;
    if (document.hidden || !active() || lost || motion.matches) return;
    const dt = Math.min((ms - last) / 1000, .06);
    last = ms;
    time += dt;
    /* Smoothly ease hovered glass refraction in/out and glide between rows. */
    const targetStrength = hoveredGlass ? 1 : 0;
    const ease = 1 - Math.exp(-dt * (hoveredGlass ? 11 : 9));
    hoverStrength += (targetStrength - hoverStrength) * ease;
    if (hoverStrength < .002 && !hoveredGlass) hoverStrength = 0;
    if (hoverRect && hoverTargetRect) {
      const glide = 1 - Math.exp(-dt * 15);
      for (let i = 0; i < 4; i += 1) hoverRect[i] += (hoverTargetRect[i] - hoverRect[i]) * glide;
    }
    /* Smoothly refract behind the hover preview card while visible. */
    const previewEl = document.querySelector(".preview-card.is-visible");
    const targetPreview = previewEl ? 1 : 0;
    previewStrength += (targetPreview - previewStrength) * (1 - Math.exp(-dt * (previewEl ? 11 : 9)));
    if (previewStrength < .002 && !previewEl) previewStrength = 0;
    if (previewEl) {
      const pr = previewEl.getBoundingClientRect();
      if (pr.right > pr.left && pr.bottom > pr.top) previewRect = [pr.left, pr.top, pr.right, pr.bottom];
    }
    /* Cap at 60 fps (14.5 ms avoids skipping frames on 60 Hz displays). */
    if (ms - painted >= 14.5) {
      draw();
      painted = ms;
    }
    frame = requestAnimationFrame(tick);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (lost || document.hidden || !active()) return;
    if (!ensureInitialized()) return;
    if (motion.matches) {
      taps = [];
      wakes = [];
      pointer = null;
    }
    draw();
    last = performance.now();
    if (!motion.matches) frame = requestAnimationFrame(tick);
  }

  function fallback() {
    failed = true;
    canvas.hidden = true;
    window.glyphWindFallback = true;
    original.style.visibility = "visible";
    window.dispatchEvent(new Event("site-field-change"));
  }

  window.addEventListener("pointermove", (event) => {
    if (motion.matches || !active() || event.pointerType !== "mouse") return;
    const t = now();
    const x = event.clientX;
    const y = event.clientY;
    if (pointer && t - pointer.t < .2) {
      const distance = Math.hypot(x - pointer.x, y - pointer.y);
      if (distance < 12 || t - pointer.t < .025) return;
      wakes.push([x, y, t, Math.min(.8, distance / 90)]);
      if (wakes.length > 32) wakes.shift();
    }
    pointer = { x, y, t };
  }, { passive: true });

  window.addEventListener("pointerdown", (event) => {
    if (motion.matches || !active() || event.button !== 0 || event.target.closest("a, button, input, select, textarea")) return;
    taps.push([event.clientX, event.clientY, now(), .85]);
    if (taps.length > MAX_TAPS) taps.shift();
  }, { passive: true });

  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 120);
  }, { passive: true });

  window.addEventListener("site-theme-change", refresh);
  window.addEventListener("site-field-change", refresh);
  document.addEventListener("visibilitychange", refresh);
  motion.addEventListener("change", refresh);

  const invalidate = () => {
    layoutDirty = true;
    if (motion.matches) refresh();
  };
  document.addEventListener("scroll", invalidate, { passive: true, capture: true });
  document.fonts?.ready.then(invalidate);

  /* Track hovered list row so the shader refracts glyphs through its glass pill. */
  const workContainer = document.querySelector(".index-main");
  if (workContainer) {
    workContainer.addEventListener("pointerover", (event) => {
      if (event.pointerType === "touch") return;
      const item = event.target.closest(".work-item");
      if (item !== hoveredGlass) {
        hoveredGlass = item;
        invalidate();
      }
    }, { passive: true });
    workContainer.addEventListener("pointerleave", () => {
      if (hoveredGlass) {
        hoveredGlass = null;
        invalidate();
      }
    }, { passive: true });
  }

  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
    cancelAnimationFrame(frame);
  });
  canvas.addEventListener("webglcontextrestored", () => {
    lost = false;
    try { setup(); } catch { fallback(); }
  });

  if (active()) refresh();
})();
