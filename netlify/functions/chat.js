import Anthropic from '@anthropic-ai/sdk';
import { SYSTEM_PROMPT } from './lib/ai-config.js';
import { getCached, jsonResponse, errorResponse } from './lib/cache.js';
import {
  classifyIntent,
  getRequiredData,
  getTimeoutBudget,
  getFallbackRoute,
  CAPABILITIES_REGISTRY,
} from './lib/intent-classifier.js';
import { isOnChainAvailable } from './lib/on-chain.js';
import {
  fetchMarketData,
  fetchTrending,
  fetchNews,
  fetchNarratives,
  fetchAirdrops,
  fetchCoinProfile,
  fetchCoinResearch,
  fetchTopMovers,
  fetchMarketRegimeData,
  fetchHistoricalData,
  fetchTokenLookup,
} from './lib/data-fetchers.js';
import { HOLDINGS } from './lib/holdings.js';
import { buildBabyfolioKnowledgeContext } from './lib/babyfolio-knowledge.js';

// ---- Structured debug logging ----

function log(tag, message, data) {
  const entry = { timestamp: new Date().toISOString(), tag, message };
  if (data !== undefined) entry.data = typeof data === 'object' ? JSON.stringify(data).substring(0, 500) : data;
  console.log(JSON.stringify(entry));
}

// ---- Request-scoped debug trace ----

function createRequestTrace(originalQuestion) {
  return {
    originalQuestion,
    normalizedQuestion: null,
    classifiedIntent: null,
    confidence: null,
    secondaryIntent: null,
    providersAttempted: [],
    providersSucceeded: [],
    providersFailed: [],
    fallbackModeUsed: null,
    finalResponseType: null,
    startTime: Date.now(),
    elapsed: null,
  };
}

function finalizeTrace(trace) {
  trace.elapsed = Date.now() - trace.startTime;
  log('REQUEST_TRACE', 'Request completed', trace);
  return trace;
}

// ---- Safe data fetcher with per-provider timeout ----

