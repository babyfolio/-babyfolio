// Shared data-fetching logic — called directly by chat.js and other endpoints
// Canonical CoinGecko source for all market data — never manually computes 24h %

const COINGECKO_BASE = 'https://api.coingecko.com/api/v3';
const CMC_BASE = 'https://pro-api.coinmarketcap.com';
const DEXSCREENER_BASE = 'https://api.dexscreener.com/latest/dex';

function getCMCHeaders() {
  const key = process.env.CMC_PRO_API_KEY || process.env.CMC_API_KEY || process.env.COINMARKETCAP_API_KEY;
  if (!key) return null;
  return { 'X-CMC_PRO_API_KEY': key, Accept: 'application/json' };
}

function isCMCAvailable() {
  return getCMCHeaders() !== null;
}

// ---------- Logging Helpers ----------

function log(tag, message, data) {
  const entry = { timestamp: new Date().toISOString(), tag, message };
  if (data !== undefined) entry.data = typeof data === 'object' ? JSON.stringify(data).substring(0, 500) : data;
  console.log(JSON.stringify(entry));
}

// ---------- Fetch with timeout ----------

async function safeFetch(url, options = {}, label = 'fetch') {
  const timeout = options.timeout || 8000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    log('FETCH', `→ ${label}: ${url.substring(0, 120)}`);
    const start = Date.now();
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(timer);
    const elapsed = Date.now() - start;
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      log('FETCH_ERR', `${label} returned ${res.status} in ${elapsed}ms`, body.substring(0, 200));
      return { ok: false, status: res.status, error: `HTTP ${res.status}`, elapsed };
    }
    const data = await res.json();
    log('FETCH_OK', `${label} succeeded in ${elapsed}ms`, {
      recordCount: Array.isArray(data) ? data.length : Object.keys(data || {}).length,
    });
    return { ok: true, data, elapsed };
  } catch (err) {
    clearTimeout(timer);
    log('FETCH_ERR', `${label} failed: ${err.message}`);
    return { ok: false, error: err.message };
  }
}

// ---------- Market Data (canonical source for prices + 24h change) ----------

// CoinGecko IDs for portfolio holdings — always included even if outside the top 50
const PORTFOLIO_COIN_IDS = ['solana', 'bitcoin', 'cardano', 'sei-network', 'sui'];

export async function fetchMarketData() {
  const endpoint = `${COINGECKO_BASE}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=50&page=1&sparkline=false&price_change_percentage=1h,24h,7d`;
  log('MARKET', 'Fetching top 50 coins from CoinGecko', { endpoint });
  const result = await safeFetch(endpoint, { headers: { Accept: 'application/json' } }, 'market-data');

  if (!result.ok) {
    throw new Error(`CoinGecko market data: ${result.error}`);
  }

  let coins = result.data;
  if (!Array.isArray(coins)) {
    throw new Error('CoinGecko returned non-array for market data');
  }

  // Ensure portfolio coins are always present (e.g. SEI may fall outside top 50)
  const existingIds = new Set(coins.map(c => c.id));
  const missingIds = PORTFOLIO_COIN_IDS.filter(id => !existingIds.has(id));
  if (missingIds.length > 0) {
    const portfolioEndpoint = `${COINGECKO_BASE}/coins/markets?vs_currency=usd&ids=${missingIds.join(',')}&sparkline=false&price_change_percentage=1h,24h,7d`;
    log('MARKET', `Fetching missing portfolio coins: ${missingIds.join(', ')}`, { portfolioEndpoint });
    const portfolioResult = await safeFetch(portfolioEndpoint, { headers: { Accept: 'application/json' } }, 'market-data-portfolio');
    if (portfolioResult.ok && Array.isArray(portfolioResult.data)) {
      coins = coins.concat(portfolioResult.data);
    }
  }

  // Use CoinGecko's pre-computed percentage changes directly — do NOT manually compute
  return coins.map(coin => ({
    id: coin.id,
    symbol: coin.symbol?.toUpperCase(),
    name: coin.name,
    price: coin.current_price,
    marketCap: coin.market_cap,
    volume24h: coin.total_volume,
    // Use CoinGecko's own 24h percentage (already computed by their backend)
    change1h: coin.price_change_percentage_1h_in_currency,
    change24h: coin.price_change_percentage_24h_in_currency,
    change7d: coin.price_change_percentage_7d_in_currency,
    rank: coin.market_cap_rank,
    ath: coin.ath,
    athChangePercent: coin.ath_change_percentage,
    image: coin.image,
  }));
}

// ---------- Trending ----------

export async function fetchTrending() {
  log('TRENDING', 'Fetching trending coins from CoinGecko');
  const result = await safeFetch(
    `${COINGECKO_BASE}/search/trending`,
    { headers: { Accept: 'application/json' } },
    'trending'
  );

  if (!result.ok) {
    throw new Error(`CoinGecko trending: ${result.error}`);
  }

  const data = result.data;
  const trendingCoins = (data.coins || []).map(item => {
    const coin = item.item;
    return {
      id: coin.id,
      name: coin.name,
      symbol: coin.symbol,
      rank: coin.market_cap_rank,
      thumb: coin.thumb,
      priceChange24h: coin.data?.price_change_percentage_24h?.usd,
      price: coin.data?.price,
      marketCap: coin.data?.market_cap,
      volume: coin.data?.total_volume,
      sparkline: coin.data?.sparkline,
    };
  });

  const trendingCategories = (data.categories || []).map(cat => ({
    id: cat.id,
    name: cat.name,
    marketCapChange24h: cat.data?.market_cap_change_percentage_24h?.usd,
    marketCap: cat.data?.market_cap,
    volume: cat.data?.total_volume,
    sparkline: cat.data?.sparkline,
  }));

  return { coins: trendingCoins, categories: trendingCategories };
}

// ---------- News (RSS) ----------

