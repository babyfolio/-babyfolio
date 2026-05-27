// Intent classifier with query normalization, synonym mapping, and confidence scoring

// ---- Intent categories ----
const INTENTS = [
  'price',
  'market_regime',
  'narratives',
  'news',
  'airdrops',
  'coin_research',
  'historical',
  'on_chain',
  'educational_general',
  'portfolio_tracker',
  'babyfolio_project',
  'unknown',
];

// ---- Synonym / paraphrase map ----
// Maps colloquial or unusual phrasings to canonical terms the pattern matcher recognizes
const SYNONYM_MAP = [
  // market_regime synonyms
  { pattern: /\b(bull or bear|bear or bull)\b/i, replacement: 'market regime bull bear' },
  { pattern: /\b(are we bullish|is it bullish|feeling bullish|bullish or bearish|bearish or bullish)\b/i, replacement: 'market regime bull bear sentiment' },
  { pattern: /\b(risk on or risk off|risk.off or risk.on|risk on or off)\b/i, replacement: 'market regime risk-on risk-off' },
  { pattern: /\b(is this market hot or cold|hot or cold market|market hot|market cold)\b/i, replacement: 'market regime sentiment hot cold' },
  { pattern: /\b(where.{0,5}market head|market going|market direction|which way.{0,10}market)\b/i, replacement: 'market regime direction trend' },
  { pattern: /\b(how.{0,5}(the )?market (look|doing|feeling)|market vibe|market mood|market temp)\b/i, replacement: 'market regime sentiment overview' },
  { pattern: /\b(macro outlook|macro view|macro take)\b/i, replacement: 'market regime macro outlook' },
  { pattern: /\b(is crypto dead|crypto dead|is bitcoin dead)\b/i, replacement: 'market regime bear sentiment' },
  { pattern: /\b(are we gonna pump|gonna pump|about to pump|pump incoming)\b/i, replacement: 'market regime bull sentiment' },
  { pattern: /\b(is (it|this) a good time to (buy|invest|enter)|good entry|time to buy)\b/i, replacement: 'market regime sentiment entry' },

  // narratives synonyms
  { pattern: /\b(what.{0,5}s trending|what is trending|whats trending)\b/i, replacement: 'trending narratives sectors' },
  { pattern: /\b(what narratives are moving|narratives moving|narrative momentum)\b/i, replacement: 'narrative sectors momentum trending' },
  { pattern: /\b(what sectors are heating up|sectors heating|heating up)\b/i, replacement: 'narrative sectors momentum hot' },
  { pattern: /\b(what.{0,5}s (hot|popping|buzzing) (in crypto|right now|today))\b/i, replacement: 'trending narratives hot sectors' },
  { pattern: /\b(where.{0,5}s the action|where.{0,5}s the money flowing|money flowing|capital rotation)\b/i, replacement: 'narrative rotation capital flow sectors' },
  { pattern: /\b(what themes|which themes|crypto themes)\b/i, replacement: 'narrative theme sectors' },
  { pattern: /\b(what.{0,5}s gaining traction|gaining traction|picking up steam)\b/i, replacement: 'narrative momentum gaining trending' },

  // coin_research synonyms
  { pattern: /\b(what coins are worth researching|coins worth researching)\b/i, replacement: 'coin research worth looking promising' },
  { pattern: /\b(what cryptos should I look into|cryptos to look into|look into)\b/i, replacement: 'coin research worth looking promising' },
  { pattern: /\b(what.{0,5}s getting attention|getting attention|catching eyes)\b/i, replacement: 'coin research trending attention' },
  { pattern: /\b(hidden gems|under the radar|sleeper picks|undervalued)\b/i, replacement: 'coin research promising hidden undervalued' },
  { pattern: /\b(what should I ape|what to ape|ape into)\b/i, replacement: 'coin research trending momentum' },
  { pattern: /\b(alpha|find me alpha|got alpha)\b/i, replacement: 'coin research alpha promising' },
  { pattern: /\b(best (coins?|cryptos?|tokens?) (to|for))\b/i, replacement: 'coin research best promising' },
  { pattern: /\b(shill me|shill something|give me a pick)\b/i, replacement: 'coin research trending promising' },
  { pattern: /\b(tell me about|what is|look up|search for|find|info on|data on|details on|stats on|stats for)\s+[A-Z]{2,10}\b/i, replacement: 'coin research token lookup' },
  { pattern: /\b(how is|how.{0,5}s)\s+[A-Z]{2,10}\s+(doing|looking|performing)\b/i, replacement: 'coin research token lookup performance' },
  { pattern: /\b(0x[a-fA-F0-9]{40})\b/, replacement: 'coin research token lookup contract address' },
  { pattern: /\b([1-9A-HJ-NP-Za-km-z]{32,44})\b/, replacement: 'coin research token lookup contract address' },
  { pattern: /\b(what chain|which chain|which blockchain|what blockchain|traded on|listed on|where.{0,10}(buy|trade|swap))\b/i, replacement: 'coin research token lookup chain dex' },
  { pattern: /\b(dex|dexscreener|dex screener|liquidity|pairs?|pool)\s+(for|of|on)\b/i, replacement: 'coin research token lookup dex liquidity' },

  // news synonyms
  { pattern: /\b(what.{0,5}s happening today|what happened today|today.{0,5}s news)\b/i, replacement: 'news today headlines happening' },
  { pattern: /\b(what news matters|important news|big news)\b/i, replacement: 'news important headlines catalyst' },
  { pattern: /\b(what moved crypto|what moved the market|why.{0,10}(dump|pump|move|crash|drop))\b/i, replacement: 'news catalyst moved market' },
  { pattern: /\b(any updates|crypto updates|market updates)\b/i, replacement: 'news updates latest' },
  { pattern: /\b(what.{0,5}s new in crypto|new in crypto|crypto update)\b/i, replacement: 'news latest crypto updates' },
  { pattern: /\b(tldr|tl;dr|give me the rundown|rundown|briefing|brief me)\b/i, replacement: 'news summary latest briefing' },

  // price synonyms
  { pattern: /\b(how much is|what.{0,5}s .{1,20} (worth|at|trading|going for))\b/i, replacement: 'price worth trading' },
  { pattern: /\b(check (the )?price|price check)\b/i, replacement: 'price check' },
  { pattern: /\b(who.{0,5}s (pumping|dumping|mooning|bleeding|ripping))\b/i, replacement: 'price gainers losers movers' },
  { pattern: /\b(biggest (gainers?|losers?|movers?))\b/i, replacement: 'price top gainers losers movers' },
  { pattern: /\b(what.{0,5}s (up|down) (today|right now))\b/i, replacement: 'price movers today' },

  // airdrops synonyms
  { pattern: /\b(free money|free crypto|free tokens?)\b/i, replacement: 'airdrop free tokens' },
  { pattern: /\b(any drops|token drops|upcoming drops)\b/i, replacement: 'airdrop drops upcoming' },
  { pattern: /\b(what can I farm|yield farm|farming opportunities)\b/i, replacement: 'airdrop farming yield' },

  // historical synonyms
  { pattern: /\b(how.{0,10}(done|did|been|performed) (this|last|over|in the))\b/i, replacement: 'historical performance' },
  { pattern: /\b(price history|chart|show me the chart)\b/i, replacement: 'historical price chart' },
  { pattern: /\b(back when|remember when|throwback)\b/i, replacement: 'historical past comparison' },

  // on_chain synonyms
  { pattern: /\b(smart money|whale watch|whale alert|big wallets)\b/i, replacement: 'on-chain whale wallet movement' },
  { pattern: /\b(network activity|chain activity|blockchain activity)\b/i, replacement: 'on-chain network activity' },

  // portfolio_tracker synonyms
  { pattern: /\b(my (portfolio|bag|bags|holdings|stack)|track my|portfolio track)\b/i, replacement: 'portfolio tracker holdings' },
  { pattern: /\b(what.{0,5}m I (holding|worth|sitting on))\b/i, replacement: 'portfolio tracker holdings worth' },
  { pattern: /\b(baby wallet|babyfolio wallet|baby.{0,3}s wallet|mallori.{0,3}s? wallet)\b/i, replacement: 'portfolio tracker baby wallet holdings' },
  { pattern: /\b(what.{0,5}(does|do) babyfolio (hold|own))\b/i, replacement: 'portfolio tracker holdings babyfolio' },

  // babyfolio_project synonyms
  { pattern: /\b(what is babyfolio|what.{0,5}s babyfolio|tell me about babyfolio)\b/i, replacement: 'babyfolio project what purpose mission' },
  { pattern: /\b(who is mallori|tell me about mallori|mallori)\b/i, replacement: 'babyfolio project mallori baby mission' },
  { pattern: /\b(babyfolio.{0,10}(different|unique|special|stand out))\b/i, replacement: 'babyfolio project different unique' },
  { pattern: /\b(babyfolio.{0,10}(credib|trust|legit|real|scam|rug))\b/i, replacement: 'babyfolio project credibility trust' },
  { pattern: /\b(babyfolio.{0,10}(invest|investor|attractive|worth))\b/i, replacement: 'babyfolio project investor credibility' },
  { pattern: /\b(baby wallet.{0,10}(lock|18|year|trust|safe))\b/i, replacement: 'babyfolio project baby wallet lock trust' },
  { pattern: /\b(babyfolio.{0,10}(fee|split|50|percent|allocation))\b/i, replacement: 'babyfolio project fee structure allocation' },
  { pattern: /\b(babyfolio.{0,10}(mission|purpose|goal|vision|why))\b/i, replacement: 'babyfolio project mission purpose' },
  { pattern: /\b(why.{0,10}(believe|trust|buy).{0,10}babyfolio)\b/i, replacement: 'babyfolio project trust credibility believe' },
  { pattern: /\b(babyfolio.{0,10}(concern|risk|worry|problem|issue|doubt))\b/i, replacement: 'babyfolio project concerns risks' },
  { pattern: /\b(lock.{0,10}(50|half|percent).{0,10}(18|year|trust))\b/i, replacement: 'babyfolio project lock trust baby wallet' },
];

