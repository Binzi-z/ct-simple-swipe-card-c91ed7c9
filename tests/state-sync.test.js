/**
 * Tests for StateSynchronization — name-based and positional mapping
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { StateSynchronization } from "../src/features/StateSynchronization.js";

// ──────────────────────────────────────────────────────────
// Helpers: build a minimal mock card instance
// ──────────────────────────────────────────────────────────

function createMockCard({
  cards = [],
  visibleCardIndices = null,
  stateEntity = "input_select.room",
  options = [],
  entityState = "",
  entityType = "input_select",
  currentIndex = 0,
  building = false,
} = {}) {
  const entityId =
    entityType === "input_number" ? "input_number.room" : stateEntity;

  const hass = {
    states: {
      [entityId]: {
        state: entityState,
        attributes:
          entityType === "input_select"
            ? { options }
            : { min: 1, max: cards.length },
      },
    },
    callService: vi.fn(),
  };

  // Default: all cards visible
  const visible =
    visibleCardIndices ?? cards.map((_, i) => i);

  return {
    _config: { cards, state_entity: entityId },
    _hass: hass,
    visibleCardIndices: visible,
    currentIndex,
    initialized: true,
    isConnected: true,
    building,
    templateEvaluator: {
      isTemplate: () => false,
      getEvaluatedValue: () => entityId,
    },
    goToSlide: vi.fn(),
    autoSwipe: { pause: vi.fn() },
  };
}

function initSync(card) {
  const sync = new StateSynchronization(card);
  sync.manage();
  return sync;
}

// ──────────────────────────────────────────────────────────
// Tests
// ──────────────────────────────────────────────────────────

describe("StateSynchronization — name-based mapping", () => {
  // ── input_select ────────────────────────────────────────

  describe("input_select: _mapEntityValueToCardIndex", () => {
    it("matches by sync_name when option and card name match", () => {
      const card = createMockCard({
        cards: [
          { type: "custom:a", sync_name: "客厅" },
          { type: "custom:b", sync_name: "卧室" },
          { type: "custom:c", sync_name: "厨房" },
        ],
        options: ["客厅", "卧室", "厨房"],
        entityState: "卧室",
        visibleCardIndices: [0, 1, 2],
      });
      const sync = initSync(card);

      // Entity value "卧室" should find card with sync_name "卧室" at visible index 1
      expect(sync._mapEntityValueToCardIndex("卧室")).toBe(1);
    });

    it("matches by sync_name even when card order differs from options order", () => {
      const card = createMockCard({
        cards: [
          { type: "custom:a", sync_name: "厨房" },
          { type: "custom:b", sync_name: "客厅" },
          { type: "custom:c", sync_name: "卧室" },
        ],
        options: ["客厅", "卧室", "厨房"],
        entityState: "客厅",
        visibleCardIndices: [0, 1, 2],
      });
      const sync = initSync(card);

      // "客厅" has sync_name on card index 1 (original), which is visible index 1
      expect(sync._mapEntityValueToCardIndex("客厅")).toBe(1);
    });

    it("falls back to positional when no sync_name is set", () => {
      const card = createMockCard({
        cards: [
          { type: "custom:a" },
          { type: "custom:b" },
          { type: "custom:c" },
        ],
        options: ["客厅", "卧室", "厨房"],
        entityState: "卧室",
        visibleCardIndices: [0, 1, 2],
      });
      const sync = initSync(card);

      // No sync_name → positional: "卧室" is at options index 1
      expect(sync._mapEntityValueToCardIndex("卧室")).toBe(1);
    });

    it("correctly handles hidden cards with sync_name", () => {
      const card = createMockCard({
        cards: [
          { type: "custom:a", sync_name: "客厅" },
          { type: "custom:b", sync_name: "卧室" },
          { type: "custom:c", sync_name: "厨房" },
        ],
        options: ["客厅", "卧室", "厨房"],
        entityState: "卧室",
        // Card 0 (客厅) is hidden → visible: [1, 2]
        visibleCardIndices: [1, 2],
      });
      const sync = initSync(card);

      // "卧室" has sync_name on original card index 1, which is at visible index 0
      expect(sync._mapEntityValueToCardIndex("卧室")).toBe(0);
      // "厨房" has sync_name on original card index 2, which is at visible index 1
      expect(sync._mapEntityValueToCardIndex("厨房")).toBe(1);
      // "客厅" is hidden — name match fails, positional fallback maps
      // options[0]="客厅" → visible index 0 (which is actually 卧室)
      // This is expected: the rebuild will call _initializeSync which repositions
      expect(sync._mapEntityValueToCardIndex("客厅")).toBe(0);
    });

    it("returns null when option does not exist", () => {
      const card = createMockCard({
        cards: [{ type: "custom:a", sync_name: "客厅" }],
        options: ["客厅"],
        visibleCardIndices: [0],
      });
      const sync = initSync(card);

      expect(sync._mapEntityValueToCardIndex("不存在的房间")).toBeNull();
    });
  });

  describe("input_select: _mapCardIndexToEntityValue", () => {
    it("returns sync_name when it exists in options", () => {
      const card = createMockCard({
        cards: [
          { type: "custom:a", sync_name: "客厅" },
          { type: "custom:b", sync_name: "卧室" },
        ],
        options: ["客厅", "卧室"],
        visibleCardIndices: [0, 1],
      });
      const sync = initSync(card);

      expect(sync._mapCardIndexToEntityValue(0)).toBe("客厅");
      expect(sync._mapCardIndexToEntityValue(1)).toBe("卧室");
    });

    it("falls back to positional when sync_name not in options", () => {
      const card = createMockCard({
        cards: [
          { type: "custom:a", sync_name: "阳台" }, // not in options
          { type: "custom:b" },
        ],
        options: ["客厅", "卧室"],
        visibleCardIndices: [0, 1],
      });
      const sync = initSync(card);

      // sync_name "阳台" not in options → fallback to options[0]
      expect(sync._mapCardIndexToEntityValue(0)).toBe("客厅");
      expect(sync._mapCardIndexToEntityValue(1)).toBe("卧室");
    });

    it("handles hidden cards correctly", () => {
      const card = createMockCard({
        cards: [
          { type: "custom:a", sync_name: "客厅" },
          { type: "custom:b", sync_name: "卧室" },
          { type: "custom:c", sync_name: "厨房" },
        ],
        options: ["客厅", "卧室", "厨房"],
        // Card 0 hidden → visible: [1, 2]
        visibleCardIndices: [1, 2],
      });
      const sync = initSync(card);

      // Visible index 0 → original index 1 → sync_name "卧室"
      expect(sync._mapCardIndexToEntityValue(0)).toBe("卧室");
      // Visible index 1 → original index 2 → sync_name "厨房"
      expect(sync._mapCardIndexToEntityValue(1)).toBe("厨房");
    });
  });

  // ── input_number ────────────────────────────────────────

  describe("input_number: name-based mapping", () => {
    it("matches by sync_name when card has numeric sync_name", () => {
      const card = createMockCard({
        cards: [
          { type: "custom:a", sync_name: "1" },
          { type: "custom:b", sync_name: "2" },
          { type: "custom:c", sync_name: "3" },
        ],
        entityType: "input_number",
        entityState: "2",
        visibleCardIndices: [0, 1, 2],
      });
      const sync = initSync(card);

      // Entity value "2" → card with sync_name "2" at visible index 1
      expect(sync._mapEntityValueToCardIndex("2")).toBe(1);
    });

    it("falls back to positional for input_number without sync_name", () => {
      const card = createMockCard({
        cards: [{ type: "custom:a" }, { type: "custom:b" }],
        entityType: "input_number",
        entityState: "2",
        visibleCardIndices: [0, 1],
      });
      const sync = initSync(card);

      // No sync_name → positional: value 2 → 0-based index 1
      expect(sync._mapEntityValueToCardIndex("2")).toBe(1);
    });

    it("reverse maps using numeric sync_name", () => {
      const card = createMockCard({
        cards: [
          { type: "custom:a", sync_name: "10" },
          { type: "custom:b", sync_name: "20" },
        ],
        entityType: "input_number",
        visibleCardIndices: [0, 1],
      });
      const sync = initSync(card);

      // Visible index 0 → sync_name "10" → number 10
      expect(sync._mapCardIndexToEntityValue(0)).toBe(10);
      // Visible index 1 → sync_name "20" → number 20
      expect(sync._mapCardIndexToEntityValue(1)).toBe(20);
    });
  });

  // ── Building guard ──────────────────────────────────────

  describe("onCardNavigate building guard", () => {
    it("suppresses entity write when card is building", () => {
      const card = createMockCard({
        cards: [{ type: "custom:a", sync_name: "客厅" }],
        options: ["客厅"],
        visibleCardIndices: [0],
        building: true,
      });
      const sync = initSync(card);

      sync.onCardNavigate(0);
      expect(card._hass.callService).not.toHaveBeenCalled();
    });

    it("writes entity when card is not building", () => {
      const card = createMockCard({
        cards: [{ type: "custom:a", sync_name: "客厅" }],
        options: ["客厅"],
        visibleCardIndices: [0],
        building: false,
      });
      const sync = initSync(card);

      sync.onCardNavigate(0);
      expect(card._hass.callService).toHaveBeenCalledWith(
        "input_select",
        "select_option",
        { entity_id: "input_select.room", option: "客厅" },
      );
    });
  });
});
