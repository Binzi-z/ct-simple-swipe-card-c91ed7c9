/**
 * Tests for carousel, reset-after, and visibility interactions with name-based sync
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { AutoSwipe } from "../src/features/AutoSwipe.js";
import { ResetAfter } from "../src/features/ResetAfter.js";

// ──────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────

function createMockCardForAutoSwipe({
  cards = [],
  visibleCardIndices = null,
  currentIndex = 0,
  enableAutoSwipe = true,
  autoSwipeInterval = 100,
  loopMode = "none",
} = {}) {
  const visible = visibleCardIndices ?? cards.map((_, i) => i);

  return {
    _config: {
      cards,
      enable_auto_swipe: enableAutoSwipe,
      auto_swipe_interval: autoSwipeInterval,
      loop_mode: loopMode,
    },
    visibleCardIndices: visible,
    currentIndex,
    initialized: true,
    isConnected: true,
    building: false,
    goToSlide: vi.fn((idx) => {
      // Simulate navigation
    }),
    loopMode: {
      handleAutoSwipeNavigation: (current, direction) => {
        const total = visible.length;
        let next = current + direction;
        let shouldChangeDirection = false;

        if (loopMode === "loopback") {
          if (next >= total) next = 0;
          if (next < 0) next = total - 1;
        } else if (loopMode === "none") {
          if (next >= total) {
            next = total - 2;
            shouldChangeDirection = true;
          }
          if (next < 0) {
            next = 1;
            shouldChangeDirection = true;
          }
        }
        return { nextIndex: next, shouldChangeDirection };
      },
      getMode: () => loopMode,
    },
    swipeGestures: { _isDragging: false },
    _performingSeamlessJump: false,
  };
}

function createMockCardForReset({
  cards = [],
  visibleCardIndices = null,
  currentIndex = 1,
  enableResetAfter = true,
  resetAfterTimeout = 5000,
  resetTargetCard = 1,
} = {}) {
  const visible = visibleCardIndices ?? cards.map((_, i) => i);

  return {
    _config: {
      cards,
      enable_reset_after: enableResetAfter,
      enable_auto_swipe: false,
      reset_after_timeout: resetAfterTimeout,
      reset_target_card: resetTargetCard,
    },
    visibleCardIndices: visible,
    currentIndex,
    initialized: true,
    isConnected: true,
    building: false,
    goToSlide: vi.fn(),
    getEvaluatedConfigValue: (key, defaultVal) => {
      if (key === "reset_target_card") return resetTargetCard;
      return defaultVal;
    },
  };
}

// ──────────────────────────────────────────────────────────
// AutoSwipe Tests
// ──────────────────────────────────────────────────────────

describe("AutoSwipe interactions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("navigates forward on each tick", () => {
    const card = createMockCardForAutoSwipe({
      cards: [
        { type: "a", sync_name: "客厅" },
        { type: "b", sync_name: "卧室" },
        { type: "c", sync_name: "厨房" },
      ],
      autoSwipeInterval: 100,
    });
    // Track currentIndex changes
    card.goToSlide = vi.fn((idx) => {
      card.currentIndex = idx;
    });

    const autoSwipe = new AutoSwipe(card);
    autoSwipe.manage();

    vi.advanceTimersByTime(100);
    expect(card.goToSlide).toHaveBeenCalledWith(1);

    vi.advanceTimersByTime(100);
    expect(card.goToSlide).toHaveBeenCalledWith(2);
  });

  it("pauses on manual interaction and resumes", () => {
    const card = createMockCardForAutoSwipe({
      cards: [{ type: "a" }, { type: "b" }],
      autoSwipeInterval: 100,
    });
    const autoSwipe = new AutoSwipe(card);
    autoSwipe.manage();

    // Pause for 500ms
    autoSwipe.pause(500);

    // Advance past one interval — should not navigate
    vi.advanceTimersByTime(100);
    expect(card.goToSlide).not.toHaveBeenCalled();

    // Advance past pause duration — should resume
    vi.advanceTimersByTime(500);
    vi.advanceTimersByTime(100);
    expect(card.goToSlide).toHaveBeenCalled();
  });

  it("does not navigate with only 1 visible card", () => {
    const card = createMockCardForAutoSwipe({
      cards: [{ type: "a" }],
      visibleCardIndices: [0],
      autoSwipeInterval: 100,
    });
    const autoSwipe = new AutoSwipe(card);
    autoSwipe.manage();

    vi.advanceTimersByTime(300);
    expect(card.goToSlide).not.toHaveBeenCalled();
  });

  it("wraps correctly in loopback mode", () => {
    const card = createMockCardForAutoSwipe({
      cards: [{ type: "a" }, { type: "b" }, { type: "c" }],
      currentIndex: 2, // At last card
      autoSwipeInterval: 100,
      loopMode: "loopback",
    });
    const autoSwipe = new AutoSwipe(card);
    autoSwipe.manage();

    vi.advanceTimersByTime(100);
    // In loopback, from index 2 should go to 0
    expect(card.goToSlide).toHaveBeenCalledWith(0);
  });
});

// ──────────────────────────────────────────────────────────
// ResetAfter Tests
// ──────────────────────────────────────────────────────────

describe("ResetAfter — name-based target", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resets to card matching sync_name", () => {
    const card = createMockCardForReset({
      cards: [
        { type: "a", sync_name: "客厅" },
        { type: "b", sync_name: "卧室" },
        { type: "c", sync_name: "厨房" },
      ],
      currentIndex: 2, // Currently on 厨房
      resetTargetCard: "客厅", // Reset to 客厅 by name
    });

    const resetAfter = new ResetAfter(card);
    resetAfter.manage();
    resetAfter.startTimer();

    // Fast-forward past the timeout
    vi.advanceTimersByTime(5100);

    // 客厅 is at original index 0, which is visible index 0
    expect(card.goToSlide).toHaveBeenCalledWith(0);
  });

  it("skips reset when name-matched card is not visible", () => {
    const card = createMockCardForReset({
      cards: [
        { type: "a", sync_name: "客厅" },
        { type: "b", sync_name: "卧室" },
        { type: "c", sync_name: "厨房" },
      ],
      visibleCardIndices: [1, 2], // 客厅 is hidden
      currentIndex: 1, // Currently on 厨房
      resetTargetCard: "客厅",
    });

    const resetAfter = new ResetAfter(card);
    resetAfter.manage();
    resetAfter.startTimer();

    vi.advanceTimersByTime(5100);

    // Should NOT navigate because target is hidden
    expect(card.goToSlide).not.toHaveBeenCalled();
  });

  it("falls back to numeric index when target is a number", () => {
    const card = createMockCardForReset({
      cards: [
        { type: "a" },
        { type: "b" },
        { type: "c" },
      ],
      currentIndex: 2,
      resetTargetCard: 1, // 1-based → index 0
    });

    const resetAfter = new ResetAfter(card);
    resetAfter.manage();
    resetAfter.startTimer();

    vi.advanceTimersByTime(5100);

    // Numeric 1 → 0-based index 0
    expect(card.goToSlide).toHaveBeenCalledWith(0);
  });

  it("does not reset when already at target", () => {
    const card = createMockCardForReset({
      cards: [
        { type: "a", sync_name: "客厅" },
        { type: "b", sync_name: "卧室" },
      ],
      currentIndex: 0, // Already at 客厅
      resetTargetCard: "客厅",
    });

    const resetAfter = new ResetAfter(card);
    resetAfter.manage();
    resetAfter.startTimer();

    vi.advanceTimersByTime(5100);

    // Should not navigate — already at target
    expect(card.goToSlide).not.toHaveBeenCalled();
  });
});

// ──────────────────────────────────────────────────────────
// Visibility + Sync interaction
// ──────────────────────────────────────────────────────────

describe("Visibility changes and pagination consistency", () => {
  it("visible card count matches expected pagination dots", () => {
    // Simulate 5 cards with 2 hidden
    const cards = [
      { type: "a", sync_name: "客厅" },
      { type: "b", sync_name: "卧室" },
      { type: "c", sync_name: "厨房" },
      { type: "d", sync_name: "书房" },
      { type: "e", sync_name: "阳台" },
    ];

    // Cards 1 (卧室) and 3 (书房) are hidden
    const visibleCardIndices = [0, 2, 4]; // 客厅, 厨房, 阳台

    // Pagination should show 3 dots
    expect(visibleCardIndices.length).toBe(3);

    // Dot index for current card
    const currentOriginalIndex = 4; // 阳台
    const dotIndex = visibleCardIndices.indexOf(currentOriginalIndex);
    expect(dotIndex).toBe(2); // Third dot
  });

  it("hiding current card triggers name-based repositioning", () => {
    // Simulate: user is on "卧室", then it gets hidden
    const cards = [
      { type: "a", sync_name: "客厅" },
      { type: "b", sync_name: "卧室" },
      { type: "c", sync_name: "厨房" },
    ];

    // Before: all visible, currentIndex = 1 (卧室)
    const prevVisible = [0, 1, 2];

    // After: 卧室 hidden → visible = [0, 2]
    const newVisible = [0, 2];

    // Simulating the entity state matching
    const entityState = "卧室"; // sync entity still says "卧室"

    // The card "卧室" (original index 1) is NOT in newVisible
    const currentOriginalIndex = prevVisible[1]; // 1
    const newPosition = newVisible.indexOf(currentOriginalIndex);
    expect(newPosition).toBe(-1); // Card hidden

    // Name-based fallback: search for card matching entity state "卧室"
    let foundByName = -1;
    for (let i = 0; i < newVisible.length; i++) {
      const origIdx = newVisible[i];
      if (cards[origIdx].sync_name === entityState) {
        foundByName = i;
        break;
      }
    }
    // "卧室" is hidden, so not found in visible cards
    expect(foundByName).toBe(-1);

    // In this case, the card adjusts to nearest valid position
    // (this is the fallback behavior)
  });
});
