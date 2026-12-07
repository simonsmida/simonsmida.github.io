/*
 * Exact client-side Float32 CNN forward/backward engine and attribution methods
 * for SmallMNISTCNN:
 *   Conv2d(1->8, 3x3, pad=1) -> ReLU -> MaxPool2d(2)
 *   Conv2d(8->16, 3x3, pad=1) -> ReLU -> MaxPool2d(2)
 *   Linear(784->32) -> ReLU -> Linear(32->10)
 */
(function (root) {
  "use strict";

  function unpackWeights(buffer) {
    const f = new Float32Array(buffer);
    let o = 0;
    const take = (n) => { const s = f.subarray(o, o + n); o += n; return s; };
    return {
      c1w: take(8 * 1 * 9),
      c1b: take(8),
      c2w: take(16 * 8 * 9),
      c2b: take(16),
      fc1w: take(32 * 784),
      fc1b: take(32),
      fc2w: take(10 * 32),
      fc2b: take(10)
    };
  }

  function conv2dForward(x, inC, H, W, w, b, outC) {
    const out = new Float32Array(outC * H * W);
    for (let oc = 0; oc < outC; oc++) {
      const bias = b[oc];
      const wOffO = oc * inC * 9;
      const oBase = oc * H * W;
      for (let i = 0; i < H; i++) {
        for (let j = 0; j < W; j++) {
          let s = bias;
          for (let ic = 0; ic < inC; ic++) {
            const xBase = ic * H * W;
            const wBase = wOffO + ic * 9;
            for (let di = -1; di <= 1; di++) {
              const ii = i + di;
              if (ii < 0 || ii >= H) continue;
              const rowOff = xBase + ii * W;
              const kRow = wBase + (di + 1) * 3;
              for (let dj = -1; dj <= 1; dj++) {
                const jj = j + dj;
                if (jj < 0 || jj >= W) continue;
                s += x[rowOff + jj] * w[kRow + dj + 1];
              }
            }
          }
          out[oBase + i * W + j] = s > 0 ? s : 0; // fused ReLU
        }
      }
    }
    return out;
  }

  function maxPool2dForward(x, C, H, W) {
    const H2 = H >> 1, W2 = W >> 1;
    const out = new Float32Array(C * H2 * W2);
    const argmax = new Int32Array(C * H2 * W2);
    for (let c = 0; c < C; c++) {
      const xBase = c * H * W;
      const oBase = c * H2 * W2;
      for (let i = 0; i < H2; i++) {
        for (let j = 0; j < W2; j++) {
          const i0 = i << 1, j0 = j << 1;
          const idx00 = xBase + i0 * W + j0;
          const idx01 = idx00 + 1;
          const idx10 = idx00 + W;
          const idx11 = idx10 + 1;
          let bestIdx = idx00, bestVal = x[idx00];
          if (x[idx01] > bestVal) { bestVal = x[idx01]; bestIdx = idx01; }
          if (x[idx10] > bestVal) { bestVal = x[idx10]; bestIdx = idx10; }
          if (x[idx11] > bestVal) { bestVal = x[idx11]; bestIdx = idx11; }
          const oIdx = oBase + i * W2 + j;
          out[oIdx] = bestVal;
          argmax[oIdx] = bestIdx;
        }
      }
    }
    return { out, argmax };
  }

  function forward(x, W) {
    const a1 = conv2dForward(x, 1, 28, 28, W.c1w, W.c1b, 8);
    const p1 = maxPool2dForward(a1, 8, 28, 28);
    const a2 = conv2dForward(p1.out, 8, 14, 14, W.c2w, W.c2b, 16);
    const p2 = maxPool2dForward(a2, 16, 14, 14);

    const h = new Float32Array(32);
    const flat = p2.out;
    for (let o = 0; o < 32; o++) {
      let s = W.fc1b[o];
      const off = o * 784;
      for (let k = 0; k < 784; k++) s += flat[k] * W.fc1w[off + k];
      h[o] = s > 0 ? s : 0;
    }

    const logits = new Float32Array(10);
    let maxL = -Infinity;
    for (let o = 0; o < 10; o++) {
      let s = W.fc2b[o];
      const off = o * 32;
      for (let k = 0; k < 32; k++) s += h[k] * W.fc2w[off + k];
      logits[o] = s;
      if (s > maxL) maxL = s;
    }

    const probs = new Float32Array(10);
    let sumExp = 0;
    for (let o = 0; o < 10; o++) {
      const e = Math.exp(logits[o] - maxL);
      probs[o] = e;
      sumExp += e;
    }
    for (let o = 0; o < 10; o++) probs[o] /= sumExp;

    return { a1, p1, a2, p2, h, logits, probs };
  }

  function conv2dBackwardInput(dOut, outAct, inC, H, W, w, outC) {
    const dIn = new Float32Array(inC * H * W);
    for (let oc = 0; oc < outC; oc++) {
      const oBase = oc * H * W;
      const wOffO = oc * inC * 9;
      for (let i = 0; i < H; i++) {
        for (let j = 0; j < W; j++) {
          const oIdx = oBase + i * W + j;
          if (outAct[oIdx] <= 0) continue; // ReLU gate
          const g = dOut[oIdx];
          if (g === 0) continue;
          for (let ic = 0; ic < inC; ic++) {
            const xBase = ic * H * W;
            const wBase = wOffO + ic * 9;
            for (let di = -1; di <= 1; di++) {
              const ii = i + di;
              if (ii < 0 || ii >= H) continue;
              const rowOff = xBase + ii * W;
              const kRow = wBase + (di + 1) * 3;
              for (let dj = -1; dj <= 1; dj++) {
                const jj = j + dj;
                if (jj < 0 || jj >= W) continue;
                dIn[rowOff + jj] += g * w[kRow + dj + 1];
              }
            }
          }
        }
      }
    }
    return dIn;
  }

  /* Exact gradient of pre-softmax logit[target] w.r.t. input and conv2 activations. */
  function backward(cache, target, W) {
    const dh = new Float32Array(32);
    const fc2Off = target * 32;
    for (let k = 0; k < 32; k++) {
      dh[k] = cache.h[k] > 0 ? W.fc2w[fc2Off + k] : 0;
    }

    const dFlat = new Float32Array(784);
    for (let o = 0; o < 32; o++) {
      const g = dh[o];
      if (g === 0) continue;
      const off = o * 784;
      for (let k = 0; k < 784; k++) dFlat[k] += g * W.fc1w[off + k];
    }

    const dA2 = new Float32Array(16 * 14 * 14);
    const am2 = cache.p2.argmax;
    for (let k = 0; k < 784; k++) dA2[am2[k]] += dFlat[k];

    const dP1 = conv2dBackwardInput(dA2, cache.a2, 8, 14, 14, W.c2w, 16);

    const dA1 = new Float32Array(8 * 28 * 28);
    const am1 = cache.p1.argmax;
    for (let k = 0; k < 8 * 14 * 14; k++) dA1[am1[k]] += dP1[k];

    const dX = conv2dBackwardInput(dA1, cache.a1, 1, 28, 28, W.c1w, 8);
    return { dX, dA2 };
  }

  /* ---- Attribution methods ---------------------------------------------- */

  function vanillaGrad(x, target, W) {
    const cache = forward(x, W);
    const { dX } = backward(cache, target, W);
    return { map: dX, signed: true };
  }

  function gradInput(x, target, W) {
    const cache = forward(x, W);
    const { dX } = backward(cache, target, W);
    const map = new Float32Array(784);
    for (let i = 0; i < 784; i++) map[i] = x[i] * dX[i];
    return { map, signed: true };
  }

  function integratedGradients(x, target, W, steps = 32) {
    const scaled = new Float32Array(784);
    const avgGrad = new Float32Array(784);
    for (let s = 0; s < steps; s++) {
      const alpha = (s + 0.5) / steps;
      for (let i = 0; i < 784; i++) scaled[i] = x[i] * alpha;
      const cache = forward(scaled, W);
      const { dX } = backward(cache, target, W);
      for (let i = 0; i < 784; i++) avgGrad[i] += dX[i];
    }
    const map = new Float32Array(784);
    let sum = 0;
    const inv = 1 / steps;
    for (let i = 0; i < 784; i++) {
      const v = x[i] * avgGrad[i] * inv;
      map[i] = v;
      sum += v;
    }
    const fX = forward(x, W).logits[target];
    const f0 = forward(new Float32Array(784), W).logits[target];
    return { map, signed: true, sum, delta: fX - f0 };
  }

  function smoothGrad(x, target, W, samples = 24, sigma = 0.15) {
    /* Deterministic Mulberry32 + Box-Muller so repeated views don't flicker. */
    let seed = 0x9e3779b9;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-7, rand()))) * Math.cos(2 * Math.PI * rand());

    const noisy = new Float32Array(784);
    const map = new Float32Array(784);
    for (let s = 0; s < samples; s++) {
      for (let i = 0; i < 784; i++) {
        const v = x[i] + gauss() * sigma;
        noisy[i] = v < 0 ? 0 : v > 1 ? 1 : v;
      }
      const cache = forward(noisy, W);
      const { dX } = backward(cache, target, W);
      for (let i = 0; i < 784; i++) map[i] += dX[i];
    }
    for (let i = 0; i < 784; i++) map[i] /= samples;
    return { map, signed: true };
  }

  function occlusion(x, target, W, patch = 4, stride = 2) {
    const baseLogit = forward(x, W).logits[target];
    const buf = new Float32Array(x);
    const sum = new Float32Array(784);
    const cnt = new Float32Array(784);
    for (let r = 0; r <= 28 - patch; r += stride) {
      for (let c = 0; c <= 28 - patch; c += stride) {
        for (let dr = 0; dr < patch; dr++) {
          const row = (r + dr) * 28;
          for (let dc = 0; dc < patch; dc++) buf[row + c + dc] = 0;
        }
        const drop = baseLogit - forward(buf, W).logits[target];
        for (let dr = 0; dr < patch; dr++) {
          const row = (r + dr) * 28;
          for (let dc = 0; dc < patch; dc++) {
            const idx = row + c + dc;
            buf[idx] = x[idx];
            sum[idx] += drop;
            cnt[idx] += 1;
          }
        }
      }
    }
    const map = new Float32Array(784);
    for (let i = 0; i < 784; i++) map[i] = cnt[i] ? sum[i] / cnt[i] : 0;
    return { map, signed: true };
  }

  function gradCAM(x, target, W) {
    const cache = forward(x, W);
    const { dA2 } = backward(cache, target, W);
    const cam14 = new Float32Array(14 * 14);
    for (let c = 0; c < 16; c++) {
      const off = c * 196;
      let alpha = 0;
      for (let k = 0; k < 196; k++) alpha += cache.a2[off + k] > 0 ? dA2[off + k] : 0;
      alpha /= 196;
      for (let k = 0; k < 196; k++) cam14[k] += alpha * cache.a2[off + k];
    }
    for (let k = 0; k < 196; k++) if (cam14[k] < 0) cam14[k] = 0;

    /* Bilinear upsample 14x14 -> 28x28 */
    const map = new Float32Array(784);
    for (let i = 0; i < 28; i++) {
      const y = (i + 0.5) * 0.5 - 0.5;
      const y0 = Math.max(0, Math.min(13, Math.floor(y)));
      const y1 = Math.min(13, y0 + 1);
      const wy = Math.max(0, Math.min(1, y - y0));
      for (let j = 0; j < 28; j++) {
        const xCoord = (j + 0.5) * 0.5 - 0.5;
        const x0 = Math.max(0, Math.min(13, Math.floor(xCoord)));
        const x1 = Math.min(13, x0 + 1);
        const wx = Math.max(0, Math.min(1, xCoord - x0));
        const v00 = cam14[y0 * 14 + x0], v01 = cam14[y0 * 14 + x1];
        const v10 = cam14[y1 * 14 + x0], v11 = cam14[y1 * 14 + x1];
        map[i * 28 + j] = (v00 * (1 - wx) + v01 * wx) * (1 - wy) + (v10 * (1 - wx) + v11 * wx) * wy;
      }
    }
    return { map, signed: false };
  }

  /* Center a hand-drawn 28x28 digit by bounding box & center of mass (like MNIST). */
  function centerDigit(x) {
    let minR = 28, maxR = -1, minC = 28, maxC = -1, mass = 0;
    for (let r = 0; r < 28; r++) {
      for (let c = 0; c < 28; c++) {
        const v = x[r * 28 + c];
        if (v > 0.05) {
          if (r < minR) minR = r;
          if (r > maxR) maxR = r;
          if (c < minC) minC = c;
          if (c > maxC) maxC = c;
          mass += v;
        }
      }
    }
    if (mass < 0.2 || maxR < minR) return x;

    const bh = maxR - minR + 1, bw = maxC - minC + 1;
    const scale = 20 / Math.max(bh, bw);
    const out = new Float32Array(784);
    const srcCy = (minR + maxR) * 0.5, srcCx = (minC + maxC) * 0.5;

    for (let r = 0; r < 28; r++) {
      for (let c = 0; c < 28; c++) {
        const sr = (r - 13.5) / scale + srcCy;
        const sc = (c - 13.5) / scale + srcCx;
        if (sr < 0 || sr > 27 || sc < 0 || sc > 27) continue;
        const r0 = Math.floor(sr), r1 = Math.min(27, r0 + 1), wr = sr - r0;
        const c0 = Math.floor(sc), c1 = Math.min(27, c0 + 1), wc = sc - c0;
        const v =
          (x[r0 * 28 + c0] * (1 - wc) + x[r0 * 28 + c1] * wc) * (1 - wr) +
          (x[r1 * 28 + c0] * (1 - wc) + x[r1 * 28 + c1] * wc) * wr;
        out[r * 28 + c] = v;
      }
    }
    return out;
  }

  root.MNISTEngine = {
    unpackWeights,
    forward,
    backward,
    vanillaGrad,
    gradInput,
    integratedGradients,
    smoothGrad,
    occlusion,
    gradCAM,
    centerDigit
  };
})(typeof window !== "undefined" ? window : globalThis);
