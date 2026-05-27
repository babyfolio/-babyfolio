import { getCached, jsonResponse, errorResponse } from './lib/cache.js';
import { fetchAirdrops } from './lib/data-fetchers.js';

export default async (req) => {
  try {
    const watchlist = await getCached('airdrops', 1800, fetchAirdrops);
    return jsonResponse({
      watchlist,
      count: watchlist.length,
      disclaimer: 'No airdrop is guaranteed. This watchlist identifies projects with characteristics commonly associated with future incentive programs. Confidence scores reflect signal strength, not probability. Always do your own research.',
      lastUpdated: new Date().toISOString(),
    });
  } catch (err) {
    console.error('airdrops error:', err.message);
    return errorResponse('Failed to fetch airdrop data: ' + err.message);
  }
};

export const config = {
  path: '/api/airdrops',
};
