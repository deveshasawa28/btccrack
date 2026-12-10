// ===========================================================================
// kangaroo_fast2.js -- SINGLE-CORE optimized kangaroo
//
//   node kangaroo_fast2.js        -> scaling demo
//   node kangaroo_fast2.js 40     -> ek 40-bit key crack
//
// Single core hi. Koi multi-core "cheating" nahi -- asli challenge ye hai.
// Optimization (purane kangaroo_fast.js se upar):
//   * FAST REDUCTION: secp256k1 ka prime P = 2^256 - 2^32 - 977 khaas hai.
//     2^256 ≡ (2^32+977) mod P. Isse har "% P" (slow division) ki jagah
//     ek chhota multiply -- ~1.4x tez per operation.
//   * add/sub me bhi koi % nahi, sirf ek conditional subtract/add.
//   * batch inversion + herd (pehle se).
//
// NOTE: ye sab CONSTANT-factor tez karta. 256-bit ka exponential wall
// (2^128) in me se kisi se NAHI tootta -- na cores se, na single-core se.
// Pure JavaScript, koi library nahi.
// ===========================================================================

const P   = (1n << 256n) - (1n << 32n) - 977n;
const MASK = (1n << 256n) - 1n;
const C   = (1n << 32n) + 977n;                 // 2^256 ≡ C (mod P)
const Nn  = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
const Gx  = 0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798n;
const Gy  = 0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8n;

// ---- fast-reduction field arithmetic (no %P) ----
function mm(a, b) {                             // multiply mod P (fast reduction)
  let t = a * b, hi = t >> 256n;
  t = (t & MASK) + hi * C;
  hi = t >> 256n;
  t = (t & MASK) + hi * C;
  return t >= P ? t - P : t;
}
const am = (a, b) => { const t = a + b; return t >= P ? t - P : t; };   // add mod
const sm = (a, b) => { const t = a - b; return t < 0n ? t + P : t; };   // sub mod
function inv(a) {                               // modular inverse (batch me 1 baar)
  let [lo, hi] = [a % P, P], [x0, x1] = [1n, 0n]; if (lo < 0n) lo += P;
  while (lo > 1n) { const q = hi / lo; [lo, hi] = [hi - q * lo, lo]; [x0, x1] = [x1 - q * x0, x0]; }
  return x0 < 0n ? x0 + P : x0;
}
function add(A, B) {
  if (!A) return B; if (!B) return A;
  const [x1, y1] = A, [x2, y2] = B;
  if (x1 === x2 && am(y1, y2) === 0n) return null;
  let s;
  if (x1 === x2 && y1 === y2) s = mm(mm(3n * x1, x1), inv(am(y1, y1)));
  else s = mm(sm(y2, y1), inv(sm(x2, x1)));
  const x3 = sm(sm(mm(s, s), x1), x2);
  return [x3, sm(mm(s, sm(x1, x3)), y1)];
}
function mul(k) { let r = null, a = [Gx, Gy]; while (k > 0n) { if (k & 1n) r = add(r, a); a = add(a, a); k >>= 1n; } return r; }
function batchInv(v, n) {
  const pre = new Array(n); let acc = 1n;
  for (let i = 0; i < n; i++) { pre[i] = acc; acc = mm(acc, v[i]); }
  let ia = inv(acc); const out = new Array(n);
  for (let i = n - 1; i >= 0; i--) { out[i] = mm(ia, pre[i]); ia = mm(ia, v[i]); }
  return out;
}

