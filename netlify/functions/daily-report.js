import { getCached, jsonResponse, errorResponse } from './lib/cache.js';
import {
  fetchMarketData,
  fetchNews,
  fetchTrending,
  fetchNarratives,
  fetchAirdrops,
} from './lib/data-fetchers.js';

async function safeGet(label, cacheTtl, fetchFn) {
  try {
    return await getCached(label, cacheTtl, fetchFn);
  } catch (err) {
    console.error(`daily-report: ${label} failed:`, err.message);
    return null;
  }
}

async function generateReport() {
  // Fetch all data sources in parallel using direct fetchers
  const [marketCoins, newsArticles, trendingData, narrativeList, airdropList] = await Promise.all([
    safeGet('market-data', 300, fetchMarketData),
    safeGet('crypto-news', 600, fetchNews),
    safeGet('trending', 300, fetchTrending),
    safeGet('narratives', 900, fetchNarratives),
    safeGet('airdrops', 1800, fetchAirdrops),
  ]);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  // Build Market Snapshot section
  let marketSnapshot = '';
  if (marketCoins && marketCoins.length > 0) {
    const btc = marketCoins.find(c => c.symbol === 'BTC');
    const eth = marketCoins.find(c => c.symbol === 'ETH');
    const sol = marketCoins.find(c => c.symbol === 'SOL');

    const formatPrice = (coin) => {
      if (!coin) return 'N/A';
      const dir = coin.change24h >= 0 ? '+' : '';
      return `$${coin.price?.toLocaleString()} (${dir}${coin.change24h?.toFixed(1)}% 24h)`;
    };

    marketSnapshot = `**BTC:** ${formatPrice(btc)}\n**ETH:** ${formatPrice(eth)}\n**SOL:** ${formatPrice(sol)}`;

    const gainers = [...marketCoins].sort((a, b) => (b.change24h || 0) - (a.change24h || 0)).slice(0, 3);
    const losers = [...marketCoins].sort((a, b) => (a.change24h || 0) - (b.change24h || 0)).slice(0, 3);

    marketSnapshot += '\n\n**Top Gainers (24h):** ' + gainers.map(c => `${c.symbol} (${c.change24h >= 0 ? '+' : ''}${c.change24h?.toFixed(1)}%)`).join(', ');
    marketSnapshot += '\n**Top Losers (24h):** ' + losers.map(c => `${c.symbol} (${c.change24h?.toFixed(1)}%)`).join(', ');
  } else {
    marketSnapshot = 'Market data temporarily unavailable.';
  }

  // Build Narrative Watch section
  let narrativeWatch = '';
  if (narrativeList && narrativeList.length > 0) {
    const active = narrativeList.filter(n => n.momentum?.stage === 'growing' || n.momentum?.stage === 'crowded').slice(0, 4);
    const early = narrativeList.filter(n => n.momentum?.stage === 'early').slice(0, 3);

    if (active.length > 0) {
      narrativeWatch = '**Gaining Traction:**\n' + active.map(n =>
        `- ${n.name} — momentum ${n.momentum.score > 0 ? '+' : ''}${n.momentum.score} (${n.momentum.stage})`
      ).join('\n');
    }
    if (early.length > 0) {
      narrativeWatch += '\n\n**Early Signals:**\n' + early.map(n => `- ${n.name}`).join('\n');
    }
  }
  if (!narrativeWatch) narrativeWatch = 'Narrative data loading — check back shortly.';

  // Build News Catalysts section
  let newsCatalysts = '';
  if (newsArticles && newsArticles.length > 0) {
    const topNews = newsArticles.slice(0, 5);
    newsCatalysts = topNews.map(a => `- **${a.source}:** ${a.title}`).join('\n');
  } else {
    newsCatalysts = 'News feeds updating — check back shortly.';
  }

  // Build Trending section
  let trendingSection = '';
  if (trendingData?.coins?.length > 0) {
    trendingSection = trendingData.coins.slice(0, 5).map(c => {
      const change = c.priceChange24h != null ? ` (${c.priceChange24h >= 0 ? '+' : ''}${c.priceChange24h?.toFixed(1)}% 24h)` : '';
      return `- ${c.name} (${c.symbol})${change}`;
    }).join('\n');
  } else {
    trendingSection = 'Trending data loading.';
  }

  // Build Airdrop Watch section
  let airdropWatch = '';
  if (airdropList && airdropList.length > 0) {
    const highlights = airdropList.filter(a => a.status === 'Possible' || a.status === 'Early Watchlist').slice(0, 4);
    airdropWatch = highlights.map(a => `- **${a.project}** (${a.ecosystem}) — ${a.status} (confidence: ${a.confidence}/100): ${a.description.substring(0, 100)}...`).join('\n');
  } else {
    airdropWatch = 'Airdrop data loading.';
  }

  // Full website report
  const fullReport = `# Babyfolio AI Daily Market Report
*${today}*

## Market Snapshot
${marketSnapshot}

## Trending Now
${trendingSection}

## Narrative Watch
${narrativeWatch}

## News Catalysts
${newsCatalysts}

## Airdrop Watch
${airdropWatch}

## Risk Radar
- Always consider macro economic conditions and regulatory developments
- High-momentum narratives can reverse quickly — manage position sizes
- Airdrop farming carries smart contract and opportunity cost risks
- Past performance does not predict future results

## What to Watch Next
Keep an eye on trending narratives for emerging catalysts. Monitor volume shifts and ecosystem announcements for potential momentum changes.

---
*Babyfolio AI provides research summaries and market signals for informational purposes only. Not financial advice. Building for the next generation, one signal at a time.*`;

  // Short X/Twitter version
  const trendingNames = trendingData?.coins?.slice(0, 3).map(c => c.name).join(', ') || 'Loading...';
  const topNarrative = narrativeList?.[0]?.name || 'Narratives loading';
  const airdropCount = airdropList?.filter(a => a.status === 'Early Watchlist').length || 0;

  const socialReport = `Babyfolio AI Daily Report

1. Trending: ${trendingNames}
2. ${topNarrative} gaining traction
3. ${airdropCount} early-stage airdrop ecosystems on watchlist
4. Always watch macro conditions

Building a portfolio for the next generation.
Not financial advice.

#Babyfolio #Crypto #Research`;

  return {
    date: today,
    fullReport,
    socialReport,
    data: {
      hasMarket: !!(marketCoins && marketCoins.length),
      hasNews: !!(newsArticles && newsArticles.length),
      hasTrending: !!(trendingData?.coins?.length),
      hasNarratives: !!(narrativeList && narrativeList.length),
      hasAirdrops: !!(airdropList && airdropList.length),
    },
  };
}

export default async (req) => {
  try {
    const report = await getCached('daily-report', 3600, generateReport);
    return jsonResponse(report);
  } catch (err) {
    console.error('daily-report error:', err.message);
    return errorResponse('Failed to generate daily report: ' + err.message);
  }
};

export const config = {
  path: '/api/daily-report',
};