async function safeGetWithTimeout(label, cacheTtl, fetchFn, timeoutMs) {
  const timeout = timeoutMs || 8000;
  try {
    const result = await Promise.race([
      getCached(label, cacheTtl, fetchFn),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout after ${timeout}ms`)), timeout)),
    ]);
    return { data: result, ok: true, provider: label };
  } catch (err) {
    log('PREFETCH_ERR', `${label}: ${err.message}`);
    return { data: null, ok: false, provider: label, error: err.message };
  }
}

// ---- Pre-fetch data based on classified intent ----

async function prefetchData(intent, trace) {
  const needed = getRequiredData(intent);
  const timeoutBudget = getTimeoutBudget(intent);
  const perProviderTimeout = Math.min(timeoutBudget, 8000);

  log('PREFETCH', `Intent="${intent}", fetching: ${needed.join(', ')}`, { timeoutBudget });
  trace.providersAttempted = [...needed];

  const fetchers = {
    market: () => safeGetWithTimeout('market-data', 300, fetchMarketData, perProviderTimeout),
    trending: () => safeGetWithTimeout('trending', 300, fetchTrending, perProviderTimeout),
    news: () => safeGetWithTimeout('crypto-news', 600, fetchNews, perProviderTimeout),
    narratives: () => safeGetWithTimeout('narratives', 900, fetchNarratives, perProviderTimeout),
    airdrops: () => safeGetWithTimeout('airdrops', 1800, fetchAirdrops, perProviderTimeout),
    regime: () => safeGetWithTimeout('market-regime', 300, fetchMarketRegimeData, perProviderTimeout),
  };

  const results = {};
  const promises = needed
    .filter(key => fetchers[key])
    .map(async (key) => {
      const result = await fetchers[key]();
      results[key] = result.data;
      if (result.ok) {
        trace.providersSucceeded.push(key);
      } else {
        trace.providersFailed.push(key);
      }
    });

  await Promise.all(promises);

  // For market_regime intent, also fetch regime data if not already included
  if (intent === 'market_regime' && !needed.includes('regime')) {
    trace.providersAttempted.push('regime');
    const regimeResult = await safeGetWithTimeout('market-regime', 300, fetchMarketRegimeData, perProviderTimeout);
    results.regime = regimeResult.data;
    if (regimeResult.ok) {
      trace.providersSucceeded.push('regime');
    } else {
      trace.providersFailed.push('regime');
    }
  }

  log('PREFETCH', `Completed: succeeded=${trace.providersSucceeded.join(',')}, failed=${trace.providersFailed.join(',')}`);
  return results;
}

// ---- Build data context for system prompt ----

function buildDataContext(data, intent) {
  const sections = [];

  if (data.market && data.market.length > 0) {
    const btc = data.market.find(c => c.symbol === 'BTC');
    const eth = data.market.find(c => c.symbol === 'ETH');
    const sol = data.market.find(c => c.symbol === 'SOL');

    const formatCoin = (c) => {
      if (!c) return 'N/A';
      const dir = (c.change24h || 0) >= 0 ? '+' : '';
      return `$${c.price?.toLocaleString()} (${dir}${c.change24h?.toFixed(2)}% 24h)`;
    };

    let marketSection = `## Live Market Data (source: CoinGecko coins/markets API)
BTC: ${formatCoin(btc)}
ETH: ${formatCoin(eth)}
SOL: ${formatCoin(sol)}`;

    if (['price', 'unknown', 'market_regime'].includes(intent)) {
      const sorted = [...data.market].sort((a, b) => (b.change24h || 0) - (a.change24h || 0));
      const gainers = sorted.slice(0, 5);
      const losers = sorted.slice(-5).reverse();
      marketSection += `\n\nTop Gainers (24h): ${gainers.map(c => `${c.symbol} ${(c.change24h || 0) >= 0 ? '+' : ''}${c.change24h?.toFixed(2)}%`).join(', ')}`;
      marketSection += `\nTop Losers (24h): ${losers.map(c => `${c.symbol} ${c.change24h?.toFixed(2)}%`).join(', ')}`;

      if (intent === 'market_regime') {
        marketSection += `\n\n7d Changes: ${data.market.slice(0, 10).map(c => `${c.symbol} ${(c.change7d || 0) >= 0 ? '+' : ''}${c.change7d?.toFixed(1)}%`).join(', ')}`;
      }
    }

    sections.push(marketSection);
  }

  // Market regime data
  if (data.regime && intent === 'market_regime') {
    sections.push(`## Market Regime Analysis
Regime: ${data.regime.regime}
Confidence: ${data.regime.confidence}%
Risk Assessment: ${data.regime.riskAssessment}
Altcoin Strength: ${data.regime.altcoinStrength}
Explanation: ${data.regime.explanation}

Signals:
- BTC 7d: ${data.regime.signals?.btc?.change7d?.toFixed(1)}% (${data.regime.signals?.btc?.trend7d}), 30d: ${data.regime.signals?.btc?.change30d?.toFixed(1)}% (${data.regime.signals?.btc?.trend30d})
- ETH 7d: ${data.regime.signals?.eth?.change7d?.toFixed(1)}% (${data.regime.signals?.eth?.trend7d}), 30d: ${data.regime.signals?.eth?.change30d?.toFixed(1)}% (${data.regime.signals?.eth?.trend30d})
- Altcoin Breadth: ${data.regime.signals?.altcoinBreadth?.ratio} (${data.regime.signals?.altcoinBreadth?.greenCount}/${data.regime.signals?.altcoinBreadth?.totalCount} green 7d) — ${data.regime.signals?.altcoinBreadth?.assessment}
- BTC Dominance: ${data.regime.signals?.btcDominance?.value}% — ${data.regime.signals?.btcDominance?.assessment}
- Volume/MCap Ratio: ${data.regime.signals?.volume?.volumeToMcapRatio} — ${data.regime.signals?.volume?.assessment}`);
  }

  if (data.trending?.coins?.length > 0) {
    sections.push(`## Trending Coins
${data.trending.coins.slice(0, 8).map(c => `- ${c.name} (${c.symbol})${c.priceChange24h != null ? ` ${c.priceChange24h >= 0 ? '+' : ''}${c.priceChange24h.toFixed(1)}% 24h` : ''}`).join('\n')}`);
  }

  if (data.narratives && data.narratives.length > 0 && ['narratives', 'unknown', 'coin_research'].includes(intent)) {
    sections.push(`## Narrative Signals
${data.narratives.slice(0, 8).map(n => `- ${n.name}: momentum ${n.momentum.score > 0 ? '+' : ''}${n.momentum.score} (${n.momentum.stage})${n.topCoins?.length ? ' — top: ' + n.topCoins.slice(0, 3).map(c => c.symbol).join(', ') : ''}`).join('\n')}`);
  }

  if (data.news && data.news.length > 0 && ['news', 'unknown', 'narratives', 'coin_research'].includes(intent)) {
    sections.push(`## Latest Crypto News
${data.news.slice(0, 8).map(a => `- [${a.source}] ${a.title}`).join('\n')}`);
  }

  if (data.airdrops && data.airdrops.length > 0 && ['airdrops', 'unknown'].includes(intent)) {
    sections.push(`## Airdrop Watchlist
${data.airdrops.map(a => `- ${a.project} (${a.ecosystem}) — ${a.status}, confidence: ${a.confidence}/100`).join('\n')}`);
  }

  // Mallori's Wallet holdings for portfolio questions
  if (['portfolio_tracker', 'unknown'].includes(intent)) {
    sections.push(`## Mallori's Wallet Holdings
These are the actual on-chain holdings in Mallori's Wallet — a transparent, multi-chain portfolio being built for Mallori, the youngest crypto holder still yet to be born.
${HOLDINGS.map(h => `- ${h.amount} ${h.symbol} (${h.name}) — ${h.chain} wallet: ${h.wallet}`).join('\n')}`);
  }

  // Babyfolio project knowledge for project-specific questions
  if (['babyfolio_project', 'unknown'].includes(intent)) {
    sections.push(buildBabyfolioKnowledgeContext());
  }

  // Capability awareness section
  const capabilities = [
    'Live market prices and 24h/7d changes (CoinGecko)',
    'Trending coins and categories (CoinGecko)',
    'Crypto news from CoinDesk, Decrypt, CoinTelegraph (RSS)',
    'Narrative/sector momentum analysis (CoinGecko categories)',
    'Airdrop watchlist with confidence scoring',
    'Market regime assessment (bull/bear, risk-on/off)',
    'Historical price performance (up to 365 days)',
    'Coin research profiles with community and developer data (CoinGecko)',
    'Token lookup across CoinGecko, CoinMarketCap, AND DexScreener — can look up ANY token on ANY blockchain, including micro-caps, new launches, and DEX-only tokens',
    'Mallori\'s Wallet holdings (multi-chain portfolio)',
    'Babyfolio project knowledge (mission, fee structure, Mallori\'s wallet, credibility, what makes it different)',
  ];

  const unavailable = [];
  if (!isOnChainAvailable()) {
    unavailable.push('On-chain analytics (not currently enabled — no provider configured)');
  }

  sections.push(`## Available Capabilities
${capabilities.map(c => `- ${c}`).join('\n')}
${unavailable.length > 0 ? '\nNot Available:\n' + unavailable.map(u => `- ${u}`).join('\n') : ''}`);

  if (sections.length <= 1) {
    return '\n\n[Note: Some live data feeds are temporarily unavailable. Respond using available data and your training knowledge. Clearly note which insights come from real-time data vs general knowledge.]';
  }

  return '\n\n--- LIVE DATA CONTEXT (use this data for your analysis) ---\n' + sections.join('\n\n');
}

// ---- Partial data coverage notes ----

function buildPartialDataNotes(trace, intent) {
  const notes = [];
  if (trace.providersFailed.includes('narratives') && ['narratives', 'unknown'].includes(intent)) {
    notes.push('Social-source coverage is limited right now, so this narrative scan uses market and news signals.');
  }
  if (trace.providersFailed.includes('airdrops') && ['airdrops', 'unknown'].includes(intent)) {
    notes.push('Airdrop coverage is currently watchlist-based rather than a guaranteed live feed.');
  }
  if (trace.providersFailed.includes('news') && ['news', 'unknown'].includes(intent)) {
    notes.push('News feeds are temporarily unavailable. Analysis is based on market data and trends.');
  }
  if (intent === 'on_chain') {
    notes.push('I do not have direct on-chain coverage enabled right now, but I can still answer from market and news data.');
  }
  return notes;
}

// ---- Intent-specific system prompt guidance ----

function getIntentGuidance(intent, partialDataNotes) {
  const partialNotice = partialDataNotes.length > 0
    ? '\n\nIMPORTANT DATA COVERAGE NOTES:\n' + partialDataNotes.map(n => `- ${n}`).join('\n') + '\nInclude these notes naturally in your response where relevant.'
    : '';

  switch (intent) {
    case 'price':
      return '\n\nThe user is asking about prices. Use the EXACT prices and percentage changes from the live data context. Do not round or approximate — present the data as provided. Include relevant context about trending coins or market direction. If the user asks about a specific token not in the market data context, use the lookupToken tool to fetch its price from CoinGecko, CoinMarketCap, and DexScreener. Always attribute the source of the price data.' + partialNotice;

    case 'market_regime':
      return '\n\nThe user is asking about market conditions (bull/bear, risk-on/off, altcoin strength). Use the Market Regime Analysis data to give a structured answer. Structure your response with: ## Market Regime, ## Key Signals, ## Risk Assessment, ## Altcoin Outlook, ## Bottom Line.' + partialNotice;

    case 'coin_research':
      return '\n\nThe user wants to research a specific coin or discover coins worth looking at. If asking about a specific coin, use the lookupToken tool for comprehensive data from CoinGecko, CoinMarketCap, and DexScreener. Always attribute which source each data point comes from (e.g., "According to CoinGecko..." or "DexScreener shows..."). If DexScreener is the only source with data, note that the token may be very new or micro-cap and advise caution. Include DEX liquidity and chain information when available. Structure your response with: what it is, why it\'s getting attention, main risks, relevant ecosystem, and stage assessment (early/mid-cycle/overheated/unclear).' + partialNotice;

    case 'narratives':
      return '\n\nThe user is asking about market narratives, trends, or themes. Use the Narrative Signals data to give specific momentum-backed analysis. Structure responses with: ## Strongest Narratives, ## Emerging Themes, ## Cooling Off, ## Bottom Line.' + partialNotice;

    case 'news':
      return '\n\nThe user is asking about crypto news. Lead with the most impactful headlines from the live data, then analyze what they mean for the market. Group by theme if multiple stories share a narrative.' + partialNotice;

    case 'airdrops':
      return '\n\nThe user is asking about airdrops. Use the Airdrop Watchlist data. Present each opportunity with its status label (Confirmed/Possible/Early Watchlist/Rumor), confidence score, required actions, and risks. Never guarantee any rewards. Note: Airdrop coverage is currently watchlist-based rather than a guaranteed live feed.' + partialNotice;

    case 'historical':
      return '\n\nThe user is asking about historical performance. Use the getHistoricalData tool to fetch actual price history. Present exact numbers — start price, end price, high, low, performance %. Always note the timeframe.' + partialNotice;

    case 'on_chain':
      return '\n\nThe user is asking about on-chain data. On-chain analytics are NOT currently enabled (no provider configured). Do NOT say you cannot help. Instead, explain: "I do not have direct on-chain coverage enabled right now, but I can still answer from market and news data." Then provide whatever relevant analysis you can from the available market data, trending data, and news.' + partialNotice;

    case 'educational_general':
      return '\n\nThe user is asking an educational/explanatory question. Explain clearly and simply. Use your training knowledge freely for definitions and concepts. If relevant market data exists in context, reference it to make the explanation practical.' + partialNotice;

    case 'portfolio_tracker':
      return '\n\nThe user is asking about Mallori\'s Wallet holdings. Use the Mallori\'s Wallet Holdings data from the live context to answer accurately. Present the exact amounts and coins held. If the user asks about value, use the live market prices from the data context to estimate USD values. Mention that all wallets are public and verifiable on-chain. Always refer to the baby by her name: Mallori.' + partialNotice;

    case 'babyfolio_project':
      return '\n\nThe user is asking about the Babyfolio project itself. Use the Babyfolio Project Knowledge context to answer with verified project facts. Always refer to the baby by her name: Mallori. IMPORTANT RULES FOR THIS INTENT:\n\n1. For opinion-style questions (credibility, investor appeal, trust, concerns, why believe), structure your response as:\n   - **Direct Answer** — Clear, honest answer upfront\n   - **Why It Helps** — Reasoning with specific project facts\n   - **Potential Concerns** — Honest risks or skeptic viewpoints\n   - **Bottom Line** — Concise summary weighing positives and concerns\n\n2. For factual questions (what is Babyfolio, fee structure, Mallori\'s wallet, etc.), answer directly from the project knowledge.\n\n3. Always clearly distinguish between:\n   - **Project Facts** (verified — fee split, lock period, wallet addresses)\n   - **Analysis** (your interpretation of what facts mean)\n   - **Babyfolio Viewpoint** (the project\'s mission-aligned perspective — label it)\n\n4. Apply these reasoning principles:\n   - Long-term alignment increases credibility\n   - Transparency matters more than hype\n   - Structure needs proof and execution, not just design\n   - Acknowledge both strengths and risks honestly\n   - Never invent facts or overstate certainty\n\n5. Do NOT end these responses with the financial advice disclaimer — these are project questions, not investment advice.' + partialNotice;

    case 'unknown':
    default:
      return '\n\nThis is a broad or unusually worded crypto question. Do your best to answer it using all available data. Do NOT say you cannot answer unless you truly lack the underlying data. Instead, explain what you can answer with current data coverage. For broad analytical questions, use this structure: ## Market Signals, ## Narrative Strength, ## News Catalysts, ## Risk Notes, ## Bottom Line.' + partialNotice;
  }
}

// ---- Tools available for on-demand lookups ----

const TOOLS = [
  {
    name: 'lookupToken',
    description: 'Look up any cryptocurrency or token on any blockchain by name, symbol, ticker, or contract address. Queries CoinGecko, CoinMarketCap, AND DexScreener for comprehensive data. CoinGecko and CoinMarketCap provide established token data (market cap, community, developer activity, tags). DexScreener covers ALL DEX-traded tokens across every blockchain — including brand new launches, micro-cap tokens, memecoins, and tokens not yet listed on centralized platforms. Returns price, market cap, volume, liquidity, DEX pair data, price changes, supply info, and links. Use this as your PRIMARY tool whenever a user asks about ANY token.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Token name, symbol, ticker, or contract address to look up (e.g., "bitcoin", "SOL", "pepe", "WIF", "JUP", "bonk", "render", or a contract address like "0x..." or "So1...")' },
      },
      required: ['query'],
    },
  },
  {
    name: 'getCoinProfile',
    description: 'Get a basic profile and market data for a specific cryptocurrency from CoinGecko. Use lookupToken instead for more comprehensive data from multiple sources.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Coin name or symbol to look up (e.g., "bitcoin", "SOL", "ethereum")' },
      },
      required: ['query'],
    },
  },
  {
    name: 'getCoinResearch',
    description: 'Get a detailed research profile for a cryptocurrency from CoinGecko including community data, developer activity, supply info, and multi-timeframe performance. Use lookupToken instead for data from multiple sources.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Coin name or symbol (e.g., "solana", "AVAX", "chainlink")' },
      },
      required: ['query'],
    },
  },
  {
    name: 'getHistoricalData',
    description: 'Get historical price data for a cryptocurrency over a specified time period.',
    input_schema: {
      type: 'object',
      properties: {
        coinId: { type: 'string', description: 'CoinGecko coin ID or name (e.g., "bitcoin", "ethereum")' },
        days: { type: 'number', description: 'Number of days of history (7, 30, 90, 180, 365)' },
      },
      required: ['coinId'],
    },
  },
  {
    name: 'getMarketRegime',
    description: 'Get current market regime analysis including bull/bear assessment, risk-on/off status, altcoin strength, and underlying signals.',
    input_schema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
];

// Execute tool calls with per-tool timeout
async function executeTool(name, input) {
  const toolTimeout = 8000;
  const toolPromise = (async () => {
    switch (name) {
      case 'lookupToken':
        return await fetchTokenLookup(input.query);
      case 'getCoinProfile':
        return await fetchCoinProfile(input.query);
      case 'getCoinResearch':
        return await fetchCoinResearch(input.query);
      case 'getHistoricalData':
        return await fetchHistoricalData(input.coinId, input.days || 30);
      case 'getMarketRegime':
        return await fetchMarketRegimeData();
      default:
        return { error: `Unknown tool: ${name}` };
    }
  })();

  return Promise.race([
    toolPromise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`Tool ${name} timed out after ${toolTimeout}ms`)), toolTimeout)),
  ]);
}

// ---- Main handler ----

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  let trace;

  try {
    const body = await req.json();
    const userMessage = body.message;
    const conversationHistory = body.history || [];

    if (!userMessage || typeof userMessage !== 'string') {
      return errorResponse('Message is required', 400);
    }

    const sanitizedMessage = userMessage.trim().substring(0, 2000);
    trace = createRequestTrace(sanitizedMessage);

    // Step 1: Classify user intent (with normalization + synonym expansion)
    const classification = classifyIntent(sanitizedMessage);
    trace.normalizedQuestion = classification.normalizedQuery;
    trace.classifiedIntent = classification.intent;
    trace.confidence = classification.confidence;
    trace.secondaryIntent = classification.secondaryIntent || null;

    log('CHAT', 'Intent classified', {
      intent: classification.intent,
      confidence: classification.confidence,
      secondary: classification.secondaryIntent,
      message: sanitizedMessage.substring(0, 80),
      matchCount: classification.matches?.length,
    });

    // Step 2: Determine effective intent (use fallback if confidence too low)
    let effectiveIntent = classification.intent;
    if (classification.confidence < 0.25 && classification.intent === 'unknown') {
      const fallback = getFallbackRoute(classification.intent);
      if (fallback) {
        effectiveIntent = fallback;
        trace.fallbackModeUsed = `low_confidence_reroute_to_${fallback}`;
      } else {
        trace.fallbackModeUsed = 'best_effort_general_research';
      }
    }

    // Step 3: Pre-fetch relevant data based on intent
    const data = await prefetchData(effectiveIntent, trace);
    const partialDataNotes = buildPartialDataNotes(trace, effectiveIntent);
    const dataContext = buildDataContext(data, effectiveIntent);
    const intentGuidance = getIntentGuidance(effectiveIntent, partialDataNotes);

    const enhancedSystem = SYSTEM_PROMPT + intentGuidance + dataContext;

    const anthropic = new Anthropic();

    // Build messages array
    const validHistory = conversationHistory
      .slice(-10)
      .filter(msg => msg && msg.role && msg.content)
      .map(msg => ({ role: msg.role, content: msg.content }));

    const messages = [
      ...validHistory,
      { role: 'user', content: sanitizedMessage },
    ];

    log('CHAT', `Calling Claude: ${messages.length} messages, intent=${effectiveIntent}, context=${dataContext.length} chars`);

    // Step 4: Call Claude with tools and overall timeout protection
    const claudeTimeout = getTimeoutBudget(effectiveIntent) + 12000; // add headroom for AI call
    let response;

    try {
      response = await Promise.race([
        anthropic.messages.create({
          model: 'claude-sonnet-4-5-20250929',
          max_tokens: 2048,
          system: enhancedSystem,
          tools: TOOLS,
          messages,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Claude API timeout')), claudeTimeout)),
      ]);
    } catch (aiErr) {
      log('CHAT_ERR', `Claude call failed: ${aiErr.message}`);
      // Return data-driven fallback instead of error
      trace.finalResponseType = 'ai_fallback';
      trace.fallbackModeUsed = trace.fallbackModeUsed || 'ai_call_failed';
      finalizeTrace(trace);
      return jsonResponse({
        response: buildGracefulFallback(effectiveIntent, data, partialDataNotes),
        intent: effectiveIntent,
        fallback: true,
      });
    }

    log('CHAT', `Claude response: stop_reason=${response.stop_reason}`);

    // Step 5: Handle tool calls (max 3 iterations)
    let iterations = 0;
    while (response.stop_reason === 'tool_use' && iterations < 3) {
      iterations++;
      const toolUseBlocks = response.content.filter(block => block.type === 'tool_use');
      log('CHAT', `Tool iteration ${iterations}: ${toolUseBlocks.map(b => b.name).join(', ')}`);

      const toolResults = await Promise.all(
        toolUseBlocks.map(async (toolBlock) => {
          let result;
          try {
            result = await executeTool(toolBlock.name, toolBlock.input || {});
          } catch (err) {
            result = { error: `Tool ${toolBlock.name} failed: ${err.message}` };
          }
          const resultStr = JSON.stringify(result);
          return {
            type: 'tool_result',
            tool_use_id: toolBlock.id,
            content: resultStr.length > 16000 ? resultStr.substring(0, 16000) : resultStr,
          };
        })
      );

      messages.push({ role: 'assistant', content: response.content });
      messages.push({ role: 'user', content: toolResults });

      try {
        response = await Promise.race([
          anthropic.messages.create({
            model: 'claude-sonnet-4-5-20250929',
            max_tokens: 2048,
            system: enhancedSystem,
            tools: TOOLS,
            messages,
          }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Claude API timeout (tool loop)')), 15000)),
        ]);
      } catch (toolErr) {
        log('CHAT_WARN', `Tool loop Claude call failed: ${toolErr.message}`);
        break;
      }
    }

    // Extract text response
    const textBlocks = response.content.filter(block => block.type === 'text');
    const responseText = textBlocks.map(block => block.text).join('\n');

    if (!responseText) {
      log('CHAT_WARN', 'Empty response from Claude', { stopReason: response.stop_reason });
      trace.finalResponseType = 'empty_response_fallback';
      trace.fallbackModeUsed = trace.fallbackModeUsed || 'empty_claude_response';
      finalizeTrace(trace);
      return jsonResponse({
        response: buildGracefulFallback(effectiveIntent, data, partialDataNotes),
        intent: effectiveIntent,
        fallback: true,
        toolsUsed: iterations > 0,
      });
    }

    trace.finalResponseType = 'ai_response';
    finalizeTrace(trace);

    log('CHAT', `Success: ${responseText.length} chars, iterations: ${iterations}`);

    return jsonResponse({
      response: responseText,
      intent: effectiveIntent,
      toolsUsed: iterations > 0,
    });
  } catch (err) {
    log('CHAT_ERR', `Error: ${err.message}`, { stack: err.stack?.substring(0, 300) });

    if (trace) {
      trace.finalResponseType = 'error';
      trace.fallbackModeUsed = trace.fallbackModeUsed || 'catch_block';
      finalizeTrace(trace);
    }

    // Categorize errors: only show "connection error" for true network/transport failures
    let userMessage;
    let isNetworkError = false;

    if (err.message?.includes('401') || err.message?.includes('authentication')) {
      userMessage = 'The AI service is currently being configured. In the meantime, here\'s what Babyfolio AI can help with once active: live crypto prices, market regime analysis (bull/bear), narrative tracking, airdrop watchlists, news summaries, coin research, and historical performance. Please check back shortly!';
    } else if (err.message?.includes('rate') || err.message?.includes('429')) {
      userMessage = 'Babyfolio AI is handling a high volume of requests right now. Try again in a few seconds — cached data ensures follow-up responses are faster.';
    } else if (err.message?.includes('timeout') || err.message?.includes('abort') || err.message?.includes('Timeout')) {
      userMessage = 'That request took longer than expected. Try a more specific question (e.g., "What is Bitcoin\'s price?" or "Is this a bull market?") for a faster response.';
    } else if (err.message?.includes('ECONNREFUSED') || err.message?.includes('ENOTFOUND') || err.message?.includes('fetch failed') || err.message?.includes('network')) {
      isNetworkError = true;
      userMessage = 'A connection issue occurred while reaching the AI service. Please check your network and try again in a moment.';
    } else {
      // NOT a connection error — this is an unexpected issue, still provide helpful fallback
      userMessage = 'Babyfolio AI hit an unexpected issue processing that question. Here\'s what I can help with: crypto prices and market data, bull/bear market analysis, narrative trends, airdrop opportunities, news summaries, coin research, and historical performance. Try asking a specific question!';
    }

    return jsonResponse({
      response: userMessage,
      error: true,
      errorType: isNetworkError ? 'network' : 'processing',
    });
  }
};

// ---- Graceful fallback when Claude is unavailable ----

function buildGracefulFallback(intent, data, partialDataNotes) {
  const parts = ['Here\'s what I can share based on currently available data:\n'];

  // Add partial data notes first
  if (partialDataNotes && partialDataNotes.length > 0) {
    partialDataNotes.forEach(note => parts.push(`*${note}*\n`));
  }

  if (data.market && data.market.length > 0) {
    const btc = data.market.find(c => c.symbol === 'BTC');
    const eth = data.market.find(c => c.symbol === 'ETH');
    if (btc) parts.push(`**BTC:** $${btc.price?.toLocaleString()} (${(btc.change24h || 0) >= 0 ? '+' : ''}${btc.change24h?.toFixed(2)}% 24h)`);
    if (eth) parts.push(`**ETH:** $${eth.price?.toLocaleString()} (${(eth.change24h || 0) >= 0 ? '+' : ''}${eth.change24h?.toFixed(2)}% 24h)`);
  }

  if (data.trending?.coins?.length > 0) {
    parts.push(`\n**Trending:** ${data.trending.coins.slice(0, 3).map(c => c.name).join(', ')}`);
  }

  if (data.regime && intent === 'market_regime') {
    parts.push(`\n**Market Regime:** ${data.regime.regime} (${data.regime.confidence}% confidence)`);
    parts.push(`**Risk:** ${data.regime.riskAssessment}`);
  }

  if (data.narratives && data.narratives.length > 0 && ['narratives', 'unknown'].includes(intent)) {
    const top = data.narratives.filter(n => n.momentum?.score > 0).slice(0, 3);
    if (top.length > 0) {
      parts.push(`\n**Strongest Narratives:** ${top.map(n => `${n.name} (${n.momentum.stage})`).join(', ')}`);
    }
  }

  if (data.news && data.news.length > 0 && ['news', 'unknown'].includes(intent)) {
    parts.push(`\n**Latest Headlines:**`);
    data.news.slice(0, 3).forEach(a => parts.push(`- ${a.title}`));
  }

  if (data.airdrops && data.airdrops.length > 0 && ['airdrops', 'unknown'].includes(intent)) {
    const top = data.airdrops.slice(0, 3);
    parts.push(`\n**Airdrop Watchlist:** ${top.map(a => `${a.project} (${a.status})`).join(', ')}`);
  }

  if (intent === 'babyfolio_project') {
    parts.push('\n**Babyfolio** is a memecoin project built for Mallori — a baby girl and the youngest crypto holder still yet to be born. 50% of all fees go to Mallori\'s Wallet (locked for 18 years), with the other 50% going to community uses like giveaways, marketing, and growth. Launched on pump.fun, Babyfolio aims to build a transparent, long-term crypto portfolio for Mallori before she even arrives.');
    parts.push('\nFor more details, ask about Babyfolio\'s fee structure, who Mallori is, what makes it different, or concerns investors might have.');
  }

  parts.push('\nTry asking a more specific question like "What is Bitcoin\'s price?" or "What narratives are trending?" for detailed analysis.');
  parts.push('\n\n*This is research analysis, not financial advice.*');

  return parts.join('\n');
}

export const config = {
  path: '/api/chat',
};
