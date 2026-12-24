const main = document.querySelector('main')
const path = location.pathname
const $ = (selector) => document.querySelector(selector)
const icons = {
  calendar:
    'M6 4h12a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3M8 2v4m8-4v4M3 10h18',
  arrow: 'M5 19 19 5M6 5h13v13',
  next: 'M5 12h14m-6-6 6 6-6 6',
  prev: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  people:
    'M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1M17 5a4 4 0 0 1 0 7m1 3q4 1 4 5',
  check: 'M4 13l5 5L20 6',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
  copy: 'M9 9h12v12H9zM15 5V3H3v12h2',
}
const icon = (key) =>
  `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[key]}"/></svg>`
document.querySelectorAll('[data-icon]').forEach((n) => (n.outerHTML = icon(n.dataset.icon)))
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const dateText = (date, options = { day: 'numeric', month: 'long' }) =>
  new Date(date).toLocaleDateString('ru-RU', { timeZone: 'UTC', ...options })
const end = (time) => String(+time.slice(0, 2) + 1).padStart(2, '0') + time.slice(2)
const range = (time) => time + ' – ' + end(time)
const formError = '<div role="alert"></div>'
const primary = (label) => `<button class="primary">${label} ${icon('next')}</button>`
let timeout
function notice(msg) {
  clearTimeout(timeout)
  $('#notice').textContent = msg
  timeout = setTimeout(() => ($('#notice').textContent = ''), 4000)
}
async function request(endpoint, data) {
  const response = await fetch(
    '/api/' + endpoint,
    data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }
      : {},
  )
  const json = await response.json()
  if (!response.ok) throw Object.assign(new Error(json.error), { status: response.status })
  return json
}
function failure(err) {
  const msg = err.status ? err.message : 'Нет связи с сервером. Обновите страницу.'
  if ($('main [role=alert]')) $('main [role=alert]').textContent = msg
  else notice(msg)
}
function submit(handler) {
  const form = $('main form')
  form.onsubmit = async (e) => {
    e.preventDefault()
    const btn = form.querySelector('button.primary')
    btn.disabled = true
    form.querySelector('[role=alert]').textContent = ''
    try {
      await handler(Object.fromEntries(new FormData(form)))
    } catch (err) {
      failure(err)
    } finally {
      btn.disabled = false
    }
  }
}
function fields(full = false, business = false) {
  const phone =
    '<label>Телефон<input type="tel" name="phone" autocomplete="tel" required maxlength="26" placeholder="+7 999 123-45-67"></label>'
  const booking = full && !business
  return `${
    full
      ? `<div class="pair">
    <label>Имя<input name="first" autocomplete="given-name" required maxlength="60" placeholder="Анна"></label>
    <label>Фамилия<input name="last" autocomplete="family-name" required maxlength="60" placeholder="Орлова"></label></div>`
      : ''
  }
    ${business ? '<label>Название бизнеса <small>необязательно</small><input name="business" maxlength="90" autocomplete="organization" placeholder="Например, студия танцев"></label>' : ''}
    ${
      booking
        ? phone
        : `<div class="pair auth">
      ${phone}
      <label>Код из СМС<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="4" required placeholder="••••"></label>
    </div>
    <small>Для теста введите <b>0000</b>. СМС не отправляется.</small>`
    }`
}

const slug = path.split('/')[2] || 'demo'
let calendar,
  dates,
  date,
  time,
  offset = 0,
  draft = {}
const back = () =>
  '<button type="button" class="link" id="back">' + icon('prev') + ' Назад</button>'
