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

