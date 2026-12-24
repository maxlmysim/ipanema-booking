export function check(value, message, status = 400) {
  if (!value) throw Object.assign(new Error(message), { status })
}

export function name(value, max = 60) {
  check(
    typeof value === 'string' && value.trim() && value.trim().length <= max,
    'Проверьте имя и фамилию.',
  )
  return value.trim()
}

export function verify({ phone, code }) {
  check(code === '0000', 'Введите тестовый код 0000.')
  return normalizePhone(phone)
}

export function normalizePhone(phone) {
  check(typeof phone === 'string' && /^\+?[\d\s()-]+$/.test(phone), 'Проверьте номер телефона.')
  let digits = phone.replace(/\D/g, '')
  if (digits.length === 10 && !phone.startsWith('+')) digits = '7' + digits
  if (digits.length === 11 && digits[0] === '8' && !phone.startsWith('+'))
    digits = '7' + digits.slice(1)
  check(/^[1-9]\d{9,14}$/.test(digits), 'Введите телефон с кодом страны.')
  return '+' + digits
}

export function template({ days, times, capacity }) {
  check(
    Array.isArray(days) &&
      days.length &&
      days.length <= 7 &&
      days.every((n) => Number.isInteger(n) && n >= 1 && n <= 7),
    'Выберите рабочие дни.',
  )
  check(
    Number.isInteger(capacity) && capacity >= 1 && capacity <= 1000,
    'Укажите от 1 до 1000 мест.',
  )
  check(
    Array.isArray(times) &&
      times.length &&
      times.length <= 24 &&
      times.every((t) => typeof t === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)),
    'Укажите время начала.',
  )
  times.sort()
  const minutes = times.map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)))
  check(
    minutes.every((n, i) => n <= 1380 && (!i || n - minutes[i - 1] >= 60)),
    'Между началами нужен минимум час. Последнее начало в 23:00.',
  )
  return { days: [...new Set(days)].sort(), times, capacity }
}

export const localNow = "clock_timestamp() AT TIME ZONE 'Europe/Moscow'"
export const stamp = "to_char(starts,'YYYY-MM-DD') AS date, to_char(starts,'HH24:MI') AS time"
export const title = "coalesce(nullif(business,''), admins.first || ' ' || admins.last) AS title"

// UTC используется только для арифметики календарных дат, независимо от зоны процесса.
export async function slots(db, slug, schedule) {
  const {
    rows: [{ now }],
  } = await db.query(`SELECT to_char(${localNow},'YYYY-MM-DD HH24:MI') AS now`)
  const { rows } = await db.query(
    `
    SELECT ${stamp}, count(*)::int AS used FROM bookings
    WHERE slug=$1 AND cancelled IS NULL AND starts>$2::timestamp GROUP BY starts`,
    [slug, now],
  )
  const counts = new Map(rows.map((r) => [r.date + ' ' + r.time, r.used]))
  const result = []
  const cursor = new Date(now.slice(0, 10))
  for (let i = 0; i < 28; i++, cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    if (!schedule.days.includes(cursor.getUTCDay() || 7)) continue
    const date = cursor.toISOString().slice(0, 10)
    for (const time of schedule.times) {
      const key = date + ' ' + time
      if (key > now) result.push({ date, time, left: schedule.capacity - (counts.get(key) || 0) })
    }
  }
  return result
}

export async function publish(db, phone, data) {
  check(phone === data.owner, 'Аккаунт изменился. Обновите страницу перед сохранением.', 409)
  const next = template(data)
  const {
    rows: [admin],
  } = await db.query('SELECT slug FROM admins WHERE phone=$1 FOR UPDATE', [phone])
  const slug = admin.slug || crypto.randomUUID()
  const { rows } = await db.query(
    `
    SELECT 1 FROM bookings WHERE slug=$1 AND cancelled IS NULL AND starts+interval '60 minutes'>${localNow}
    GROUP BY starts HAVING count(*)>$2 OR NOT (extract(isodow FROM starts)=ANY($3::int[]))
      OR NOT (to_char(starts,'HH24:MI')=ANY($4::text[])) LIMIT 1`,
    [slug, next.capacity, next.days, next.times],
  )
  check(
    !rows.length,
    'Уже есть записи на это время. Сохраните занятые часы, дни и нужное число мест.',
    409,
  )
  await db.query('UPDATE admins SET slug=$1,schedule=$2 WHERE phone=$3', [slug, next, phone])
  return { slug }
}

export async function book(db, data, phone) {
  const { slug, date, time } = data
  const first = name(data.first),
    last = name(data.last)
  check(
    [slug, date, time].every((v) => typeof v === 'string'),
    'Выберите время.',
  )
  // После ожидания блокировки следующий запрос увидит подтверждённые изменения.
  const {
    rows: [admin],
  } = await db.query(`SELECT schedule,${title} FROM admins WHERE slug=$1 FOR UPDATE`, [slug])
  check(admin, 'Календарь не найден.', 404)
  const slot = (await slots(db, slug, admin.schedule)).find(
    (s) => s.date === date && s.time === time,
  )
  check(slot, 'Время больше недоступно. Выберите другое.')
  check(slot.left > 0, 'Все места уже заняты. Выберите другое время.', 409)
  const {
    rows: [created],
  } = await db.query(
    `
    INSERT INTO bookings(slug,starts,phone,first,last)
    SELECT $1,$2::timestamp,$3,$4,$5 WHERE $2::timestamp>${localNow}
    ON CONFLICT DO NOTHING RETURNING id`,
    [slug, date + ' ' + time, phone, first, last],
  )
  check(created, 'Проверьте свои записи. Повторно занять это время нельзя.', 409)
  const event = {
    type: 'booking.created',
    bookingId: created.id,
    slug,
    business: admin.title,
    date,
    time,
    timezone: 'Europe/Moscow',
    minutes: 60,
    first,
    last,
    phone,
  }
  await db.query('INSERT INTO outbox(booking_id,payload) VALUES ($1,$2)', [created.id, event])
  return created
}

export async function cancel(db, phone, id) {
  check(
    typeof id === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id),
    'Проверьте номер записи.',
  )
  await db.query(
    `SELECT slug FROM admins WHERE slug=(
    SELECT slug FROM bookings WHERE id=$1 AND phone=$2) FOR UPDATE`,
    [id, phone],
  )
  const result = await db.query(
    `UPDATE bookings SET cancelled=now()
    WHERE id=$1 AND phone=$2 AND cancelled IS NULL AND starts>${localNow}`,
    [id, phone],
  )
  check(result.rowCount, 'Запись не найдена или уже началась.', 404)
  return { id }
}
