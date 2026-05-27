// On-Chain Capability Placeholder endpoint
import { jsonResponse } from './lib/cache.js';
import { isOnChainAvailable, getOnChainStatus } from './lib/on-chain.js';

export default async (req) => {
  const url = new URL(req.url, 'http://localhost');
  const metric = url.searchParams.get('metric') || '';

  const status = getOnChainStatus();

  if (!status.enabled) {
    return jsonResponse({
      ...status,
      metric: metric || null,
      data: null,
      suggestion: 'To enable on-chain data, configure one of the supported providers. Babyfolio AI can still answer your question using market data, news, and narrative signals.',
    });
  }

  // Future: route to active provider based on metric
  return jsonResponse({
    ...status,
    metric,
    data: null,
    note: 'Provider routing not yet implemented for this metric.',
  });
};

export const config = {
  path: '/api/on-chain',
};
