const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
app.use(cors());
app.use(express.json());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS padeltop_players (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS padeltop_tournaments (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
}

// ── Players ──

app.get('/api/players', async (req, res) => {
  const { rows } = await pool.query('SELECT id, name FROM padeltop_players ORDER BY created_at');
  res.json(rows);
});

app.post('/api/players', async (req, res) => {
  const { id, name } = req.body;
  await pool.query(
    'INSERT INTO padeltop_players (id, name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET name = $2',
    [id, name]
  );
  res.json({ ok: true });
});

app.put('/api/players/sync', async (req, res) => {
  const players = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM padeltop_players');
    for (const p of players) {
      await client.query('INSERT INTO padeltop_players (id, name) VALUES ($1, $2)', [p.id, p.name]);
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  res.json({ ok: true });
});

app.delete('/api/players/:id', async (req, res) => {
  await pool.query('DELETE FROM padeltop_players WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ── Tournaments ──

app.get('/api/tournaments', async (req, res) => {
  const { rows } = await pool.query('SELECT id, data FROM padeltop_tournaments ORDER BY created_at DESC');
  res.json(rows.map((r) => ({ ...r.data, id: r.id })));
});

app.put('/api/tournaments/:id', async (req, res) => {
  const { id } = req.params;
  const data = req.body;
  await pool.query(
    `INSERT INTO padeltop_tournaments (id, data, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [id, JSON.stringify(data)]
  );
  res.json({ ok: true });
});

app.delete('/api/tournaments/:id', async (req, res) => {
  await pool.query('DELETE FROM padeltop_tournaments WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// ── Active tournament ──

app.get('/api/active', async (req, res) => {
  const { rows } = await pool.query(
    "SELECT data FROM padeltop_tournaments WHERE data->>'active' = 'true' LIMIT 1"
  );
  res.json(rows.length > 0 ? rows[0].data : null);
});

app.put('/api/active/:id', async (req, res) => {
  const data = { ...req.body, active: true };
  await pool.query(
    "UPDATE padeltop_tournaments SET data = data || '{\"active\": false}'::jsonb WHERE data->>'active' = 'true'"
  );
  await pool.query(
    `INSERT INTO padeltop_tournaments (id, data, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = NOW()`,
    [req.params.id, JSON.stringify(data)]
  );
  res.json({ ok: true });
});

app.delete('/api/active', async (req, res) => {
  await pool.query(
    "UPDATE padeltop_tournaments SET data = data || '{\"active\": false}'::jsonb WHERE data->>'active' = 'true'"
  );
  res.json({ ok: true });
});

// ── Health ──

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

const PORT = process.env.PORT || 3001;
initDB().then(() => {
  app.listen(PORT, () => console.log(`PadelTOP API running on port ${PORT}`));
});
