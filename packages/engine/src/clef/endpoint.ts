/**
 * Where hosted Clef lives: the Workers AI run endpoint, with the model id as
 * path segments (`@cf/cloudflare/clef`, slashes kept). The URL holds the
 * Cloudflare account ID, so it is built from the environment at run time and
 * never stored or logged. The model id is `config.model.id`.
 */
export const workersAiUrlTemplate =
  'https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/run/{modelId}'

export function workersAiUrl(
  accountId: string,
  modelId: string,
  template: string = workersAiUrlTemplate,
): string {
  return template
    .replace('{accountId}', encodeURIComponent(accountId))
    .replace('{modelId}', modelId.split('/').map(encodeURIComponent).join('/').replace(/^%40/, '@'))
}

/** The same URL with the account ID masked, safe to print. */
export function redactedUrl(modelId: string, template: string = workersAiUrlTemplate): string {
  return template.replace('{accountId}', '[redacted]').replace('{modelId}', modelId)
}

/**
 * The base URL template is a deployment setting, `CLEF_BASE_URL`, not engine
 * configuration: it changes where requests go, not what they answer. Unset or
 * empty means the Workers AI template.
 */
export function baseUrlTemplate(env: Record<string, string | undefined>): string {
  return env['CLEF_BASE_URL'] || workersAiUrlTemplate
}
