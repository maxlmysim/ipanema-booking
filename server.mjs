import pg from 'pg'
import { readFile } from 'node:fs/promises'
import { app } from './app.mjs'
import { deliver } from './delivery.mjs'

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL })
db.on('error', (error) => console.error('Соединение с БД', error.code))
await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'))
await db.query('DELETE FROM sessions WHERE expires<=now()')
const server = app(db).listen(3090, () => console.log('Сервис записи запущен на порту 3090'))

async function sendNext() {
  let sent = false
  try {
    sent = await deliver(db, process.env.WEBHOOK_URL)
  } catch (error) {
    console.error('Ошибка очереди', error.code)
  }
  if (server.listening) setTimeout(sendNext, sent ? 0 : 1000)
}
sendNext()
process.on('SIGTERM', () => server.close(() => db.end()))
