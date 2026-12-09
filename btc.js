const Pm = (1n << 256n) - (1n << 32n) - 977n;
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

// ---- Satoshi ki genesis public key (04 + x + y) ----
const PUB = "04678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61de"
          + "b649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5f";
const Qx = BigInt("0x" + PUB.slice(2, 66));
const Qy = BigInt("0x" + PUB.slice(66, 130));
const Q  = [Qx, Qy];

console.log("=".repeat(64));
console.log("  TARGET: Satoshi ki genesis public key");
console.log("  address: 1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa  (~100 BTC)");
console.log("=".repeat(64));
console.log("  private key kahan hai : 0 .. N  (poora 256-bit range)");
console.log("  BSGS ko chahiye table : 2^128 = 3.4e38 entries");
console.log("  (duniya ki saari RAM se 10^19 guna zyada)");
console.log("=".repeat(64));
console.log("\n  Table banana SHURU... (RAM upar jaate dekho)\n");

const TARGET = 3.4e38;                 // 2^128 -- kitna banana 'chahiye'
const table = new Map();
let cur = null;                        // 0*G se shuru
let j = 0n;
const t0 = Date.now();

while (true) {                         // ye loop kabhi khatam NAHI hoga
  const key = cur === null ? "inf" : cur[0].toString(16);
  if (!table.has(key)) table.set(key, j);
  cur = add(cur, G);                   // agla: 1G, 2G, 3G, ...
  j++;

  if (j % 100000n === 0n) {            // har 1 lakh pe report
    const n    = Number(j);
    const secs = (Date.now() - t0) / 1000;
    const mem  = process.memoryUsage().heapUsed / 1e6;
    const pct  = n / TARGET * 100;
    console.log(`  banaye: ${n.toExponential(2)} entries  |  kaam poora: ${pct.toExponential(2)}%  |  RAM: ${mem.toFixed(0)} MB  |  ${secs.toFixed(1)}s`);
  }
}
