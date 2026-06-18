/**
 * Content-type dispatch logic (R10) — pure and generic over the component type, so it is
 * testable without the Astro runtime. The concrete registry and placeholder are injected by
 * `contentTypeMap.ts`. Encodes R10's behaviours at one surface; the `strict` flag is decided by
 * the caller (the route shell, where deployment context is known), never read here.
 */

export interface ResolveComponentOptions {
  /**
   * `true` (dev/CI default, and SSR): an unmapped type throws — fail loudly. `false`
   * (publish-triggered rebuild): an unmapped type returns the placeholder and warns, so one new
   * content type cannot freeze editorial publishing.
   */
  strict: boolean;
}

/**
 * Select the component for a content type from an injected registry.
 * - mapped type → its component.
 * - unmapped + strict → throw, naming the missing type.
 * - unmapped + lenient → warn and return the placeholder.
 */
export function selectComponent<TComponent>(
  registry: Record<string, TComponent>,
  placeholder: TComponent,
  contentTypeId: string,
  { strict }: ResolveComponentOptions,
): TComponent {
  if (Object.hasOwn(registry, contentTypeId)) {
    return registry[contentTypeId];
  }
  if (strict) {
    throw new Error(
      `No component mapped for content type "${contentTypeId}". Add it to ` +
        'src/lib/contentTypeMap.ts, or set CONTENSIS_ROUTING_STRICT=false to render the placeholder.',
    );
  }
  console.warn(
    `[contensis-routing] No component for content type "${contentTypeId}"; rendering the ` +
      'placeholder. Map it in src/lib/contentTypeMap.ts.',
  );
  return placeholder;
}
