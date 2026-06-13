/**
 * Unit tests for the pure name-aware state-sync mapping.
 *
 * These cover the contract documented in StateMapping.js:
 *   - name-first matching (by per-card sync_key) wins, and stays correct when a
 *     visibility shift reorders the visible card list;
 *   - legacy positional behavior is preserved as a fallback when no key is set;
 *   - unavailable states / missing options / out-of-range indices return null
 *     ("do nothing"), so the features never overwrite each other.
 */

import { describe, it, expect } from "vitest";
import {
  mapEntityValueToVisibleIndex,
  mapVisibleIndexToEntityValue,
  getCardSyncKey,
  UNAVAILABLE_STATES,
  SYNC_KEY,
} from "../src/features/StateMapping.js";

const CARDS = [
  { type: "a", sync_key: "living" },
  { type: "b", sync_key: "bedroom" },
  { type: "c", sync_key: "kitchen" },
];

describe("getCardSyncKey", () => {
  it("returns the trimmed key", () => {
    expect(getCardSyncKey([{ sync_key: "  living  " }], 0)).toBe("living");
  });

  it("returns null for empty / whitespace / missing / non-string", () => {
    expect(getCardSyncKey([{ sync_key: "   " }], 0)).toBeNull();
    expect(getCardSyncKey([{ sync_key: "" }], 0)).toBeNull();
    expect(getCardSyncKey([{}], 0)).toBeNull();
    expect(getCardSyncKey([{ sync_key: 5 }], 0)).toBeNull();
    expect(getCardSyncKey([], 0)).toBeNull();
    expect(getCardSyncKey(null, 0)).toBeNull();
  });

  it("exposes the SYNC_KEY constant", () => {
    expect(SYNC_KEY).toBe("sync_key");
  });
});

describe("mapEntityValueToVisibleIndex (input_select)", () => {
  const options = ["living", "bedroom", "kitchen"];

  it("matches by name first (all visible)", () => {
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_select",
        entityValue: "bedroom",
        options,
        visibleCardIndices: [0, 1, 2],
        cards: CARDS,
      }),
    ).toBe(1);
  });

  it("name match survives a visibility shift (living hidden)", () => {
    // living hidden -> visible [1,2]; 'bedroom' must resolve to the bedroom
    // card (now at visible position 0), NOT the positional neighbor.
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_select",
        entityValue: "bedroom",
        options,
        visibleCardIndices: [1, 2],
        cards: CARDS,
      }),
    ).toBe(0);
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_select",
        entityValue: "kitchen",
        options,
        visibleCardIndices: [1, 2],
        cards: CARDS,
      }),
    ).toBe(1);
  });

  it("falls back to positional when no card declares a key", () => {
    const noKeyCards = [{ type: "a" }, { type: "b" }, { type: "c" }];
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_select",
        entityValue: "kitchen",
        options,
        visibleCardIndices: [0, 1, 2],
        cards: noKeyCards,
      }),
    ).toBe(2);
  });

  it("returns null when the option is absent / no match", () => {
    const noKeyCards = [{ type: "a" }, { type: "b" }];
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_select",
        entityValue: "ghost",
        options: ["living", "bedroom"],
        visibleCardIndices: [0, 1],
        cards: noKeyCards,
      }),
    ).toBeNull();
  });

  it("returns null when the positional index is out of visible range", () => {
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_select",
        entityValue: "bedroom",
        options: ["living", "bedroom"],
        visibleCardIndices: [0],
        cards: [{ type: "a" }],
      }),
    ).toBeNull();
  });

  it("returns null for unavailable / unknown / none / empty", () => {
    for (const s of ["unavailable", "unknown", "none", ""]) {
      expect(
        mapEntityValueToVisibleIndex({
          entityType: "input_select",
          entityValue: s,
          options,
          visibleCardIndices: [0, 1, 2],
          cards: CARDS,
        }),
      ).toBeNull();
    }
  });

  it("returns null for a null entity value", () => {
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_select",
        entityValue: null,
        options,
        visibleCardIndices: [0, 1, 2],
        cards: CARDS,
      }),
    ).toBeNull();
  });
});

