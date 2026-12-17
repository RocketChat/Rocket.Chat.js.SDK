export let customHeaders = {};

type HeaderFields<Headers> = { [Name in keyof Headers]?: string };

export function setCustomHeaders<Headers extends object & HeaderFields<Headers>>(headers: Headers) {
  customHeaders = headers;
}
