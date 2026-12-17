export let customHeaders = {};

export function setCustomHeaders(headers: typeof customHeaders) {
  customHeaders = headers;
}
