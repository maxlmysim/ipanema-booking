import { createServer } from 'node:http'

// Имитируем внешнюю систему. Дедупликация действует до перезапуска приёмника.
const received = new Set()
createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/events') return res.writeHead(404).end()
  try {
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) raw += chunk
    const event = JSON.parse(raw)
    const { bookingId, date, time, minutes } = event
    if (
      !bookingId ||
      bookingId !== req.headers['idempotency-key'] ||
      !event.phone ||
      !date ||
      !time ||
      minutes !== 60
    )
      return res.writeHead(400).end()
    if (!received.has(bookingId)) {
      received.add(bookingId)
      console.log('Получена запись', bookingId, date, time, minutes, 'мин')
    }
    res.writeHead(204).end()
  } catch {
    res.writeHead(400).end()
  }
}).listen(8080)
