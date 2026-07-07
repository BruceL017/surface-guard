import { describe, expect, it } from "vitest";

import {
  isSameOrigin,
  originToMatchPattern,
  parseHttpOrigin,
} from "../../src/policy/origin";

describe("origin helpers", () => {
  it("normalizes http and https URLs to exact origins", () => {
    expect(parseHttpOrigin("https://Example.COM:443/path?q=1")).toBe(
      "https://example.com",
    );
    expect(parseHttpOrigin("http://example.com:8080/path")).toBe(
      "http://example.com:8080",
    );
  });

  it("rejects invalid and unsupported URLs", () => {
    expect(parseHttpOrigin("not a url")).toBeNull();
    expect(parseHttpOrigin("file:///tmp/page.html")).toBeNull();
    expect(parseHttpOrigin("chrome://extensions")).toBeNull();
  });

  it("compares exact origins without eTLD+1 grouping", () => {
    expect(isSameOrigin("https://a.example.com/page", "https://a.example.com")).toBe(
      true,
    );
    expect(isSameOrigin("https://a.example.com", "https://b.example.com")).toBe(
      false,
    );
  });

  it("converts origins to content-script match patterns", () => {
    expect(originToMatchPattern("https://Example.COM/path")).toBe(
      "https://example.com/*",
    );
    expect(originToMatchPattern("http://localhost/app")).toBe("http://localhost/*");
    expect(originToMatchPattern("http://localhost:3000/app")).toBeNull();
  });
});
