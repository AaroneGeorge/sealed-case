// Gas drip for "instant play": sends a small amount of Sepolia ETH to a fresh in-browser burner address so a
// judge can play without a wallet or a faucet. At most one claim per address per day (a later claim only when the
// address can no longer pay for a game), a few per network per day, and a global daily cap.
// The funded key comes from the environment only.
//   DRIP_KEY=0x... PORT=8787 ALLOW_ORIGIN=https://your.site node drip/server.mjs
import http from "node:http";
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";

const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const PORT = Number(process.env.PORT ?? 8787);
// Gas limits of the longest game, as the web app sets them (web/src/config.ts GAS_ONE_GAME).
const GAS_ONE_GAME = BigInt(process.env.DRIP_GAS_PER_GAME ?? 24_000_000);
const GAMES = BigInt(process.env.DRIP_GAMES ?? 5);
const MIN_AMOUNT = ethers.parseEther(process.env.DRIP_MIN ?? "0.00001");
const MAX_AMOUNT = ethers.parseEther(process.env.DRIP_MAX ?? "0.002");
const PER_IP_PER_DAY = Number(process.env.PER_IP_PER_DAY ?? 3);
const DAILY_CAP = Number(process.env.DAILY_CAP ?? 300);
// Below this balance the drip logs a warning (once an hour) and /health says low.
const LOW_BALANCE = ethers.parseEther(process.env.DRIP_LOW ?? "0.003");
// Comma-separated list of allowed browser origins ("*" = any).
const ALLOW_ORIGINS = (process.env.ALLOW_ORIGIN ?? "*").split(",").map((o) => o.trim());
const STATE = process.env.DRIP_STATE ?? fileURLToPath(new URL("./state.json", import.meta.url));

if (!process.env.DRIP_KEY) throw new Error("DRIP_KEY is not set");
const provider = new ethers.JsonRpcProvider(RPC, 11155111, { staticNetwork: true });
const wallet = new ethers.Wallet(process.env.DRIP_KEY, provider);

// ---- state: { day, today, ips: {key: n}, claimed: {address: {tx, day}} }, written atomically ----
const day = () => new Date().toISOString().slice(0, 10);
function load() {
  const fresh = { claimed: {}, day: day(), ips: {}, today: 0 };
  if (!existsSync(STATE)) return fresh;
  try {
    const s = JSON.parse(readFileSync(STATE, "utf8"));
    const claimed = {};
    for (const [a, v] of Object.entries(s.claimed ?? {}))
      if (v && v !== "pending") claimed[a] = typeof v === "string" ? { tx: v, day: s.day ?? "" } : v;
    return { claimed, day: s.day ?? day(), ips: s.ips ?? {}, today: Number(s.today) || 0 };
  } catch (e) {
    console.error(`state file unreadable (${e.message}); kept as state.json.bad, starting empty`);
    try {
      renameSync(STATE, STATE + ".bad");
    } catch {}
    return fresh;
  }
}
let state = load();
function save() {
  const tmp = STATE + ".tmp";
  writeFileSync(tmp, JSON.stringify(state));
  renameSync(tmp, STATE);
}
function roll() {
  if (state.day !== day()) state = { ...state, day: day(), ips: {}, today: 0 };
}

// ---- fees, priced exactly like the web app's suggestFees(): 4*base + max(2*tip, 100000) ----
async function perGas() {
  const [block, tipHex] = await Promise.all([provider.getBlock("latest"), provider.send("eth_maxPriorityFeePerGas", [])]);
  const tip = BigInt(tipHex) * 2n;
  return (block?.baseFeePerGas ?? 0n) * 4n + (tip > 100_000n ? tip : 100_000n);
}
// Shared reads, cached ~30 s so /health cannot be used to make the RPC throttle us.
let cache = { at: 0, p: null };
function chainInfo() {
  if (!cache.p || Date.now() - cache.at > 30_000) {
    cache = { at: Date.now(), p: Promise.all([perGas(), provider.getBalance(wallet.address)]) };
    cache.p.catch(() => (cache = { at: 0, p: null }));
  }
  return cache.p.then(([fee, balance]) => {
    const oneGame = GAS_ONE_GAME * fee;
    const want = GAMES * oneGame;
    const amount = want < MIN_AMOUNT ? MIN_AMOUNT : want > MAX_AMOUNT ? MAX_AMOUNT : want;
    return { oneGame, amount, balance, tooHigh: oneGame > MAX_AMOUNT };
  });
}
let lastLowWarn = 0;
function warnIfLow(balance) {
  if (balance < LOW_BALANCE && Date.now() - lastLowWarn > 3_600_000) {
    lastLowWarn = Date.now();
    console.error(`LOW BALANCE: drip ${wallet.address} holds ${ethers.formatEther(balance)} ETH; top it up`);
  }
}

