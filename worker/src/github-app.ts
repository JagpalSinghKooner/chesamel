// chesamel-slack's GitHub App token, minted inside the Worker (#863,
// ADR-0016 decision 3) with WebCrypto only, no Node APIs: a JWT signed with
// the App's private key (RS256), then an installation token for the repo.
// GitHub hands out App keys as PKCS#1 ("BEGIN RSA PRIVATE KEY"), which
// WebCrypto can't import, so the key is wrapped as PKCS#8 first.

const encoder = new TextEncoder();

export function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const jsonPart = (value: unknown) => base64url(encoder.encode(JSON.stringify(value)));

function derLength(n: number): number[] {
  if (n < 0x80) return [n];
  const bytes: number[] = [];
  for (let m = n; m > 0; m = Math.floor(m / 256)) bytes.unshift(m % 256);
  return [0x80 | bytes.length, ...bytes];
}

/** PKCS#1 RSAPrivateKey wrapped in a PKCS#8 PrivateKeyInfo (rsaEncryption). */
export function pkcs1ToPkcs8(pkcs1: Uint8Array): Uint8Array<ArrayBuffer> {
  const version = [0x02, 0x01, 0x00];
  const rsaEncryption = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const key = [0x04, ...derLength(pkcs1.length), ...pkcs1];
  const body = [...version, ...rsaEncryption, ...key];
  return Uint8Array.from([0x30, ...derLength(body.length), ...body]);
}

/** The PEM's DER bytes as PKCS#8, whichever of the two forms it is in. */
export function pemToPkcs8(pem: string): Uint8Array<ArrayBuffer> {
  // A secret pasted with literal "\n"s still reads.
  const text = pem.replace(/\\n/g, '\n');
  const pkcs1 = /BEGIN RSA PRIVATE KEY/.test(text);
  const b64 = text.replace(/-----(BEGIN|END)[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return pkcs1 ? pkcs1ToPkcs8(der) : der;
}

/** The App's JWT: valid from a minute ago for nine minutes (GitHub allows ten). */
export async function appJwt(appId: string, pem: string, nowSeconds: number): Promise<string> {
  const key = await crypto.subtle.importKey('pkcs8', pemToPkcs8(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const unsigned = `${jsonPart({ alg: 'RS256', typ: 'JWT' })}.${jsonPart({ iat: nowSeconds - 60, exp: nowSeconds + 540, iss: appId })}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(unsigned));
  return `${unsigned}.${base64url(new Uint8Array(signature))}`;
}
