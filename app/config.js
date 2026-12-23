// Address of the deployed aircraft relay (see relay/), without a trailing slash.
export const RELAY = import.meta.env.DEV
  ? "/relay"
  : "https://earth-relay.vercel.app";
