// Recognises the owner's Google account. Only a scrambled copy of the address is kept here.
const OWNER = 'e8dafe09cf747f20ff605aa23bf2eab7e49f4336c77d5015c553329594d42950';
export async function isOwner(email) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(email ?? '').trim().toLowerCase()));
  return [...new Uint8Array(b)].map((n) => n.toString(16).padStart(2, '0')).join('') === OWNER;
}
