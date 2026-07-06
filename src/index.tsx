import { Hono } from 'hono'
import { items } from './routes/items'

const app = new Hono()

app.route('/items', items)

app.get('/', (c) => c.json({ message: 'Hello from Hono on Cloudflare Workers!' }))

app.get('/health', (c) => c.json({ status: 'ok' }))

export default app
