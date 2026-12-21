// Reads the signed-in person's small profile photo from Microsoft Graph. Microsoft leaves it out of the sign-in data, unlike Google.

// The 64 px size is sharp at the 32 px the app shows and only a few KB.
const PHOTO_URL = "https://graph.microsoft.com/v1.0/me/photos/64x64/$value";
const MAX_BYTES = 29_000;

// The photo as a data: URL; null when the person has none or it is not a small JPEG or PNG.
export async function fetchMicrosoftPhoto(accessToken: string): Promise<string | null> {
  const response = await fetch(PHOTO_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;
  // Read the type from the first bytes: the header is not always a plain image type.
  const type = bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes[0] === 0x89 && bytes[1] === 0x50 ? "image/png" : null;
  if (!type) return null;
  return `data:${type};base64,${btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))}`;
}
