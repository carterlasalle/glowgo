import { ReactElement, ReactNode } from "react";
//#region src/components/flow/node.d.ts
/**
 * FlowNode component props.
 *
 * @example Default styling
 * ```tsx
 * <Flow.Node>Step 1</Flow.Node>
 * ```
 *
 * @example Custom render - completely replaces the default element
 * ```tsx
 * <Flow.Node render={<div className="custom-node">Custom content</div>} />
 * ```
 */
type FlowNodeProps = {
  /**
   * Optional identifier for the node. When provided, used as the
   * `data-node-id` attribute instead of the auto-generated React id.
   */
  id?: string;
  /**
   * Custom element to render instead of the default styled node.
   * When provided, completely replaces the default element.
   */
  render?: ReactElement;
  children?: ReactNode;
  /**
   * When true, any connector linking to this node will be greyed out.
   */
  disabled?: boolean;
};
/**
 * FlowAnchor component props.
 *
 * @example Default (unstyled div)
 * ```tsx
 * <Flow.Anchor type="start">Anchor content</Flow.Anchor>
 * ```
 *
 * @example Custom render - completely replaces the default element
 * ```tsx
 * <Flow.Anchor type="end" render={<span className="custom-anchor">Custom anchor</span>} />
 * ```
 */
type FlowAnchorProps = {
  /**
   * Determines if the anchor should serve as a "start" point for the
   * _next_ connector or the "end" point for the _previous_ connector.
   * When omitted, it serves as both the start and end points.
   */
  type?: "start" | "end";
  /**
   * Custom element to render instead of the default div.
   * When provided, completely replaces the default element.
   */
  render?: ReactElement;
  children?: ReactNode;
};
//#endregion
//#region src/components/flow/flow-layout.d.ts
type FlowAlign = "start" | "center";
type FlowOrientation = "horizontal" | "vertical";
//#endregion
//#region src/components/flow/diagram.d.ts
type Orientation = FlowOrientation;
interface FlowDiagramProps {
  /**
   * Flow direction.
   * - `"horizontal"`: Nodes progress left-to-right (default)
   * - `"vertical"`: Nodes progress top-to-bottom
   */
  orientation?: Orientation;
  /**
   * Whether to render the pannable canvas wrapper.
   * - `true`: Renders with pannable canvas, scrollbars, and pan gestures (default)
   * - `false`: Renders only the node list without canvas wrapper
   */
  canvas?: boolean;
  /**
   * Cross-axis alignment of nodes.
   * - `"start"`: Nodes align to the top/left edge (default)
   * - `"center"`: Nodes are centered across the inactive axis
   */
  align?: FlowAlign;
  /**
   * Padding around the diagram content within the canvas.
   * - `x`: Horizontal padding in pixels (default: 16)
   * - `y`: Vertical padding in pixels (default: 64)
   */
  padding?: {
    x?: number;
    y?: number;
  };
  /**
   * Callback fired when the overflow state changes.
   * Called with `{ x: boolean, y: boolean }` indicating overflow in each axis.
   */
  onOverflowChange?: (overflow: {
    x: boolean;
    y: boolean;
  }) => void;
  className?: string;
  children?: ReactNode;
}
declare function FlowDiagram({ orientation, canvas, align, padding: requestedPadding, onOverflowChange, className, children }: FlowDiagramProps): import("react/jsx-runtime").JSX.Element;
declare function FlowNodeList({ children }: {
  children: ReactNode;
}): import("react/jsx-runtime").JSX.Element;
//#endregion
//#region src/components/flow/parallel.d.ts
type FlowParallelNodeProps = {
  children: ReactNode;
  /** When "end", each branch is right-aligned to the widest branch. */
  align?: "end";
};
declare function FlowParallelNode({ children, align }: FlowParallelNodeProps): import("react/jsx-runtime").JSX.Element;
//#endregion
//#region src/components/flow/index.d.ts
/**
 * Flow - Components for visualizing workflows and data flows.
 *
 * @example
 * ```tsx
 * <Flow>
 *   <Flow.Node>Step 1</Flow.Node>
 *   <Flow.Node>Step 2</Flow.Node>
 *   <Flow.Parallel>
 *     <Flow.Node>Branch A</Flow.Node>
 *     <Flow.Node>Branch B</Flow.Node>
 *   </Flow.Parallel>
 *   <Flow.Node>Step 3</Flow.Node>
 * </Flow>
 * ```
 */
declare const Flow: typeof FlowDiagram & {
  Node: import("react").ForwardRefExoticComponent<FlowNodeProps & import("react").RefAttributes<HTMLElement>>;
  Parallel: typeof FlowParallelNode;
  List: typeof FlowNodeList;
  Anchor: import("react").ForwardRefExoticComponent<FlowAnchorProps & import("react").RefAttributes<HTMLElement>>;
};
//#endregion
export { Flow as t };