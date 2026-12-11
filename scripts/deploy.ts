// Deploys SealedCase on Sepolia against the official cUSDTMock and funds the table.
//   PRIVATE_KEY=... npx hardhat run --network sepolia scripts/deploy.ts
// Env: POINTS_ONLY=1 for a points-only table; FUND=<whole USDT> (default 1,000,000).
import { ethers, network } from "hardhat";
import { writeFileSync, mkdirSync } from "fs";

const CUSDT = "0x4E7B06D78965594eB5EF5414c357ca21E1554491";
const USDT = "0xa7dA08FafDC9097Cc0E7D4f113A61e31d7e8e9b0";

async function main() {
  const [deployer] = await ethers.getSigners();
  const pointsOnly = !!process.env.POINTS_ONLY;
  const f = await ethers.getContractFactory("SealedCase");
  const game = await f.deploy(pointsOnly ? ethers.ZeroAddress : CUSDT, USDT);
  const rc = await game.deploymentTransaction()!.wait();
  const addr = await game.getAddress();
  console.log(`SealedCase ${addr} (block ${rc!.blockNumber}, gas ${rc!.gasUsed})`);

  if (!pointsOnly) {
    const whole = BigInt(process.env.FUND ?? "1000000");
    const amount = whole * 1_000_000n;
    const usdt = new ethers.Contract(USDT, ["function mint(address,uint256)", "function approve(address,uint256) returns (bool)"], deployer);
    await (await usdt.mint(deployer.address, amount)).wait();
    await (await usdt.approve(addr, amount)).wait();
    await (await game.fund(amount, { gasLimit: 1_500_000 })).wait();
    console.log(`funded ${whole} cUSDT; budget ${await game.budget()}`);
  }
  const out = {
    network: network.name,
    chainId: 11155111,
    SealedCase: addr,
    deployBlock: rc!.blockNumber,
    cUSDT: pointsOnly ? ethers.ZeroAddress : CUSDT,
    USDT,
    tableHash: await game.tableHash(),
    deployedAt: new Date().toISOString(),
  };
  mkdirSync("addresses", { recursive: true });
  writeFileSync(`addresses/${network.name}.json`, JSON.stringify(out, null, 2) + "\n");
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
