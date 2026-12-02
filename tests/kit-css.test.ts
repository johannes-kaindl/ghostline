import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findVendoredCss, missingKitCss } from "./vendor/kit/kit-css";

describe("Kit-CSS", () => {
  it("jede gevendorte *_CSS-Konstante steht wortgleich in styles.css", () => {
    const css = readFileSync("styles.css", "utf8");
    for (const vendorDir of ["src/vendor/kit-obsidian", "src/vendor/kit-app/ghostline"]) {
      expect(findVendoredCss(vendorDir).length, vendorDir).toBeGreaterThan(0);
      expect(missingKitCss(vendorDir, css), vendorDir).toEqual([]);
    }
  });
});