function parseRSS(xml, source) {
  const articles = [];
  const itemRegex = /<(?:item|entry)[\s>]([\s\S]*?)<\/(?:item|entry)>/gi;
  let match;

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const title = block.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1]?.trim();
    const link = block.match(/<link[^>]*href="([^"]*)"[^>]*\/?>|<link[^>]*>([^<]*)<\/link>/i);
    const linkUrl = link?.[1] || link?.[2] || '';
    const pubDate = block.match(/<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i)?.[1]?.trim();
    const description = block.match(/<(?:description|summary|content)[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/(?:description|summary|content)>/i)?.[1]?.trim();

    if (title) {
      const cleanDesc = description?.replace(/<[^>]+>/g, '').substring(0, 300) || '';
      articles.push({
        title,
        link: linkUrl.trim(),
        published: pubDate || null,
        description: cleanDesc,
        source,
      });
    }
  }
  return articles;
}

const NEWS_FEEDS = [
  { url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', source: 'CoinDesk' },
  { url: 'https://decrypt.co/feed', source: 'Decrypt' },
  { url: 'https://cointelegraph.com/rss', source: 'CoinTelegraph' },
];

export async function fetchNews() {
  log('NEWS', 'Fetching news from RSS feeds');
  const results = await Promise.allSettled(
    NEWS_FEEDS.map(async (feed) => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch(feed.url, {
          headers: { 'User-Agent': 'BabyfolioAI/1.0' },
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) {
          log('NEWS_ERR', `${feed.source} returned ${res.status}`);
          return [];
        }
        const xml = await res.text();
        const articles = parseRSS(xml, feed.source);
        log('NEWS_OK', `${feed.source}: ${articles.length} articles`);
        return articles;
      } catch (err) {
        log('NEWS_ERR', `${feed.source} failed: ${err.message}`);
        return [];
      }
    })
  );

  let articles = [];
  for (const result of results) {
    if (result.status === 'fulfilled' && result.value) {
      articles = articles.concat(result.value);
    }
  }

  articles.sort((a, b) => {
    if (!a.published || !b.published) return 0;
    return new Date(b.published) - new Date(a.published);
  });

  return articles.slice(0, 30);
}

// ---------- Narratives ----------

const NARRATIVE_DEFINITIONS = [
  {
    id: 'ai-crypto', name: 'AI + Crypto Infrastructure',
    categoryId: 'artificial-intelligence',
    keywords: ['AI', 'artificial intelligence', 'machine learning', 'GPU', 'compute'],
    keyTokens: ['FET', 'RENDER', 'TAO', 'NEAR', 'OCEAN'],
  },
  {
    id: 'depin', name: 'DePIN (Decentralized Physical Infrastructure)',
    categoryId: 'decentralized-physical-infrastructure-networks-depin',
    keywords: ['DePIN', 'physical infrastructure', 'IoT', 'wireless'],
    keyTokens: ['HNT', 'MOBILE', 'RNDR', 'FIL', 'AR'],
  },
  {
    id: 'rwa', name: 'Real World Assets (RWAs)',
    categoryId: 'real-world-assets-rwa',
    keywords: ['RWA', 'tokenization', 'real world assets', 'treasury'],
    keyTokens: ['ONDO', 'MKR', 'PENDLE', 'CFG'],
  },
  {
    id: 'l2-scaling', name: 'Layer 2 Scaling',
    categoryId: 'layer-2',
    keywords: ['L2', 'rollup', 'scaling', 'layer 2'],
    keyTokens: ['ARB', 'OP', 'MATIC', 'STRK', 'MANTA'],
  },
  {
    id: 'solana-ecosystem', name: 'Solana Ecosystem',
    categoryId: 'solana-ecosystem',
    keywords: ['Solana', 'SOL', 'SPL'],
    keyTokens: ['SOL', 'JTO', 'JUP', 'PYTH', 'BONK'],
  },
  {
    id: 'restaking', name: 'Restaking & Liquid Staking',
    categoryId: 'liquid-staking-derivatives',
    keywords: ['restaking', 'liquid staking', 'LST', 'LRT'],
    keyTokens: ['EIGEN', 'LDO', 'RPL', 'ETHFI'],
  },
  {
    id: 'gaming', name: 'Gaming & Metaverse',
    categoryId: 'gaming',
    keywords: ['gaming', 'GameFi', 'metaverse', 'play-to-earn'],
    keyTokens: ['IMX', 'GALA', 'AXS', 'RONIN', 'BEAM'],
  },
  {
    id: 'memecoins', name: 'Meme Coin Rotation',
    categoryId: 'meme-token',
    keywords: ['meme', 'memecoin', 'degen'],
    keyTokens: ['DOGE', 'SHIB', 'PEPE', 'WIF', 'BONK'],
  },
  {
    id: 'stablecoin-infra', name: 'Stablecoin Infrastructure',
    categoryId: 'stablecoins',
    keywords: ['stablecoin', 'USDC', 'USDT', 'payments'],
    keyTokens: ['MKR', 'FXS', 'LQTY', 'CRV'],
  },
  {
    id: 'modular', name: 'Modular Blockchains',
    categoryId: 'modular-blockchain',
    keywords: ['modular', 'data availability', 'DA layer'],
    keyTokens: ['TIA', 'AVAIL', 'DYM'],
  },
];

async function fetchCategoryData(categoryId) {
  const url = `${COINGECKO_BASE}/coins/markets?vs_currency=usd&category=${categoryId}&order=market_cap_desc&per_page=10&page=1&sparkline=false&price_change_percentage=24h,7d`;
  const result = await safeFetch(url, { headers: { Accept: 'application/json' } }, `category-${categoryId}`);
  if (!result.ok) return null;
  return Array.isArray(result.data) ? result.data : null;
}

function calculateMomentum(coins) {
  if (!coins || coins.length === 0) return { score: 0, stage: 'unknown' };

  const avg24h = coins.reduce((sum, c) => sum + (c.price_change_percentage_24h_in_currency || 0), 0) / coins.length;
  const avg7d = coins.reduce((sum, c) => sum + (c.price_change_percentage_7d_in_currency || 0), 0) / coins.length;
  const totalVolume = coins.reduce((sum, c) => sum + (c.total_volume || 0), 0);

  let score = Math.round((avg24h * 2 + avg7d) / 3 * 10);
  score = Math.max(-100, Math.min(100, score));

  let stage;
  if (avg7d > 15 && avg24h > 5) stage = 'crowded';
  else if (avg7d > 5 && avg24h > 0) stage = 'growing';
  else if (avg7d > 0 || avg24h > 2) stage = 'early';
  else stage = 'cooling';

  return { score, stage, avg24h: Math.round(avg24h * 10) / 10, avg7d: Math.round(avg7d * 10) / 10, totalVolume };
}

