interface RandomSource {
  randomUUID?: () => string;
  getRandomValues?: (values: Uint8Array) => Uint8Array;
}

function hexByte(value: number): string {
  return value.toString(16).padStart(2, "0");
}

/**
 * Generate a UUID-like identifier without requiring a secure context.
 *
 * `crypto.randomUUID()` is only exposed on HTTPS/localhost. RouteFlow also
 * runs from a LAN HTTP address during phone testing, so fall back to
 * `getRandomValues()` and finally to time + Math.random for old webviews.
 */
export function createId(source: RandomSource | undefined = globalThis.crypto): string {
  try {
    const uuid = source?.randomUUID?.();
    if (uuid) return uuid;
  } catch {
    // Fall through to a non-secure-context generator.
  }

  const bytes = new Uint8Array(16);
  let filled = false;
  try {
    if (source?.getRandomValues) {
      source.getRandomValues(bytes);
      filled = true;
    }
  } catch {
    /* fall through */
  }
  if (!filled) {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, hexByte).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
    16,
    20,
  )}-${hex.slice(20)}`;
}
