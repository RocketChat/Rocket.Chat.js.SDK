import RocketChatClient from '../Rocketchat'
import { Driver } from '../../drivers/driver'
import { logger as moduleLogger } from '../../log'
import { createSilentLogger } from '../../../test/createSilentLogger'
import { FakeClient } from '../../../test/fakeClient'
import { loginResponse } from '../../../test/loginResponse'
import { driveToHandshake, fakeSockets, useFakeClockAndSocketRegistry } from '../../../test/fakeTransport'
import * as settings from '../../settings'

jest.mock('universal-websocket-client', () => require('../../../test/fakeTransport').fakeTransportModule)

const createClient = (restClient?: FakeClient) =>
  new RocketChatClient({ host: 'localhost:3000', logger: createSilentLogger(), client: restClient })

const answerDdpLoginWith = (client: RocketChatClient, login: { id: string, token: string }) =>
  jest.spyOn(client.driver, 'login').mockResolvedValue(login as any)

const loggedInClient = async (ddpToken: string = 'fake-token') => {
  const restClient = new FakeClient()
  const client = createClient(restClient)
  answerDdpLoginWith(client, { id: 'fake-user-id', token: ddpToken })

  const pending = client.login({ username: 'user', password: 'pass' })
  restClient.lastRequest().resolve(loginResponse())
  await pending

  return client
}

describe('client.driver', () => {
  it('is the Driver', () => {
    const client = createClient()

    expect(client.driver).toBeInstanceOf(Driver)
  })

  it('is not exposed on the client under a socket field', () => {
    expect('socket' in createClient()).toBe(false)
  })
})

describe('client WebSocket headers', () => {
  useFakeClockAndSocketRegistry()

  it('keeps client overrides separate across connections and reopens', async () => {
    jest.replaceProperty(settings, 'customHeaders', { 'X-Default': 'shared' })
    const logger = createSilentLogger()
    const info = jest.spyOn(logger, 'info')
    const first = new RocketChatClient({ logger, customHeaders: { 'X-Client': 'alpha' } })
    const second = new RocketChatClient({ logger, customHeaders: { 'X-Client': 'beta' } })
    const opening = Promise.all([first.connect(), second.connect()])
    await driveToHandshake(fakeSockets[0])
    await driveToHandshake(fakeSockets[1])
    await opening

    const reopening = first.driver.reopenNow()
    await driveToHandshake(fakeSockets[2])
    await reopening

    expect(fakeSockets.map(socket => socket.options?.headers)).toEqual([
      { 'X-Client': 'alpha' },
      { 'X-Client': 'beta' },
      { 'X-Client': 'alpha' }
    ])
    expect(settings.customHeaders).toEqual({ 'X-Default': 'shared' })
    expect(JSON.stringify(info.mock.calls)).not.toContain('X-Client')
  })

  it('uses current defaults for an omitted override and respects an empty override', async () => {
    const fallback = createClient()
    const empty = new RocketChatClient({ logger: createSilentLogger(), customHeaders: {} })
    jest.replaceProperty(settings, 'customHeaders', { 'X-Default': 'late' })
    const opening = Promise.all([fallback.connect(), empty.connect()])
    await driveToHandshake(fakeSockets[0])
    await driveToHandshake(fakeSockets[1])
    await opening
    expect(fakeSockets.map(socket => socket.options?.headers)).toEqual([{ 'X-Default': 'late' }, {}])
  })
})

describe('client.login', () => {
  it('answers with the realtime session it resumed into', async () => {
    const restClient = new FakeClient()
    const client = createClient(restClient)
    answerDdpLoginWith(client, { id: 'fake-user-id', token: 'fake-token' })

    const pending = client.login({ username: 'user', password: 'pass' })
    restClient.lastRequest().resolve(loginResponse())

    expect(await pending).toMatchObject({ id: 'fake-user-id', token: 'fake-token' })
  })

  it('keeps the answered user on the current login', async () => {
    const client = await loggedInClient()

    expect(client.currentLogin!.result!.me).toMatchObject({ username: 'fake-username' })
  })

  it('keeps its username but drops its result when the ddp login answers another token', async () => {
    const client = await loggedInClient('ddp-token')

    expect(client.currentLogin).toMatchObject({
      username: 'fake-username',
      authToken: 'ddp-token',
      result: null
    })
  })

  it('keeps the REST token held after the realtime login fails', async () => {
    const restClient = new FakeClient()
    const client = createClient(restClient)
    jest.spyOn(client.driver, 'login').mockRejectedValue(new Error('realtime login failed'))

    const pending = client.login({ username: 'user', password: 'pass' })
    restClient.lastRequest().resolve(loginResponse())

    await expect(pending).rejects.toThrow('realtime login failed')
    expect(client.loggedIn()).toBe(true)
    expect(client.currentLogin).toMatchObject({ userId: 'fake-user-id', authToken: 'fake-token' })
  })
})

