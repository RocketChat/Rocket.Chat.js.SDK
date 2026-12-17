import { settings } from '../index'

interface HeadersWithOptionalFields {
  'User-Agent'?: string
  Authorization?: string
}

export function assertSetCustomHeadersContract (headersWithOptionalFields: HeadersWithOptionalFields) {
  settings.setCustomHeaders(headersWithOptionalFields)
  settings.setCustomHeaders({ 'X-Custom': 'value' })
  settings.setCustomHeaders({})
  // @ts-expect-error a header value is a string
  settings.setCustomHeaders({ 'X-Custom': 1 })
  // @ts-expect-error headers are an object
  settings.setCustomHeaders('X-Custom: value')
  // @ts-expect-error headers are an object
  settings.setCustomHeaders(null)
}