// ---- Pattern definitions per intent ----
const INTENT_PATTERNS = [
  {
    intent: 'price',
    weight: 1.0,
    patterns: [
      /\bprice\b/i, /\bhow much\b/i, /\bworth\b/i, /\bcost\b/i,
      /\bwhat.{0,10}(trading|priced)\b/i, /\bwhat is .{1,20} at\b/i,
      /\b\d+h change\b/i, /\b24h\b/i, /\bgainers?\b/i, /\blosers?\b/i,
      /\btop movers?\b/i, /\bup or down\b/i, /\bprice check\b/i,
      /\bmooning\b/i, /\bbleeding\b/i, /\bripping\b/i,
      /\bpumping\b/i, /\bdumping\b/i,
      /\bprice of\b/i, /\bcurrent price\b/i,
      /\bhow.{0,5}s .{1,15} (doing|looking|priced)\b/i,
    ],
  },
  {
    intent: 'market_regime',
    weight: 1.2, // slightly higher weight — regime questions are high-value
    patterns: [
      /\bbull\b/i, /\bbear\b/i, /\bmarket (regime|phase|cycle|condition|state|sentiment)\b/i,
      /\brisk.on\b/i, /\brisk.off\b/i, /\bmarket (direction|trend|mood|outlook|vibe|temp)\b/i,
      /\bare we in a\b/i, /\boverall market\b/i, /\bmarket outlook\b/i,
      /\baltcoin.{0,10}(season|strength|weak)\b/i, /\balt.?season\b/i,
      /\bbreadth\b/i, /\bdominance\b/i,
      /\bsentiment\b/i, /\bmacro\b/i,
      /\bhot or cold\b/i, /\bgood time to (buy|invest|enter)\b/i,
      /\bmarket head\b/i, /\bmarket going\b/i,
      /\bcrypto dead\b/i, /\bbitcoin dead\b/i,
      /\bentry\b/i,
    ],
  },
  {
    intent: 'coin_research',
    weight: 1.0,
    patterns: [
      /\bwhat is .{1,30}(project|coin|token|crypto)\b/i,
      /\btell me about\b/i, /\bresearch\b/i, /\bprofile\b/i,
      /\bwhat does .{1,30} do\b/i,
      /\bwhy is .{1,20} (moving|pumping|dumping|gaining|falling|up|down)\b/i,
      /\bshould i .{0,10}(look at|watch|follow|track)\b/i,
      /\bworth (looking|investing|researching)\b/i,
      /\bwhat.{0,10}(cryptos?|coins?|tokens?) .{0,15}(worth|good|promising|best|interesting)\b/i,
      /\bhidden gems?\b/i, /\bunder.?valued\b/i, /\bunder the radar\b/i,
      /\balpha\b/i, /\bsleeper\b/i,
      /\bbest (coins?|cryptos?|tokens?)\b/i,
      /\bshill\b/i,
      /\blook ?up\b/i, /\bsearch for\b/i,
      /\b(info|data|details|stats) (on|for|about)\b/i,
      /\btokenomics\b/i, /\bsupply\b/i,
      /\bwho (created|made|built|launched|is behind)\b/i,
      /\b(market cap|mcap|fully diluted|fdv) (of|for)\b/i,
      /\b0x[a-fA-F0-9]{40}\b/, // Ethereum contract addresses
      /\b(contract|ca|contract address)\b/i,
      /\b(dex|liquidity|pairs?) (for|of|on)\b/i,
      /\b(where.{0,10}(buy|trade|swap))\b/i,
      /\b(what chain|which chain|which blockchain)\b/i,
    ],
  },
  {
    intent: 'narratives',
    weight: 1.0,
    patterns: [
      /\bnarrative\b/i, /\btrend(s|ing)\b/i, /\bsector\b/i, /\btheme\b/i,
      /\bmomentum\b/i, /\brotation\b/i, /\becosystem\b/i,
      /\bwhat.{0,10}(gaining|hot|strong|popular|trending|popping|buzzing)\b/i,
      /\bwhat.{0,10}(narrative|sector|theme|area)\b/i,
      /\bwatch this week\b/i, /\bkeep.{0,5}eye\b/i,
      /\bheating up\b/i, /\btraction\b/i,
      /\bcapital (flow|rotation)\b/i, /\bmoney flowing\b/i,
      /\bwhere.{0,5}s the action\b/i,
    ],
  },
  {
    intent: 'news',
    weight: 1.0,
    patterns: [
      /\bnews\b/i, /\bheadline\b/i, /\bstories?\b/i,
      /\bwhat.{0,10}happen/i, /\btoday.{0,10}(market|crypto)\b/i,
      /\blatest\b/i, /\brecent (developments?|events?|updates?)\b/i,
      /\bsummar(y|ize)\b/i, /\bupdates?\b/i,
      /\bbriefing\b/i, /\brundown\b/i, /\btldr\b/i, /\btl;dr\b/i,
      /\bcatalyst\b/i, /\bwhat moved\b/i,
      /\bwhy.{0,10}(dump|pump|crash|drop|rally|spike)\b/i,
    ],
  },
  {
    intent: 'airdrops',
    weight: 1.0,
    patterns: [
      /\bairdrop\b/i, /\bfree (tokens?|coins?|crypto|money)\b/i,
      /\bpoints? (program|system)\b/i, /\btestnet\b/i,
      /\bincentive\b/i, /\breward\b/i, /\bfarming\b/i,
      /\bearly access\b/i, /\btoken drops?\b/i,
      /\bupcoming drops?\b/i,
    ],
  },
  {
    intent: 'historical',
    weight: 1.0,
    patterns: [
      /\bhistor(y|ical)\b/i, /\bpast\b/i, /\bperformance over\b/i,
      /\blast (week|month|year|quarter|30d|90d|7d)\b/i,
      /\b(30|60|90|180|365)\s*d(ay)?\b/i, /\byear.to.date\b/i,
      /\bYTD\b/i, /\bhow .{0,15}performed\b/i, /\bcompar(e|ison)\b/i,
      /\bthen vs now\b/i, /\bsince\b/i,
      /\bprice history\b/i, /\bchart\b/i,
    ],
  },
  {
    intent: 'on_chain',
    weight: 1.0,
    patterns: [
      /\bon.?chain\b/i, /\bwallet (activity|flow|movement)\b/i,
      /\bwhale\b/i, /\bTVL\b/i, /\bgas (fee|price)\b/i,
      /\btransaction (count|volume)\b/i, /\bactive address/i,
      /\bDEX volume\b/i, /\bliquidity pool\b/i,
      /\bnet flow\b/i, /\bexchange (inflow|outflow)\b/i,
      /\bsmart money\b/i, /\bnetwork activity\b/i,
      /\bchain activity\b/i,
    ],
  },
  {
    intent: 'educational_general',
    weight: 1.0,
    patterns: [
      /\bwhat (is|are) .{1,30}(DeFi|NFT|staking|yield|impermanent|slippage|gas|consensus|proof|layer|rollup|bridge|oracle|DAO|governance)\b/i,
      /\bhow does .{1,30} work\b/i, /\bexplain\b/i,
      /\bwhat.{0,5}mean\b/i, /\bdefinition\b/i,
      /\bdifference between\b/i,
      /\bhow to\b/i, /\bguide\b/i, /\blearn\b/i,
      /\bbeginner\b/i, /\bbasic\b/i,
      /\bwhat (is|are) .{1,20}\?$/i,
    ],
  },
  {
    intent: 'portfolio_tracker',
    weight: 1.2, // higher weight — portfolio questions should be clearly routed
    patterns: [
      /\bportfolio\b/i, /\bmy (bag|bags|holdings|stack)\b/i,
      /\btrack my\b/i, /\bholdings?\b/i,
      /\bwhat.{0,5}m I (holding|worth)\b/i,
      /\bP&?L\b/i, /\bprofit.{0,3}loss\b/i,
      /\bbaby wallet\b/i, /\bbabyfolio.{0,5}(hold|wallet|coin|token|own)\b/i,
      /\bmallori.{0,5}(wallet|hold|portfolio)\b/i,
      /\bwhat.{0,10}(hold|own|in the wallet)\b/i,
    ],
  },
  {
    intent: 'babyfolio_project',
    weight: 1.3, // highest weight — project-specific questions should win over generic intents
    patterns: [
      /\bwhat is babyfolio\b/i, /\bwhat.{0,5}s babyfolio\b/i,
      /\btell me about babyfolio\b/i,
      /\bwho is mallori\b/i, /\btell me about mallori\b/i, /\bmallori\b/i,
      /\bbabyfolio.{0,10}(different|unique|special|stand out)\b/i,
      /\bbabyfolio.{0,10}(credib|trust|legit|real|scam|rug)\b/i,
      /\bbabyfolio.{0,10}(invest|investor|attractive)\b/i,
      /\bbabyfolio.{0,10}(fee|split|allocation)\b/i,
      /\bbabyfolio.{0,10}(mission|purpose|goal|vision|why)\b/i,
      /\bbabyfolio.{0,10}(concern|risk|worry|problem|issue|doubt)\b/i,
      /\bwhy.{0,10}(believe|trust|buy).{0,10}babyfolio\b/i,
      /\bbabyfolio.{0,10}(pump\.fun|launch|platform)\b/i,
      /\b(would|does|is).{0,15}babyfolio.{0,15}(credib|trust|attractive|worth)\b/i,
      /\block.{0,10}(50|half|percent).{0,10}(18|year|trust)\b/i,
      /\b50.{0,5}(percent|%).{0,10}(baby|wallet|lock|18)\b/i,
      /\b18.{0,5}year.{0,10}(lock|wallet|trust|baby)\b/i,
      /\bwhat makes babyfolio\b/i,
      /\bwhy would someone.{0,10}(believe|invest|trust).{0,10}babyfolio\b/i,
      /\bbabyfolio project\b/i,
    ],
  },
];

