import { getStore } from '@netlify/blobs';

const STORE_NAME = 'babyfolio-cache';

// In-memory fallback for local dev or when Blobs is unavailable
const memoryCache = new Map();

function log(tag, message) {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), tag, message }));
}

function getCache() {
  try {
    return getStore(STORE_NAME);
  } catch (err) {
    log('CACHE', `Blobs store unavailable: ${err.message}`);
    return null;
  }
}

export async function getCached(key, ttlSeconds, fetchFn) {
  const cacheKey = `cache:${key}`;

  // Try Netlify Blobs first
  const store = getCache();
  if (store) {
    try {
      const cached = await store.get(cacheKey, { type: 'json' });
      if (cached && cached.timestamp && (Date.now() - cached.timestamp) < ttlSeconds * 1000) {
        log('CACHE_HIT', `Blob hit for ${key} (age: ${Math.round((Date.now() - cached.timestamp) / 1000)}s)`);
        return cached.data;
      }
    } catch (err) {
      log('CACHE', `Blob read failed for ${key}: ${err.message}`);
    }
  }

  // Try in-memory fallback
  const memEntry = memoryCache.get(cacheKey);
  if (memEntry && (Date.now() - memEntry.timestamp) < ttlSeconds * 1000) {
    log('CACHE_HIT', `Memory hit for ${key} (age: ${Math.round((Date.now() - memEntry.timestamp) / 1000)}s)`);
    return memEntry.data;
  }

  // Fetch fresh data
  log('CACHE_MISS', `Fetching fresh data for ${key}`);
  const data = await fetchFn();

  // Store in both caches
  const entry = { data, timestamp: Date.now() };

  if (store) {
    try {
      await store.setJSON(cacheKey, entry);
      log('CACHE', `Blob write ok for ${key}`);
    } catch (err) {
      log('CACHE', `Blob write failed for ${key}: ${err.message}`);
    }
  }

  memoryCache.set(cacheKey, entry);
  return data;
}

export function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=60',
    },
  });
}

export function errorResponse(message, status = 500) {
  return jsonResponse({ error: message }, status);
}