export async function fetchNarratives() {
  log('NARRATIVES', 'Fetching narrative data');

  const categoriesToFetch = NARRATIVE_DEFINITIONS.slice(0, 6);
  const batch1 = categoriesToFetch.slice(0, 3);
  const batch2 = categoriesToFetch.slice(3, 6);

  async function processBatch(batch) {
    return Promise.allSettled(
      batch.map(async (narrative) => {
        try {
          const coins = await fetchCategoryData(narrative.categoryId);
          const momentum = calculateMomentum(coins);
          const topCoins = (coins || []).slice(0, 5).map(c => ({
            symbol: c.symbol?.toUpperCase(),
            name: c.name,
            price: c.current_price,
            change24h: c.price_change_percentage_24h_in_currency,
            change7d: c.price_change_percentage_7d_in_currency,
            volume: c.total_volume,
            marketCap: c.market_cap,
          }));
          return {
            ...narrative,
            momentum,
            topCoins,
            relatedTokens: narrative.keyTokens,
            dataSource: coins ? 'live' : 'fallback',
          };
        } catch (err) {
          log('NARRATIVES_ERR', `Failed for ${narrative.name}: ${err.message}`);
          return {
            ...narrative,
            momentum: { score: 0, stage: 'unknown' },
            topCoins: [],
            relatedTokens: narrative.keyTokens,
            dataSource: 'unavailable',
          };
        }
      })
    );
  }

  const results1 = await processBatch(batch1);
  await new Promise(r => setTimeout(r, 200));
  const results2 = await processBatch(batch2);

  const allResults = [...results1, ...results2];
  const narratives = allResults
    .filter(r => r.status === 'fulfilled')
    .map(r => r.value)
    .sort((a, b) => b.momentum.score - a.momentum.score);

  const fetchedIds = new Set(narratives.map(n => n.id));
  for (const def of NARRATIVE_DEFINITIONS) {
    if (!fetchedIds.has(def.id)) {
      narratives.push({
        ...def,
        momentum: { score: 0, stage: 'unknown' },
        topCoins: [],
        relatedTokens: def.keyTokens,
        dataSource: 'not-fetched',
      });
    }
  }

  return narratives;
}

// ---------- Airdrops (confidence-scored watchlist) ----------

const AIRDROP_WATCHLIST = [
  {
    project: 'LayerZero',
    ecosystem: 'Omnichain',
    status: 'Possible',
    confidence: 45,
    description: 'Cross-chain messaging protocol enabling omnichain applications. Has raised significant funding and has a token but may run additional incentive programs.',
    actions: ['Bridge assets using Stargate', 'Use LayerZero-enabled dApps across chains', 'Provide liquidity on Stargate'],
    risks: ['Token already launched — future incentives uncertain', 'High competition among users', 'Sybil detection is aggressive'],
    signals: ['Massive fundraising history', 'Large user base indicates potential for ecosystem rewards'],
    category: 'ecosystem-rewards',
  },
  {
    project: 'zkSync',
    ecosystem: 'Ethereum L2',
    status: 'Possible',
    confidence: 40,
    description: 'ZK-rollup Layer 2 scaling solution for Ethereum. Token launched but ecosystem incentive programs may continue.',
    actions: ['Use zkSync Era mainnet regularly', 'Interact with DeFi protocols on zkSync', 'Bridge assets to zkSync Era'],
    risks: ['Token already distributed', 'Additional allocations unconfirmed', 'Bridging carries smart contract risk'],
    signals: ['Active ecosystem growth', 'Multiple DeFi protocols building on zkSync'],
    category: 'ecosystem-rewards',
  },
  {
    project: 'Scroll',
    ecosystem: 'Ethereum L2',
    status: 'Possible',
    confidence: 40,
    description: 'ZK-rollup L2 with growing ecosystem. Token launched but ongoing ecosystem programs possible.',
    actions: ['Bridge to Scroll mainnet', 'Interact with DeFi protocols', 'Participate in ecosystem campaigns'],
    risks: ['Token launched — future incentives speculative', 'L2 competition is intense', 'TVL fluctuations possible'],
    signals: ['Active developer community', 'Growing DeFi ecosystem'],
    category: 'ecosystem-rewards',
  },
  {
    project: 'Monad',
    ecosystem: 'Layer 1',
    status: 'Early Watchlist',
    confidence: 65,
    description: 'High-performance EVM-compatible Layer 1 blockchain. Pre-mainnet with significant VC backing.',
    actions: ['Join testnet when available', 'Engage with community and Discord', 'Follow official channels for programs'],
    risks: ['Very early stage — no mainnet yet', 'Timeline uncertain', 'Testnet participation may not guarantee anything'],
    signals: ['Massive funding rounds', 'Strong developer interest', 'No token yet — classic pre-token pattern'],
    category: 'pre-token',
  },
  {
    project: 'Berachain',
    ecosystem: 'Layer 1',
    status: 'Early Watchlist',
    confidence: 55,
    description: 'EVM-compatible L1 using Proof of Liquidity consensus. Recently launched with ongoing ecosystem development.',
    actions: ['Participate in Berachain ecosystem', 'Provide liquidity in PoL system', 'Interact with native dApps'],
    risks: ['New chain — smart contract risks', 'Novel consensus mechanism unproven at scale', 'High speculation'],
    signals: ['Unique PoL mechanism incentivizes participation', 'Growing ecosystem of dApps', 'Strong community engagement'],
    category: 'pre-token',
  },
  {
    project: 'EigenLayer',
    ecosystem: 'Ethereum Restaking',
    status: 'Possible',
    confidence: 50,
    description: 'Restaking protocol for Ethereum. EIGEN token launched with potential for additional AVS rewards.',
    actions: ['Restake ETH or LSTs on EigenLayer', 'Delegate to operators', 'Monitor AVS reward programs'],
    risks: ['Slashing risk for restaked assets', 'Smart contract complexity', 'Token already launched'],
    signals: ['Massive TVL growth', 'Multiple AVS building on top', 'Ecosystem rewards from individual AVS possible'],
    category: 'ecosystem-rewards',
  },
  {
    project: 'Hyperlane',
    ecosystem: 'Interoperability',
    status: 'Early Watchlist',
    confidence: 60,
    description: 'Permissionless interoperability layer enabling cross-chain communication. No token yet.',
    actions: ['Use Hyperlane-powered bridges', 'Interact with projects using Hyperlane messaging', 'Follow testnet programs'],
    risks: ['Early stage project', 'Token not confirmed', 'Bridge interactions carry inherent risk'],
    signals: ['Growing number of chain integrations', 'No token yet', 'Interoperability narrative growing'],
    category: 'pre-token',
  },
  {
    project: 'Eclipse',
    ecosystem: 'Solana VM L2',
    status: 'Early Watchlist',
    confidence: 60,
    description: 'SVM-powered Ethereum L2, combining Solana execution with Ethereum security. Recently launched mainnet.',
    actions: ['Bridge assets to Eclipse', 'Use native dApps and DEXs', 'Participate in ecosystem programs'],
    risks: ['New platform — limited track record', 'Cross-chain bridging risk', 'Ecosystem still developing'],
    signals: ['Novel architecture combining Solana + Ethereum', 'No token yet', 'Growing DeFi ecosystem'],
    category: 'pre-token',
  },
];

