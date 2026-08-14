import { ReactNode } from "react";
import { TabsTab } from "@base-ui/react/tabs";
//#region src/components/tabs/tabs.d.ts
/** Tabs variant definitions. */
declare const KUMO_TABS_VARIANTS: {
  readonly variant: readonly ["segmented", "underline"];
  readonly size: readonly ["base", "sm"];
};
/** Labels for internationalization of Tabs component. */
interface TabsLabels {
  /** Aria label for the button that scrolls to earlier tabs. @default "Scroll tabs left" */
  scrollStart?: string;
  /** Aria label for the button that scrolls to later tabs. @default "Scroll tabs right" */
  scrollEnd?: string;
}
interface KumoTabsVariantsProps {
  /**
   * Tab style.
   * - `"segmented"` — Pill-shaped indicator on a filled track
   * - `"underline"` — Underline indicator below tab text
   * @default "segmented"
   */
  variant?: (typeof KUMO_TABS_VARIANTS.variant)[number];
  /**
   * Tab size.
   * - `"base"` — Default size (h-9, text-base)
   * - `"sm"` — Compact size (h-6.5, text-xs) — matches Input size="sm"
   * @default "base"
   */
  size?: (typeof KUMO_TABS_VARIANTS.size)[number];
}
/** Configuration for a single tab within the Tabs component. */
type TabsItem = {
  /** Unique identifier for the tab, used as the controlled value. */
  value: string;
  /** Display content for the tab trigger. */
  label: ReactNode;
  /** Additional CSS classes for this tab trigger. */
  className?: string;
  /**
   * Custom render function or element to replace the tab element (e.g. for link-based tabs).
   * When using a function, it receives the props to spread on the element and the tab's state.
   */
  render?: TabsTab.Props["render"];
  /**
   * Whether the rendered tab is a native button. Set to `false` when `render` produces a non-button element, such as a link.
   * @default true
   */
  nativeButton?: TabsTab.Props["nativeButton"];
};
/**
 * Tabs component props.
 *
 * @example
 * ```tsx
 * <Tabs
 *   tabs={[
 *     { value: "overview", label: "Overview" },
 *     { value: "settings", label: "Settings" },
 *   ]}
 *   value={activeTab}
 *   onValueChange={setActiveTab}
 * />
 * ```
 */
type TabsProps = KumoTabsVariantsProps & {
  /** Array of tab items to render. */
  tabs?: TabsItem[];
  /** Controlled value. When set, component becomes controlled. */
  value?: string;
  /** Default selected value for uncontrolled mode. Ignored when `value` is set. */
  selectedValue?: string;
  /** Callback fired when the active tab changes. */
  onValueChange?: (value: string) => void;
  /**
   * When `true`, tabs are activated immediately upon receiving focus via arrow keys.
   * When `false` (default), tabs receive focus but require Enter/Space to activate.
   */
  activateOnFocus?: boolean;
  /** Additional CSS classes for the root element. */
  className?: string;
  /** Additional CSS classes for the tab list element. */
  listClassName?: string;
  /** Additional CSS classes for the indicator element. */
  indicatorClassName?: string;
  /** Labels for internationalization of aria-labels. All labels have English defaults. */
  labels?: TabsLabels;
};
/**
 * Tab navigation component with segmented or underline style.
 * Built on Base UI Tabs with animated active indicator.
 *
 * @example
 * ```tsx
 * <Tabs
 *   variant="segmented"
 *   tabs={[{ value: "tab1", label: "Tab 1" }, { value: "tab2", label: "Tab 2" }]}
 *   value={active}
 *   onValueChange={setActive}
 * />
 * ```
 */
declare function Tabs({ tabs, value, selectedValue, onValueChange, activateOnFocus, className, listClassName, indicatorClassName, labels: labelsProp, variant, size }: TabsProps): import("react/jsx-runtime").JSX.Element | null;
//#endregion
export { TabsItem as n, TabsProps as r, Tabs as t };