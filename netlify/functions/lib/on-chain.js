// On-Chain Capability Provider Layer — modular provider registry
// Add providers here when available (Glassnode, Dune, Flipside, Nansen, etc.)

const ON_CHAIN_PROVIDERS = {
  // Example future providers:
  // glassnode: { enabled: true, apiKey: process.env.GLASSNODE_API_KEY },
  // dune: { enabled: true, apiKey: process.env.DUNE_API_KEY },
  // flipside: { enabled: true, apiKey: process.env.FLIPSIDE_API_KEY },
  // nansen: { enabled: true, apiKey: process.env.NANSEN_API_KEY },
};

function getActiveProviders() {
  return Object.entries(ON_CHAIN_PROVIDERS)
    .filter(([, config]) => config.enabled && config.apiKey)
    .map(([name]) => name);
}

export function isOnChainAvailable() {
  return getActiveProviders().length > 0;
}

export function getOnChainStatus() {
  const active = getActiveProviders();
  return {
    enabled: active.length > 0,
    providers: active,
    availableProviders: Object.keys(ON_CHAIN_PROVIDERS),
    message: active.length > 0
      ? `On-chain data available via: ${active.join(', ')}`
      : 'On-chain data coverage is not currently enabled. No on-chain data provider is configured. This feature can be activated by adding API credentials for providers like Glassnode, Dune Analytics, Flipside, or Nansen.',
  };
}
