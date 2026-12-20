import { describe, expect, it } from "vitest";
import { scenarios } from "../../../data/scenarios";
import { contextFor, replayContextsFor } from "../report";

describe("maximal context", () => {
  it("contains every chunk of every replay context", () => {
    for (const scenario of scenarios) {
      const maximal = new Set(contextFor(scenario).map((chunk) => chunk.content));
      for (const replay of replayContextsFor(scenario)) {
        for (const chunk of replay) {
          expect(maximal.has(chunk.content)).toBe(true);
        }
      }
    }
  });
});