export async function fetchAirdrops() {
  log('AIRDROPS', 'Building airdrop watchlist with confidence scores');

  let trendingNames = [];
  try {
    const trending = await fetchTrending();
    trendingNames = (trending.coins || []).map(c => c.name?.toLowerCase());
  } catch {
    log('AIRDROPS', 'Could not fetch trending data for enrichment — using base scores');
  }

  return AIRDROP_WATCHLIST.map(item => {
    let adjustedConfidence = item.confidence;
    const lcProject = item.project.toLowerCase();
    const lcEco = item.ecosystem.toLowerCase();
    if (trendingNames.some(t => t && (t.includes(lcProject) || t.includes(lcEco)))) {
      adjustedConfidence = Math.min(100, adjustedConfidence + 10);
    }

    return {
      ...item,
      confidence: adjustedConfidence,
      lastReviewed: new Date().toISOString().split('T')[0],
    };
  }).sort((a, b) => b.confidence - a.confidence);
}

// ---------- Coin Profile (basic) ----------

export async function fetchCoinProfile(query) {
  const q = (query || '').toLowerCase().trim();
  if (!q) return { error: 'No query provided' };

  log('COIN_PROFILE', `Looking up coin: ${q}`);
  const searchResult = await safeFetch(
    `${COINGECKO_BASE}/search?query=${encodeURIComponent(q)}`,
    { headers: { Accept: 'application/json' } },
    'coin-search'
  );

  if (!searchResult.ok) return { error: 'Coin search failed' };
  const coin = searchResult.data.coins?.[0];
  if (!coin) return { error: `No coin found matching "${q}"` };

  await new Promise(r => setTimeout(r, 200));

  const detailResult = await safeFetch(
    `${COINGECKO_BASE}/coins/${coin.id}?localization=false&tickers=false&community_data=false&developer_data=false`,
    { headers: { Accept: 'application/json' } },
    'coin-detail'
  );

  if (!detailResult.ok) return { error: 'Failed to fetch coin details' };
  const detail = detailResult.data;

  return {
    id: detail.id,
    symbol: detail.symbol?.toUpperCase(),
    name: detail.name,
    description: detail.description?.en?.substring(0, 500),
    price: detail.market_data?.current_price?.usd,
    marketCap: detail.market_data?.market_cap?.usd,
    volume24h: detail.market_data?.total_volume?.usd,
    change24h: detail.market_data?.price_change_percentage_24h,
    change7d: detail.market_data?.price_change_percentage_7d,
    change30d: detail.market_data?.price_change_percentage_30d,
    ath: detail.market_data?.ath?.usd,
    athChangePercent: detail.market_data?.ath_change_percentage?.usd,
    rank: detail.market_cap_rank,
    categories: detail.categories?.slice(0, 5),
    links: {
      homepage: detail.links?.homepage?.[0],
      twitter: detail.links?.twitter_screen_name,
      github: detail.links?.repos_url?.github?.[0],
    },
  };
}

// ---------- Coin Research (enhanced profile with more context) ----------

export async function fetchCoinResearch(query) {
  const q = (query || '').toLowerCase().trim();
  if (!q) return { error: 'No query provided' };

  log('COIN_RESEARCH', `Researching coin: ${q}`);

  // Step 1: Find the coin ID
  const searchResult = await safeFetch(
    `${COINGECKO_BASE}/search?query=${encodeURIComponent(q)}`,
    { headers: { Accept: 'application/json' } },
    'coin-research-search'
  );

  if (!searchResult.ok) return { error: 'Coin search failed' };
  const coin = searchResult.data.coins?.[0];
  if (!coin) return { error: `No coin found matching "${q}"` };

  await new Promise(r => setTimeout(r, 200));

  // Step 2: Fetch detailed coin data including community and dev data
  const detailResult = await safeFetch(
    `${COINGECKO_BASE}/coins/${coin.id}?localization=false&tickers=false&community_data=true&developer_data=true`,
    { headers: { Accept: 'application/json' } },
    'coin-research-detail'
  );

  if (!detailResult.ok) return { error: 'Failed to fetch coin research data' };
  const d = detailResult.data;

  const md = d.market_data || {};

  return {
    id: d.id,
    symbol: d.symbol?.toUpperCase(),
    name: d.name,
    description: d.description?.en?.substring(0, 1000),
    categories: d.categories?.slice(0, 8),
    // Market data
    price: md.current_price?.usd,
    marketCap: md.market_cap?.usd,
    fullyDilutedValuation: md.fully_diluted_valuation?.usd,
    volume24h: md.total_volume?.usd,
    circulatingSupply: md.circulating_supply,
    totalSupply: md.total_supply,
    maxSupply: md.max_supply,
    rank: d.market_cap_rank,
    // Price changes from CoinGecko (never manually computed)
    change24h: md.price_change_percentage_24h,
    change7d: md.price_change_percentage_7d,
    change14d: md.price_change_percentage_14d,
    change30d: md.price_change_percentage_30d,
    change60d: md.price_change_percentage_60d,
    change200d: md.price_change_percentage_200d,
    change1y: md.price_change_percentage_1y,
    // ATH / ATL
    ath: md.ath?.usd,
    athChangePercent: md.ath_change_percentage?.usd,
    athDate: md.ath_date?.usd,
    atl: md.atl?.usd,
    atlChangePercent: md.atl_change_percentage?.usd,
    atlDate: md.atl_date?.usd,
    // Community
    communityData: d.community_data ? {
      twitterFollowers: d.community_data.twitter_followers,
      redditSubscribers: d.community_data.reddit_subscribers,
    } : null,
    // Developer
    developerData: d.developer_data ? {
      forks: d.developer_data.forks,
      stars: d.developer_data.stars,
      subscribers: d.developer_data.subscribers,
      totalIssues: d.developer_data.total_issues,
      closedIssues: d.developer_data.closed_issues,
      pullRequestsMerged: d.developer_data.pull_requests_merged,
      commitCount4Weeks: d.developer_data.commit_count_4_weeks,
    } : null,
    // Links
    links: {
      homepage: d.links?.homepage?.[0],
      twitter: d.links?.twitter_screen_name,
      github: d.links?.repos_url?.github?.[0],
      subreddit: d.links?.subreddit_url,
    },
    // Genesis / launch info
    genesisDate: d.genesis_date,
  };
}

