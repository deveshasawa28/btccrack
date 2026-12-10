// ===========================================================================
// kangaroo_fast.js  --  OPTIMIZED kangaroo (batch-inversion + herd)
//
//   node kangaroo_fast.js          -> scaling demo (20..40 bit)
//   node kangaroo_fast.js 40       -> ek 40-bit key crack karo
//
// Purane kangaroo.js se ~15-25x TEZ. Kaise?
//   1. HERD: 256 kangaroo ek saath chalte (ek nahi).
//   2. BATCH INVERSION (Montgomery trick): har step pe jo 256 modular-inverse
//      chahiye the (sabse SLOW cheez), wo sirf 1 inverse me ho jaate.
//      Yahi asli Bitcoin-puzzle solvers (JeanLucPons etc.) karte hain.
//
// Ye secp256k1 (256-bit) ko NAHI todega -- wall exponential hai. Par chhoti
// keys (jaise pubkey-exposed puzzles) ke liye yahi real tool hai.
// Pure JavaScript, koi library nahi.
// ===========================================================================

const P  = (1n << 256n) - (1n << 32n) - 977n;
const Nn = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
const Gx = 0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798n;
const Gy = 0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8n;
const G  = [Gx, Gy];

const m = a => { a %= P; return a < 0n ? a + P : a; };
function inv(a) {                 // ek modular inverse (SLOW -- isliye batch karte)
  let [lo, hi] = [m(a), P], [x0, x1] = [1n, 0n];
  while (lo > 1n) { const q = hi / lo; [lo, hi] = [hi - q * lo, lo]; [x0, x1] = [x1 - q * x0, x0]; }
  return m(x0);
}
function add(A, B) {
  if (!A) return B; if (!B) return A;
  const [x1, y1] = A, [x2, y2] = B;
  if (x1 === x2 && m(y1 + y2) === 0n) return null;
  let s;
  if (x1 === x2 && y1 === y2) s = m(3n * x1 * x1 * inv(2n * y1));
  else s = m((y2 - y1) * inv(x2 - x1));
  const x3 = m(s * s - x1 - x2);
  return [x3, m(s * (x1 - x3) - y1)];
}
function mul(k) { let r = null, a = G; while (k > 0n) { if (k & 1n) r = add(r, a); a = add(a, a); k >>= 1n; } return r; }

// BATCH INVERSION: n values ki inverse, sirf 1 asli inverse + kuch multiply
function batchInv(v) {
  const n = v.length, pre = new Array(n);
  let acc = 1n;
  for (let i = 0; i < n; i++) { pre[i] = acc; acc = m(acc * v[i]); }
  let ia = inv(acc);
  const out = new Array(n);
  for (let i = n - 1; i >= 0; i--) { out[i] = m(ia * pre[i]); ia = m(ia * v[i]); }
  return out;
}

// ---------------- HERD KANGAROO ----------------
// Q = k*G, k in [lo, hi) diya.  B kangaroo (aadhe TAME aadhe WILD).
// TAME: known jagah se (interval me faile hue).  WILD: Q se.
// Dono forward koodte, "distinguished points" share karte -> collision -> k.
function kangarooFast(Q, lo, hi, B = 256) {
  const w = hi - lo;
  const r = Math.max(8, Math.round(Math.log2(Number(w)) / 2) + 4);
  const jumps = []; for (let i = 0; i < r; i++) jumps.push(1n << BigInt(i));  // kood sizes
  const jpt = jumps.map(j => mul(j));
  const rB = BigInt(r), hidx = x => Number(((x % rB) + rB) % rB);
  const dpBits = Math.max(1, Math.floor(Math.log2(Number(w)) / 2) - 7);
  const dpMask = (1n << BigInt(dpBits)) - 1n;
  const half = B >> 1, step = w / BigInt(half) || 1n;

  const px = new Array(B), py = new Array(B), dist = new Array(B), tame = new Array(B);
  for (let i = 0; i < B; i++) {
    if (i < half) {                                   // TAME: interval me faila do
      const s = lo + BigInt(i) * step; const pt = mul(s);
      px[i] = pt[0]; py[i] = pt[1]; dist[i] = s; tame[i] = true;
    } else {                                          // WILD: Q + chhota offset
      const off = BigInt(i - half); const pt = off === 0n ? Q : add(Q, mul(off));
      px[i] = pt[0]; py[i] = pt[1]; dist[i] = off; tame[i] = false;
    }
  }

  const seen = new Map();
  let ops = 0;
  const maxOps = BigInt(Math.ceil(100 * Math.sqrt(Number(w)))) + 50000n;

  for (let t = 0n; t < maxOps; t += BigInt(B)) {
    // har kangaroo ka jump + denominator (xJ - x)
    const dens = new Array(B), ji = new Array(B);
    for (let i = 0; i < B; i++) {
      let idx = hidx(px[i]), d = m(jpt[idx][0] - px[i]), tries = 0;
      while (d === 0n && tries < r) { idx = (idx + 1) % r; d = m(jpt[idx][0] - px[i]); tries++; }  // rare guard
      ji[i] = idx; dens[i] = d === 0n ? 1n : d;
    }
    const invs = batchInv(dens);                      // <<< 256 inverse -> 1 inverse!
    for (let i = 0; i < B; i++) {
      if ((px[i] & dpMask) === 0n) {                   // distinguished point?
        const key = px[i].toString(16), o = seen.get(key);
        if (o && o.tame !== tame[i]) {                 // tame-wild collision!
          const cand = tame[i] ? dist[i] - o.dist : o.dist - dist[i];
          const kk = ((cand % Nn) + Nn) % Nn, chk = mul(kk);
          if (chk && chk[0] === Q[0] && chk[1] === Q[1]) return { k: kk, ops };  // verify
        } else if (!seen.has(key)) seen.set(key, { dist: dist[i], tame: tame[i] });
      }
      const jpx = jpt[ji[i]][0], jpy = jpt[ji[i]][1];
      const s = m((jpy - py[i]) * invs[i]);            // addition without own inverse
      const nx = m(s * s - px[i] - jpx);
      py[i] = m(s * (px[i] - nx) - py[i]); px[i] = nx; dist[i] += jumps[ji[i]];
    }
    ops += B;
  }
  return { k: null, ops };
}

