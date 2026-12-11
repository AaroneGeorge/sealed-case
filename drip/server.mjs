// Gas drip for "instant play": sends a small amount of Sepolia ETH to a fresh in-browser burner address so a
// judge can play without a wallet or a faucet. One claim per address, a few per IP per day, a global daily cap.
// The funded key comes from the environment only.
//   DRIP_KEY=0x... PORT=8787 ALLOW_ORIGIN=https://your.site node drip/server.mjs
import http from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { ethers } from "ethers";

const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const PORT = Number(process.env.PORT ?? 8787);
// Each claim covers GAMES full games (~13M gas each, audit included) at twice the current max fee, within bounds.
const GAMES = BigInt(process.env.DRIP_GAMES ?? 5);
const MIN_AMOUNT = ethers.parseEther(process.env.DRIP_MIN ?? "0.00001");
const MAX_AMOUNT = ethers.parseEther(process.env.DRIP_MAX ?? "0.002");
async function claimAmount() {
  const f = await provider.getFeeData();
  const perGas = f.maxFeePerGas ?? f.gasPrice ?? 0n;
  const want = GAMES * 13_000_000n * perGas * 2n;
  return want < MIN_AMOUNT ? MIN_AMOUNT : want > MAX_AMOUNT ? MAX_AMOUNT : want;
}
const PER_IP_PER_DAY = Number(process.env.PER_IP_PER_DAY ?? 3);
const DAILY_CAP = Number(process.env.DAILY_CAP ?? 300);
// Comma-separated list of allowed browser origins ("*" = any).
const ALLOW_ORIGINS = (process.env.ALLOW_ORIGIN ?? "*").split(",").map((o) => o.trim());
const STATE = new URL("./state.json", import.meta.url);

if (!process.env.DRIP_KEY) throw new Error("DRIP_KEY is not set");
const provider = new ethers.JsonRpcProvider(RPC, 11155111, { staticNetwork: true });
const wallet = new ethers.Wallet(process.env.DRIP_KEY, provider);

const day = () => new Date().toISOString().slice(0, 10);
let state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { claimed: {}, day: day(), ips: {}, today: 0 };
const save = () => writeFileSync(STATE, JSON.stringify(state));
function roll() {
  if (state.day !== day()) state = { ...state, day: day(), ips: {}, today: 0 };
}

let queue = Promise.resolve(); // one send at a time, so nonces never collide
const send = (to, value) => (queue = queue.then(() => wallet.sendTransaction({ to, value })));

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
  // Behind Tailscale Funnel the proxy appends the real client address last; earlier entries are client-supplied.
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",").pop().trim();
  if (state.claimed[address]) return reply(res, 429, { error: "this address already got gas", tx: state.claimed[address] });
  if ((state.ips[ip] ?? 0) >= PER_IP_PER_DAY) return reply(res, 429, { error: "daily limit for your network reached" });
  if (state.today >= DAILY_CAP) return reply(res, 503, { error: "today's gas budget is used up; use a wallet instead" });
  const amount = await claimAmount();
  if ((await provider.getBalance(address)) >= amount) return reply(res, 200, { ok: true, note: "already funded" });
  state.claimed[address] = "pending";
  state.ips[ip] = (state.ips[ip] ?? 0) + 1;
  state.today++;
  save();
  try {
    const tx = await send(address, amount);
    state.claimed[address] = tx.hash;
    save();
    reply(res, 200, { ok: true, tx: tx.hash, amount: ethers.formatEther(amount) });
  } catch (e) {
    delete state.claimed[address];
    state.ips[ip]--;
    state.today--;
    save();
    reply(res, 502, { error: "send failed", detail: String(e.shortMessage ?? e.message).slice(0, 160) });
  }
}

http
  .createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") return reply(res, 204, {});
      if (req.method === "GET" && req.url.startsWith("/health")) {
        roll();
        const bal = await provider.getBalance(wallet.address);
        return reply(res, 200, { ok: true, from: wallet.address, balance: ethers.formatEther(bal), perClaim: ethers.formatEther(await claimAmount()), today: state.today, cap: DAILY_CAP });
      }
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
