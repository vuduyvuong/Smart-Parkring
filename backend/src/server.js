const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const express = require('express');
const cors = require('cors');

const { initFirebase, getFirestoreDb, isFirebaseReady, getFirebaseInfo } = require('./firebase');
const {
  state,
  hydrateFromFirestore,
  startMqttWorker,
  getLiveSnapshot,
  acknowledgeAlertById,
  publishGateCommand,
} = require('./mqttWorker');

const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.use(cors());
app.use(express.json());

function parseLimit(raw, fallback = 50, max = 200) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(Math.floor(num), max);
}

app.get('/api/health', (_req, res) => {
  const fb = getFirebaseInfo();
  res.json({
    ok: true,
    firebaseReady: fb.ready,
    projectId: fb.projectId,
    firebaseError: fb.error,
    mqttConnected: state.mqttConnected,
    mqttBrokerUrl: state.mqttBrokerUrl,
    mqttStatusText: state.mqttStatusText,
    espOnline: state.espOnline,
    lastSeenAt: state.lastSeenAt,
    uptimeSeconds: Math.round(process.uptime()),
  });
});

app.get('/api/overview', (_req, res) => {
  const fb = getFirebaseInfo();
  res.json({
    ok: true,
    firebaseReady: fb.ready,
    projectId: fb.projectId,
    ...getLiveSnapshot(),
  });
});

app.get('/api/sessions', async (req, res) => {
  const limit = parseLimit(req.query.limit, 50);
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';

  try {
    let items = state.sessions;
    if (isFirebaseReady()) {
      const snap = await getFirestoreDb()
        .collection('parking_sessions')
        .orderBy('createdAtMs', 'desc')
        .limit(Math.max(limit, 50))
        .get();
      items = snap.docs.map((d) => d.data());
      state.sessions = items.slice(0, 100);
    }

    const filtered =
      statusFilter === 'Active' || statusFilter === 'Completed'
        ? items.filter((s) => s.status === statusFilter)
        : items;

    res.json({
      ok: true,
      source: isFirebaseReady() ? 'firestore' : 'memory',
      items: filtered.slice(0, limit),
    });
  } catch (err) {
    console.error('[API] /api/sessions error:', err.message);
    res.json({
      ok: true,
      source: 'memory-fallback',
      items: state.sessions.slice(0, limit),
    });
  }
});

app.get('/api/telemetry/history', async (req, res) => {
  const limit = parseLimit(req.query.limit, 30);

  try {
    let items = state.telemetryLogs;
    if (isFirebaseReady()) {
      const snap = await getFirestoreDb()
        .collection('telemetry_logs')
        .orderBy('createdAtMs', 'desc')
        .limit(limit)
        .get();
      items = snap.docs.map((d) => d.data());
      state.telemetryLogs = items;
    }

    res.json({
      ok: true,
      source: isFirebaseReady() ? 'firestore' : 'memory',
      items: items.slice(0, limit),
    });
  } catch (err) {
    console.error('[API] /api/telemetry/history error:', err.message);
    res.json({
      ok: true,
      source: 'memory-fallback',
      items: state.telemetryLogs.slice(0, limit),
    });
  }
});

app.get('/api/events', async (req, res) => {
  const limit = parseLimit(req.query.limit, 50);

  try {
    let items = state.events;
    if (isFirebaseReady()) {
      const snap = await getFirestoreDb()
        .collection('events')
        .orderBy('createdAtMs', 'desc')
        .limit(limit)
        .get();
      items = snap.docs.map((d) => d.data());
      state.events = items;
    }

    res.json({
      ok: true,
      source: isFirebaseReady() ? 'firestore' : 'memory',
      items: items.slice(0, limit),
    });
  } catch (err) {
    console.error('[API] /api/events error:', err.message);
    res.json({
      ok: true,
      source: 'memory-fallback',
      items: state.events.slice(0, limit),
    });
  }
});

app.get('/api/alerts', async (req, res) => {
  const limit = parseLimit(req.query.limit, 30);

  try {
    let items = state.alerts;
    if (isFirebaseReady()) {
      const snap = await getFirestoreDb()
        .collection('alerts')
        .orderBy('createdAtMs', 'desc')
        .limit(limit)
        .get();
      items = snap.docs.map((d) => d.data());
      state.alerts = items;
    }

    res.json({
      ok: true,
      source: isFirebaseReady() ? 'firestore' : 'memory',
      items: items.slice(0, limit),
    });
  } catch (err) {
    console.error('[API] /api/alerts error:', err.message);
    res.json({
      ok: true,
      source: 'memory-fallback',
      items: state.alerts.slice(0, limit),
    });
  }
});

app.patch('/api/alerts/:id/acknowledge', async (req, res) => {
  try {
    const updated = await acknowledgeAlertById(req.params.id);
    res.json({ ok: true, item: updated });
  } catch (err) {
    console.error('[API] acknowledge alert error:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/gates/control', (req, res) => {
  try {
    const { gate, action, source } = req.body || {};
    const result = publishGateCommand({
      gate,
      action,
      source: typeof source === 'string' && source.trim() ? source.trim() : 'mobile_app_api',
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    const statusCode =
      typeof err.statusCode === 'number'
        ? err.statusCode
        : err.message.startsWith('Invalid gate')
          ? 400
          : 503;
    res.status(statusCode).json({ ok: false, error: err.message });
  }
});

async function bootstrap() {
  initFirebase();
  await hydrateFromFirestore();
  startMqttWorker();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Backend] Smart Parking API running at http://0.0.0.0:${PORT}`);
  });
}

bootstrap();
