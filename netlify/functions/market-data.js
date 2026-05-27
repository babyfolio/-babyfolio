import { getCached, jsonResponse, errorResponse } from './lib/cache.js';
import { fetchMarketData } from './lib/data-fetchers.js';

export default async (req) => {
  try {
    const data = await getCached('market-data', 300, fetchMarketData);
    return jsonResponse({
      coins: data,
      lastUpdated: new Date().toISOString(),
    });
  } catch (err) {
    console.error('market-data error:', err.message);
    return errorResponse('Failed to fetch market data: ' + err.message);
  }
};

export const config = {
  path: '/api/market-data',
};
