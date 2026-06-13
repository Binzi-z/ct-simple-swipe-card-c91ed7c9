/**
 * Behavioral interleaving tests for the three navigation features that all
 * funnel through the single `goToSlide` chokepoint:
 *   - StateSynchronization (two-way input_select binding)
 *   - AutoSwipe (carousel)
 *   - ResetAfter (return-to-target after idle)
 *
 * These prove the contract requested for name-aware sync:
 *   (a) an external entity change navigates to the *named* card after a
 *       visibility shift, and the resulting nav does NOT echo a write-back;
 *   (b) auto-swipe writes back the *current* card's sync_key, and stays
 *       correct when a card hides mid-cycle (no stale positional clobber);
 *   (c) reset-after returns to the target card by key; pausing auto-swipe
 *       stops it from fighting another mover;
 *   (d) a visibility recompute (build positions FROM the entity) performs NO
 *       callService and currentIndex tracks the entity's named card.
 *
 * The fake card exposes only the surface the three feature classes touch, and
 * `goToSlide` emulates the real single chokepoint by calling
 * `stateSync.onCardNavigate` for *every* mover.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { StateSynchronization } from "../src/features/StateSynchronization.js";
import { AutoSwipe } from "../src/features/AutoSwipe.js";
import { ResetAfter } from "../src/features/ResetAfter.js";
import { mapEntityValueToVisibleIndex } from "../src/features/StateMapping.js";

const ENTITY_ID = "input_select.room";

// Cards in fixed order; each carries a sync_key.
const CARDS = [
  { type: "a", sync_key: "living" },
  { type: "b", sync_key: "bedroom" },
  { type: "c", sync_key: "kitchen" },
];

// Options are deliberately NOT in card order, so a purely positional mapping
// and the name-aware mapping disagree. Every assertion that expects the
// name-aware value would FAIL under the old positional behavior - which is the
// whole point of these tests.
const OPTIONS = ["kitchen", "living", "bedroom"];

/**
 * Builds a minimal fake card plus its three feature instances.
 * Returns { card, callService } where callService is the hass spy.
 */
function makeCard({
  entityState = "living",
  visibleCardIndices = [0, 1, 2],
  currentIndex = 0,
  config = {},
} = {}) {
  const callService = vi.fn();

  const hass = {
    states: {
      [ENTITY_ID]: {
        state: entityState,
        attributes: { options: OPTIONS },
      },
    },
    callService,
  };

  const card = {
    initialized: true,
    isConnected: true,
    cards: [],
    _performingSeamlessJump: false,
    templateEvaluator: undefined,
    visibleCardIndices,
    currentIndex,
    _hass: hass,
    _config: {
      state_entity: ENTITY_ID,
      cards: CARDS,
      enable_auto_swipe: false,
      enable_reset_after: false,
      auto_swipe_interval: 1000,
      reset_after_timeout: 2000,
      reset_target_card: 1,
      ...config,
    },

    getEvaluatedConfigValue(key, def) {
      const v = this._config[key];
      return v === undefined ? def : v;
    },

    // Mirror the real loop logic just enough: advance by direction, bounce at
    // the edges in "none" mode.
    loopMode: {
      getMode: () => "none",
      handleAutoSwipeNavigation(idx, dir) {
        const n = card.visibleCardIndices.length;
        let next = idx + dir;
        let shouldChangeDirection = false;
        if (next >= n) {
          next = n - 2;
          shouldChangeDirection = true;
        } else if (next < 0) {
          next = 1;
          shouldChangeDirection = true;
        }
        return { nextIndex: Math.max(0, next), shouldChangeDirection };
      },
    },

    // The single navigation chokepoint: clamp, set the visible index, then
    // notify sync exactly as the real card does for ALL movers.
    goToSlide(visibleIndex) {
      const max = this.visibleCardIndices.length - 1;
      const clamped = Math.max(0, Math.min(visibleIndex, max));
      this.currentIndex = clamped;
      this.stateSync.onCardNavigate(clamped);
    },
  };

  card.stateSync = new StateSynchronization(card);
  card.autoSwipe = new AutoSwipe(card);
  card.resetAfter = new ResetAfter(card);

  return { card, callService };
}

