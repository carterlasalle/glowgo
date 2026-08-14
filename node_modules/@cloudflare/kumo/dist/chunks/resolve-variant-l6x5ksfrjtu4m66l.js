"use client";
//#region src/utils/resolve-variant.ts
/**
* Safely resolve a variant config from a variants map, falling back
* to a known-good default when the key doesn't match any entry.
*
* This prevents `TypeError: Cannot read properties of undefined`
* when a component receives an invalid variant value at runtime
* (e.g. from untyped JS consumers, server data, or stale props).
*
* @param variants  – A dimension of a KUMO_*_VARIANTS object
*                    (e.g. `KUMO_BUTTON_VARIANTS.variant`)
* @param key       – The runtime value of the variant prop
* @param fallback  – A key guaranteed to exist (typically from
*                    KUMO_*_DEFAULT_VARIANTS)
* @returns The matched config entry, or the fallback entry
*
* @example
* ```ts
* const config = resolveVariant(
*   KUMO_BUTTON_VARIANTS.variant,
*   variant,
*   KUMO_BUTTON_DEFAULT_VARIANTS.variant,
* );
* // config.classes is always safe to access
* ```
*/
function resolveVariant(variants, key, fallback) {
	const config = variants[key];
	if (config !== void 0) return config;
	console.warn(`[kumo] Unknown variant "${key}". Expected one of: ${Object.keys(variants).join(", ")}. Falling back to "${fallback}".`);
	return variants[fallback];
}
//#endregion
export { resolveVariant as t };
