// Address of the deployed aircraft relay (see relay/), without a trailing slash.
// Until it is set, the public site has no airplanes.
export const RELAY = import.meta.env.DEV ? "/relay" : "";
