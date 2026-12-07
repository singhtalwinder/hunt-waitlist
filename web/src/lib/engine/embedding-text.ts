import { sha256 } from './text'

/** The text a job's vector is built from. Changing this makes every stored vector slightly stale, so change it rarely. */
export function embeddingText(job: { title: string; description: string | null; location_raw: string | null; skills?: string[]; seniority?: string | null; role_family?: string | null }, companyName: string): string {
  return [
    `${job.title} at ${companyName}`,
    job.seniority && `Seniority: ${job.seniority}`,
    job.role_family && `Field: ${job.role_family.replace('_', ' ')}`,
    job.location_raw && `Location: ${job.location_raw}`,
    job.skills?.length && `Skills: ${job.skills.join(', ')}`,
    (job.description ?? '').slice(0, 3000),
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 8000)
}

/** What a stored vector is tagged with, so a later re-enrichment can tell whether the text it came from changed. */
export function embeddingTextHash(text: string): string {
  return sha256(text).slice(0, 32)
}
