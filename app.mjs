import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import {
  check,
  name,
  verify,
  normalizePhone,
  slots,
  publish,
  book,
  cancel,
  title,
  stamp,
  localNow,
} from './calendar.mjs'

const assets = {
  'index.html': 'text/html',
  'app.js': 'text/javascript',
  'main.css': 'text/css',
  'dance.svg': 'image/svg+xml',
}

async function body(req) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json', 'Ожидается JSON.', 415)
  let raw = ''
  req.setEncoding('utf8')
  for await (const part of req) {
    raw += part
    check(raw.length < 16384, 'Слишком большой запрос.', 413)
  }
  let data
  try {
    data = JSON.parse(raw)
  } catch {}
  check(data && typeof data === 'object' && !Array.isArray(data), 'Проверьте данные.')
  return data
}

async function api(db, route, data, cookies, headers) {
  const token = (role) =>
    cookies
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(role + '='))
      ?.slice(role.length + 1)
  function cookie(role, value) {
    headers['Set-Cookie'] =
      role + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (value ? 604800 : 0)
  }
  async function login(role, phone) {
    const {
      rows: [row],
    } = await db.query('INSERT INTO sessions(role,phone) VALUES ($1,$2) RETURNING token', [
      role,
      phone,
    ])
    cookie(role, row.token)
  }
  async function current(role) {
    const {
      rows: [session],
    } = await db.query('SELECT phone FROM sessions WHERE token=$1 AND role=$2 AND expires>now()', [
      token(role),
      role,
    ])
    check(session, 'Войдите по номеру телефона.', 401)
    return session.phone
  }

  if (route.startsWith('GET /api/calendar/')) {
    const slug = route.slice('GET /api/calendar/'.length)
    const {
      rows: [admin],
    } = await db.query(`SELECT ${title},schedule FROM admins WHERE slug=$1 FOR SHARE`, [slug])
    check(admin, 'Календарь не найден.', 404)
    return {
      title: admin.title,
      capacity: admin.schedule.capacity,
      slots: (await slots(db, slug, admin.schedule)).filter((slot) => slot.left > 0),
    }
  }
  switch (route) {
    case 'POST /api/register': {
      const phone = verify(data)
      const business = data.business ? name(data.business, 90) : ''
      const result = await db.query(
        `INSERT INTO admins(phone,first,last,business)
        VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
        [phone, name(data.first), name(data.last), business],
      )
      check(result.rowCount, 'Номер уже зарегистрирован. Выберите «Войти».', 409)
      await login('admin', phone)
      return {}
    }
    case 'POST /api/admin/login':
    case 'POST /api/client/login': {
      const phone = verify(data)
      const admin = route.includes('/admin/')
      const found = await db.query(
        admin
          ? 'SELECT 1 FROM admins WHERE phone=$1'
          : 'SELECT 1 FROM bookings WHERE phone=$1 LIMIT 1',
        [phone],
      )
      check(
        found.rowCount,
        admin ? 'Сначала зарегистрируйтесь.' : 'На этот номер ещё не было записей.',
        404,
      )
      await login(admin ? 'admin' : 'client', phone)
      return {}
    }
    case 'POST /api/admin/logout':
    case 'POST /api/client/logout': {
      const role = route.includes('/admin/') ? 'admin' : 'client'
      await db.query('DELETE FROM sessions WHERE token=$1 AND role=$2', [token(role), role])
      cookie(role, '')
      return {}
    }
    case 'GET /api/admin': {
      const phone = await current('admin')
      const {
        rows: [admin],
      } = await db.query('SELECT * FROM admins WHERE phone=$1 FOR SHARE', [phone])
      const { rows: bookings } = await db.query(
        `
        SELECT id, first, last, phone, ${stamp}, delivered IS NOT NULL AS delivered
        FROM bookings JOIN outbox ON id=booking_id
        WHERE slug=$1 AND cancelled IS NULL AND starts+interval '60 minutes'>${localNow} ORDER BY starts`,
        [admin.slug],
      )
      return { ...admin, bookings }
    }
    case 'GET /api/client': {
      const phone = await current('client')
      const { rows: bookings } = await db.query(
        `
        SELECT id, slug, ${title}, ${stamp}, starts>${localNow} AS upcoming
        FROM bookings JOIN admins USING(slug)
        WHERE bookings.phone=$1 AND cancelled IS NULL ORDER BY starts`,
        [phone],
      )
      return { phone, bookings }
    }
    case 'POST /api/schedule':
      return publish(db, await current('admin'), data)
    case 'POST /api/booking-code': {
      name(data.first)
      name(data.last)
      const phone = normalizePhone(data.phone)
      // Тестовая выдача кода. СМС-провайдер не подключён.
      await db.query('DELETE FROM booking_codes WHERE expires<=now()')
      const {
        rows: [challenge],
      } = await db.query('INSERT INTO booking_codes(phone) VALUES ($1) RETURNING id', [phone])
      return { requestId: challenge.id }
    }
    case 'POST /api/book': {
      const phone = verify(data)
      const challenge = await db.query(
        'DELETE FROM booking_codes WHERE id=$1 AND phone=$2 AND expires>now()',
        [data.requestId, phone],
      )
      check(challenge.rowCount, 'Запросите новый код для этого номера.')
      const result = await book(db, data, phone)
      await login('client', phone)
      return result
    }
    case 'POST /api/cancel':
      return cancel(db, await current('client'), data.id)
    default:
      check(false, 'Страница не найдена.', 404)
  }
}

async function transaction(pool, ...args) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const result = await api(db, ...args)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}

export function app(pool) {
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
    try {
      const path = req.url.split('?')[0]
      if (!path.startsWith('/api/')) {
        const file = /^\/(admin|client|c\/[\w-]+)?$/.test(path) ? 'index.html' : path.slice(1)
        check(Object.hasOwn(assets, file), 'Страница не найдена.', 404)
        const content = await readFile(new URL('./public/' + file, import.meta.url))
        res.writeHead(200, { 'Content-Type': assets[file] + '; charset=utf-8' }).end(content)
        return
      }
      const data = req.method === 'POST' ? await body(req) : {}
      const headers = { 'Content-Type': 'application/json' }
      const result = await transaction(
        pool,
        req.method + ' ' + path,
        data,
        req.headers.cookie || '',
        headers,
      )
      res.writeHead(200, headers).end(JSON.stringify(result))
    } catch (error) {
      if (!error.status) console.error(error.code || error.name, req.method)
      res.writeHead(error.status || 500, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          error: error.status ? error.message : 'Не удалось обработать запрос. Попробуйте ещё раз.',
        }),
      )
    }
  })
}