describe("mapEntityValueToVisibleIndex (input_number)", () => {
  it("maps a 1-based value to a 0-based visible index", () => {
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_number",
        entityValue: "2",
        visibleCardIndices: [0, 1, 2],
      }),
    ).toBe(1);
  });

  it("returns null when out of range or non-numeric", () => {
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_number",
        entityValue: "0",
        visibleCardIndices: [0, 1, 2],
      }),
    ).toBeNull();
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_number",
        entityValue: "9",
        visibleCardIndices: [0, 1, 2],
      }),
    ).toBeNull();
    expect(
      mapEntityValueToVisibleIndex({
        entityType: "input_number",
        entityValue: "abc",
        visibleCardIndices: [0, 1, 2],
      }),
    ).toBeNull();
  });
});

describe("mapVisibleIndexToEntityValue (input_select)", () => {
  const options = ["living", "bedroom", "kitchen"];

  it("writes back the card's own sync_key when it is a valid option", () => {
    expect(
      mapVisibleIndexToEntityValue({
        entityType: "input_select",
        visibleIndex: 1,
        options,
        visibleCardIndices: [0, 1, 2],
        cards: CARDS,
      }),
    ).toBe("bedroom");
  });

  it("writes the correct key after a visibility shift", () => {
    // visible [1,2]; position 0 is the bedroom card.
    expect(
      mapVisibleIndexToEntityValue({
        entityType: "input_select",
        visibleIndex: 0,
        options,
        visibleCardIndices: [1, 2],
        cards: CARDS,
      }),
    ).toBe("bedroom");
  });

  it("falls back to positional when the card has no key", () => {
    const noKeyCards = [{ type: "a" }, { type: "b" }, { type: "c" }];
    expect(
      mapVisibleIndexToEntityValue({
        entityType: "input_select",
        visibleIndex: 2,
        options,
        visibleCardIndices: [0, 1, 2],
        cards: noKeyCards,
      }),
    ).toBe("kitchen");
  });

  it("falls back to positional when the key is not among the options", () => {
    const ghostCards = [{ type: "a", sync_key: "ghost" }];
    expect(
      mapVisibleIndexToEntityValue({
        entityType: "input_select",
        visibleIndex: 0,
        options: ["living", "bedroom"],
        visibleCardIndices: [0],
        cards: ghostCards,
      }),
    ).toBe("living");
  });

  it("returns null when the visible index is out of range", () => {
    expect(
      mapVisibleIndexToEntityValue({
        entityType: "input_select",
        visibleIndex: 5,
        options,
        visibleCardIndices: [0, 1],
        cards: CARDS,
      }),
    ).toBeNull();
  });

  it("returns null when positional fallback exceeds the options length", () => {
    const noKeyCards = [{ type: "a" }, { type: "b" }, { type: "c" }];
    expect(
      mapVisibleIndexToEntityValue({
        entityType: "input_select",
        visibleIndex: 2,
        options: ["x", "y"],
        visibleCardIndices: [0, 1, 2],
        cards: noKeyCards,
      }),
    ).toBeNull();
  });
});

describe("mapVisibleIndexToEntityValue (input_number)", () => {
  it("returns a 1-based value", () => {
    expect(
      mapVisibleIndexToEntityValue({
        entityType: "input_number",
        visibleIndex: 0,
        visibleCardIndices: [0, 1, 2],
      }),
    ).toBe(1);
    expect(
      mapVisibleIndexToEntityValue({
        entityType: "input_number",
        visibleIndex: 2,
        visibleCardIndices: [0, 1, 2],
      }),
    ).toBe(3);
  });

  it("returns null when out of range", () => {
    expect(
      mapVisibleIndexToEntityValue({
        entityType: "input_number",
        visibleIndex: 9,
        visibleCardIndices: [0, 1, 2],
      }),
    ).toBeNull();
  });
});

describe("UNAVAILABLE_STATES", () => {
  it("contains the standard unavailable states", () => {
    expect(UNAVAILABLE_STATES.has("unavailable")).toBe(true);
    expect(UNAVAILABLE_STATES.has("unknown")).toBe(true);
    expect(UNAVAILABLE_STATES.has("none")).toBe(true);
    expect(UNAVAILABLE_STATES.has("")).toBe(true);
    expect(UNAVAILABLE_STATES.has("living")).toBe(false);
  });
});