// ---------- Top Movers (derived from market data) ----------

export async function fetchTopMovers(marketCoins) {
  let coins = marketCoins;
  if (!coins) {
    try {
      coins = await fetchMarketData();
    } catch {
      return { error: 'Could not fetch market data for top movers' };
    }
  }

  const sorted = [...coins].sort((a, b) => (b.change24h || 0) - (a.change24h || 0));
  return {
    topGainers: sorted.slice(0, 10).map(c => ({ symbol: c.symbol, name: c.name, price: c.price, change24h: c.change24h })),
    topLosers: sorted.slice(-10).reverse().map(c => ({ symbol: c.symbol, name: c.name, price: c.price, change24h: c.change24h })),
  };
}

// ---------- Market Regime Engine ----------

export async function fetchMarketRegimeData() {
  log('REGIME', 'Computing market regime signals');

  // Fetch market data for major assets with 7d changes
  const marketResult = await safeFetch(
    `${COINGECKO_BASE}/coins/markets?vs_currency=usd&ids=bitcoin,ethereum,solana,binancecoin,ripple,cardano,avalanche-2,polkadot,chainlink,dogecoin&order=market_cap_desc&per_page=10&page=1&sparkline=false&price_change_percentage=1h,24h,7d,30d`,
    { headers: { Accept: 'application/json' } },
    'regime-market-data'
  );

  if (!marketResult.ok) {
    throw new Error(`Market regime data fetch failed: ${marketResult.error}`);
  }

  const coins = marketResult.data;
  if (!Array.isArray(coins) || coins.length === 0) {
    throw new Error('No market data available for regime analysis');
  }

  const btc = coins.find(c => c.id === 'bitcoin');
  const eth = coins.find(c => c.id === 'ethereum');

  // Global market data for total market cap
  let globalData = null;
  try {
    const globalResult = await safeFetch(
      `${COINGECKO_BASE}/global`,
      { headers: { Accept: 'application/json' } },
      'regime-global'
    );
    if (globalResult.ok) {
      globalData = globalResult.data?.data;
    }
  } catch {
    log('REGIME', 'Global data unavailable — proceeding without it');
  }

  // Compute signals
  const signals = {};

  // BTC trend
  const btcChange7d = btc?.price_change_percentage_7d_in_currency;
  const btcChange24h = btc?.price_change_percentage_24h_in_currency;
  const btcChange30d = btc?.price_change_percentage_30d_in_currency;
  signals.btc = {
    price: btc?.current_price,
    change24h: btcChange24h,
    change7d: btcChange7d,
    change30d: btcChange30d,
    trend7d: btcChange7d > 3 ? 'up' : btcChange7d < -3 ? 'down' : 'sideways',
    trend30d: btcChange30d > 10 ? 'strong-up' : btcChange30d > 0 ? 'up' : btcChange30d > -10 ? 'down' : 'strong-down',
  };

  // ETH trend
  const ethChange7d = eth?.price_change_percentage_7d_in_currency;
  const ethChange24h = eth?.price_change_percentage_24h_in_currency;
  const ethChange30d = eth?.price_change_percentage_30d_in_currency;
  signals.eth = {
    price: eth?.current_price,
    change24h: ethChange24h,
    change7d: ethChange7d,
    change30d: ethChange30d,
    trend7d: ethChange7d > 3 ? 'up' : ethChange7d < -3 ? 'down' : 'sideways',
    trend30d: ethChange30d > 10 ? 'strong-up' : ethChange30d > 0 ? 'up' : ethChange30d > -10 ? 'down' : 'strong-down',
  };

  // Altcoin breadth — how many of top alts are green over 7d
  const alts = coins.filter(c => c.id !== 'bitcoin');
  const altsUp7d = alts.filter(c => (c.price_change_percentage_7d_in_currency || 0) > 0).length;
  const altBreadth = alts.length > 0 ? altsUp7d / alts.length : 0;
  signals.altcoinBreadth = {
    ratio: Math.round(altBreadth * 100) / 100,
    greenCount: altsUp7d,
    totalCount: alts.length,
    assessment: altBreadth > 0.7 ? 'strong' : altBreadth > 0.4 ? 'mixed' : 'weak',
  };

  // BTC Dominance
  const btcDominance = globalData?.market_cap_percentage?.btc;
  signals.btcDominance = btcDominance ? {
    value: Math.round(btcDominance * 10) / 10,
    assessment: btcDominance > 55 ? 'btc-dominant' : btcDominance > 45 ? 'balanced' : 'alt-leaning',
  } : { value: null, assessment: 'unavailable' };

  // Total market trend
  const totalMarketCapChange24h = globalData?.market_cap_change_percentage_24h_usd;
  signals.totalMarket = {
    marketCapChange24h: totalMarketCapChange24h ? Math.round(totalMarketCapChange24h * 100) / 100 : null,
    activeCryptocurrencies: globalData?.active_cryptocurrencies,
  };

  // Volume trend — aggregate of tracked coins
  const totalVolume24h = coins.reduce((sum, c) => sum + (c.total_volume || 0), 0);
  const totalMarketCap = coins.reduce((sum, c) => sum + (c.market_cap || 0), 0);
  const volumeToMcap = totalMarketCap > 0 ? totalVolume24h / totalMarketCap : 0;
  signals.volume = {
    total24h: totalVolume24h,
    volumeToMcapRatio: Math.round(volumeToMcap * 1000) / 1000,
    assessment: volumeToMcap > 0.1 ? 'elevated' : volumeToMcap > 0.05 ? 'normal' : 'low',
  };

  // Determine regime label
  let regimeLabel, confidence, explanation;

  const btcTrend = (btcChange7d || 0) + (btcChange30d || 0) / 2;
  const ethTrend = (ethChange7d || 0) + (ethChange30d || 0) / 2;
  const combinedTrend = btcTrend + ethTrend;

  if (combinedTrend > 20 && altBreadth > 0.6) {
    regimeLabel = 'Bull Market';
    confidence = Math.min(95, 60 + Math.round(combinedTrend));
    explanation = 'BTC and ETH show strong upward momentum across 7d and 30d timeframes, with broad altcoin strength supporting the bullish thesis.';
  } else if (combinedTrend > 8 && altBreadth > 0.4) {
    regimeLabel = 'Cautiously Bullish';
    confidence = Math.min(85, 50 + Math.round(combinedTrend));
    explanation = 'Major assets are trending up with moderate altcoin participation. Momentum is positive but not yet fully confirmed across all sectors.';
  } else if (combinedTrend < -20 && altBreadth < 0.3) {
    regimeLabel = 'Bear Market';
    confidence = Math.min(95, 60 + Math.round(Math.abs(combinedTrend)));
    explanation = 'BTC and ETH show sustained downward momentum with weak altcoin breadth, indicating risk-off conditions across the market.';
  } else if (combinedTrend < -8 && altBreadth < 0.5) {
    regimeLabel = 'Cautiously Bearish';
    confidence = Math.min(85, 50 + Math.round(Math.abs(combinedTrend)));
    explanation = 'Major assets are trending down with limited altcoin strength. The market is showing signs of weakness but hasn\'t fully committed to a downtrend.';
  } else {
    regimeLabel = 'Transitional / Sideways';
    confidence = 40 + Math.round(Math.abs(combinedTrend));
    explanation = 'The market shows mixed signals. BTC and ETH trends are not strongly directional, and altcoin participation is mixed. This is typically a period of consolidation.';
  }

  // Risk-on vs risk-off
  let riskAssessment;
  if (altBreadth > 0.6 && combinedTrend > 5) {
    riskAssessment = 'Risk-On';
  } else if (altBreadth < 0.3 && combinedTrend < -5) {
    riskAssessment = 'Risk-Off';
  } else {
    riskAssessment = 'Neutral';
  }

  // Altcoin strength
  let altStrength;
  if (altBreadth > 0.7) {
    altStrength = 'Altcoins strengthening — broad participation above 70%';
  } else if (altBreadth > 0.5) {
    altStrength = 'Altcoin participation moderate — mixed signals';
  } else {
    altStrength = 'Altcoins weakening — majority underperforming over 7d';
  }

  return {
    regime: regimeLabel,
    confidence: Math.max(30, Math.min(95, confidence)),
    riskAssessment,
    altcoinStrength: altStrength,
    explanation,
    signals,
  };
}

