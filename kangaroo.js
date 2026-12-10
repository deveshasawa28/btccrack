// ===========================================================================
// kangaroo.js  --  "smart" crack: Pollard's Kangaroo (lambda) method
//
//   node kangaroo.js         -> scaling demo (16..36 bit)
//   node kangaroo.js 32      -> ek 32-bit key crack karo
//
// BSGS vs KANGAROO ka farak:
//   BSGS     : √N time  AUR  √N memory  -> memory bharti hai -> CRASH
//   KANGAROO : √N time  par  ~constant (zero jaisa) memory  -> NO crash
//
// Isliye kangaroo bade keys bhi kar leta hai jahan BSGS crash ho jaata.
// PAR 256-bit (asli Bitcoin) pe time wall waise ki waise -> NAMUMKIN.
// Pure JavaScript, koi library nahi.
// ===========================================================================

// ---------------- secp256k1 (BigInt) ----------------
const Pm = (1n << 256n) - (1n << 32n) - 977n;
const Nn = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
const Gx = 0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798n;
const Gy = 0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8n;
const G  = [Gx, Gy];

function mod(a, m) { return ((a % m) + m) % m; }
function inv(a, m) {
  let [lo, hi] = [mod(a, m), m], [x0, x1] = [1n, 0n];
  while (lo > 1n) { const q = hi / lo; [lo, hi] = [hi - q * lo, lo]; [x0, x1] = [x1 - q * x0, x0]; }
  return mod(x0, m);
}
function add(P, Q) {
  if (!P) return Q;
  if (!Q) return P;
  const [x1, y1] = P, [x2, y2] = Q;
  if (x1 === x2 && mod(y1 + y2, Pm) === 0n) return null;
  let s;
  if (x1 === x2 && y1 === y2) s = mod(3n * x1 * x1 * inv(2n * y1, Pm), Pm);
  else s = mod((y2 - y1) * inv(x2 - x1, Pm), Pm);
  const x3 = mod(s * s - x1 - x2, Pm);
  const y3 = mod(s * (x1 - x3) - y1, Pm);
  return [x3, y3];
}
function mul(k, P) {                 // k * P  (double-and-add)
  let r = null, a = P || G;
  while (k > 0n) { if (k & 1n) r = add(r, a); a = add(a, a); k >>= 1n; }
  return r;
}

// ---------------- Pollard's Kangaroo ----------------
// Q = k*G diya hai, k in [0, 2^bits).  k wapas nikalo.
//
// Do "kangaroo" chhodte hain:
//   TAME (paltu)  : known jagah (L*G) se shuru, kood-kood ke nishaan chhodta
//   WILD (jungli) : Q se shuru, kood-kood ke TAME ke nishaan dhoondhta
// Dono same rule se koodte hain -> ek baar raasta mila to jud jaate hain.
// Jahan milte hain, wahan se k ka hisaab nikal aata.
//
// Khaas baat: sirf "distinguished points" (khaas points) yaad rakhte hain,
// pura table nahi -> memory ~constant -> crash nahi hota.
function kangaroo(Q, bits) {
  const L = 1n << BigInt(bits);
  const r = Math.max(8, Math.ceil(bits / 2) + 2);
  const jumps = []; for (let i = 0; i < r; i++) jumps.push(1n << BigInt(i));  // kood ke size
  const jumpPts = jumps.map(j => mul(j, G));                                  // har kood ka point
  const hidx = (P) => Number(P[0] % BigInt(r));                               // kaunsi kood
  const dpBits = Math.max(1, Math.floor(bits / 2) - 8);                       // khaas-point kitne virle
  const dpMask = (1n << BigInt(dpBits)) - 1n;
  const isDP = (P) => (P[0] & dpMask) === 0n;

  const seen = new Map();                 // sirf khaas points -> (dist, tame?)
  let T = mul(L, G), dT = L;              // TAME: scalar = dT (poora)
  let W = Q,         dW = 0n;             // WILD: scalar = k + dW
  let ops = 0, maxMem = 0;
  const maxOps = BigInt(Math.ceil(30 * Math.sqrt(Number(L)))) + 5000n;

  for (let step = 0n; step < maxOps; step++) {
    // --- TAME ek kood ---
    if (isDP(T)) {
      const key = T[0].toString(16), o = seen.get(key);
      if (o && !o.tame) return { k: mod(dT - o.dist, Nn), ops, mem: seen.size };
      if (!seen.has(key)) seen.set(key, { dist: dT, tame: true });
    }
    { const i = hidx(T); T = add(T, jumpPts[i]); dT += jumps[i]; ops++; }

    // --- WILD ek kood ---
    if (isDP(W)) {
      const key = W[0].toString(16), o = seen.get(key);
      if (o && o.tame) return { k: mod(o.dist - dW, Nn), ops, mem: seen.size };
      if (!seen.has(key)) seen.set(key, { dist: dW, tame: false });
    }
    { const i = hidx(W); W = add(W, jumpPts[i]); dW += jumps[i]; ops++; }

    if (seen.size > maxMem) maxMem = seen.size;
  }
  return { k: null, ops, mem: seen.size };
}