// ---- Query normalization ----

function normalizeQuery(rawMessage) {
  if (!rawMessage || typeof rawMessage !== 'string') return '';

  let text = rawMessage.trim().toLowerCase();

  // Remove excessive punctuation and special chars but keep basic structure
  text = text.replace(/[!]{2,}/g, '!').replace(/[?]{2,}/g, '?');

  // Normalize common contractions
  const contractions = {
    "what's": "what is", "what're": "what are", "where's": "where is",
    "who's": "who is", "how's": "how is", "it's": "it is",
    "that's": "that is", "there's": "there is", "i'm": "i am",
    "i've": "i have", "i'd": "i would", "we're": "we are",
    "they're": "they are", "can't": "cannot", "won't": "will not",
    "don't": "do not", "doesn't": "does not", "isn't": "is not",
    "aren't": "are not", "wasn't": "was not", "weren't": "were not",
    "shouldn't": "should not", "couldn't": "could not",
    "wouldn't": "would not", "haven't": "have not", "hasn't": "has not",
  };
  for (const [k, v] of Object.entries(contractions)) text = text.replace(new RegExp(k, 'g'), v);

  // Normalize crypto slang
  text = text.replace(/\b(gm|ser|fren|anon)\b/g, '');
  const slang = [
    [/\brekt\b/g, 'loss crash'], [/\bhodl\b/g, 'hold'],
    [/\bfomo\b/g, 'fear of missing out momentum'], [/\bfud\b/g, 'fear uncertainty doubt negative'],
    [/\bbuidl\b/g, 'build development'], [/\bngmi\b/g, 'bearish negative'],
    [/\bwagmi\b/g, 'bullish positive momentum'], [/\bdegen\b/g, 'speculative risk'],
    [/\bflippening\b/g, 'ethereum market regime dominance'],
    [/\brug ?pull\b/g, 'scam risk'], [/\brug\b/g, 'scam risk'],
    [/\bto the moon\b/g, 'price pumping'], [/\bmoon(ing)?\b/g, 'pumping gainers momentum'],
    [/\blambo\b/g, 'price gains'],
  ];
  for (const [re, rep] of slang) text = text.replace(re, rep);

  return text;
}

