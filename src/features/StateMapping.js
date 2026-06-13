/**
 * Pure mapping helpers for Simple Swipe Card state synchronization.
 *
 * These functions translate between a Home Assistant `input_select`/`input_number`
 * entity value and a *visible* card index. They contain no DOM or hass access so
 * that both the runtime sync (StateSynchronization) and the build-time initial
 * positioning (CardBuilder) share one implementation, and so the logic is unit
 * testable with plain data.
 *
 * Matching strategy for `input_select`:
 *   1. Name-first: an option whose value equals a *visible* card's `sync_key`
 *      maps directly to that physical card, regardless of position. This keeps
 *      the mapping stable when visibility conditions hide/show cards and shift
 *      the visible list.
 *   2. Positional fallback: when no visible card declares a matching `sync_key`,
 *      fall back to the legacy behavior (option position == visible position).
 *
 * Whenever no target can be resolved (unavailable state, option not present,
 * index out of range), the functions return `null`, meaning "do nothing" — the
 * caller must neither navigate nor write back, so the features never overwrite
 * each other.
 */

/** Per-card config key holding the sync match string. */
export const SYNC_KEY = "sync_key";

/**
 * Entity states that should never drive navigation or be written back.
 * @type {Set<string>}
 */
export const UNAVAILABLE_STATES = new Set([
  "unavailable",
  "unknown",
  "none",
  "",
]);

/**
 * Reads a card's trimmed sync key.
 * @param {Array} cards - The configured cards array (config.cards)
 * @param {number} originalIndex - Index into the full (unfiltered) cards array
 * @returns {string|null} The non-empty trimmed sync key, or null if absent
 */
export function getCardSyncKey(cards, originalIndex) {
  if (!Array.isArray(cards)) return null;
  const card = cards[originalIndex];
  if (!card || typeof card !== "object") return null;
  const raw = card[SYNC_KEY];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Maps an entity value to a visible card index (entity -> card direction).
 * @param {Object} params
 * @param {string} params.entityType - "input_select" or "input_number"
 * @param {string|number} params.entityValue - The entity's current state
 * @param {Array<string>} [params.options] - input_select options (ignored for input_number)
 * @param {Array<number>} [params.visibleCardIndices] - Visible original indices, in display order
 * @param {Array} [params.cards] - The configured cards array (config.cards)
 * @returns {number|null} The visible index (0-based) or null when nothing should happen
 */
export function mapEntityValueToVisibleIndex({
  entityType,
  entityValue,
  options = [],
  visibleCardIndices = [],
  cards = [],
}) {
  if (entityValue == null) return null;
  if (typeof entityValue === "string" && UNAVAILABLE_STATES.has(entityValue)) {
    return null;
  }

  if (entityType === "input_select") {
    // 1. Name-first: first visible card whose sync_key matches the option wins.
    for (let v = 0; v < visibleCardIndices.length; v++) {
      const key = getCardSyncKey(cards, visibleCardIndices[v]);
      if (key !== null && key === entityValue) {
        return v;
      }
    }

    // 2. Positional fallback (legacy behavior) when no key matched.
    const optionIndex = options.indexOf(entityValue);
    if (optionIndex >= 0 && optionIndex < visibleCardIndices.length) {
      return optionIndex;
    }

    return null;
  }

  if (entityType === "input_number") {
    const num = parseInt(entityValue, 10);
    if (Number.isNaN(num)) return null;

    // Convert from 1-based to 0-based index.
    const cardIndex = num - 1;
    if (cardIndex >= 0 && cardIndex < visibleCardIndices.length) {
      return cardIndex;
    }
    return null;
  }

  return null;
}

/**
 * Maps a visible card index to the entity value to write (card -> entity direction).
 * @param {Object} params
 * @param {string} params.entityType - "input_select" or "input_number"
 * @param {number} params.visibleIndex - Visible card index (0-based)
 * @param {Array<string>} [params.options] - input_select options (ignored for input_number)
 * @param {Array<number>} [params.visibleCardIndices] - Visible original indices, in display order
 * @param {Array} [params.cards] - The configured cards array (config.cards)
 * @returns {string|number|null} The entity value, or null when nothing should be written
 */
export function mapVisibleIndexToEntityValue({
  entityType,
  visibleIndex,
  options = [],
  visibleCardIndices = [],
  cards = [],
}) {
  if (
    visibleIndex == null ||
    visibleIndex < 0 ||
    visibleIndex >= visibleCardIndices.length
  ) {
    return null;
  }

  if (entityType === "input_select") {
    // Name-first: write the card's own sync_key when it is a valid option.
    const key = getCardSyncKey(cards, visibleCardIndices[visibleIndex]);
    if (key !== null && options.includes(key)) {
      return key;
    }

    // Positional fallback (legacy behavior).
    if (visibleIndex < options.length) {
      return options[visibleIndex];
    }

    return null;
  }

  if (entityType === "input_number") {
    // Convert from 0-based to 1-based index.
    return visibleIndex + 1;
  }

  return null;
}
