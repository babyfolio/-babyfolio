import { getCached, jsonResponse } from './lib/cache.js';
import { fetchNarratives } from './lib/data-fetchers.js';

export default async (req) => {
  try {
    const narratives = await getCached('narratives', 900, fetchNarratives);
    return jsonResponse({
      narratives,
      count: narratives.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch (err) {
    console.error('narratives error:', err.message);
    // Return partial data rather than total failure
    return jsonResponse({
      narratives: [],
      count: 0,
      error: 'Narrative data temporarily unavailable',
      lastUpdated: new Date().toISOString(),
    });
  }
};

export const config = {
  path: '/api/narratives',
};
