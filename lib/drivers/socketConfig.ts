import type { ISocketConfig, ISocketOptions } from '../../interfaces'

export const resolveSocketConfig = (options: ISocketOptions) => {
  const timeout = options.timeout || 10000
  const reopen = options.reopen || 10000
  const ping = options.ping || timeout
  const config: ISocketConfig = {
    ...options,
    host: options.host || 'http://localhost:3000',
    useSsl: options.useSsl || false,
    reopenAfterFailedOpen: options.reopenAfterFailedOpen === true,
    timeout,
    reopen,
    ping
  }
  const deadlines = {
    attempt: timeout,
    response: timeout,
    streams: timeout,
    open: reopen * 2,
    pong: ping,
    alive: ping * 2,
    probe: 2000,
    close: 2000
  }
  return { config, deadlines }
}