// ---------------- wrappers ----------------
function randKey(bits) {
  const lo = 1n << BigInt(bits - 1), span = (1n << BigInt(bits)) - lo;
  let x = 0n; for (let i = 0; i < bits; i += 16) x = (x << 16n) | BigInt(Math.floor(Math.random() * 65536));
  return lo + (x % span);
}

const SAFE_LIMIT = 52;
function estimate(bits) {
  const steps = Math.pow(2, bits / 2) * 2;
  const rate = 150000;                      // is laptop ki optimized speed
  const secs = steps / rate, yrs = secs / (365.25 * 24 * 3600), age = 1.38e10;
  console.log(`  ${bits}-bit: ~2^${bits / 2 + 1} = ${steps.toExponential(1)} koods`);
  if (yrs < 1) console.log(`    time ~${secs.toExponential(1)} sec`);
  else if (yrs < 1e6) console.log(`    time ~${yrs.toExponential(1)} saal`);
  else console.log(`    time ~${yrs.toExponential(1)} saal (${(yrs / age).toExponential(1)}x universe)`);
  console.log(`  >> is laptop pe ${SAFE_LIMIT} bits tak practical. GPU pe ~70+ bit.`);
}

function attack(bits, verbose = true) {
  if (bits > SAFE_LIMIT) { console.log(`  ⚠️  ${bits} bits bahut bada!`); estimate(bits); return { dt: 0, ops: 0, ok: false, skipped: true }; }
  const priv = randKey(bits), pub = mul(priv);
  const lo = 1n << BigInt(bits - 1), hi = 1n << BigInt(bits);
  const t0 = Date.now();
  const { k, ops } = kangarooFast(pub, lo, hi);
  const dt = (Date.now() - t0) / 1000, ok = (k === priv);
  if (verbose) {
    console.log(`  asli private key : ${priv}`);
    console.log(`  kangaroo nikaali : ${k}`);
    console.log(`  match?           : ${ok ? "HAAN mil gayi!" : "nahi"}`);
    console.log(`  koods (ops)      : ${ops.toLocaleString()}`);
    console.log(`  time             : ${dt.toFixed(3)}s   (${Math.round(ops / dt).toLocaleString()} koods/sec)`);
  }
  return { dt, ops, ok };
}

function demo() {
  console.log("=".repeat(70));
  console.log("  FAST KANGAROO -- batch inversion + herd (chhoti keys)");
  console.log("=".repeat(70));
  console.log(`${"bits".padStart(5)} ${"koods".padStart(12)} ${"time".padStart(9)} ${"koods/sec".padStart(12)}   result`);
  console.log("-".repeat(70));
  for (const bits of [20, 24, 28, 32, 36, 40]) {
    const r = attack(bits, false);
    console.log(`${String(bits).padStart(5)} ${r.ops.toLocaleString().padStart(12)} ${(r.dt.toFixed(2) + "s").padStart(9)} ${Math.round(r.ops / r.dt).toLocaleString().padStart(12)}   ${r.ok ? "OK crack!" : "FAIL"}`);
    if (r.dt > 60) { console.log("  ...aage lamba, ruk rahe."); break; }
  }
  console.log();
  console.log("Batch inversion + herd = ~15-25x tez purane kangaroo se.");
  console.log("Par 256-bit = 2^128 koods = ~7x10^25 saal -> abhi bhi NAMUMKIN.");
  console.log("Speed badhti hai, par exponential wall nahi tootti. 🧱");
}

const arg = process.argv[2];
if (arg === "demo" || !arg) demo();
else {
  const bits = parseInt(arg);
  if (!bits || bits < 8) console.log("bits daalo (jaise 40), ya 'demo'");
  else { console.log(`${bits}-bit key fast-kangaroo se crack kar rahe...\n`); attack(bits); }
}
