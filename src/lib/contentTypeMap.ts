/**
 * Project-specific content-type → component registry (R8, R16).
 *
 * This is the one module every adopting repo rewrites: the `ContentTypeId` union and the `registry`
 * record are concrete to leif's eight types, giving full compile-time safety with no abstraction
 * (the `Record<ContentTypeId, ...>` is exhaustive — `astro check` fails if a type is unmapped). An
 * adopter copies this file, swaps the union and the record for their own types, and reuses the
 * routing core unchanged. No generic registry factory and no version stamp — those are deferred
 * package machinery (R16). The dispatch behaviour lives in the pure `selectComponent` (R10).
 */
import BlogListing from '../components/BlogListing.astro';
import BlogPost from '../components/BlogPost.astro';
import ContentPage from '../components/ContentPage.astro';
import Homepage from '../components/Homepage.astro';
import LandingPage from '../components/LandingPage.astro';
import Placeholder from '../components/Placeholder.astro';
import Plant from '../components/Plant.astro';
import Pot from '../components/Pot.astro';
import SkeletonPage from '../components/SkeletonPage.astro';
import { type ResolveComponentOptions, selectComponent } from './resolveComponent';

/** The eight content types the leif project exercises. */
export type ContentTypeId =
  | 'homepage'
  | 'contentPage'
  | 'landingPage'
  | 'skeletonPage'
  | 'blogListing'
  | 'blogPost'
  | 'plant'
  | 'pot';

type PageComponent = typeof Homepage;

/** Exhaustive, type-checked mapping. A missing key is a compile error. */
export const registry: Record<ContentTypeId, PageComponent> = {
  homepage: Homepage,
  contentPage: ContentPage,
  landingPage: LandingPage,
  skeletonPage: SkeletonPage,
  blogListing: BlogListing,
  blogPost: BlogPost,
  plant: Plant,
  pot: Pot,
};

/**
 * Resolve the component for a resolved entry's `sys.contentTypeId` (R8, R10). The `strict` flag is
 * supplied by the route shell.
 */
export function resolveComponent(
  contentTypeId: string,
  options: ResolveComponentOptions,
): PageComponent {
  return selectComponent(registry, Placeholder, contentTypeId, options);
}