// ---- herd kangaroo ----
function kangaroo(Q, lo, hi, B = 256) {
  const w = hi - lo, r = Math.max(8, Math.round(Math.log2(Number(w)) / 2) + 4);
  const jumps = []; for (let i = 0; i < r; i++) jumps.push(1n << BigInt(i));
  const jx = jumps.map(j => mul(j)[0]), jy = jumps.map(j => mul(j)[1]);
  const rB = BigInt(r), hidx = x => Number(((x % rB) + rB) % rB);
  const dpMask = (1n << BigInt(Math.max(1, Math.floor(Math.log2(Number(w)) / 2) - 7))) - 1n;
  const half = B >> 1, step = w / BigInt(half) || 1n;
  const px = new Array(B), py = new Array(B), dist = new Array(B), tame = new Array(B);
  for (let i = 0; i < B; i++) {
    if (i < half) { const s = lo + BigInt(i) * step, pt = mul(s); px[i] = pt[0]; py[i] = pt[1]; dist[i] = s; tame[i] = true; }
    else { const off = BigInt(i - half), pt = off === 0n ? Q : add(Q, mul(off)); px[i] = pt[0]; py[i] = pt[1]; dist[i] = off; tame[i] = false; }
  }
  const seen = new Map(); let ops = 0;
  const maxOps = BigInt(Math.ceil(100 * Math.sqrt(Number(w)))) + 50000n;
  const dens = new Array(B), ji = new Array(B);
  for (let t = 0n; t < maxOps; t += BigInt(B)) {
    for (let i = 0; i < B; i++) { let idx = hidx(px[i]), d = sm(jx[idx], px[i]), tr = 0; while (d === 0n && tr < r) { idx = (idx + 1) % r; d = sm(jx[idx], px[i]); tr++; } ji[i] = idx; dens[i] = d === 0n ? 1n : d; }
    const invs = batchInv(dens, B);
    for (let i = 0; i < B; i++) {
      if ((px[i] & dpMask) === 0n) {
        const o = seen.get(px[i]);
        if (o && o.t !== tame[i]) { const c = tame[i] ? dist[i] - o.d : o.d - dist[i]; const kk = ((c % Nn) + Nn) % Nn, ch = mul(kk); if (ch && ch[0] === Q[0]) return { k: kk, ops }; }
        else if (!seen.has(px[i])) seen.set(px[i], { d: dist[i], t: tame[i] });
      }
      const idx = ji[i], s = mm(sm(jy[idx], py[i]), invs[i]), nx = sm(sm(mm(s, s), px[i]), jx[idx]);
      py[i] = sm(mm(s, sm(px[i], nx)), py[i]); px[i] = nx; dist[i] += jumps[idx];
    }
    ops += B;
  }
  return { k: null, ops };
}

function randKey(bits) { const lo = 1n << BigInt(bits - 1), span = (1n << BigInt(bits)) - lo; let x = 0n; for (let i = 0; i < bits; i += 16) x = (x << 16n) | BigInt(Math.floor(Math.random() * 65536)); return lo + (x % span); }
function attack(bits, verbose = true) {
  const priv = randKey(bits), pub = mul(priv), lo = 1n << BigInt(bits - 1), hi = 1n << BigInt(bits);
  const t0 = Date.now(); const { k, ops } = kangaroo(pub, lo, hi); const dt = (Date.now() - t0) / 1000, ok = (k === priv);
  if (verbose) {
    console.log(`  asli key : ${priv}`);
    console.log(`  nikaali  : ${k}   (${ok ? "HAAN mil gayi" : "nahi"})`);
    console.log(`  ops      : ${ops.toLocaleString()}   time: ${dt.toFixed(2)}s   (${Math.round(ops / dt).toLocaleString()}/s)`);
  }
  return { dt, ops, ok };
}
function demo() {
  console.log("=".repeat(66));
  console.log("  SINGLE-CORE fast-reduction kangaroo");
  console.log("=".repeat(66));
  console.log(`${"bits".padStart(5)} ${"ops".padStart(12)} ${"time".padStart(9)} ${"ops/sec".padStart(11)}  result`);
  console.log("-".repeat(66));
  for (const bits of [24, 28, 32, 36, 40]) {
    const r = attack(bits, false);
    console.log(`${String(bits).padStart(5)} ${r.ops.toLocaleString().padStart(12)} ${(r.dt.toFixed(2) + "s").padStart(9)} ${Math.round(r.ops / r.dt).toLocaleString().padStart(11)}  ${r.ok ? "OK" : "FAIL"}`);
    if (r.dt > 45) { console.log("  ...aage lamba."); break; }
  }
  console.log("\n~190k ops/sec (fast reduction). Par 256-bit = 2^128 ops -> fir bhi namumkin.");
}
const arg = process.argv[2];
if (arg === "demo" || !arg) demo();
else { const bits = parseInt(arg); if (!bits || bits < 8) console.log("bits daalo (jaise 40) ya 'demo'"); else { console.log(`${bits}-bit crack (single core, fast reduction)...\n`); attack(bits); } }
