import { getCached, jsonResponse, errorResponse } from './lib/cache.js';
import { fetchTrending } from './lib/data-fetchers.js';

export default async (req) => {
  try {
    const data = await getCached('trending', 300, fetchTrending);
    return jsonResponse({
      ...data,
      lastUpdated: new Date().toISOString(),
    });
  } catch (err) {
    console.error('trending error:', err.message);
    return errorResponse('Failed to fetch trending data: ' + err.message);
  }
};

export const config = {
  path: '/api/trending',
};
