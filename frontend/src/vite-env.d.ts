/**
 * Types for our own VITE_ environment variables. Vite inlines these into
 * the bundle at build time, so they must never contain secrets.
 */
interface ImportMetaEnv {
  /** Overrides the GraphQL endpoint. Defaults to /project2/graphql. */
  readonly VITE_GRAPHQL_URL?: string
}
