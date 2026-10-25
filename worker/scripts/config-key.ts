// The remote config key pair (D6). WebCrypto only, so both Node (the
// gen-config-key.mjs entry) and the workerd tests can import it.

const base64 = (bytes: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(bytes)));

/**
 * A new Ed25519 pair: `privateKey` is PKCS8 in standard base64 (the worker
 * secret CONFIG_SIGNING_KEY); `publicKey` is the raw 32 bytes in base64url
 * (the app's `extra.configPublicKey`).
 */
export async function generateConfigKey(): Promise<{ privateKey: string; publicKey: string }> {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const pkcs8 = (await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer;
  const raw = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
  return {
    privateKey: base64(pkcs8),
    publicKey: base64(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  };
}
