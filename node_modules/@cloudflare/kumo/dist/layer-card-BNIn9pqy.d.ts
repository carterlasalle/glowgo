import { ComponentPropsWithoutRef } from "react";
import { useRender } from "@base-ui/react/use-render";
//#region src/components/layer-card/layer-card.d.ts
interface KumoLayerCardVariantsProps {}
/**
 * LayerCard component props.
 *
 * @example
 * ```tsx
 * <LayerCard className="p-4">
 *   Get started with Kumo
 * </LayerCard>
 *
 * <LayerCard>
 *   <LayerCard.Secondary>Next Steps</LayerCard.Secondary>
 *   <LayerCard.Primary>Get started with Kumo</LayerCard.Primary>
 * </LayerCard>
 * ```
 */
type LayerCardProps = useRender.ComponentProps<"div"> & KumoLayerCardVariantsProps;
type LayerCardSectionProps = ComponentPropsWithoutRef<"div">;
/**
 * Card container for both simple surfaces and layered layouts.
 *
 * Render children directly for a single-surface card, or use
 * `LayerCard.Secondary` and `LayerCard.Primary` for the layered card treatment.
 *
 * @example
 * ```tsx
 * <LayerCard className="rounded-lg p-4">Card content</LayerCard>
 * ```
 *
 * @example
 * ```tsx
 * <LayerCard>
 *   <LayerCard.Secondary>Getting Started</LayerCard.Secondary>
 *   <LayerCard.Primary>Quick start guide</LayerCard.Primary>
 * </LayerCard>
 * ```
 */
declare const LayerCardRoot: import("react").ForwardRefExoticComponent<Omit<LayerCardProps, "ref"> & import("react").RefAttributes<HTMLDivElement>>;
declare function LayerCardSecondary({ children, className, ...props }: LayerCardSectionProps): import("react/jsx-runtime").JSX.Element;
declare namespace LayerCardSecondary {
  var displayName: string;
}
declare function LayerCardPrimary({ children, className, ...props }: LayerCardSectionProps): import("react/jsx-runtime").JSX.Element;
declare namespace LayerCardPrimary {
  var displayName: string;
}
type LayerCardComponent = typeof LayerCardRoot & {
  Primary: typeof LayerCardPrimary;
  Secondary: typeof LayerCardSecondary;
};
declare const LayerCard: LayerCardComponent;
//#endregion
export { LayerCardProps as n, LayerCard as t };