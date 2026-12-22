import { expect, it } from "vitest";
import { LEGAL_PAGES, legal, legalPageAt } from "../src/legal";
import { strings } from "../src/strings";

it("has every legal page in both languages, section for section", () => {
  for (const p of LEGAL_PAGES) {
    expect(legalPageAt(`/${p}`)).toBe(p);
    expect(legal.ar[p].sections.map((s) => s.length), p).toEqual(legal.en[p].sections.map((s) => s.length));
  }
  expect(legalPageAt("/")).toBeUndefined();
  expect(Object.keys(strings.ar).sort()).toEqual(Object.keys(strings.en).sort());
});
