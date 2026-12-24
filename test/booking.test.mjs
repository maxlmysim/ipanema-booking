import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import pg from 'pg'
import { app } from '../app.mjs'
import { deliver } from '../delivery.mjs'

const schemaSQL = await readFile(new URL('../schema.sql', import.meta.url), 'utf8')
const user = (n = 1) => ({
  first: 'Анна',
  last: 'Соколова',
  phone: '+7999000000' + n,
  code: '0000',
})
const schedule = {
  owner: user().phone,
  days: [1, 2, 3, 4, 5, 6, 7],
  times: ['09:30', '16:00'],
  capacity: 1,
}
const login = (n) => ({ phone: user(n).phone, code: '0000' })

async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return 'http://127.0.0.1:' + server.address().port
}

async function setup(t) {
  const schema = 'test_' + crypto.randomUUID().replaceAll('-', '')
  const connectionString = process.env.DATABASE_URL
  assert.ok(connectionString)
  const root = new pg.Client({ connectionString })
  await root.connect()
  await root.query('CREATE SCHEMA ' + schema)
  const db = new pg.Pool({ connectionString, options: '-c search_path=' + schema })
  t.after(async () => {
    await db.end()
    await root.query('DROP SCHEMA ' + schema + ' CASCADE')
    await root.end()
  })
  await db.query(schemaSQL)
  const url = await listen(t, app(db))
  async function postOrGet(path, data, cookie = '') {
    const res = await fetch(url + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
    return {
      status: res.status,
      body: await res.json(),
      cookie: res.headers.get('set-cookie')?.split(';')[0],
    }
  }
  async function send(path, data, cookie) {
    if (path === 'book') {
      const { code, ...request } = data
      const challenge = await postOrGet('booking-code', request)
      if (challenge.status !== 200) return challenge
      data = { ...request, code, requestId: challenge.body.requestId }
    }
    return postOrGet(path, data, cookie)
  }
  async function ok(...args) {
    const res = await send(...args)
    assert.equal(res.status, 200, args[0] + ' ' + JSON.stringify(res.body))
    return res
  }
  async function publish(n = 1, capacity = 1) {
    const { cookie } = await ok('register', user(n))
    const {
      body: { slug },
    } = await ok('schedule', { ...schedule, capacity, owner: user(n).phone }, cookie)
    const {
      body: { slots },
    } = await ok('calendar/' + slug)
    const { date, time } = slots.find((s) => s.time === '09:30' && s.date !== slots[0].date)
    return { slug, cookie, book: { slug, date, time, ...user(3) } }
  }
  return { db, send, ok, publish, postOrGet }
}

test('Запрос кода не занимает место. Подтверждение привязано к номеру и одноразовое', async (t) => {
  const { db, publish, postOrGet } = await setup(t)
  const { book } = await publish()
  const { code, ...form } = book
  assert.equal((await postOrGet('book', book)).status, 400)
  assert.equal((await postOrGet('booking-code', { ...form, phone: '123' })).status, 400)
  const challenge = await postOrGet('booking-code', form)
  assert.equal(challenge.status, 200)
  assert.equal(challenge.cookie, undefined)
  const { requestId } = challenge.body
  assert.ok(requestId)
  const confirm = { ...form, code, requestId }
  assert.equal((await postOrGet('book', { ...confirm, code: '1234' })).status, 400)
  assert.equal((await postOrGet('book', { ...confirm, phone: user(4).phone })).status, 400)
  assert.equal((await db.query('SELECT * FROM bookings')).rowCount, 0)
  assert.equal((await db.query('SELECT * FROM outbox')).rowCount, 0)
  assert.equal((await postOrGet('book', confirm)).status, 200)
  assert.equal((await postOrGet('book', { ...confirm, time: '16:00' })).status, 400)
})

test('Вход по телефону, разные роли, выход отзывает сессию', async (t) => {
  const { send, ok } = await setup(t)
  assert.equal((await send('register', { ...user(), code: '1234' })).status, 400)
  assert.equal((await send('register', { ...user(), last: ' ' })).status, 400)
  const { cookie } = await ok('register', { ...user(), business: 'Линия' })
  assert.equal((await send('register', { ...user(), phone: '8 (999) 000-00-01' })).status, 409)
  assert.equal((await send('admin/login', { ...login(1), code: 0 })).status, 400)
  const res = await ok('admin/login', { phone: '8 (999) 000-00-01', code: '0000' })
  assert.equal((await ok('admin', undefined, res.cookie)).body.business, 'Линия')
  assert.equal((await send('schedule', schedule)).status, 401)
  assert.equal((await send('client', undefined, cookie)).status, 401)
  await ok('admin/logout', {}, cookie)
  assert.equal((await send('admin', undefined, cookie)).status, 401)
})

test('Публикация, исключение пересечений, прошедших и вымышленных сеансов', async (t) => {
  const { publish, ok, send } = await setup(t)
  const { slug, cookie, book } = await publish()
  for (const patch of [
    { days: [] },
    { times: ['10:00', '10:30'] },
    { times: ['24:00'] },
    { capacity: 1.5 },
    { capacity: 0 },
  ])
    assert.equal((await send('schedule', { ...schedule, ...patch }, cookie)).status, 400)
  for (const patch of [
    { time: '09:45' },
    { date: '2001-01-01' },
    { date: '2099-12-01' },
    { date: '2027-02-31' },
    { phone: '1' },
    { code: '0001' },
    { first: '' },
  ])
    assert.equal((await send('book', { ...book, ...patch })).status, 400)
  const day = new Date(book.date).getUTCDay() || 7
  const days = [day === 7 ? 1 : day + 1]
  assert.equal((await ok('schedule', { ...schedule, days }, cookie)).body.slug, slug)
  assert.equal((await send('book', book)).status, 400)
  const cal = (await ok('calendar/' + slug)).body
  assert.ok(cal.slots.length > 0)
  assert.ok(cal.slots.every((s) => (new Date(s.date).getUTCDay() || 7) === days[0]))
  assert.ok(!JSON.stringify(cal).includes(user().phone))
})

test('Двенадцать запросов на два места, дубли и изменение лимита', async (t) => {
  const { publish, ok, send } = await setup(t)
  const { slug, cookie, book } = await publish(1, 2)
  const first = await ok('book', book)
  assert.equal((await send('book', { ...book, phone: '8 (999) 000-00-03' })).status, 409)
  const responses = await Promise.all(
    Array.from({ length: 11 }, (_, i) =>
      send('book', { ...book, phone: '+799955500' + String(i).padStart(2, '0') }),
    ),
  )
  assert.equal(responses.filter((r) => r.status === 200).length, 1)
  assert.equal(responses.filter((r) => r.status === 409).length, 10)
  assert.equal((await send('schedule', schedule, cookie)).status, 409)
  const visibleSlot = async () =>
    (await ok('calendar/' + slug)).body.slots.find(
      (s) => s.date === book.date && s.time === book.time,
    )
  assert.equal(await visibleSlot(), undefined)
  await ok('cancel', { id: first.body.id }, first.cookie)
  assert.equal((await visibleSlot()).left, 1)
  await ok('book', book)
  assert.equal(await visibleSlot(), undefined)
})

test('Полный календарь скрывает занятые даты и показывает освободившийся час', async (t) => {
  const { publish, ok, send } = await setup(t)
  const { slug, cookie } = await publish()
  await ok('schedule', { ...schedule, days: [5], times: ['11:15'] }, cookie)
  const available = async () => (await ok('calendar/' + slug)).body.slots
  const initial = await available()
  assert.ok(initial.length >= 3)
  const bookings = []
  for (const { date, time } of initial) {
    bookings.push(await ok('book', { ...user(3), slug, date, time }))
  }
  assert.deepEqual(await available(), [])
  const { date, time } = initial[1]
  const another = { ...user(4), slug, date, time }
  assert.equal((await send('book', another)).status, 409)
  await ok('cancel', { id: bookings[1].body.id }, bookings[1].cookie)
  assert.deepEqual(await available(), [{ date, time, left: 1 }])
  await ok('book', another)
  assert.deepEqual(await available(), [])
})

test('Один кабинет после повторного входа, два календаря, отмена только своей записи', async (t) => {
  const { publish, ok, send } = await setup(t)
  const a = await publish(),
    b = await publish(2)
  assert.notEqual(a.slug, b.slug)
  const first = await ok('book', a.book)
  const second = await ok('book', { ...b.book, time: '16:00' })
  await ok('client/logout', {}, second.cookie)
  assert.equal((await send('client', undefined, second.cookie)).status, 401)
  assert.equal((await send('client/login', { ...login(3), code: '1000' })).status, 400)
  const { cookie } = await ok('client/login', login(3))
  const ids = async () =>
    (await ok('client', undefined, cookie)).body.bookings.map((b) => b.id).sort()
  assert.deepEqual(await ids(), [first.body.id, second.body.id].sort())
  const other = await ok('book', { ...b.book, ...user(4) })
  assert.equal((await send('cancel', { id: first.body.id }, other.cookie)).status, 404)
  assert.equal((await send('book', { ...a.book, ...user(4) })).status, 409)
  await ok('cancel', { id: first.body.id }, cookie)
  await ok('book', { ...a.book, ...user(4) })
  assert.deepEqual(await ids(), [second.body.id])
})

test('При гонке правки расписания и записи успешна ровно одна операция', async (t) => {
  const { publish, send } = await setup(t)
  const { cookie, book } = await publish()
  const results = await Promise.all([
    send('book', book),
    send('schedule', { ...schedule, times: ['16:00'] }, cookie),
  ])
  assert.deepEqual(results.map((r) => r.status).sort(), [
    200,
    results[0].status === 200 ? 409 : 400,
  ])
})

test('Сбой webhook, повтор после перезапуска, нет лишних событий', async (t) => {
  const { db, publish, ok, send } = await setup(t)
  const { book, cookie } = await publish()
  const events = []
  const endpoint = await listen(
    t,
    createServer(async (req, res) => {
      let body = ''
      for await (const part of req) body += part
      events.push({ method: req.method, data: JSON.parse(body) })
      res.writeHead(events.length === 1 ? 503 : 204).end()
    }),
  )
  const created = await ok('book', book)
  assert.equal((await send('book', book)).status, 409)
  await deliver(db, endpoint)
  assert.equal(events.length, 1)
  assert.equal(events[0].method, 'POST')
  assert.equal(events[0].data.bookingId, created.body.id)
  assert.equal(events[0].data.phone, book.phone)
  assert.equal(events[0].data.time, '09:30')
  assert.equal(events[0].data.minutes, 60)
  assert.equal((await ok('admin', undefined, cookie)).body.bookings[0].delivered, false)
  await db.query('UPDATE outbox SET due=now()')
  const fresh = await import('../delivery.mjs?restart')
  await fresh.deliver(db, endpoint)
  await fresh.deliver(db, endpoint)
  assert.equal(events.length, 2)
  assert.deepEqual(events[0], events[1])
  assert.equal((await ok('admin', undefined, cookie)).body.bookings[0].delivered, true)
})

test('Публичный календарь с названием бизнеса скрывает имя, фамилию и номер', async (t) => {
  const { ok } = await setup(t)
  const { cookie } = await ok('register', { ...user(), business: 'Линия' })
  const {
    body: { slug },
  } = await ok('schedule', schedule, cookie)
  const { body } = await ok('calendar/' + slug)
  assert.equal(body.title, 'Линия')
  for (const field of [user().first, user().last, user().phone])
    assert.ok(!JSON.stringify(body).includes(field))
})

test('Старая вкладка не изменяет календарь нового владельца сессии', async (t) => {
  const { publish, send, ok } = await setup(t)
  const { cookie } = await publish(2)
  assert.equal((await send('schedule', { ...schedule, capacity: 10 }, cookie)).status, 409)
  assert.equal((await ok('admin', undefined, cookie)).body.schedule.capacity, 1)
})

test('Нельзя убрать и заменить ещё не завершившийся сеанс', async (t) => {
  const { publish, send, db, ok } = await setup(t)
  const { cookie, book } = await publish()
  await ok('book', book)
  const {
    rows: [row],
  } = await db.query(`UPDATE bookings
    SET starts=date_trunc('minute',now() AT TIME ZONE 'Europe/Moscow') - interval '20 minutes'
    RETURNING to_char(starts+interval '30 minutes','HH24:MI') AS replacement`)
  const times = [row.replacement > '23:00' ? '09:00' : row.replacement]
  assert.equal((await send('schedule', { ...schedule, times }, cookie)).status, 409)
})

test('Ошибка записи события откатывает бронь и не занимает место', async (t) => {
  const { db, publish, send, ok } = await setup(t)
  const { book } = await publish()
  await db.query('ALTER TABLE outbox ADD CONSTRAINT unavailable CHECK (false)')
  assert.equal((await send('book', book)).status, 500)
  assert.equal((await db.query('SELECT * FROM bookings')).rowCount, 0)
  await db.query('ALTER TABLE outbox DROP CONSTRAINT unavailable')
  await ok('book', book)
  assert.equal((await db.query('SELECT * FROM outbox')).rowCount, 1)
})
