export function parseHttpOrigin(input: string): string | null {
  try {
    const url = new URL(input);

    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

export function isSameOrigin(urlInput: string, originInput: string): boolean {
  const urlOrigin = parseHttpOrigin(urlInput);
  const origin = parseHttpOrigin(originInput);

  return urlOrigin !== null && origin !== null && urlOrigin === origin;
}

export function originToMatchPattern(originInput: string): string | null {
  const origin = parseHttpOrigin(originInput);

  if (origin === null) {
    return null;
  }

  const url = new URL(origin);
  return `${url.protocol}//${url.host}/*`;
}
