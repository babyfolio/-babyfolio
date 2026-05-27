// Mallori's Wallet holdings — single source of truth
// Update this file when holdings change; used by /api/holdings and the AI chatbot.

export const HOLDINGS = [
  {
    symbol: 'SOL',
    name: 'Solana',
    amount: 1.104106,
    wallet: '2Ur7yRGx9cMXr2tF9GT5zcHaiSz8b4Q6RJzX9pcmgCyF',
    explorer: 'https://solscan.io/account/2Ur7yRGx9cMXr2tF9GT5zcHaiSz8b4Q6RJzX9pcmgCyF',
    chain: 'Solana',
  },
  {
    symbol: 'ADA',
    name: 'Cardano',
    amount: 30.017976,
    wallet: 'addr1q9vhlr6ml700n4hgzc6zw8yh8f0038c8merrqa6mjem8qtckna83p462hpyt0lpatlqrm95rhhq2m9ar4vqcseue7dys8dfgsv',
    explorer: 'https://cardanoscan.io/address/addr1q9vhlr6ml700n4hgzc6zw8yh8f0038c8merrqa6mjem8qtckna83p462hpyt0lpatlqrm95rhhq2m9ar4vqcseue7dys8dfgsv',
    chain: 'Cardano',
  },
  {
    symbol: 'BTC',
    name: 'Bitcoin',
    amount: 0.001504,
    wallet: 'bc1q0e4y2tn35gnq7senv56ungj2py93av2s0dgdkt',
    explorer: 'https://mempool.space/address/bc1q0e4y2tn35gnq7senv56ungj2py93av2s0dgdkt',
    chain: 'Bitcoin',
  },
  {
    symbol: 'SEI',
    name: 'Sei Network',
    amount: 107.356657,
    wallet: 'sei1xnmkhpeeac09y2nc2txl0hav4948ptpqq52kqq',
    explorer: 'https://www.seiscan.app/pacific-1/accounts/sei1xnmkhpeeac09y2nc2txl0hav4948ptpqq52kqq',
    chain: 'Sei',
  },
  {
    symbol: 'SUI',
    name: 'Sui',
    amount: 22.272607,
    wallet: '0x62c2996c23e9701104ddc46da2863ad5c9cbe98af1814329d8a70554807c5432',
    explorer: 'https://suiscan.xyz/mainnet/account/0x62c2996c23e9701104ddc46da2863ad5c9cbe98af1814329d8a70554807c5432',
    chain: 'Sui',
  },
];
