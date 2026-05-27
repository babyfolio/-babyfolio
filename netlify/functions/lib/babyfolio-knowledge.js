// Babyfolio Project Knowledge — single source of truth for project facts, reasoning, and response formatting

// ---- Project Facts ----
// These are verified, factual statements about the Babyfolio project.
// The AI should present these as facts when answering project questions.

export const PROJECT_FACTS = {
  name: 'Babyfolio',
  website: 'babyfolio.fun',

  baby: {
    name: 'Mallori',
    gender: 'girl',
    description: 'Mallori is a baby girl — the youngest crypto holder still yet to be born. She is the heart of the Babyfolio project. Every fee, every wallet, every decision is built around giving her a generational head start in crypto before she even takes her first breath.',
  },

  whatItIs:
    'Babyfolio is a memecoin project built around a real concept: investing in crypto for Mallori — a baby girl who hasn\'t been born yet — and locking those assets for 18 years. It combines the culture of memecoins with a long-term, transparent financial mission for the next generation. Mallori is the youngest crypto holder still yet to be born.',

  websitePurpose:
    'The Babyfolio website serves as the public face of the project — it provides live market data, AI-powered crypto research tools, a transparent portfolio tracker for Mallori\'s wallets, and project information. It is designed to show seriousness and transparency, not just hype.',

  memecoinPurpose:
    'The Babyfolio memecoin exists to fund Mallori\'s wallet and grow the community. Unlike most memecoins that exist purely for speculation, Babyfolio ties its token to a real, verifiable purpose: building a crypto portfolio for Mallori before she is born.',

  launchPlatform: 'pump.fun',

  feeStructure: {
    summary: '50/50 split on all fees',
    babyWallet: '50% of all fees go directly to Mallori\'s Wallet — a transparent, on-chain portfolio held for her.',
    community: '50% of all fees go to community uses including giveaways, marketing, exchange listings, and growth initiatives.',
  },

  babyWallet: {
    lockDuration: '18 years',
    lockDescription: 'Mallori\'s Wallet is locked for 18 years. The funds cannot be accessed until Mallori turns 18. This is the core trust mechanism of the project.',
    transparency: 'All of Mallori\'s wallet holdings are public and verifiable on-chain. Anyone can verify the wallet addresses and balances at any time.',
  },

  mission:
    'Babyfolio\'s mission is to build for the next generation — specifically for Mallori, a baby girl still yet to be born. The project aims to show that crypto can be used for something meaningful beyond short-term speculation. Even in the memecoin space, it is possible to create real, long-term value with transparency and accountability. Mallori is the youngest crypto holder still yet to be born, and everything Babyfolio does is centered around giving her a head start.',

  transparencyGoals: [
    'All of Mallori\'s wallet holdings are public and on-chain verifiable',
    'Fee allocation is clearly defined (50/50 split)',
    'The project website provides live, real-time data — not vaporware',
    'The AI assistant provides honest, research-based analysis — not hype',
    'Lock period is a hard commitment, not a soft promise',
  ],

  whatMakesDifferent: [
    'Real purpose: fees fund Mallori\'s future portfolio — a real baby girl, not just developer wallets',
    'Youngest crypto holder: Mallori holds crypto before she\'s even born — the youngest crypto holder still yet to be born',
    '18-year lock: the longest commitment in memecoin history — this isn\'t a pump-and-dump timeline',
    'Transparent allocation: 50/50 fee split is clearly defined and verifiable',
    'Public wallets: anyone can verify Mallori\'s holdings on-chain at any time',
    'Working product: live website with AI research tools, market data, and portfolio tracking — not just a token and a Telegram group',
    'Long-term alignment: the team\'s incentives are tied to the same 18-year horizon as the community\'s',
  ],
};

// ---- Reasoning Profile ----
// These principles guide how the AI should reason about Babyfolio when answering
// opinion-style or analytical questions. The AI should apply these as a thinking
// framework, not recite them directly.

export const REASONING_PRINCIPLES = [
  'Long-term alignment increases credibility — projects that commit to long time horizons signal seriousness over hype.',
  'Transparency matters more than hype — verifiable facts (public wallets, defined fee splits) build more trust than marketing claims.',
  'Investors may like strong structure, but still need proof and execution — a good framework is necessary but not sufficient. The team must deliver consistently.',
  'Babyfolio should acknowledge both strengths and risks honestly — credibility comes from honesty, not from pretending risks don\'t exist.',
  'Do not invent facts or overstate certainty — if something is an opinion or projection, label it clearly. Never present speculation as fact.',
  'The memecoin space has a trust deficit — any project claiming to be different must prove it through actions, not just words.',
  'Structure alone does not guarantee success — market conditions, team execution, community growth, and timing all matter.',
  'The 18-year lock is a double-edged sword — it builds trust but also means investors cannot verify the final outcome for a very long time.',
];

// ---- Response Format for Opinion-Style Questions ----
// When answering Babyfolio opinion/analysis questions, structure responses with these sections.

export const OPINION_RESPONSE_FORMAT = `When answering opinion-style or analytical questions about the Babyfolio project, structure your response with these four sections:

**Direct Answer** — Give a clear, honest answer to the question upfront. Don't hedge excessively, but don't overstate either.

**Why It Helps** — Explain the reasoning behind why this aspect of Babyfolio is potentially positive. Reference specific project facts.

**Potential Concerns** — Honestly address what could go wrong or what skeptics might raise. This builds credibility.

**Bottom Line** — A concise summary that weighs the positives against the concerns.

IMPORTANT: Always distinguish between:
- **Project Facts** — verified, factual statements about Babyfolio (fee structure, lock period, wallet addresses, etc.)
- **Analysis** — your interpretation of what these facts mean for credibility, investor interest, etc.
- **Babyfolio Viewpoint** — the project's perspective or mission-aligned reasoning (label this clearly when used)`;

// ---- Build Knowledge Context ----
// Generates the knowledge context string to inject into the AI system prompt
// when a Babyfolio project question is detected.

export function buildBabyfolioKnowledgeContext() {
  const facts = PROJECT_FACTS;

  return `## Babyfolio Project Knowledge (verified project facts — present these as facts)

**The Baby:** ${facts.baby.name} — ${facts.baby.description}

**What Babyfolio Is:** ${facts.whatItIs}

**Website Purpose:** ${facts.websitePurpose}

**Memecoin Purpose:** ${facts.memecoinPurpose}

**Launch Platform:** ${facts.launchPlatform}

**Fee Structure:** ${facts.feeStructure.summary}
- Mallori's Wallet: ${facts.feeStructure.babyWallet}
- Community: ${facts.feeStructure.community}

**Mallori's Wallet:**
- Lock Duration: ${facts.babyWallet.lockDuration}
- ${facts.babyWallet.lockDescription}
- ${facts.babyWallet.transparency}

**Mission:** ${facts.mission}

**Transparency Goals:**
${facts.transparencyGoals.map(g => `- ${g}`).join('\n')}

**What Makes Babyfolio Different:**
${facts.whatMakesDifferent.map(d => `- ${d}`).join('\n')}

## Babyfolio Reasoning Principles (use these to guide your analysis — do not recite them)
${REASONING_PRINCIPLES.map(p => `- ${p}`).join('\n')}

${OPINION_RESPONSE_FORMAT}`;
}
