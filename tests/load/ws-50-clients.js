import http from 'k6/http';
import ws from 'k6/ws';
import { sleep, check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const BASE_HTTP_URL = __ENV.BASE_HTTP_URL || 'http://localhost:4000';
const BASE_WS_URL = __ENV.BASE_WS_URL || 'ws://localhost:4000/ws';
const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || 'admin@krikbuzz.live';
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || 'Admin@12345';
const FAN_EMAIL = __ENV.FAN_EMAIL || 'fan@krikbuzz.live';
const FAN_PASSWORD = __ENV.FAN_PASSWORD || 'Fan@12345';
const MATCH_ID = __ENV.MATCH_ID || 'demo';
const SIM_INTERVAL_MS = Number(__ENV.SIM_INTERVAL_MS || '1500');
const TEST_DURATION_MS = Number(__ENV.TEST_DURATION_MS || '45000');
const SUMMARY_OUTPUT = __ENV.SUMMARY_OUTPUT || 'tests/load/results/latest-summary.json';

const ballDeliveryLatency = new Trend('ball_delivery_latency_ms', true);
const sequenceGaps = new Counter('sequence_gaps');
const outOfOrderEvents = new Counter('out_of_order_events');
const duplicateEvents = new Counter('duplicate_events');
const wsConnectFailures = new Counter('ws_connect_failures');
const replayMissingEvents = new Counter('replay_missing_events');
const liveBallsReceived = new Counter('live_balls_received');
const replayedBallsReceived = new Counter('replayed_balls_received');

export const options = {
  vus: 50,
  iterations: 50,
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  thresholds: {
    ball_delivery_latency_ms: ['p(95)<500', 'p(99)<1000', 'max<1500'],
    sequence_gaps: ['count==0'],
    out_of_order_events: ['count==0'],
    duplicate_events: ['count==0'],
    ws_connect_failures: ['count==0'],
    replay_missing_events: ['count==0'],
  },
};

function login(email, password) {
  const res = http.post(
    `${BASE_HTTP_URL}/api/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  if (res.status !== 200) {
    throw new Error(`Login failed for ${email}: status=${res.status} body=${res.body}`);
  }
  return res.json('token');
}

export function setup() {
  const adminToken = login(ADMIN_EMAIL, ADMIN_PASSWORD);
  const fanToken = login(FAN_EMAIL, FAN_PASSWORD);

  const authHeaders = {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
  };

  // Reset demo match cleanly to seq=0, then start simulation at configured cadence
  const resetRes = http.post(
    `${BASE_HTTP_URL}/api/matches/${MATCH_ID}/simulate`,
    JSON.stringify({ action: 'reset' }),
    authHeaders,
  );
  if (resetRes.status !== 200) {
    throw new Error(`Reset simulate failed: ${resetRes.status} ${resetRes.body}`);
  }

  sleep(0.3);

  const startRes = http.post(
    `${BASE_HTTP_URL}/api/matches/${MATCH_ID}/simulate`,
    JSON.stringify({ action: 'start', intervalMs: SIM_INTERVAL_MS }),
    authHeaders,
  );
  if (startRes.status !== 200) {
    throw new Error(`Start simulate failed: ${startRes.status} ${startRes.body}`);
  }

  return { adminToken, fanToken, startedAt: Date.now() };
}

function runSession(params) {
  const {
    fanToken,
    since,
    durationMs,
    seenSeqs,
    initialLastSeq,
    chaosDisconnectAfterLiveBalls,
    isReconnect,
  } = params;

  let lastProcessedSeq = initialLastSeq;
  let liveCountThisConn = 0;
  let replayComplete = false;
  let replayedThisConn = 0;
  let disconnectedForChaos = false;
  let connected = false;

  const url = `${BASE_WS_URL}?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`;
  const res = ws.connect(
    url,
    { headers: { Authorization: `Bearer ${fanToken}` } },
    (socket) => {
      socket.on('open', () => {
        connected = true;
      });

      socket.on('message', (raw) => {
        let evt;
        try {
          evt = JSON.parse(raw);
        } catch {
          return;
        }

        if (evt.type === 'error') {
          wsConnectFailures.add(1);
          socket.close(1000);
          return;
        }

        if (evt.type === 'replay_complete') {
          replayComplete = true;
          if (isReconnect) {
            // During a 7s sleep at 1.5s cadence, >= 1 missed ball should be replayed
            if (evt.replayedCount !== replayedThisConn || evt.lastReplayedSeq < since) {
              replayMissingEvents.add(1);
            }
            if (evt.replayedCount === 0) {
              replayMissingEvents.add(1);
            }
          }
          return;
        }

        if (evt.type === 'ball') {
          if (seenSeqs[evt.seq]) {
            duplicateEvents.add(1);
            return;
          }
          if (evt.seq <= lastProcessedSeq) {
            outOfOrderEvents.add(1);
          } else if (lastProcessedSeq > 0 && evt.seq > lastProcessedSeq + 1) {
            sequenceGaps.add(evt.seq - lastProcessedSeq - 1);
          }

          seenSeqs[evt.seq] = true;
          lastProcessedSeq = evt.seq;

          if (!replayComplete) {
            replayedThisConn += 1;
            replayedBallsReceived.add(1);
          } else {
            liveCountThisConn += 1;
            liveBallsReceived.add(1);
            const ts = Date.parse(evt.timestamp);
            if (!Number.isNaN(ts)) {
              const latencyMs = Math.max(0, Date.now() - ts);
              ballDeliveryLatency.add(latencyMs);
            }

            if (
              chaosDisconnectAfterLiveBalls > 0 &&
              liveCountThisConn >= chaosDisconnectAfterLiveBalls
            ) {
              disconnectedForChaos = true;
              socket.close(1000);
            }
          }
        }
      });

      socket.on('error', () => {
        wsConnectFailures.add(1);
      });

      socket.setTimeout(() => {
        socket.close(1000);
      }, Math.max(1000, durationMs));
    },
  );

  const ok = check(res, { 'ws handshake 101': (r) => r && r.status === 101 });
  if (!ok || !connected) {
    wsConnectFailures.add(1);
  }

  return { lastProcessedSeq, disconnectedForChaos, replayedThisConn };
}

export default function (data) {
  const vuStart = Date.now();
  const seenSeqs = {};
  const isChaosVu = __VU <= 10;

  // Phase 1: Initial connection with since=0
  const phase1 = runSession({
    fanToken: data.fanToken,
    since: 0,
    durationMs: TEST_DURATION_MS,
    seenSeqs,
    initialLastSeq: 0,
    chaosDisconnectAfterLiveBalls: isChaosVu ? 5 : 0,
    isReconnect: false,
  });

  // Phase 2 (VUs 1..10): Sleep 7s offline, reconnect with since=<lastProcessedSeq>, verify zero-gap replay
  if (isChaosVu && phase1.disconnectedForChaos) {
    sleep(7);
    const elapsed = Date.now() - vuStart;
    const remainingMs = Math.max(8000, TEST_DURATION_MS - elapsed);

    runSession({
      fanToken: data.fanToken,
      since: phase1.lastProcessedSeq,
      durationMs: remainingMs,
      seenSeqs,
      initialLastSeq: phase1.lastProcessedSeq,
      chaosDisconnectAfterLiveBalls: 0,
      isReconnect: true,
    });
  }
}

export function teardown(data) {
  http.post(
    `${BASE_HTTP_URL}/api/matches/${MATCH_ID}/simulate`,
    JSON.stringify({ action: 'stop' }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data.adminToken}`,
      },
    },
  );
}

