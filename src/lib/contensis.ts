/**
 * Contensis Delivery client — framework-agnostic core (R15).
 *
 * This module never reads the environment. The caller (the Astro route shell)
 * resolves config from `import.meta.env` and injects it, so this file lifts into
 * another repo — or a future package — unchanged. See `docs/contensis-astro-routing.md`.
 */
import { Client } from 'contensis-delivery-api';

/** Connection config for a single Contensis project. Resolved by the caller, never read here. */
export interface ContensisConfig {
  /** Cloud alias, e.g. `leif`. Used to derive the API root URL. */
  alias: string;
  /** Project API id, e.g. `test1`. */
  projectId: string;
  /** Read-only Delivery API access token, scoped to the project. Never a management credential. */
  accessToken: string;
}

/** Derive the Delivery API root URL for a cloud alias. */
export function rootUrlForAlias(alias: string): string {
  return `https://api-${alias}.cloud.contensis.com`;
}

function assertConfig(config: ContensisConfig): void {
  const missing = (['alias', 'projectId', 'accessToken'] as const).filter(
    (key) => !config?.[key],
  );
  if (missing.length > 0) {
    // Fail loudly: the SDK constructs a half-valid client and fails quietly on bad config.
    throw new Error(
      `Contensis client config is missing required value(s): ${missing.join(', ')}. ` +
        'Set ALIAS, PROJECT and ACCESS_TOKEN (see .env.example).',
    );
  }
}

/**
 * Pure factory: build a Delivery client from injected config. No env read, no memoization.
 * Lift-out consumers call this with their own config.
 */
export function createDeliveryClient(config: ContensisConfig): Client {
  assertConfig(config);
  return Client.create({
    rootUrl: rootUrlForAlias(config.alias),
    accessToken: config.accessToken,
    projectId: config.projectId,
    // Published content only — never draft/preview from a read-only Delivery token.
    versionStatus: 'published',
  });
}

let singleton: Client | undefined;

/**
 * Memoized accessor: one client instance per process. Convenience wrapper for this repo;
 * the config is resolved by the caller and injected on first use.
 */
export function getDeliveryClient(config: ContensisConfig): Client {
  if (!singleton) {
    singleton = createDeliveryClient(config);
  }
  return singleton;
}

/** Reset the memoized client. Test-only seam. */
export function resetDeliveryClient(): void {
  singleton = undefined;
}
