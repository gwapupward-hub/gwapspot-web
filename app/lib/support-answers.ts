import { productBySlug } from "./ecosystem.ts";

// Answers for /support. Matching runs in the visitor's browser: nothing typed here is
// sent or stored, and there is no model call. Product answers are read from
// ecosystem.ts so they cannot drift from the product pages.

export type SupportAnswer = {
  id: string;
  question: string;
  keywords: string[];
  answer: string;
  source?: { href: string; label: string };
};

function product(slug: string, keywords: string[]): SupportAnswer {
  const p = productBySlug.get(slug);
  if (!p) throw new Error(`Unknown product: ${slug}`);
  return {
    id: slug,
    question: `What is ${p.name}?`,
    keywords,
    answer: `${p.summary} Status: ${p.status}.`,
    source: { href: `/ecosystem/${p.slug}`, label: `${p.name} page` },
  };
}

export const supportAnswers: SupportAnswer[] = [
  {
    id: "staff-dm",
    question: "Will support DM me first?",
    keywords: ["dm me", "dm'd me", "messaged me", "message me first", "direct message", "fake support", "impersonat", "scammer"],
    answer:
      "No. GWAP staff will never message you first, and nobody on the team will ask for your seed phrase, private key, or password. Anyone who does is a scammer.",
  },
  {
    id: "phishing",
    question: "I think I was phished or scammed. What do I do?",
    keywords: ["phished", "phishing", "fake site", "fake link", "suspicious link", "scam site", "scammed"],
    answer:
      "Disconnect the site from your wallet, don't sign anything new, and move remaining funds to a wallet you haven't connected to it. Then report it to support on Telegram with the wallet address or transaction signature.",
  },
  {
    id: "wallet-connect",
    question: "My wallet won't connect",
    keywords: ["wallet won't connect", "wallet wont connect", "can't connect", "cant connect", "connect wallet", "phantom"],
    answer:
      "Unlock your wallet, check that it's on the network the app expects, then refresh and try again. If it still fails, contact support with the app name and your browser.",
  },
  product("gns", ["gns", ".gwap", "gwap name"]),
  product("gwapscore", ["gwapscore", "gwap score", "reputation score"]),
  product("dimi", ["dimi"]),
  product("daily-ideas", ["daily ideas"]),
  product("marketplace", ["marketplace", "gwapspot marketplace"]),
  product("private-proof-vault", ["ppv", "private proof vault", "proof vault"]),
  product("occo", ["occo", "credit bureau"]),
  product("money-neva-sleeps", ["money neva sleeps", "money neva $leeps", "apparel", "merch"]),
  {
    id: "public-proof",
    question: "How do I verify my X account?",
    keywords: ["public proof", "proof of control", "verify my x", "verify x", "verify my twitter"],
    answer:
      "Public Proof verifies that you control an X account: you publish a one-time challenge, and GWAP reads that public post. GWAP does not post on your behalf.",
    source: { href: "/public-proof", label: "Public Proof" },
  },
  {
    id: "developer-api",
    question: "Is there a developer API?",
    keywords: ["developer api", "api key", "api", "wallet intelligence"],
    answer:
      "Yes. The Developer API offers server-to-server Wallet Intelligence. API keys and quotas are managed in the GWAP OS developer console.",
    source: { href: "/developers", label: "Developer platform" },
  },
  {
    id: "lil-gwapz",
    question: "Where do I get Lil Gwapz stickers?",
    keywords: ["lil gwapz", "lilgwapz", "stickers"],
    answer: "Start on the Lil Gwapz page.",
    source: { href: "/lil-gwapz", label: "Lil Gwapz" },
  },
  {
    id: "gwap",
    question: "What is GWAP?",
    keywords: ["what is gwap", "about gwap", "grind with a purpose"],
    answer:
      "GWAP (Grind With A Purpose) is a Solana ecosystem of connected products for identity, reputation, proof, and creative work.",
    source: { href: "/about", label: "About GWAP" },
  },
];

export const suggestedIds = ["gwap", "gns", "gwapscore", "staff-dm", "wallet-connect"];

export type SupportReply =
  | { kind: "answer"; entry: SupportAnswer }
  | { kind: "secret" | "urgent" | "price" | "none"; text: string };

function looksSecret(text: string): boolean {
  const listed = /,|\d+[.)]/.test(text);
  const words = (listed ? text.toLowerCase().replace(/\d+[.)]|,/g, " ") : text).trim().split(/\s+/);
  const seed = [12, 15, 18, 21, 24].includes(words.length) && words.every((w) => /^[a-z]{3,8}$/.test(w));
  const key = /[1-9A-HJ-NP-Za-km-z]{86,90}/.test(text);
  const bytes = /\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/.test(text);
  return seed || key || bytes;
}

const URGENT = /\b(hacked|stolen|drained|unauthori[sz]ed|lost (my )?(funds|sol|money|tokens))\b/i;
const PRICE =
  /\b(price prediction|token price|price of (the |your )?(token|coin)|should i (buy|sell|hold|invest)|good investment|wen (moon|lambo))\b/i;

function hasPhrase(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`).test(text);
}

export function replyTo(input: string): SupportReply {
  const text = input.trim();
  if (looksSecret(text)) {
    return {
      kind: "secret",
      text: "That looks like a seed phrase or private key. Never share one with anyone. It was not sent or saved by this search. If you have shared it elsewhere, move your funds to a new wallet.",
    };
  }
  if (URGENT.test(text)) {
    return {
      kind: "urgent",
      text: "Don't sign anything new, and never share your seed phrase or private key. Contact support on Telegram now with the wallet address or transaction signature.",
    };
  }
  if (PRICE.test(text)) {
    return { kind: "price", text: "Support can't discuss prices or give investment advice." };
  }

  const lower = text.toLowerCase().replace(/’/g, "'");
  let best: SupportAnswer | undefined;
  let bestScore = 0;
  for (const entry of supportAnswers) {
    const score = entry.keywords
      .filter((k) => hasPhrase(lower, k))
      .reduce((sum, k) => sum + k.split(" ").length, 0);
    if (score > bestScore) [best, bestScore] = [entry, score];
  }
  return best
    ? { kind: "answer", entry: best }
    : { kind: "none", text: "There's no confirmed answer for that here. Ask on Telegram and open a ticket." };
}