export function handleSummary(data) {
  const latency = data.metrics.ball_delivery_latency_ms
    ? data.metrics.ball_delivery_latency_ms.values
    : {};
  const countOf = (name) =>
    data.metrics[name] && data.metrics[name].values ? data.metrics[name].values.count : 0;

  const compactSummary = {
    timestamp: new Date().toISOString(),
    vus: 50,
    chaosReconnectVus: 10,
    durationMs: TEST_DURATION_MS,
    simulatorIntervalMs: SIM_INTERVAL_MS,
    latencyMs: {
      p50: latency.med ?? 0,
      p95: latency['p(95)'] ?? 0,
      p99: latency['p(99)'] ?? 0,
      max: latency.max ?? 0,
      avg: latency.avg ?? 0,
    },
    counters: {
      liveBallsReceived: countOf('live_balls_received'),
      replayedBallsReceived: countOf('replayed_balls_received'),
      sequenceGaps: countOf('sequence_gaps'),
      outOfOrderEvents: countOf('out_of_order_events'),
      duplicateEvents: countOf('duplicate_events'),
      wsConnectFailures: countOf('ws_connect_failures'),
      replayMissingEvents: countOf('replay_missing_events'),
    },
    thresholdsPassed: Object.values(data.metrics).every(
      (m) => !m.thresholds || Object.values(m.thresholds).every((t) => t.ok),
    ),
  };

  return {
    [SUMMARY_OUTPUT]: JSON.stringify(compactSummary, null, 2),
    stdout:
      '\n=== Krikbuzz Live 50-Client WS Load & Replay Summary ===\n' +
      JSON.stringify(compactSummary, null, 2) +
      '\n',
  };
}