// ---------- Historical Data ----------

export async function fetchHistoricalData(coinId, days = 30) {
  const resolvedId = coinId.toLowerCase().trim();
  log('HISTORICAL', `Fetching ${days}d history for ${resolvedId}`);

  const endpoint = `${COINGECKO_BASE}/coins/${resolvedId}/market_chart?vs_currency=usd&days=${days}`;
  const result = await safeFetch(
    endpoint,
    { headers: { Accept: 'application/json' } },
    `historical-${resolvedId}-${days}d`
  );

  if (!result.ok) {
    // Try searching for the coin ID first
    const searchResult = await safeFetch(
      `${COINGECKO_BASE}/search?query=${encodeURIComponent(coinId)}`,
      { headers: { Accept: 'application/json' } },
      'historical-search'
    );
    if (searchResult.ok && searchResult.data.coins?.[0]) {
      const resolved = searchResult.data.coins[0].id;
      await new Promise(r => setTimeout(r, 200));
      const retryResult = await safeFetch(
        `${COINGECKO_BASE}/coins/${resolved}/market_chart?vs_currency=usd&days=${days}`,
        { headers: { Accept: 'application/json' } },
        `historical-${resolved}-${days}d-retry`
      );
      if (!retryResult.ok) throw new Error(`Historical data unavailable for ${coinId}`);
      return processHistoricalData(retryResult.data, resolved, days);
    }
    throw new Error(`Historical data fetch failed for ${coinId}: ${result.error}`);
  }

  return processHistoricalData(result.data, resolvedId, days);
}

function processHistoricalData(data, coinId, days) {
  const prices = data.prices || [];
  const volumes = data.total_volumes || [];
  const marketCaps = data.market_caps || [];

  if (prices.length === 0) {
    return { error: 'No price data returned' };
  }

  const startPrice = prices[0]?.[1];
  const endPrice = prices[prices.length - 1]?.[1];
  const highPrice = Math.max(...prices.map(p => p[1]));
  const lowPrice = Math.min(...prices.map(p => p[1]));
  const performancePercent = startPrice > 0 ? ((endPrice - startPrice) / startPrice) * 100 : 0;

  // Compute average volume
  const avgVolume = volumes.length > 0
    ? volumes.reduce((sum, v) => sum + (v[1] || 0), 0) / volumes.length
    : null;

  // Sample data points (reduce to ~20 points for readability)
  const step = Math.max(1, Math.floor(prices.length / 20));
  const sampledPrices = prices.filter((_, i) => i % step === 0 || i === prices.length - 1);

  return {
    coinId,
    days,
    startPrice: Math.round(startPrice * 100) / 100,
    endPrice: Math.round(endPrice * 100) / 100,
    highPrice: Math.round(highPrice * 100) / 100,
    lowPrice: Math.round(lowPrice * 100) / 100,
    performance: Math.round(performancePercent * 100) / 100,
    avgVolume: avgVolume ? Math.round(avgVolume) : null,
    dataPoints: prices.length,
    priceTimeline: sampledPrices.map(([ts, price]) => ({
      date: new Date(ts).toISOString().split('T')[0],
      price: Math.round(price * 100) / 100,
    })),
  };
}