// Apply synonym expansion — adds canonical terms to help pattern matching
function expandSynonyms(normalizedText) {
  let expanded = normalizedText;
  for (const { pattern, replacement } of SYNONYM_MAP) {
    if (pattern.test(expanded)) {
      expanded = expanded + ' ' + replacement;
    }
  }
  return expanded;
}

// ---- Classification ----

export function classifyIntent(message) {
  if (!message || typeof message !== 'string') {
    return { intent: 'unknown', confidence: 0, matches: [], normalizedQuery: '', expandedQuery: '', allScores: {} };
  }

  const normalizedQuery = normalizeQuery(message);
  const expandedQuery = expandSynonyms(normalizedQuery);

  const scores = {};
  const matchDetails = {};

  for (const { intent, patterns, weight } of INTENT_PATTERNS) {
    let matchCount = 0;
    const matched = [];
    for (const pattern of patterns) {
      // Test against both normalized and expanded queries
      if (pattern.test(normalizedQuery) || pattern.test(expandedQuery)) {
        matchCount++;
        matched.push(pattern.source);
      }
    }
    if (matchCount > 0) {
      scores[intent] = matchCount * (weight || 1.0);
      matchDetails[intent] = matched;
    }
  }

  const entries = Object.entries(scores);

  if (entries.length === 0) {
    // No pattern matched — check if it looks crypto-related at all
    const cryptoSignals = /\b(crypto|bitcoin|btc|eth|ethereum|solana|sol|defi|nft|token|coin|blockchain|web3|altcoin|market|trading|invest|memecoin|meme coin|dex|swap|liquidity|staking|yield|apy|apr)\b/i;
    if (cryptoSignals.test(normalizedQuery)) {
      // Crypto-related but no specific intent — route to general research fallback
      return {
        intent: 'unknown',
        confidence: 0.2,
        matches: ['crypto-related-fallback'],
        normalizedQuery,
        expandedQuery,
        allScores: {},
        fallbackReason: 'crypto_related_no_pattern_match',
      };
    }

    return {
      intent: 'unknown',
      confidence: 0.1,
      matches: [],
      normalizedQuery,
      expandedQuery,
      allScores: {},
      fallbackReason: 'no_pattern_match',
    };
  }

  entries.sort((a, b) => b[1] - a[1]);
  const [topIntent, topScore] = entries[0];
  const secondScore = entries.length > 1 ? entries[1][1] : 0;

  // Confidence calculation: based on match count, margin, and total signal
  const margin = topScore - secondScore;
  const confidence = Math.min(0.95, (topScore * 0.2) + (margin * 0.15) + 0.3);

  return {
    intent: topIntent,
    confidence: Math.round(confidence * 100) / 100,
    matches: matchDetails[topIntent] || [],
    normalizedQuery,
    expandedQuery,
    allScores: Object.fromEntries(entries),
    secondaryIntent: entries.length > 1 ? entries[1][0] : null,
  };
}

