// Короткая аренда события. После остановки процесса оно снова доступно по due.
export async function deliver(db, url) {
  const {
    rows: [event],
  } = await db.query(`
    UPDATE outbox SET due=now()+interval '10 seconds'
    WHERE booking_id=(
      SELECT booking_id FROM outbox WHERE delivered IS NULL AND due<=now()
      ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED
    ) RETURNING payload, booking_id`)
  if (!event) return false
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': event.booking_id },
      body: JSON.stringify(event.payload),
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
    })
    await response.body?.cancel()
    if (!response.ok) throw new Error(String(response.status))
  } catch {
    console.warn('Получатель недоступен. Повтор через 10 секунд', event.booking_id)
    return false
  }
  await db.query('UPDATE outbox SET delivered=now() WHERE booking_id=$1', [event.booking_id])
  return true
}
