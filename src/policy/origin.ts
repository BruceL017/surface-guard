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

export function parseSupportedSiteOrigin(input: string): string | null {
  const origin = parseHttpOrigin(input);
  if (origin === null) {
    return null;
  }

  const url = new URL(origin);
  if (url.port !== "") {
    return null;
  }

  return origin;
}

export function parseDocumentOrigin(urlInput: string, inheritedOriginInput?: string): string | null {
  const origin = parseHttpOrigin(urlInput);
  if (origin !== null) {
    return origin;
  }

  const inheritedOrigin = inheritedOriginInput === undefined ? null : parseHttpOrigin(inheritedOriginInput);
  if (isInheritedOriginUrl(urlInput)) {
    return inheritedOrigin;
  }

  return parseEmbeddedOrigin(urlInput);
}

export function isSameOrigin(urlInput: string, originInput: string): boolean {
  const urlOrigin = parseHttpOrigin(urlInput);
  const origin = parseHttpOrigin(originInput);

  return urlOrigin !== null && origin !== null && urlOrigin === origin;
}

export function originToMatchPattern(originInput: string): string | null {
  const origin = parseSupportedSiteOrigin(originInput);

  if (origin === null) {
    return null;
  }

  const url = new URL(origin);
  return `${url.protocol}//${url.host}/*`;
}

function isInheritedOriginUrl(urlInput: string): boolean {
  return urlInput === "about:blank"
    || urlInput === "about:srcdoc"
    || urlInput.startsWith("data:");
}

function parseEmbeddedOrigin(urlInput: string): string | null {
  try {
    const url = new URL(urlInput);
    if (url.protocol !== "blob:" && url.protocol !== "filesystem:") {
      return null;
    }

    return parseHttpOrigin(url.pathname);
  } catch {
    return null;
  }
}