// ---------- CoinMarketCap Token Lookup ----------

async function fetchCMCTokenData(query) {
  const headers = getCMCHeaders();
  if (!headers) return null;

  const q = (query || '').trim();
  if (!q) return null;

  log('CMC', `Looking up token: ${q}`);

  // Step 1: Map the query to a CMC ID using the /map endpoint
  // Try by symbol first, then by slug
  const isSymbol = /^[A-Za-z0-9]{1,10}$/.test(q) && q === q.toUpperCase();
  let cmcId = null;
  let tokenName = null;

  if (isSymbol || q.length <= 10) {
    const mapResult = await safeFetch(
      `${CMC_BASE}/v1/cryptocurrency/map?symbol=${encodeURIComponent(q.toUpperCase())}&limit=1`,
      { headers },
      'cmc-map-symbol'
    );
    if (mapResult.ok && mapResult.data?.data?.length > 0) {
      cmcId = mapResult.data.data[0].id;
      tokenName = mapResult.data.data[0].name;
    }
  }

  if (!cmcId) {
    const slug = q.toLowerCase().replace(/\s+/g, '-');
    const mapResult = await safeFetch(
      `${CMC_BASE}/v1/cryptocurrency/map?slug=${encodeURIComponent(slug)}&limit=1`,
      { headers },
      'cmc-map-slug'
    );
    if (mapResult.ok && mapResult.data?.data?.length > 0) {
      cmcId = mapResult.data.data[0].id;
      tokenName = mapResult.data.data[0].name;
    }
  }

  if (!cmcId) {
    log('CMC', `No CMC match found for: ${q}`);
    return null;
  }

  // Step 2: Fetch quotes and metadata in parallel
  const [quotesResult, infoResult] = await Promise.all([
    safeFetch(
      `${CMC_BASE}/v2/cryptocurrency/quotes/latest?id=${cmcId}`,
      { headers },
      'cmc-quotes'
    ),
    safeFetch(
      `${CMC_BASE}/v2/cryptocurrency/info?id=${cmcId}`,
      { headers },
      'cmc-info'
    ),
  ]);

  const quotes = quotesResult.ok ? quotesResult.data?.data?.[cmcId] : null;
  const info = infoResult.ok ? infoResult.data?.data?.[cmcId] : null;

  if (!quotes && !info) {
    log('CMC', `No data returned for CMC ID ${cmcId}`);
    return null;
  }

  const quoteUSD = quotes?.quote?.USD || {};

  return {
    source: 'CoinMarketCap',
    id: cmcId,
    name: quotes?.name || info?.name || tokenName,
    symbol: quotes?.symbol || info?.symbol || q.toUpperCase(),
    slug: quotes?.slug || info?.slug,
    description: info?.description?.substring(0, 800) || null,
    logo: info?.logo || null,
    category: info?.category || null,
    tags: info?.tags?.slice(0, 10) || [],
    dateAdded: quotes?.date_added || info?.date_added || null,
    website: info?.urls?.website?.[0] || null,
    twitter: info?.urls?.twitter?.[0] || null,
    explorer: info?.urls?.explorer?.[0] || null,
    platform: info?.platform ? { name: info.platform.name, tokenAddress: info.platform.token_address } : null,
    price: quoteUSD.price,
    marketCap: quoteUSD.market_cap,
    fullyDilutedMarketCap: quoteUSD.fully_diluted_market_cap,
    volume24h: quoteUSD.volume_24h,
    volumeChange24h: quoteUSD.volume_change_24h,
    change1h: quoteUSD.percent_change_1h,
    change24h: quoteUSD.percent_change_24h,
    change7d: quoteUSD.percent_change_7d,
    change30d: quoteUSD.percent_change_30d,
    change60d: quoteUSD.percent_change_60d,
    change90d: quoteUSD.percent_change_90d,
    circulatingSupply: quotes?.circulating_supply,
    totalSupply: quotes?.total_supply,
    maxSupply: quotes?.max_supply,
    rank: quotes?.cmc_rank,
    numMarketPairs: quotes?.num_market_pairs,
    marketCapDominance: quoteUSD.market_cap_dominance,
  };
}

// ---------- DexScreener Token Lookup (covers ALL DEX-traded tokens on any chain) ----------

async function fetchDexScreenerData(query) {
  const q = (query || '').trim();
  if (!q) return null;

  log('DEXSCREENER', `Looking up token: ${q}`);

  // DexScreener search works with name, symbol, or contract address
  const searchResult = await safeFetch(
    `${DEXSCREENER_BASE}/search?q=${encodeURIComponent(q)}`,
    { headers: { Accept: 'application/json' } },
    'dexscreener-search'
  );

  if (!searchResult.ok || !searchResult.data?.pairs?.length) {
    log('DEXSCREENER', `No pairs found for: ${q}`);
    return null;
  }

  const pairs = searchResult.data.pairs;

  // Sort by liquidity (highest first) to find the most reliable pair
  const sortedPairs = [...pairs].sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
  const bestPair = sortedPairs[0];
  const baseToken = bestPair.baseToken;

  // Collect unique chains this token trades on
  const chainsSet = new Set();
  const dexesSet = new Set();
  for (const pair of sortedPairs.slice(0, 20)) {
    if (pair.chainId) chainsSet.add(pair.chainId);
    if (pair.dexId) dexesSet.add(pair.dexId);
  }

  // Aggregate volume and liquidity across top pairs for the same token
  const tokenSymbol = baseToken?.symbol?.toUpperCase();
  const relevantPairs = sortedPairs.filter(p =>
    p.baseToken?.symbol?.toUpperCase() === tokenSymbol
  ).slice(0, 10);

  const totalLiquidity = relevantPairs.reduce((sum, p) => sum + (p.liquidity?.usd || 0), 0);
  const totalVolume24h = relevantPairs.reduce((sum, p) => sum + (p.volume?.h24 || 0), 0);

  return {
    source: 'DexScreener',
    name: baseToken?.name || null,
    symbol: tokenSymbol || null,
    address: baseToken?.address || null,
    chain: bestPair.chainId || null,
    chains: [...chainsSet],
    dexes: [...dexesSet],
    price: bestPair.priceUsd ? parseFloat(bestPair.priceUsd) : null,
    priceNative: bestPair.priceNative ? parseFloat(bestPair.priceNative) : null,
    marketCap: bestPair.marketCap || bestPair.fdv || null,
    fdv: bestPair.fdv || null,
    liquidity: totalLiquidity,
    volume24h: totalVolume24h,
    change5m: bestPair.priceChange?.m5 || null,
    change1h: bestPair.priceChange?.h1 || null,
    change6h: bestPair.priceChange?.h6 || null,
    change24h: bestPair.priceChange?.h24 || null,
    pairCount: relevantPairs.length,
    totalPairsFound: pairs.length,
    bestPair: {
      dex: bestPair.dexId,
      chain: bestPair.chainId,
      pairAddress: bestPair.pairAddress,
      quoteToken: bestPair.quoteToken?.symbol,
      liquidity: bestPair.liquidity?.usd || 0,
    },
    topPairs: relevantPairs.slice(0, 5).map(p => ({
      dex: p.dexId,
      chain: p.chainId,
      pair: `${p.baseToken?.symbol}/${p.quoteToken?.symbol}`,
      liquidity: p.liquidity?.usd || 0,
      volume24h: p.volume?.h24 || 0,
      priceUsd: p.priceUsd ? parseFloat(p.priceUsd) : null,
    })),
    url: bestPair.url || null,
    createdAt: bestPair.pairCreatedAt ? new Date(bestPair.pairCreatedAt).toISOString() : null,
    txns24h: bestPair.txns?.h24 ? {
      buys: bestPair.txns.h24.buys,
      sells: bestPair.txns.h24.sells,
    } : null,
  };
}

