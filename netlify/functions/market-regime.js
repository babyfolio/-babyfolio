// Market Regime Engine — determines bull/bear, risk-on/off, altcoin strength
import { getCached, jsonResponse, errorResponse } from './lib/cache.js';
import { fetchMarketRegimeData } from './lib/data-fetchers.js';

export default async (req) => {
  try {
    const regime = await getCached('market-regime', 300, fetchMarketRegimeData);
    return jsonResponse({
      ...regime,
      lastUpdated: new Date().toISOString(),
      disclaimer: 'Market regime analysis is based on price trends and momentum signals. Not financial advice.',
    });
  } catch (err) {
    console.error('market-regime error:', err.message);
    return errorResponse('Failed to compute market regime: ' + err.message);
  }
};

export const config = {
  path: '/api/market-regime',
};