// ---------------- helpers ----------------
function randKey(bits) {
  const lo = 1n << BigInt(bits - 1), span = (1n << BigInt(bits)) - lo;
  let x = 0n; for (let i = 0; i < bits; i += 16) x = (x << 16n) | BigInt(Math.floor(Math.random() * 65536));
  return lo + (x % span);
}

const SAFE_LIMIT = 48;   // isse upar TIME deewar -> run nahi karte

function estimate(bits) {
  const steps = Math.pow(2, bits / 2) * 2;     // kangaroo ~2*sqrt(2^bits)
  const rate = 8000;                            // ~koods/sec (is laptop se)
  const secs = steps / rate;
  const yrs = secs / (365.25 * 24 * 3600);
  const age = 1.38e10;
  console.log(`  ${bits}-bit ke liye KANGAROO ko chahiye:`);
  console.log(`    koods (ops)   : ~2^${bits/2+1} = ${steps.toExponential(1)}`);
  if (yrs < 1) console.log(`    time          : ~${secs.toExponential(1)} sec`);
  else if (yrs < 1e6) console.log(`    time          : ~${yrs.toExponential(1)} saal`);
  else console.log(`    time          : ~${yrs.toExponential(1)} saal (${(yrs/age).toExponential(1)}x universe)`);
  console.log(`    memory        : ~thodi KB (yahi to kamaal hai -- crash nahi!)`);
  console.log(`  >> Memory to theek, par TIME deewar -> RUN NAHI kar rahe.`);
  console.log(`  >> ${SAFE_LIMIT} bits tak hi practical hai is laptop pe.`);
}

function attack(bits, verbose = true) {
  if (bits > SAFE_LIMIT) {
    console.log(`  ⚠️  ${bits} bits bahut bada hai!`);
    estimate(bits);
    return { dt: 0, ops: 0, ok: false, skipped: true };
  }
  const priv = randKey(bits);
  const pub = mul(priv, G);
  const t0 = Date.now();
  const { k, ops, mem } = kangaroo(pub, bits);
  const dt = (Date.now() - t0) / 1000;
  const ok = (k === priv);
  if (verbose) {
    console.log(`  asli private key   : ${priv}`);
    console.log(`  public key (x)     : ${pub[0].toString(16).slice(0, 32)}...`);
    console.log(`  kangaroo nikaali   : ${k}`);
    console.log(`  match?             : ${ok ? "HAAN mil gayi!" : "nahi (aur koods chahiye the)"}`);
    console.log(`  koods (ops)        : ${ops.toLocaleString()}`);
    console.log(`  memory (khaas pts) : ${mem.toLocaleString()}  <- itni hi, chahe key badi ho!`);
    console.log(`  time               : ${dt.toFixed(3)}s`);
  }
  return { dt, ops, ok, mem };
}

// ---------------- demo ----------------
function demo() {
  console.log("=".repeat(70));
  console.log("  KANGAROO CRACK -- public se private (kam memory, crash nahi)");
  console.log("=".repeat(70));
  console.log(`${"bits".padStart(5)} ${"koods".padStart(12)} ${"memory".padStart(9)} ${"time".padStart(10)}   result`);
  console.log("-".repeat(70));
  for (const bits of [16, 20, 24, 28, 32, 36]) {
    const r = attack(bits, false);
    console.log(`${String(bits).padStart(5)} ${r.ops.toLocaleString().padStart(12)} ${r.mem.toLocaleString().padStart(9)} ${(r.dt.toFixed(2)+"s").padStart(10)}   ${r.ok ? "OK crack!" : "FAIL"}`);
    if (r.dt > 60) { console.log("  ...aage bahut lamba, ruk rahe."); break; }
  }
  console.log();
  console.log("Dhyaan do: 'memory' column flat hai (~1000) chahe key badi ho jaaye!");
  console.log("BSGS me yahi memory double-double ho ke crash karti thi.");
  console.log("Kangaroo me memory solved -- par TIME ab bhi √N:");
  console.log("  256-bit = ~2^128 koods = ~10^27 saal = NAMUMKIN.");
  console.log("  Memory ki deewar todi, par time ki deewar atoot hai. 🧱");
}

