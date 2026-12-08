/**
 * The `job_places` table (migration 20261208000056) has to exist before anything writes to it or searches by it, so the
 * code that does waits for this switch: apply the migration, run `npm run jobs:places -- --apply`, then set JOB_PLACES=1.
 */
export const jobPlacesEnabled = () => process.env.JOB_PLACES === '1'