// ---- Capabilities registry ----

export const CAPABILITIES_REGISTRY = {
  price: {
    label: 'Price & Market Data',
    requiredProviders: ['market'],
    optionalProviders: ['trending'],
    timeoutMs: 8000,
    fallbackBehavior: 'Use cached market data or report unavailability of live prices',
  },
  market_regime: {
    label: 'Market Regime Analysis',
    requiredProviders: ['market'],
    optionalProviders: ['trending', 'regime'],
    timeoutMs: 10000,
    fallbackBehavior: 'Derive basic regime from market data if regime engine fails',
  },
  narratives: {
    label: 'Narrative & Sector Tracking',
    requiredProviders: ['narratives'],
    optionalProviders: ['market', 'trending', 'news'],
    timeoutMs: 12000,
    fallbackBehavior: 'If social source fails, use market + news. If narratives fail, use trending categories.',
  },
  news: {
    label: 'Crypto News',
    requiredProviders: ['news'],
    optionalProviders: ['market'],
    timeoutMs: 8000,
    fallbackBehavior: 'Report news source status; summarize from market movements if RSS fails',
  },
  airdrops: {
    label: 'Airdrop Watchlist',
    requiredProviders: ['airdrops'],
    optionalProviders: ['trending'],
    timeoutMs: 6000,
    fallbackBehavior: 'Airdrop coverage is watchlist-based. If trending enrichment fails, return base watchlist.',
  },
  coin_research: {
    label: 'Coin Research',
    requiredProviders: ['market'],
    optionalProviders: ['trending', 'news', 'narratives'],
    timeoutMs: 10000,
    fallbackBehavior: 'Use available market data + tool calls for specific coins',
  },
  historical: {
    label: 'Historical Performance',
    requiredProviders: ['market'],
    optionalProviders: [],
    timeoutMs: 10000,
    fallbackBehavior: 'Use historical tool call; report if coin lookup fails',
  },
  on_chain: {
    label: 'On-Chain Analytics',
    requiredProviders: [],
    optionalProviders: [],
    timeoutMs: 5000,
    fallbackBehavior: 'On-chain coverage not currently enabled. Answer with market + news data instead.',
  },
  educational_general: {
    label: 'Educational / General Crypto',
    requiredProviders: [],
    optionalProviders: ['market'],
    timeoutMs: 8000,
    fallbackBehavior: 'Use AI training knowledge; reference live market data if available',
  },
  portfolio_tracker: {
    label: 'Portfolio Tracking',
    requiredProviders: ['market'],
    optionalProviders: [],
    timeoutMs: 8000,
    fallbackBehavior: 'Use Mallori\'s Wallet holdings data with market prices for valuation',
  },
  babyfolio_project: {
    label: 'Babyfolio Project Knowledge',
    requiredProviders: [],
    optionalProviders: ['market'],
    timeoutMs: 8000,
    fallbackBehavior: 'Use built-in Babyfolio project knowledge to answer. Market data optional for context.',
  },
  unknown: {
    label: 'General Crypto Research',
    requiredProviders: [],
    optionalProviders: ['market', 'trending', 'news', 'narratives', 'airdrops'],
    timeoutMs: 12000,
    fallbackBehavior: 'Best-effort answer from all available data sources',
  },
};

// Determine which data sources to fetch for a given intent
export function getRequiredData(intent) {
  const cap = CAPABILITIES_REGISTRY[intent] || CAPABILITIES_REGISTRY.unknown;
  const allProviders = [...new Set([...cap.requiredProviders, ...cap.optionalProviders])];
  // Always include market as baseline context
  if (!allProviders.includes('market')) allProviders.unshift('market');
  return allProviders;
}

// Get the timeout budget for an intent
export function getTimeoutBudget(intent) {
  const cap = CAPABILITIES_REGISTRY[intent] || CAPABILITIES_REGISTRY.unknown;
  return cap.timeoutMs || 10000;
}

// Get fallback route for an intent
export function getFallbackRoute(intent) {
  if (intent === 'on_chain') return 'educational_general'; // fall back to educational with market context
  if (intent === 'unknown') return null; // already the fallback
  return 'unknown'; // general research fallback
}
