import { HOLDINGS } from './lib/holdings.js';

export default async () => {
  return new Response(JSON.stringify({ holdings: HOLDINGS }), {
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=300',
    },
  });
};

export const config = {
  path: '/api/holdings',
};
