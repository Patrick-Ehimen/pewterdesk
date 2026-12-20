// What a selection names, for the selection lookup (design/extension 04h)
// and the "Look up" menu: a ticker ("SOL", "$sol", "SOL-USDT") or a
// well-known coin's name ("Solana"). The venues' market lists carry tickers
// only, so names come from this fixed table, bundled, never fetched. A name
// only turns into a ticker here: the caller still shows nothing unless the
// trader's venues list it.

import { coinOf } from "./coins";

/** Lower-case names to tickers. Words in everyday use ("optimism", "curve") are left out. */
const NAMES: Readonly<Record<string, string>> = {
  bitcoin: "BTC",
  ethereum: "ETH",
  ether: "ETH",
  solana: "SOL",
  ripple: "XRP",
  "binance coin": "BNB",
  dogecoin: "DOGE",
  cardano: "ADA",
  tron: "TRX",
  toncoin: "TON",
  avalanche: "AVAX",
  chainlink: "LINK",
  polkadot: "DOT",
  "shiba inu": "SHIB",
  litecoin: "LTC",
  "bitcoin cash": "BCH",
  uniswap: "UNI",
  stellar: "XLM",
  monero: "XMR",
  hyperliquid: "HYPE",
  aptos: "APT",
  arbitrum: "ARB",
  "internet computer": "ICP",
  cosmos: "ATOM",
  filecoin: "FIL",
  "ethereum classic": "ETC",
  injective: "INJ",
  celestia: "TIA",
  dogwifhat: "WIF",
  worldcoin: "WLD",
  jupiter: "JUP",
  ethena: "ENA",
  kaspa: "KAS",
  "fetch.ai": "FET",
  "the sandbox": "SAND",
  decentraland: "MANA",
  "axie infinity": "AXS",
  "lido dao": "LDO",
  starknet: "STRK",
  "pudgy penguins": "PENGU",
  berachain: "BERA",
  hedera: "HBAR",
  algorand: "ALGO",
  vechain: "VET",
  mantle: "MNT",
  polygon: "POL",
  zcash: "ZEC",
  tezos: "XTZ",
  sui: "SUI",
  pepe: "PEPE",
  bonk: "BONK",
};

/** A pair's quote or a perp's suffix, taken off a selected ticker. */
const SUFFIX = /[-/_]?(USDT|USDC|USD|PERP)$/i;

/** The coin a selection names, or undefined if it names none. */
export function selectionCoin(text: string): string | undefined {
  const words = text.trim().replace(/\s+/g, " ");
  if (words.length === 0 || words.length > 30) return undefined;
  const named = NAMES[words.toLowerCase()];
  if (named) return named;
  const cashtag = words.startsWith("$");
  const ticker = cashtag ? words.slice(1) : words;
  const bare = ticker.length > 4 ? ticker.replace(SUFFIX, "") : ticker;
  // A bare word counts only written as a ticker is ("THE", "kPEPE"), or as a
  // cashtag or a pair: "the" in a sentence is a word, not a coin.
  const written = cashtag || bare !== ticker || /^(k?[A-Z0-9]+)$/.test(bare);
  if (!written) return undefined;
  // Letters and digits, at least one letter ("1000PEPE" yes, "2024" no).
  if (!/^[A-Za-z0-9]{2,12}$/.test(bare) || !/[A-Za-z]/.test(bare)) return undefined;
  return coinOf(bare).coin;
}
