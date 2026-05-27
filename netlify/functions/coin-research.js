// Coin Research Module — provides comprehensive coin profiles
import { getCached, jsonResponse, errorResponse } from './lib/cache.js';
import { fetchCoinResearch } from './lib/data-fetchers.js';

export default async (req) => {
  const url = new URL(req.url, 'http://localhost');
  const query = url.searchParams.get('q') || url.searchParams.get('coin') || '';

  if (!query.trim()) {
    return errorResponse('Query parameter "q" or "coin" is required', 400);
  }

  try {
    const cacheKey = `coin-research-${query.toLowerCase().trim()}`;
    const data = await getCached(cacheKey, 600, () => fetchCoinResearch(query));
    return jsonResponse({
      ...data,
      lastUpdated: new Date().toISOString(),
    });
  } catch (err) {
    console.error('coin-research error:', err.message);
    return errorResponse('Failed to fetch coin research data: ' + err.message);
  }
};

export const config = {
  path: '/api/coin-research',
};
