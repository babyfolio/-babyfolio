// Historical performance endpoint — uses CoinGecko market chart data
import { getCached, jsonResponse, errorResponse } from './lib/cache.js';
import { fetchHistoricalData } from './lib/data-fetchers.js';

export default async (req) => {
  const url = new URL(req.url, 'http://localhost');
  const coinId = url.searchParams.get('coin') || 'bitcoin';
  const days = Math.min(parseInt(url.searchParams.get('days') || '30', 10), 365);

  try {
    const cacheKey = `historical-${coinId}-${days}`;
    const data = await getCached(cacheKey, 600, () => fetchHistoricalData(coinId, days));
    return jsonResponse({
      coinId,
      days,
      ...data,
      lastUpdated: new Date().toISOString(),
    });
  } catch (err) {
    console.error('historical error:', err.message);
    return errorResponse('Failed to fetch historical data: ' + err.message);
  }
};

export const config = {
  path: '/api/historical',
};