// ---------- Combined Token Lookup (CoinGecko + CoinMarketCap + DexScreener) ----------

export async function fetchTokenLookup(query) {
  const q = (query || '').trim();
  if (!q) return { error: 'No query provided' };

  log('TOKEN_LOOKUP', `Combined lookup for: ${q}`);

  // Fetch from all three sources in parallel
  const [geckoResult, cmcResult, dexResult] = await Promise.allSettled([
    fetchCoinResearch(q),
    fetchCMCTokenData(q),
    fetchDexScreenerData(q),
  ]);

  const geckoData = geckoResult.status === 'fulfilled' ? geckoResult.value : null;
  const cmcData = cmcResult.status === 'fulfilled' ? cmcResult.value : null;
  const dexData = dexResult.status === 'fulfilled' ? dexResult.value : null;

  // If all sources failed
  if ((!geckoData || geckoData.error) && !cmcData && !dexData) {
    return { error: `No data found for "${q}" on CoinGecko, CoinMarketCap, or DexScreener. Try using the full name, symbol, or contract address.` };
  }

  const result = {
    query: q,
    sources: [],
  };

  // Merge CoinGecko data
  if (geckoData && !geckoData.error) {
    result.sources.push('CoinGecko');
    result.coingecko = geckoData;
  }

  // Merge CoinMarketCap data
  if (cmcData) {
    result.sources.push('CoinMarketCap');
    result.coinmarketcap = cmcData;
  }

  // Merge DexScreener data
  if (dexData) {
    result.sources.push('DexScreener');
    result.dexscreener = dexData;
  }

  // Build a unified summary from the best available data
  // Priority: CoinGecko > CoinMarketCap > DexScreener for established tokens
  // DexScreener is the fallback for micro-cap / newly launched tokens
  const primary = (geckoData && !geckoData.error) ? geckoData : cmcData || dexData;

  result.summary = {
    name: primary.name || dexData?.name,
    symbol: primary.symbol || cmcData?.symbol || dexData?.symbol,
    price: primary.price || dexData?.price,
    marketCap: primary.marketCap || dexData?.marketCap,
    volume24h: primary.volume24h || dexData?.volume24h,
    change24h: primary.change24h || dexData?.change24h,
    change7d: primary.change7d || null,
    change30d: primary.change30d || null,
    rank: primary.rank || null,
    description: primary.description || cmcData?.description || null,
    circulatingSupply: primary.circulatingSupply || cmcData?.circulatingSupply,
    totalSupply: primary.totalSupply || cmcData?.totalSupply,
    maxSupply: primary.maxSupply || cmcData?.maxSupply,
    // Extra data from CMC if available
    tags: cmcData?.tags || [],
    category: cmcData?.category || null,
    platform: cmcData?.platform || null,
    numMarketPairs: cmcData?.numMarketPairs || null,
    marketCapDominance: cmcData?.marketCapDominance || null,
    // Extra data from CoinGecko if available
    categories: geckoData?.categories || [],
    communityData: geckoData?.communityData || null,
    developerData: geckoData?.developerData || null,
    ath: geckoData?.ath || null,
    athChangePercent: geckoData?.athChangePercent || null,
    atl: geckoData?.atl || null,
    atlChangePercent: geckoData?.atlChangePercent || null,
    // Price change data — prefer CoinGecko for multi-timeframe, supplement with CMC, then DexScreener
    change1h: geckoData?.change1h || cmcData?.change1h || dexData?.change1h,
    change60d: geckoData?.change60d || cmcData?.change60d,
    change90d: cmcData?.change90d || null,
    change200d: geckoData?.change200d || null,
    change1y: geckoData?.change1y || null,
    // DexScreener-specific data (DEX liquidity, pair info, on-chain data)
    dexData: dexData ? {
      chain: dexData.chain,
      chains: dexData.chains,
      dexes: dexData.dexes,
      liquidity: dexData.liquidity,
      fdv: dexData.fdv,
      address: dexData.address,
      pairCount: dexData.pairCount,
      change5m: dexData.change5m,
      change6h: dexData.change6h,
      topPairs: dexData.topPairs,
      txns24h: dexData.txns24h,
      createdAt: dexData.createdAt,
      url: dexData.url,
    } : null,
    // Links
    links: {
      homepage: geckoData?.links?.homepage || cmcData?.website || null,
      twitter: geckoData?.links?.twitter || cmcData?.twitter || null,
      github: geckoData?.links?.github || null,
      explorer: cmcData?.explorer || null,
      subreddit: geckoData?.links?.subreddit || null,
      dexscreener: dexData?.url || null,
    },
  };

  return result;
}
