#!/usr/bin/env node
/**
 * Trains the exact 4 -> 12 (ReLU) -> 8 (ReLU) -> 2 (Sigmoid) neural network
 * matching ml/soil_health_model.py (TensorFlow Keras Sequential) in pure Node
 * so portable TF.js / Cloudflare Edge weights can be regenerated on Termux too.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, "../site/soil-model-weights.json");

const RANGES = {
  moisture_pct: [30, 100],
  temp_f: [40, 95],
  cn_ratio: [10, 60],
  ph: [4.5, 9.0],
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function targetScores(m, t, cn, ph) {
  const mScore = Math.exp(-(((m - 75) / 16) ** 2));
  const tScore = Math.exp(-(((t - 67) / 13) ** 2));
  const cnScore = Math.exp(-(((cn - 30) / 14) ** 2));
  const phScore = Math.exp(-(((ph - 6.8) / 1.1) ** 2));
  const vitality = 0.32 * mScore + 0.28 * tScore + 0.22 * cnScore + 0.18 * phScore;
  const carbon = 0.45 * cnScore + 0.3 * mScore + 0.15 * phScore + 0.1 * tScore;
  return [Math.max(0, Math.min(1, vitality)), Math.max(0, Math.min(1, carbon))];
}

function initLayer(inDim, outDim, rand) {
  const scale = Math.sqrt(2 / inDim);
  const kernel = Array.from({ length: inDim }, () =>
    Array.from({ length: outDim }, () => (rand() * 2 - 1) * scale)
  );
  const bias = Array.from({ length: outDim }, () => 0);
  return { kernel, bias };
}

const sigmoid = (x) => 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));

function forward(x, l1, l2, l3) {
  const z1 = l1.bias.map((b, j) => b + x.reduce((s, v, i) => s + v * l1.kernel[i][j], 0));
  const a1 = z1.map((v) => (v > 0 ? v : 0));
  const z2 = l2.bias.map((b, j) => b + a1.reduce((s, v, i) => s + v * l2.kernel[i][j], 0));
  const a2 = z2.map((v) => (v > 0 ? v : 0));
  const z3 = l3.bias.map((b, j) => b + a2.reduce((s, v, i) => s + v * l3.kernel[i][j], 0));
  const a3 = z3.map(sigmoid);
  return { z1, a1, z2, a2, z3, a3 };
}

const rand = mulberry32(27);
const samples = [];
for (let i = 0; i < 2400; i++) {
  const m = 30 + rand() * 70;
  const t = 40 + rand() * 55;
  const cn = 10 + rand() * 50;
  const ph = 4.5 + rand() * 4.5;
  samples.push({
    x: [(m - 30) / 70, (t - 40) / 55, (cn - 10) / 50, (ph - 4.5) / 4.5],
    y: targetScores(m, t, cn, ph),
  });
}

const trainSet = samples.slice(0, 2040);
const valSet = samples.slice(2040);

const l1 = initLayer(4, 12, rand);
const l2 = initLayer(12, 8, rand);
const l3 = initLayer(8, 2, rand);

// Adam optimizer state
function makeAdam(layer) {
  return {
    mK: layer.kernel.map((r) => r.map(() => 0)),
    vK: layer.kernel.map((r) => r.map(() => 0)),
    mB: layer.bias.map(() => 0),
    vB: layer.bias.map(() => 0),
  };
}
const adam = [makeAdam(l1), makeAdam(l2), makeAdam(l3)];
const layers = [l1, l2, l3];
let step = 0;
const lr = 0.012;
const b1 = 0.9;
const b2 = 0.999;
const eps = 1e-8;
const batchSize = 64;

for (let epoch = 0; epoch < 160; epoch++) {
  for (let start = 0; start < trainSet.length; start += batchSize) {
    const batch = trainSet.slice(start, start + batchSize);
    const gK = layers.map((l) => l.kernel.map((r) => r.map(() => 0)));
    const gB = layers.map((l) => l.bias.map(() => 0));

    for (const { x, y } of batch) {
      const { a1, a2, a3 } = forward(x, l1, l2, l3);
      const d3 = a3.map((o, k) => (2 / batch.length) * (o - y[k]) * o * (1 - o));
      for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) gK[2][i][j] += a2[i] * d3[j];
      for (let j = 0; j < 2; j++) gB[2][j] += d3[j];

      const d2 = a2.map((v, i) => (v > 0 ? d3.reduce((s, g, j) => s + g * l3.kernel[i][j], 0) : 0));
      for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) gK[1][i][j] += a1[i] * d2[j];
      for (let j = 0; j < 8; j++) gB[1][j] += d2[j];

      const d1 = a1.map((v, i) => (v > 0 ? d2.reduce((s, g, j) => s + g * l2.kernel[i][j], 0) : 0));
      for (let i = 0; i < 4; i++) for (let j = 0; j < 12; j++) gK[0][i][j] += x[i] * d1[j];
      for (let j = 0; j < 12; j++) gB[0][j] += d1[j];
    }

    step++;
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const A = adam[li];
      for (let i = 0; i < L.kernel.length; i++) {
        for (let j = 0; j < L.kernel[i].length; j++) {
          const g = gK[li][i][j];
          A.mK[i][j] = b1 * A.mK[i][j] + (1 - b1) * g;
          A.vK[i][j] = b2 * A.vK[i][j] + (1 - b2) * g * g;
          const mHat = A.mK[i][j] / (1 - b1 ** step);
          const vHat = A.vK[i][j] / (1 - b2 ** step);
          L.kernel[i][j] -= (lr * mHat) / (Math.sqrt(vHat) + eps);
        }
      }
      for (let j = 0; j < L.bias.length; j++) {
        const g = gB[li][j];
        A.mB[j] = b1 * A.mB[j] + (1 - b1) * g;
        A.vB[j] = b2 * A.vB[j] + (1 - b2) * g * g;
        const mHat = A.mB[j] / (1 - b1 ** step);
        const vHat = A.vB[j] / (1 - b2 ** step);
        L.bias[j] -= (lr * mHat) / (Math.sqrt(vHat) + eps);
      }
    }
  }
}

let absErr = 0;
for (const { x, y } of valSet) {
  const { a3 } = forward(x, l1, l2, l3);
  absErr += Math.abs(a3[0] - y[0]) + Math.abs(a3[1] - y[1]);
}
const valMae = absErr / (valSet.length * 2);

const roundArr = (arr) => arr.map((v) => (Array.isArray(v) ? roundArr(v) : Number(v.toFixed(6))));

const payload = {
  model: "izzianity27-soil-vitality-v1",
  framework: "tensorflow-keras-compatible",
  inputs: ["moisture_pct", "temp_f", "cn_ratio", "ph"],
  ranges: RANGES,
  outputs: ["vitality", "carbon_horizon"],
  val_mae: Number(valMae.toFixed(5)),
  layers: [
    { name: "hidden_1", activation: "relu", kernel: roundArr(l1.kernel), bias: roundArr(l1.bias) },
    { name: "hidden_2", activation: "relu", kernel: roundArr(l2.kernel), bias: roundArr(l2.bias) },
    { name: "soil_outputs", activation: "sigmoid", kernel: roundArr(l3.kernel), bias: roundArr(l3.bias) },
  ],
};

fs.writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");
console.log(`Exported ${OUT_PATH} — val_mae=${payload.val_mae}`);

// Quick sanity check on canonical bin profiles
for (const [label, vals] of [
  ["Optimal bin (75%, 67F, 30:1, pH 6.8)", [75, 67, 30, 6.8]],
  ["Too dry & hot (38%, 88F, 15:1, pH 5.2)", [38, 88, 15, 5.2]],
]) {
  const norm = [(vals[0] - 30) / 70, (vals[1] - 40) / 55, (vals[2] - 10) / 50, (vals[3] - 4.5) / 4.5];
  const { a3 } = forward(norm, l1, l2, l3);
  const gt = targetScores(...vals);
  console.log(
    `${label}: pred=(${(a3[0] * 100).toFixed(1)}, ${(a3[1] * 100).toFixed(1)}) vs gt=(${(gt[0] * 100).toFixed(1)}, ${(gt[1] * 100).toFixed(1)})`
  );
}
