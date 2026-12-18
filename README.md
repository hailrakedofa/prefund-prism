# Prefund Prism

**An offline ERC-4337 UserOperation receipt reconciler.** Compare an EntryPoint gas prefund with the per-operation charge, see how the gas allowance and fee cap contribute to the difference, and save an exact wei audit for a wallet, paymaster, or bundler QA issue. No wallet, RPC connection, or installation.

[![Prefund Prism showing a 0.00819 ETH prefund split into a 0.0043065 ETH receipt charge and a 0.0038835 ETH remainder](assets/demo.webp)](assets/demo.webp)

## Quick start

1. Open [**Prefund-Prism.html**](Prefund-Prism.html) on GitHub and use **Download raw file**.
2. Open the downloaded file in a current desktop browser. The synthetic paymaster demo is already loaded; it works with the network off.
3. Replace the fields manually or choose **Import local JSON**. When the inputs are ready, choose **Download audit JSON** to save a reproducible arithmetic snapshot.

### Try it in 30 seconds

The synthetic operation reserves **195,000 gas** at a **42 gwei** fee cap: **0.00819 ETH**. The receipt reports **148,500 gas** at **29 gwei**, so **0.0043065 ETH** is charged and **0.0038835 ETH** is the accounting remainder in the paymaster's EntryPoint deposit. The tool traces that remainder to **0.0013485 ETH** of unused allowance at the effective rate and **0.002535 ETH** of fee-cap headroom on the allowance. These are an arithmetic decomposition, not a reconstruction of EVM execution.

Change the reported charge from **4306500000000000** to **4306500000000001** wei. The screen flags the one-wei difference without losing it to rounding. The **Try a different base fee** control changes the what-if model without changing the actual receipt or JSON audit.

## Use your own snapshot

- **Manual:** supply the reference EntryPoint release, deposit payer, five gas allowances (two are zero if no paymaster is used), fee caps, the inclusion block's base fee, and the per-operation receipt's reported gas and charge. Decimal strings or `0x` hex are accepted. Fee fields are **wei per gas**, not gwei.
- **RPC JSON:** paste already obtained `eth_getUserOperationByHash`, `eth_getUserOperationReceipt`, and `eth_getBlockByHash` results as raw objects or complete JSON-RPC envelopes. Use one inclusion block from one chain. Prism checks the canonical EntryPoint address, sender, nonce, paymaster, transaction and block identifiers, and the user operation hash when both RPC payloads supply it. Three complete synthetic envelopes are in [fixtures](fixtures/) and also load from the import panel. The nested bundler transaction's gas and effective gas price are deliberately ignored.
- **Audit:** export decimal strings for exact diffing, or reopen a Prism audit JSON to recompute the result from its inputs. Raw source documents, wallet addresses, hashes, call data, signatures, and displayed what-if values are not exported. The page does not persist anything; save the small audit if you want to reproduce an investigation later.

### What the statuses mean

| Status | Meaning |
| --- | --- |
| Charge matches | The observed charge is within the prefund and equals reported gas × the modeled effective fee. The operation itself may still have reverted. |
| Looks like a prefund cap | The observed charge uses the whole prefund, disagrees with the normal gas × fee model, and success is false or unknown. Recovery for a low-prefund revert can report gas from a different path. Check the matching `UserOperationPrefundTooLow` event in a trusted receipt before concluding this is what happened. |
| Charge does not match | The values did not reconcile; check the version, units, block base fee, and operation data. |
| Charge exceeds prefund | The supplied values are inconsistent with the model for these reference contracts. |

The model is pinned to reference EntryPoint [v0.7.0](https://github.com/eth-infinitism/account-abstraction/blob/v0.7.0/contracts/core/EntryPoint.sol), [v0.8.0](https://github.com/eth-infinitism/account-abstraction/blob/v0.8.0/contracts/core/EntryPoint.sol), and [v0.9.0](https://github.com/eth-infinitism/account-abstraction/blob/v0.9.0/contracts/core/EntryPoint.sol). All three use **(five gas allowances) × max fee** as prefund and **min(max fee, base fee + priority cap)** as the normal UserOp price (v0.7.0 returns max fee directly when both caps match). See [ERC-4337](https://eips.ethereum.org/EIPS/eip-4337) and the [ERC-7769 RPC descriptions](https://eips.ethereum.org/EIPS/eip-7769#eth_getuseroperationreceipt).

**Scope:** this checks numbers you supply, not chain inclusion, a contract deployment, a bundler's reimbursement, L2 costs, surcharges, or what a paymaster charges its customers. The reported gas can include EntryPoint unused-gas penalties; the receipt alone is not a trace that can separate them. ETH on screen is a denomination for Ethereum-based snapshots; the JSON contains raw wei integers. The what-if control is arithmetic on a fixed gas count, not a quotation or gas estimate. There are no native wallet or transaction features.

## Development

```sh
node scripts/build.mjs
node --test test/core.test.mjs
```

The build has no npm dependencies and regenerates the standalone file and fixtures. The application uses a hashed inline script, blocks network connections via CSP, and uses BigInt arithmetic throughout. The visual regression harness uses a separate optional Python Playwright installation (`python test/browser.py`, after installing its Chromium). Set `CHROMIUM` for an existing compatible executable and `AXE_JS` for a local axe-core build. The harness copies the shipped HTML into an empty directory and opens it offline.

<details>
<summary>Mobile capture</summary>

![360–400 pixel mobile layout showing the stacked receipt workbench](assets/mobile.webp)

</details>

> **Share blurb:** Prefund Prism turns an ERC-4337 UserOperation receipt into an offline, exact-wei audit. See what EntryPoint reserved, what the operation actually cost, and whether the difference reconciles.