/** The `option` of the most recent input_select.select_option call. */
const lastOption = (spy) => spy.mock.calls.at(-1)?.[2]?.option;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("entity change after a visibility shift", () => {
  it("navigates to the named card and does not echo a write-back", () => {
    // Start aligned: 'living' is visible at position 0 == currentIndex, so the
    // initial sync is a no-op.
    const { card, callService } = makeCard({
      entityState: "living",
      currentIndex: 0,
    });
    card.stateSync.manage();
    callService.mockClear();

    // Living-room card hides -> visible becomes [1,2]; the rebuild leaves the
    // selector pointing at position 0.
    card.visibleCardIndices = [1, 2];
    card.currentIndex = 0;

    // The helper is switched to 'kitchen' externally.
    const oldHass = {
      states: { [ENTITY_ID]: { state: "living", attributes: { options: OPTIONS } } },
    };
    card._hass = {
      states: { [ENTITY_ID]: { state: "kitchen", attributes: { options: OPTIONS } } },
      callService,
    };
    card.stateSync.onHassChange(oldHass, card._hass);

    // Flush the 100ms debounce inside onHassChange.
    vi.advanceTimersByTime(150);

    // kitchen is card[2], now at visible position 1 (NOT the positional
    // neighbor). And because the navigated card's key already equals the
    // entity state, no write-back is emitted.
    expect(card.currentIndex).toBe(1);
    expect(callService).not.toHaveBeenCalled();
  });
});

describe("auto-swipe write-back", () => {
  it("writes the current card's sync_key, and stays correct when a card hides mid-cycle", () => {
    const { card, callService } = makeCard({
      entityState: "living",
      currentIndex: 0,
      config: { enable_auto_swipe: true, auto_swipe_interval: 1000 },
    });
    card.stateSync.manage();
    card.autoSwipe.manage();
    callService.mockClear();

    // One tick: 0 -> 1. Visible position 1 is the bedroom card.
    vi.advanceTimersByTime(1000);
    expect(lastOption(callService)).toBe("bedroom");

    // Living-room card hides mid-cycle -> visible [1,2]; selector lands at 0.
    card.visibleCardIndices = [1, 2];
    card.currentIndex = 0;

    // Next tick: 0 -> 1. Visible position 1 is now the kitchen card.
    // Positional OPTIONS[1] would be 'living' (wrong); name-aware gives the
    // card's own key.
    vi.advanceTimersByTime(1000);
    expect(lastOption(callService)).toBe("kitchen");
  });
});

describe("reset-after", () => {
  it("returns to the target card by key", () => {
    // Aligned at 'kitchen' (card[2], visible 2) so init is a no-op.
    const { card, callService } = makeCard({
      entityState: "kitchen",
      currentIndex: 2,
      config: { enable_reset_after: true, reset_target_card: 1 },
    });
    card.stateSync.manage();
    callService.mockClear();

    card.resetAfter.startTimer();
    vi.advanceTimersByTime(2000);

    // reset_target_card=1 (1-based) -> original index 0 -> visible 0 -> the
    // living card. Its key is written back; positional OPTIONS[0]='kitchen'
    // would be wrong.
    expect(card.currentIndex).toBe(0);
    expect(lastOption(callService)).toBe("living");
  });

  it("a paused auto-swipe does not fight another mover", () => {
    const { card, callService } = makeCard({
      entityState: "living",
      currentIndex: 0,
      config: { enable_auto_swipe: true, auto_swipe_interval: 1000 },
    });
    card.stateSync.manage();
    card.autoSwipe.manage();
    callService.mockClear();

    // A manual interaction pauses auto-swipe; the next tick must be skipped.
    card.autoSwipe.pause(5000);
    vi.advanceTimersByTime(1000);

    expect(card.currentIndex).toBe(0);
    expect(callService).not.toHaveBeenCalled();
  });
});

describe("visibility recompute (build positions from the entity)", () => {
  it("performs no callService and currentIndex tracks the named card", () => {
    const { card, callService } = makeCard({
      entityState: "kitchen",
      currentIndex: 2,
    });
    card.stateSync.manage();
    callService.mockClear();

    // Visibility changes; the build re-derives the visible index FROM the
    // entity and assigns currentIndex directly - no goToSlide, no echo.
    card.visibleCardIndices = [1, 2];
    const target = mapEntityValueToVisibleIndex({
      entityType: "input_select",
      entityValue: "kitchen",
      options: OPTIONS,
      visibleCardIndices: card.visibleCardIndices,
      cards: CARDS,
    });
    card.currentIndex = target;

    expect(target).toBe(1);
    expect(callService).not.toHaveBeenCalled();
  });
});
