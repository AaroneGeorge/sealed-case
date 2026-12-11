import { describe, expect, it } from "vitest";
import { DECRYPT_DOWN, dripRefusal, plainDecryptError, plainTxError } from "./plain";

describe("plain words", () => {
  it("hides decryption internals behind one sentence", () => {
    expect(plainDecryptError("KMS threshold not reached for handle 0xabc")).toBe(DECRYPT_DOWN);
    expect(plainDecryptError("Relayer responded with status 503")).toBe(DECRYPT_DOWN);
    expect(plainDecryptError("ACL: user not allowed")).toBe(DECRYPT_DOWN);
    expect(plainDecryptError("Failed to fetch")).toBe(DECRYPT_DOWN);
    expect(plainDecryptError("User rejected the request.")).toMatch(/cancelled the signature/);
  });

  it("maps wallet and node errors", () => {
    expect(plainTxError("User rejected the request.", 4001)).toMatch(/cancelled/);
    expect(plainTxError("insufficient funds for gas * price + value")).toMatch(/Not enough test ETH/);
    expect(plainTxError("nonce too low")).toMatch(/try again in a few seconds/);
    expect(plainTxError("Execution reverted.")).toBe("Execution reverted.");
  });

  it("explains each gas tap refusal and points to the wallet path", () => {
    expect(dripRefusal(429, "this address already got gas today")).toMatch(/already got its free gas today/);
    expect(dripRefusal(429, "this address already got gas today")).toMatch(
      /Come back tomorrow, or play with your own wallet/,
    );
    expect(dripRefusal(503, "gas prices are too high right now")).toMatch(
      /Gas prices on Sepolia are too high right now/,
    );
    expect(dripRefusal(503, "gas prices are too high right now")).toMatch(/own wallet/);
    expect(dripRefusal(429, "daily limit for your network reached")).toMatch(/3 times today/);
    expect(dripRefusal(503, "today's gas budget is used up")).toMatch(/Today's free gas is used up/);
    expect(dripRefusal(0)).toMatch(/not reachable/);
    for (const s of [0, 400, 429, 502, 503]) expect(dripRefusal(s)).toMatch(/own wallet/);
  });
});
