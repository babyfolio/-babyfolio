export default async () => {
  const walletAddress = "DjyRQJDN6wAq4vUfEyFwVzVupfmfTZGPQ9x156WEMZ1i";
  const rpcUrl = "https://api.mainnet-beta.solana.com";
  const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

  const jsonRes = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=60",
      },
    });

  async function rpc(method, params) {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (!res.ok) throw new Error(`RPC ${method} failed`);
    const data = await res.json();
    if (data.error) throw new Error(data.error.message || "RPC error");
    return data.result;
  }

  try {
    // Fetch SOL balance and all token accounts in parallel
    const [balanceResult, tokenResult, token2022Result] = await Promise.all([
      rpc("getBalance", [walletAddress]),
      rpc("getTokenAccountsByOwner", [
        walletAddress,
        { programId: TOKEN_PROGRAM },
        { encoding: "jsonParsed" },
      ]),
      rpc("getTokenAccountsByOwner", [
        walletAddress,
        { programId: TOKEN_2022_PROGRAM },
        { encoding: "jsonParsed" },
      ]).catch(() => ({ value: [] })),
    ]);

    const lamports = balanceResult?.value ?? 0;
    const sol = lamports / 1_000_000_000;

    // Parse all token accounts with non-zero balances
    const allAccounts = [
      ...(tokenResult?.value ?? []),
      ...(token2022Result?.value ?? []),
    ];

    const rawTokens = [];
    const mintAddresses = [];

    for (const account of allAccounts) {
      const info = account.account?.data?.parsed?.info;
      if (!info) continue;
      const uiAmount = parseFloat(info.tokenAmount?.uiAmountString || "0");
      if (uiAmount <= 0) continue;
      rawTokens.push({
        mint: info.mint,
        amount: uiAmount,
        decimals: info.tokenAmount?.decimals ?? 0,
      });
      mintAddresses.push(info.mint);
    }

    let tokens = [];

    if (mintAddresses.length > 0) {
      // Fetch metadata and prices from DexScreener (supports batch via comma-separated mints)
      const dexRes = await fetch(
        `https://api.dexscreener.com/tokens/v1/solana/${mintAddresses.join(",")}`
      ).catch(() => null);

      const dexData = dexRes && dexRes.ok ? await dexRes.json() : [];

      // Build a lookup by mint address (use the first/best pair for each token)
      const dexByMint = {};
      for (const pair of dexData) {
        const addr = pair.baseToken?.address;
        if (addr && !dexByMint[addr]) {
          dexByMint[addr] = pair;
        }
      }

      tokens = rawTokens.map((t) => {
        const dex = dexByMint[t.mint];
        const price = dex?.priceUsd ? parseFloat(dex.priceUsd) : null;
        return {
          mint: t.mint,
          symbol: dex?.baseToken?.symbol || null,
          name: dex?.baseToken?.name || null,
          logoURI: dex?.info?.imageUrl || null,
          amount: t.amount,
          decimals: t.decimals,
          priceUsd: price,
          valueUsd: price != null ? t.amount * price : null,
        };
      });

      // Sort by USD value descending, tokens without price at the end
      tokens.sort((a, b) => {
        if (a.valueUsd == null && b.valueUsd == null) return 0;
        if (a.valueUsd == null) return 1;
        if (b.valueUsd == null) return -1;
        return b.valueUsd - a.valueUsd;
      });
    }

    return jsonRes({
      address: walletAddress,
      lamports,
      sol,
      tokens,
    });
  } catch (err) {
    return jsonRes({ error: "Wallet balance fetch failed" }, 500);
  }
};
