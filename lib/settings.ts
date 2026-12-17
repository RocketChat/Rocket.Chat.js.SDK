export let customHeaders: Record<string, string> = {};

export function setCustomHeaders(headers: Record<string, string>) {
  customHeaders = headers;
}
