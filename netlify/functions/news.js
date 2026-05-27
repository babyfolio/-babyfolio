import { getCached, jsonResponse, errorResponse } from './lib/cache.js';
import { fetchNews } from './lib/data-fetchers.js';

export default async (req) => {
  try {
    const articles = await getCached('crypto-news', 600, fetchNews);
    return jsonResponse({
      articles,
      count: articles.length,
      lastUpdated: new Date().toISOString(),
    });
  } catch (err) {
    console.error('news error:', err.message);
    return errorResponse('Failed to fetch news: ' + err.message);
  }
};

export const config = {
  path: '/api/news',
};
