// Verifies a deployed contract on Sourcify (API v2; key-free). Sourcify forwards the result to Blockscout,
// Routescan and Etherscan. hardhat-verify 2.1.3 still calls the removed v1 API, hence this script.
//   node scripts/verify-sourcify.mjs <address> [contracts/SealedCase.sol:SealedCase]
import { readdirSync, readFileSync, statSync } from "fs";

const [address, id = "contracts/SealedCase.sol:SealedCase"] = process.argv.slice(2);
const [file, name] = id.split(":");
const dir = "artifacts/build-info";
const builds = readdirSync(dir)
  .map((f) => ({ f, t: statSync(`${dir}/${f}`).mtimeMs }))
  .sort((a, b) => b.t - a.t)
  .map(({ f }) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")))
  .filter((b) => b.output.contracts[file]?.[name]);
if (!builds.length) throw new Error(`no build-info has ${id}; run npx hardhat compile`);
const b = builds[0];
const headers = { "content-type": "application/json", "user-agent": "sealed-case-verify/1.0" };
const res = await fetch(`https://sourcify.dev/server/v2/verify/11155111/${address}`, {
  method: "POST",
  headers,
  body: JSON.stringify({ stdJsonInput: b.input, compilerVersion: b.solcLongVersion, contractIdentifier: id }),
});
const { verificationId, ...rest } = await res.json();
if (!verificationId) throw new Error(JSON.stringify(rest));
for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  const s = await (await fetch(`https://sourcify.dev/server/v2/verify/${verificationId}`, { headers })).json();
  if (s.isJobCompleted) {
    console.log(JSON.stringify(s.contract ?? s.error, null, 2));
    break;
  }
}
