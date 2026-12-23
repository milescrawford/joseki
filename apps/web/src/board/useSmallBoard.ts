import { useElementWidth } from "./useElementWidth";
import { useMediaQuery } from "./useMediaQuery";

const SMALL_THRESHOLD = 600;
/** Below the theme's `sm` breakpoint (700px) the sidebar stacks under the board. */
const STACKED_QUERY = "(max-width: 699.98px)";

/**
 * Whether to show only the top-right corner of the board: when the board's box (the element the
 * returned ref is put on) is narrow, or once the sidebar stacks, even though the board gets wider again.
 */
export function useSmallBoard<T extends HTMLElement>() {
  const [ref, width] = useElementWidth<T>();
  const stacked = useMediaQuery(STACKED_QUERY);
  return [ref, width < SMALL_THRESHOLD || stacked] as const;
}
