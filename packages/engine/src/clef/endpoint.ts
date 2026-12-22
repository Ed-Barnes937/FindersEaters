/**
 * Where hosted Clef lives. The URL holds the Cloudflare account ID, so it is
 * built from the environment at run time and never stored or logged. The
 * model id is not here: it is `config.model.id`.
 */
export const workersAiUrlTemplate =
  'https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1/systemone'

export function workersAiUrl(accountId: string, template: string = workersAiUrlTemplate): string {
  return template.replace('{accountId}', encodeURIComponent(accountId))
}

/** The same URL with the account ID masked, safe to print. */
export function redactedUrl(template: string = workersAiUrlTemplate): string {
  return template.replace('{accountId}', '[redacted]')
}
