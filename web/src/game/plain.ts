// Plain words for players. Errors from the decryption SDK, the wallet, the node or the gas tap are mapped to
// short sentences; anything that mentions the machinery underneath becomes one generic line.

export const DECRYPT_DOWN = "Zama's decryption network did not answer; try again.";
const CANCELLED_SIG = "You cancelled the signature. Nothing was decrypted.";
const CANCELLED_TX = "You cancelled in the wallet. Nothing was sent.";
const NO_GAS = "Not enough test ETH to pay for gas. Get some from a faucet, then try again.";

/** Words the screen never shows (they come from the SDK and node internals). */
const INTERNALS =
  /\bkms\b|handle|\bacl\b|ciphertext|signed values|relayer|gateway|coprocessor|threshold|eip-?712|0x[0-9a-f]{16,}/i;
const CANCEL = /reject|denied|cancel/i;

export function plainDecryptError(msg: string): string {
  if (CANCEL.test(msg)) return CANCELLED_SIG;
  if (INTERNALS.test(msg) || msg.length > 140 || /fetch|network|time(d)? ?out|abort|status|\b5\d\d\b/i.test(msg))
    return DECRYPT_DOWN;
  return msg;
}

export function plainTxError(msg: string, code?: number): string {
  if (code === 4001 || CANCEL.test(msg)) return CANCELLED_TX;
  if (/insufficient funds|exceeds the balance|gas \* price \+ value/i.test(msg)) return NO_GAS;
  if (/nonce|replacement transaction|already known/i.test(msg))
    return "The network is still taking your last transaction; try again in a few seconds.";
  if (INTERNALS.test(msg) || msg.length > 160) return "The transaction did not go through; try again.";
  return msg;
}

const WALLET_INSTEAD = "Play with your own wallet instead (faucet links below).";
const WALLET_LATER = "play with your own wallet (faucet links below).";

/** Why the gas tap said no, from its HTTP status and error text (status 0: it could not be reached). */
export function dripRefusal(status: number, error?: string): string {
  const e = error ?? "";
  if (status === 429 && /already/i.test(e))
    return `This browser's throwaway key already got its free gas today. Come back tomorrow, or ${WALLET_LATER}`;
  if (status === 429) return `The free gas tap has served your network 3 times today. ${WALLET_INSTEAD}`;
  if (status === 503 && /too high|price/i.test(e))
    return `Gas prices on Sepolia are too high right now for free gas. Try again later, or ${WALLET_LATER}`;
  if (status === 503) return `Today's free gas is used up. ${WALLET_INSTEAD}`;
  if (status === 0) return `The free gas tap is not reachable right now. ${WALLET_INSTEAD}`;
  return `The free gas tap could not send gas right now. ${WALLET_INSTEAD}`;
}
