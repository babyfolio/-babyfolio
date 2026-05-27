/* =============================================
   Shared Live Market Data Hook
   Auto-refreshes from /api/market-data every 60s.
   Usage:
     MarketData.subscribe(function(state) { ... });
     MarketData.getCoin('BTC');   // lookup by symbol
     MarketData.getState();       // { coins, lastUpdated, loading, error }
   ============================================= */
(function(root) {
  'use strict';

  var INTERVAL_MS = 60000;
  var API_URL = '/api/market-data';

  var WALLET_CACHE_KEY = 'mdhook_wallet';
  var WALLET_CACHE_TTL = 60000; // 1 minute

  var state = { coins: [], lastUpdated: null, loading: false, error: null };
  var listeners = [];
  var intervalId = null;
  var walletData = null;
  var walletFetching = false;

  function notify() {
    for (var i = 0; i < listeners.length; i++) listeners[i](state);
  }

  function fetchMarket() {
    state.loading = true;
    return fetch(API_URL)
      .then(function(res) { return res.json(); })
      .then(function(data) {
        state.coins = data.coins || [];
        state.lastUpdated = data.lastUpdated || new Date().toISOString();
        state.loading = false;
        state.error = null;
        notify();
      })
      .catch(function(err) {
        state.loading = false;
        state.error = err.message || 'Fetch failed';
        notify();
      });
  }

  function fetchWallet() {
    if (walletFetching) return Promise.resolve();
    walletFetching = true;

    // Return cached wallet data immediately while fetching fresh data
    try {
      var cached = sessionStorage.getItem(WALLET_CACHE_KEY);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (parsed && (Date.now() - parsed._ts) < WALLET_CACHE_TTL) {
          walletData = parsed.data;
          notify();
        }
      }
    } catch (e) { /* ignore */ }

    return fetch('/.netlify/functions/wallet-balance')
      .then(function(res) { return res.json(); })
      .then(function(data) {
        walletData = data;
        walletFetching = false;
        try { sessionStorage.setItem(WALLET_CACHE_KEY, JSON.stringify({ data: data, _ts: Date.now() })); } catch (e) { /* ignore */ }
        notify();
      })
      .catch(function() { walletData = null; walletFetching = false; });
  }

  function start() {
    if (intervalId) return;
    Promise.all([fetchMarket(), fetchWallet()]);
    intervalId = setInterval(fetchMarket, INTERVAL_MS);
  }

  function stop() {
    if (intervalId) { clearInterval(intervalId); intervalId = null; }
  }

  function subscribe(fn) {
    listeners.push(fn);
    if (state.coins.length > 0) fn(state);
    return function() {
      listeners = listeners.filter(function(l) { return l !== fn; });
    };
  }

  function getCoin(symbol) {
    var sym = symbol.toUpperCase();
    for (var i = 0; i < state.coins.length; i++) {
      if (state.coins[i].symbol === sym) return state.coins[i];
    }
    return null;
  }

  function getState() { return state; }
  function getWallet() { return walletData; }

  root.MarketData = {
    start: start,
    stop: stop,
    subscribe: subscribe,
    getCoin: getCoin,
    getState: getState,
    getWallet: getWallet
  };
})(window);