describe('client.resume', () => {
  const resumedClient = async () => {
    const client = createClient()
    answerDdpLoginWith(client, { id: 'fake-user-id', token: 'fake-token' })
    await client.resume({ token: 'fake-token' })
    return client
  }

  it('resumes the realtime session with the token as a resume credential', async () => {
    const client = createClient()
    const ddpLogin = answerDdpLoginWith(client, { id: 'fake-user-id', token: 'fake-token' })

    await client.resume({ token: 'fake-token' })

    expect(ddpLogin).toHaveBeenCalledWith({ resume: 'fake-token' })
  })

  it('leaves the client logged in for REST', async () => {
    expect((await resumedClient()).loggedIn()).toBe(true)
  })

  it('sets the REST auth headers', async () => {
    expect((await resumedClient()).client.headers).toMatchObject({
      'X-Auth-Token': 'fake-token',
      'X-User-Id': 'fake-user-id'
    })
  })

  it('replaces the login when the token has rotated', async () => {
    const client = await loggedInClient()
    answerDdpLoginWith(client, { id: 'fake-user-id', token: 'rotated' })

    await client.resume({ token: 'rotated' })

    expect(client.currentLogin).toMatchObject({ userId: 'fake-user-id', authToken: 'rotated', username: 'fake-username' })
  })

  it('drops the login result holding the superseded token', async () => {
    const client = await loggedInClient()
    answerDdpLoginWith(client, { id: 'fake-user-id', token: 'rotated' })

    await client.resume({ token: 'rotated' })

    expect(client.currentLogin!.result).toBeNull()
  })

  it('knows neither the username nor the result when there was no previous login', async () => {
    const client = await resumedClient()

    expect(client.currentLogin).toMatchObject({ username: null, result: null })
  })

  it('rejects and leaves the held login untouched when the realtime login fails', async () => {
    const client = await loggedInClient()
    const heldLogin = client.currentLogin
    jest.spyOn(client.driver, 'login').mockRejectedValue(new Error('realtime login failed'))

    await expect(client.resume({ token: 'rotated' })).rejects.toThrow('realtime login failed')

    expect(client.currentLogin).toBe(heldLogin)
    expect(client.currentLogin).toMatchObject({ userId: 'fake-user-id', authToken: 'fake-token' })
  })

  it('replaces the login when resuming as another user', async () => {
    const client = await loggedInClient()
    answerDdpLoginWith(client, { id: 'other-id', token: 'other-token' })

    await client.resume({ token: 'other-token' })

    expect(client.currentLogin).toMatchObject({
      username: null,
      userId: 'other-id',
      authToken: 'other-token',
      result: null
    })
  })
})

describe('client.logout', () => {
  const loggedOutClient = async () => {
    const restClient = new FakeClient()
    const client = createClient(restClient)
    client.resumeLogin({ userId: 'fake-user-id', authToken: 'fake-token' })

    const pending = client.logout()
    restClient.lastRequest().resolve({ status: 200, data: {} })
    await pending

    return { client, restClient }
  }

  it('clears the REST auth headers', async () => {
    const { client } = await loggedOutClient()

    expect(client.client.headers).not.toHaveProperty('X-Auth-Token')
  })

  it('reports itself logged out', async () => {
    const { client } = await loggedOutClient()

    expect(client.loggedIn()).toBe(false)
  })

  it('still reaches the REST client with the Endpoint after logout', async () => {
    const { client, restClient } = await loggedOutClient()

    const pending = client.get('me', {})
    restClient.lastRequest().resolve({ status: 200, data: { success: true } })
    await pending

    expect(restClient.lastRequest().endpoint).toBe('me')
  })
})

describe('client.logger', () => {
  it('is the logger the client was handed', () => {
    const logger = createSilentLogger()

    expect(new RocketChatClient({ host: 'localhost:3000', logger }).logger).toBe(logger)
  })

  it('falls back to the module logger when the client is handed none', () => {
    expect(new RocketChatClient({ host: 'localhost:3000' }).logger).toBe(moduleLogger)
  })
})

describe('client.url', () => {
  it('resolves to the driver host', async () => {
    expect(await createClient().url).toBe('localhost:3000')
  })

  it('drops the scheme from the configured host', async () => {
    const client = new RocketChatClient({ host: 'https://localhost:3000', logger: createSilentLogger() })

    expect(await client.url).toBe('localhost:3000')
  })
})

describe('client.driver.config', () => {
  it('carries config options the client does not recognise', () => {
    const client = new RocketChatClient({
      host: 'localhost:3000',
      logger: createSilentLogger(),
      unknownOption: 'unknown-value'
    })

    expect(client.driver.config).toMatchObject({ unknownOption: 'unknown-value' })
  })
})