function step(title, html) {
  $('#steps').innerHTML = `<h2 tabindex="-1">${title}</h2>${html}`
}
async function loadCalendar(refresh = false) {
  const previous = calendar
  const fresh = await request('calendar/' + slug)
  // Пока шёл запрос, пользователь мог перейти к форме или уже получить новые данные.
  if (
    refresh &&
    (previous !== calendar ||
      !$('#steps [data-picker]') ||
      JSON.stringify(fresh) === JSON.stringify(previous))
  )
    return
  const selected = refresh && time
  calendar = fresh
  document.title = calendar.title + ' — Легко'
  const { title, capacity, slots } = calendar
  dates = [...new Set(slots.map((s) => s.date))]
  const keep = selected && slots.some((s) => s.date === date && s.time === selected)
  if (!dates.includes(date)) date = dates[0]
  offset = Math.floor(Math.max(0, dates.indexOf(date)) / 7) * 7
  main.innerHTML = `<div class="layout">
    <aside class="card">
      ${slug === 'demo' ? '<img src="/dance.svg" width="420" height="268" alt="">' : '<div class="cover">' + icon('calendar') + '</div>'}
      <section>
        <div class="kicker">Онлайн-запись</div>
        <h1>${esc(title)}</h1>
        <div class="facts">
          <div>${icon('clock')}60 минут</div>
          <div>${icon('people')}${capacity === 1 ? 'Индивидуально' : 'Группа до ' + capacity + ' чел.'}</div>
          <div>${icon('globe')}Москва (UTC+3)</div>
        </div>
      </section>
    </aside>
    <section class="card" id="steps"></section>
  </div>`
  pick()
  if (keep) selectTime(selected)
  else if (selected) notice('Выбранное время больше недоступно.')
}
function pick() {
  time = null
  if (!date)
    return step(
      'Нет свободных мест',
      '<p data-picker>На ближайшие 28 дней свободного времени нет. Проверьте расписание позже.</p>',
    )
  const shown = dates.slice(offset, offset + 7)
  const month = (d) => dateText(d, { month: 'long', year: 'numeric' }).replace(' г.', '')
  const last = month(shown.at(-1)),
    first = month(shown[0])
  const caption =
    first === last
      ? first
      : (shown[0].slice(0, 4) === shown.at(-1).slice(0, 4) ? first.split(' ')[0] : first) +
        ' – ' +
        last
  const slots = calendar.slots.filter((s) => s.date === date)
  step(
    'Выберите дату и время',
    `
    <div class="row period" data-picker><h3>${caption}</h3>
      <div class="arrows">
        <button id="prev" aria-label="Предыдущие даты" ${offset ? '' : 'disabled'}>${icon('prev')}</button>
        <button id="next" aria-label="Следующие даты" ${offset + 7 >= dates.length ? 'disabled' : ''}>${icon('right')}</button>
      </div>
    </div>
    <div class="dates">${shown
      .map(
        (d) => `<button data-date="${d}" aria-label="${dateText(d)}" aria-pressed="${d === date}">
        <span>${dateText(d, { weekday: 'short' })}</span>${Number(d.slice(8))}</button>`,
      )
      .join('')}</div>
    <div class="row available"><h3>Время начала</h3><small>28 дней вперёд · МСК</small></div>
    <div class="times">${slots
      .map(
        (s) => `<button data-time="${s.time}" aria-pressed="false">
        ${s.time}<span>${calendar.capacity === 1 ? 'Свободно' : 'Свободно ' + s.left}</span></button>`,
      )
      .join('')}</div>
    <div class="row actions"><div id="selection" aria-live="polite"></div>${primary('Продолжить')}</div>`,
  )
  const selectDate = (d) => {
    date = d
    pick()
    $('[aria-pressed=true]').focus({ preventScroll: true })
  }
  $('#prev').onclick = () => selectDate(dates[(offset -= 7)])
  $('#next').onclick = () => selectDate(dates[(offset += 7)])
  document
    .querySelectorAll('[data-date]')
    .forEach((b) => (b.onclick = () => selectDate(b.dataset.date)))
  $('#steps .primary').disabled = true
  $('#steps .primary').onclick = bookingForm
  document.querySelectorAll('[data-time]').forEach((b) => {
    b.onclick = () => selectTime(b.dataset.time)
  })
}
function selectTime(value) {
  time = value
  document
    .querySelectorAll('[data-time]')
    .forEach((n) => n.setAttribute('aria-pressed', String(n.dataset.time === time)))
  $('#selection').textContent = dateText(date) + ', ' + range(time)
  $('#steps .primary').disabled = false
}
let refreshing = false
async function refreshCalendar() {
  if (refreshing || document.hidden || !$('#steps [data-picker]')) return
  refreshing = true
  try {
    await loadCalendar(true)
  } catch {
    // Следующий цикл обновит данные. При бронировании сервер повторно проверит место.
  } finally {
    refreshing = false
  }
}
function bookingForm() {
  const details = `<p class="summary">${icon('calendar')} ${dateText(date)}, ${range(time)} МСК</p>`
  step(
    'Ваши данные',
    `${details}<form>${fields(true)}${formError}
    <div class="row actions">${back()}${primary('Записаться')}</div></form>`,
  )
  for (const key of ['first', 'last', 'phone']) {
    const input = $('input[name=' + key + ']')
    input.value = draft[key] || ''
    input.oninput = () => {
      draft[key] = input.value
    }
  }
  $('#back').onclick = () => {
    pick()
    refreshCalendar()
  }
  $('input').focus()
  submit(async (data) => {
    const form = $('main form')
    form.inert = true
    try {
      const { requestId } = await request('booking-code', data)
      confirmBooking(data, requestId, details)
    } finally {
      form.inert = false
    }
  })
}

