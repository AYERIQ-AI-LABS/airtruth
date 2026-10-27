// Prints a new remote config key pair (Task 9b, D6). Run it on your own
// machine: node worker/scripts/gen-config-key.mjs
// The private key goes only into `wrangler secret put CONFIG_SIGNING_KEY`;
// the public key goes into app/app.config.ts extra.configPublicKey.
// Never commit or paste the private key anywhere else.
import { generateConfigKey } from './config-key.ts';

const { privateKey, publicKey } = await generateConfigKey();
console.log(`CONFIG_SIGNING_KEY (private, worker secret only):\n${privateKey}\n`);
console.log(`configPublicKey (public, app/app.config.ts):\n${publicKey}`);
