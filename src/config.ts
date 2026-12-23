// Central place for public runtime configuration.
//
// Everything here ends up in the browser bundle, so only PUBLIC values belong
// here (contract addresses, the Supabase anon key). Private keys and service
// secrets must live in Supabase edge function secrets, never in VITE_* vars.

const env = import.meta.env;

const isAddress = (value: unknown): value is string =>
  typeof value === "string" && /^0x[a-fA-F0-9]{40}$/.test(value);

const pickAddress = (value: unknown, fallback: string): string =>
  isAddress(value) ? value : fallback;

/** DeFiLanceEscrow deployment on Polygon Amoy used by the live demo. */
const DEFAULT_ESCROW_ADDRESS = "0x0CC3Fb461bC523d51403d1DB97CB09b49510ceB9";
/** Circle test USDC on Polygon Amoy. Mainnet: 0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359 */
const DEFAULT_USDC_ADDRESS = "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582";

export const ESCROW_CONTRACT_ADDRESS = pickAddress(
  env.VITE_ESCROW_CONTRACT_ADDRESS,
  DEFAULT_ESCROW_ADDRESS,
);

export const USDC_CONTRACT_ADDRESS = pickAddress(
  env.VITE_USDC_CONTRACT_ADDRESS,
  DEFAULT_USDC_ADDRESS,
);