function confirmBooking(data, requestId, details) {
  const dialog = $('#sms')
  const input = $('#sms input')
  const error = $('#sms [role=alert]')
  const repeat = $('#repeatCode')
  const buttons = dialog.querySelectorAll('button')
  $('#sms strong').textContent = data.phone
  error.textContent = ''
  input.value = ''
  input.oninput = () => {
    error.textContent = ''
  }
  $('#sms .dismiss').onclick = () => dialog.close()
  $('#editPhone').onclick = () => {
    dialog.close()
    $('main input[name=phone]').focus()
    $('main input[name=phone]').select()
  }
  dialog.oncancel = (e) => {
    if (input.readOnly) e.preventDefault()
  }
  async function run(action) {
    if (input.readOnly) return
    input.readOnly = true
    buttons.forEach((b) => (b.disabled = true))
    error.classList.remove('success')
    error.textContent = ''
    try {
      await action()
    } catch (e) {
      if (!dialog.open) return failure(e)
      error.textContent = e.status ? e.message : 'Нет связи с сервером. Попробуйте ещё раз.'
    } finally {
      input.readOnly = false
      buttons.forEach((b) => (b.disabled = false))
      if (dialog.open) {
        input.focus()
        input.select()
      }
    }
  }
  repeat.onclick = () =>
    run(async () => {
      const result = await request('booking-code', data)
      requestId = result.requestId
      input.value = ''
      error.classList.add('success')
      error.textContent = 'Код обновлён. Введите 0000.'
    })
  $('#sms form').onsubmit = (e) => {
    e.preventDefault()
    run(async () => {
      try {
        await request('book', { ...data, slug, date, time, requestId, code: input.value })
      } catch (e) {
        if (e.status === 409 || e.message.includes('недоступно')) {
          dialog.close()
          await loadCalendar()
          notice(e.message)
          return
        }
        throw e
      }
      dialog.close()
      draft = {}
      step(
        'Вы записаны!',
        `${details}<p>В личном кабинете можно проверить все записи и отменить занятие.</p>
      <div class="actions row"><a href="${path}">К расписанию</a><a href="/client" class="primary">Мои записи ${icon('next')}</a></div>`,
      )
      $('#steps h2').focus()
    })
  }
  dialog.showModal()
}
function access(role, register = false) {
  const admin = role === 'admin'
  const title = admin ? (register ? 'Создать календарь' : 'Вход для бизнеса') : 'Мои записи'
  main.innerHTML = `<section class="card narrow">
    <div class="kicker">${admin ? 'Для бизнеса' : 'Личный кабинет'}</div>
    <h1>${title}</h1>
    <p>${register ? 'Укажите свои данные, затем выберите дни и часы работы.' : admin ? 'Введите номер, на который зарегистрирован календарь.' : 'Введите номер телефона, который указали при записи.'}</p>
    <form>${fields(register, register)}${formError}
    ${primary(register ? 'Настроить расписание' : 'Войти')}</form>
    ${admin ? `<button id="switch" class="link">${register ? 'Уже есть календарь? Войти' : 'Зарегистрироваться'}</button>` : ''}
  </section>`
  if (admin) $('#switch').onclick = () => access(role, !register)
  submit(async (data) => {
    await request(register ? 'register' : role + '/login', data)
    await account(role)
  })
}
function heading(role, profile) {
  return `<div class="row heading"><div><div class="kicker">${esc(profile.phone)}</div>
    <h1>${role === 'admin' ? esc(profile.business || profile.first + ' ' + profile.last) : 'Мои записи'}</h1></div>
    <button id="logout">Выйти</button></div>`
}
function records(entries, admin = false) {
  return entries
    .map(
      (b) => `<article>
    <div><strong>${dateText(b.date, { day: 'numeric', month: 'long', year: 'numeric' })} · ${range(b.time)}</strong>
    <p>${admin ? esc(b.first + ' ' + b.last + ' · ' + b.phone) : `<a href="/c/${b.slug}">${esc(b.title)}</a>`}</p></div>
    ${
      admin
        ? `<small>${b.delivered ? 'Webhook доставлен' : 'Ожидает отправки'}</small>`
        : b.upcoming
          ? `<button data-cancel="${b.id}">Отменить</button>`
          : ''
    }
    </article>`,
    )
    .join('')
}
function myBookings(profile) {
  const upcoming = profile.bookings.filter((b) => b.upcoming)
  const past = profile.bookings.filter((b) => !b.upcoming).reverse()
  main.innerHTML = `<section class="card panel">${heading('client', profile)}
    <p>Время московское · 60 минут</p>
    ${records(upcoming) || '<p class="summary">У вас пока нет предстоящих записей.</p>'}
    ${past.length ? '<h3>Прошедшие</h3>' + records(past) : ''}
    <a class="link" href="/">Открыть демо-календарь ${icon('arrow')}</a></section>`
  document.querySelectorAll('[data-cancel]').forEach(
    (button) =>
      (button.onclick = () => {
        const item = upcoming.find((b) => b.id === button.dataset.cancel)
        const dialog = $('dialog')
        $('dialog p').textContent =
          item.title + ', ' + dateText(item.date) + ', ' + item.time + ' МСК'
        dialog.returnValue = ''
        dialog.onclose = async () => {
          if (dialog.returnValue !== 'cancel') return
          try {
            await request('cancel', { id: item.id })
            await account('client')
            notice('Запись отменена. Место снова доступно.')
          } catch (err) {
            failure(err)
          }
        }
        dialog.showModal()
      }),
  )
}
function settings(profile) {
  const { slug, schedule, bookings } = profile
  const { days, times, capacity } = schedule || {
    days: [1, 2, 3, 4, 5],
    times: ['10:00', '11:00', '12:00'],
    capacity: 1,
  }
  const link = location.origin + '/c/' + slug
  main.innerHTML = `<section class="card panel">
    ${heading('admin', profile)}
    ${
      slug
        ? `<div class="share"><h3>Ссылка для клиентов</h3>
      <div class="row"><a href="${link}">${link}</a><button type="button" id="copy">${icon('copy')}Копировать</button></div></div>`
        : ''
    }
    <h2>Расписание</h2>
    <p>Шаблон повторяется каждую неделю. Клиенты видят ближайшие 28 дней.</p>
    <form>
      <fieldset><legend>Рабочие дни</legend><div class="dates">
        ${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d, i) => `<button type="button" data-day="${i + 1}" aria-pressed="${days.includes(i + 1)}">${d}</button>`).join('')}
      </div></fieldset>
      <fieldset><legend>Время начала · МСК</legend>
        <small>Одинаковое для всех выбранных дней. Каждая запись длится 60 минут.</small>
        <div id="hours"></div><div class="add"><input type="time" aria-label="Новое время" max="23:00" value="13:00"><button type="button" id="add">+ Добавить время</button></div>
      </fieldset>
      <fieldset><legend>Формат записи</legend>
        <div class="pair"><label class="choice"><input type="radio" name="type" value="solo" ${capacity === 1 ? 'checked' : ''}>Индивидуальный</label>
        <label class="choice"><input type="radio" name="type" value="group" ${capacity > 1 ? 'checked' : ''}>Групповой</label></div>
        <label id="limit">Максимум участников<input name="capacity" type="number" min="2" max="1000" required value="${capacity > 1 ? capacity : 6}"></label>
      </fieldset>
      ${formError}${primary(slug ? 'Сохранить изменения' : 'Получить ссылку')}
    </form>
    ${
      slug
        ? `<div class="row actions"><h2>Ближайшие записи</h2><button id="refresh">Обновить</button></div>
      <div id="upcoming">${records(bookings, true) || '<p>Пока никто не записался.</p>'}</div>`
        : ''
    }
  </section>`
  if (slug) {
    $('#copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(link)
        notice('Ссылка скопирована')
      } catch {
        window.getSelection().selectAllChildren($('.share a'))
        notice('Скопируйте выделенную ссылку')
      }
    }
    $('#refresh').onclick = async () => {
      try {
        const fresh = await request('admin')
        if (fresh.phone !== profile.phone) return location.reload()
        $('#upcoming').innerHTML =
          records(fresh.bookings, true) || '<p>Пока никто не записался.</p>'
      } catch (e) {
        failure(e)
      }
    }
  }
  const format = () => {
    $('#limit').hidden = $('[value=solo]').checked
    $('#limit input').disabled = $('#limit').hidden
  }
  format()
  document.querySelectorAll('[name=type]').forEach((r) => (r.onchange = format))
  document
    .querySelectorAll('[data-day]')
    .forEach(
      (b) =>
        (b.onclick = () =>
          b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'))),
    )
  function hours() {
    $('#hours').innerHTML = times
      .map((h) => `<button type="button" aria-label="Убрать ${h}" data-hour="${h}">${h} ×</button>`)
      .join('')
    document.querySelectorAll('[data-hour]').forEach(
      (b) =>
        (b.onclick = () => {
          times.splice(times.indexOf(b.dataset.hour), 1)
          hours()
        }),
    )
  }
  hours()
  const input = $('.add input')
  function add() {
    const h = input.value
    if (!/^\d\d:\d\d$/.test(h) || h > '23:00') return notice('Введите время до 23:00 включительно')
    const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
    if (times.some((t) => Math.abs(minutes(t) - minutes(h)) < 60))
      return notice('Это время пересекается с другим занятием')
    times.push(h)
    times.sort()
    input.value = h < '22:01' ? end(h) : '09:00'
    hours()
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      add()
    }
  }
  $('#add').onclick = add
  submit(async (data) => {
    const days = Array.from(document.querySelectorAll('[data-day][aria-pressed=true]'), (b) =>
      Number(b.dataset.day),
    )
    await request('schedule', {
      owner: profile.phone,
      days,
      times,
      capacity: data.type === 'solo' ? 1 : Number(data.capacity),
    })
    await account('admin')
    window.scrollTo(0, 0)
    notice('Расписание сохранено')
  })
}
async function account(role) {
  try {
    const profile = await request(role)
    if (role === 'admin') settings(profile)
    else myBookings(profile)
    $('#logout').onclick = async () => {
      try {
        await request(role + '/logout', {})
        access(role)
      } catch (err) {
        failure(err)
      }
    }
  } catch (e) {
    if (e.status === 401) access(role, role === 'admin')
    else throw e
  }
}
try {
  if (path === '/admin' || path === '/client') await account(path.slice(1))
  else {
    await loadCalendar()
    setInterval(refreshCalendar, 15000)
    document.addEventListener('visibilitychange', refreshCalendar)
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) refreshCalendar()
    })
  }
} catch (err) {
  main.innerHTML =
    '<section class="card narrow"><h2>Не удалось открыть страницу</h2><p role="alert"></p><a href="/">На главную</a></section>'
  failure(err)
}