// ---------------- ASLI public key pe live churn (256-bit) ----------------
// Satoshi ki genesis key (ya koi bhi pub key) daal ke dekho:
// BSGS -> crash hua tha. Kangaroo -> CRASH NAHI, bas hamesha chalega,
// memory flat, progress ~0%. Yahi "smart bhi bekaar" ka saboot.
const GENESIS_PUB = "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61de"
                  + "b649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f";

function modpow(b, e, m) { b = mod(b, m); let r = 1n; while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }

function parsePub(hex) {                       // 04+x+y  ya  02/03+x
  hex = hex.replace(/\s+/g, "");
  if (hex.slice(0, 2) === "04") {
    return [BigInt("0x" + hex.slice(2, 66)), BigInt("0x" + hex.slice(66, 130))];
  }
  const x = BigInt("0x" + hex.slice(2, 66));   // compressed: y wapas nikalo
  let y = modpow(mod(x * x % Pm * x + 7n, Pm), (Pm + 1n) / 4n, Pm);
  if ((y & 1n) !== BigInt(hex.slice(0, 2) === "03" ? 1 : 0)) y = Pm - y;
  return [x, y];
}

function crackPubLive(hex) {
  const Q = parsePub(hex);
  const onCurve = mod(Q[1] * Q[1], Pm) === mod(Q[0] * Q[0] % Pm * Q[0] + 7n, Pm);
  const isGenesis = hex.replace(/\s+/g, "") === GENESIS_PUB;

  console.log("=".repeat(70));
  console.log("  TARGET: asli public key" + (isGenesis ? "  (SATOSHI GENESIS, ~100 BTC)" : ""));
  console.log("  x =", Q[0].toString(16));
  console.log("  curve pe sahi point? ->", onCurve ? "HAAN" : "NAHI");
  console.log("=".repeat(70));
  console.log("  range : 0 .. N  (poora 256-bit)");
  console.log("  chahiye ~2^128 koods.  BSGS -> crash tha. Kangaroo -> dekho...");
  console.log("=".repeat(70));
  console.log("\n  Kangaroo kood raha hai... (RAM FLAT rahegi, crash NAHI hoga)\n");

  const bits = 256;
  const r = 130;
  const jumps = []; for (let i = 0; i < r; i++) jumps.push(1n << BigInt(i));
  const jumpPts = jumps.map(j => mul(j, G));
  const hidx = (P) => Number(P[0] % BigInt(r));

  let T = mul(1n << BigInt(bits), G), dT = 1n << BigInt(bits);   // tame
  let W = Q, dW = 0n;                                            // wild
  let ops = 0;
  const TARGET = 3.4e38;                 // ~2^128 (jitne koods 'chahiye')
  const t0 = Date.now();

  while (true) {                         // kabhi khatam nahi hoga -- par crash bhi nahi
    { const i = hidx(T); T = add(T, jumpPts[i]); dT += jumps[i]; }
    { const i = hidx(W); W = add(W, jumpPts[i]); dW += jumps[i]; }
    ops += 2;
    if (ops % 100000 === 0) {
      const secs = (Date.now() - t0) / 1000;
      const mem = process.memoryUsage().heapUsed / 1e6;
      const pct = ops / TARGET * 100;
      console.log(`  koods: ${ops.toExponential(2)}  |  kaam poora: ${pct.toExponential(2)}%  |  RAM: ${mem.toFixed(0)} MB (flat!)  |  ${secs.toFixed(1)}s`);
    }
  }
}

// ---------------- run ----------------
const arg = process.argv[2];
if (arg === "demo" || !arg) {
  demo();
} else if (arg === "genesis") {
  crackPubLive(GENESIS_PUB);
} else if (/^0[234][0-9a-fA-F]{60,}$/.test(arg)) {
  crackPubLive(arg);
} else {
  const bits = parseInt(arg);
  if (!bits || bits < 4) { console.log("daalo: bits number (jaise 32), 'demo', 'genesis', ya ek public key hex"); }
  else { console.log(`${bits}-bit key kangaroo se crack kar rahe hain...\n`); attack(bits); }
}
