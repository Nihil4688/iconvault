import { describe, expect, it } from "vitest";
import { metropToFiles } from "./metrop";
import { readFileText } from "./readFile";

describe("metropToFiles", () => {
  it("converts METROP icon paths and preserves their Unicode codepoints", async () => {
    const icons = metropToFiles('<IconProject Version="2.0"><Icon Name="Arrow Left" ASCIIValue="e700" Data="M1 2L3 4z" /></IconProject>');

    expect(icons).toHaveLength(1);
    expect(icons[0]).toMatchObject({ codepoint: "E700" });
    expect(icons[0].file.name).toBe("Arrow Left.svg");
    const svg = new DOMParser().parseFromString(await readFileText(icons[0].file), "image/svg+xml");
    expect(svg.documentElement.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg.querySelector("path")?.getAttribute("d")).toBe("M1 2L3 4z");
  });

  it("keeps path data as an SVG attribute instead of interpreting it as markup", async () => {
    const icons = metropToFiles('<IconProject><Icon Name="safe" Data="M1 2L3 4&amp;5" /></IconProject>');
    const svg = new DOMParser().parseFromString(await readFileText(icons[0].file), "image/svg+xml");

    expect(icons[0].codepoint).toBeNull();
    expect(svg.querySelectorAll("path")).toHaveLength(1);
    expect(svg.querySelector("path")?.getAttribute("d")).toBe("M1 2L3 4&5");
  });

  it("rejects codepoints outside the font Private Use Area", () => {
    expect(() => metropToFiles('<IconProject><Icon Name="bad" ASCIIValue="0041" Data="M1 2z" /></IconProject>'))
      .toThrow("does not contain valid icon data");
  });

  it("rejects malformed or unsupported METROP documents", () => {
    expect(() => metropToFiles("<IconProject>")).toThrow("could not be read");
    expect(() => metropToFiles("<OtherProject />")).toThrow("could not be read");
    expect(() => metropToFiles("<IconProject />")).toThrow("does not contain any icons");
    expect(() => metropToFiles('<IconProject><Icon Name="missing path" /></IconProject>')).toThrow("does not contain valid icon data");
  });
});