// One send at a time so nonces never collide; a failed send must not poison the queue.
let queue = Promise.resolve();
function send(to, value) {
  const p = queue.then(() => wallet.sendTransaction({ to, value }));
  queue = p.catch(() => {});
  return p;
}

// Rate-limit key: the client address Funnel appends last (earlier entries are client-supplied); IPv6 by /64.
function ipKey(req) {
  const raw = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",").pop().trim();
  const ip = raw.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const full = [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  return full.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(":") + "::/64";
}

function reply(res, code, body) {
  const origin = res.req?.headers.origin;
  const allow = ALLOW_ORIGINS.includes("*") ? "*" : origin && ALLOW_ORIGINS.includes(origin) ? origin : ALLOW_ORIGINS[0];
  res.writeHead(code, {
    "content-type": "application/json",
    "access-control-allow-origin": allow,
    vary: "origin",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
  });
  res.end(JSON.stringify(body));
}

async function drip(req, res, body) {
  roll();
  let address;
  try {
    address = ethers.getAddress(JSON.parse(body).address);
  } catch {
    return reply(res, 400, { error: "bad address" });
  }
  const ip = ipKey(req);
  const prev = state.claimed[address];
  // Every check and the reservation happen before the first await, so a concurrent burst cannot overrun the caps.
  if (prev && (prev.tx === "pending" || prev.day === state.day))
    return reply(res, 429, { error: "this address already got gas today", tx: prev.tx });
  if ((state.ips[ip] ?? 0) >= PER_IP_PER_DAY) return reply(res, 429, { error: "daily limit for your network reached" });
  if (state.today >= DAILY_CAP) return reply(res, 503, { error: "today's gas budget is used up; use a wallet instead" });
  const today = state.day;
  state.claimed[address] = { tx: "pending", day: today };
  state.ips[ip] = (state.ips[ip] ?? 0) + 1;
  state.today++;
  save();
  const undo = () => {
    if (prev) state.claimed[address] = prev;
    else delete state.claimed[address];
    if (state.day === today) {
      state.ips[ip] = Math.max(0, (state.ips[ip] ?? 1) - 1);
      state.today = Math.max(0, state.today - 1);
    }
    save();
  };
  try {
    const info = await chainInfo();
    warnIfLow(info.balance);
    if (info.tooHigh) {
      undo();
      return reply(res, 503, { error: "gas prices are too high right now; use a wallet instead" });
    }
    if ((await provider.getBalance(address)) >= info.oneGame) {
      undo();
      return reply(res, 200, { ok: true, note: "already funded" });
    }
    const tx = await send(address, info.amount);
    state.claimed[address] = { tx: tx.hash, day: today };
    save();
    cache.at = 0; // the balance changed
    reply(res, 200, { ok: true, tx: tx.hash, amount: ethers.formatEther(info.amount) });
  } catch (e) {
    undo();
    reply(res, 502, { error: "send failed", detail: String(e.shortMessage ?? e.message).slice(0, 160) });
  }
}

async function health(res) {
  roll();
  const info = await chainInfo();
  warnIfLow(info.balance);
  const canPay = info.balance >= info.amount && !info.tooHigh && state.today < DAILY_CAP;
  return reply(res, 200, {
    ok: canPay,
    low: info.balance < LOW_BALANCE,
    from: wallet.address,
    balance: ethers.formatEther(info.balance),
    perClaim: ethers.formatEther(info.amount),
    today: state.today,
    cap: DAILY_CAP,
  });
}

http
  .createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") return reply(res, 204, {});
      if (req.method === "GET" && req.url.startsWith("/health")) return await health(res);
      if (req.method === "POST" && req.url.startsWith("/drip")) {
        let body = "";
        req.on("data", (c) => (body.length < 1000 ? (body += c) : req.destroy()));
        req.on("end", () => drip(req, res, body).catch((e) => reply(res, 500, { error: String(e.message).slice(0, 160) })));
        return;
      }
      reply(res, 404, { error: "not found" });
    } catch (e) {
      reply(res, 500, { error: String(e.message).slice(0, 160) });
    }
  })
  .listen(PORT, "127.0.0.1", () => console.log(`drip on 127.0.0.1:${PORT} from ${wallet.address}`));
