import { Hono } from 'hono'

const items = new Hono()

items.get('/', (c) => c.json({ items: [] }))

items.get('/:id', (c) => c.json({ id: c.req.param('id') }))

items.post('/', async (c) => {
  const body = await c.req.json()
  return c.json(body, 201)
})

items.delete('/:id', (c) => c.body(null, 204))

export { items }
