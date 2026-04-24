const http = require('http');
const fs = require('fs');
const path = require('path');

let carState = {
  vehicle: 'sedan',
  headlights: false,
  brakelights: false,
  hoodOpen: false,
  wheelRPM: 0,
  xrayMode: false,
  faults: [],
  lastUpdated: Date.now()
};

let sseClients = [];
function broadcast(data) {
  const msg = `data: ${JSON.stringify(data)}\n\n`;
  sseClients = sseClients.filter(res => {
    try { res.write(msg); return true; } catch(e) { return false; }
  });
}
function parseBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch(e) { resolve({}); } });
  });
}

const sedanFaults = [
  { component: 'Headlight Assembly', severity: 'WARNING', code: 'E-HL-042', message: 'Left headlight LED array degradation — luminance down 18%', remediation: 'Replace LED module Part #HL-LED-2026A. Labor: 45 min. Cost: $320.' },
  { component: 'Hood Latch', severity: 'CRITICAL', code: 'E-HD-017', message: 'Hood latch sensor misalignment — intermittent jam risk', remediation: 'Recalibrate via OBD-III. Replace latch Part #HD-LCH-900 if persistent.' },
  { component: 'Coolant System', severity: 'WARNING', code: 'E-CL-091', message: 'Coolant 14% below optimal — slow leak at radiator hose junction', remediation: 'Inspect upper hose clamp. Top up OAT coolant. Pressure test 1.4 bar.' },
  { component: 'TPMS Sensor', severity: 'INFO', code: 'I-TP-006', message: 'Rear-left TPMS battery low — ~30 days remaining', remediation: 'Schedule sensor replacement Part #TP-SNS-433MHz.' },
  { component: 'Front Brake Pads', severity: 'WARNING', code: 'E-BP-055', message: 'Pads at 22% — ~4,800 km until minimum thickness', remediation: 'Replace within 5,000 km. Ceramic Part #BP-CER-380F.' },
  { component: 'Transmission Fluid', severity: 'INFO', code: 'I-TF-012', message: 'Fluid oxidation trending — viscosity within spec', remediation: 'Exchange at next 10,000 km service. ATF Type WS.' },
  { component: 'O2 Sensor Bank 1', severity: 'CRITICAL', code: 'E-O2-034', message: 'Response degraded 340ms vs 100ms spec — rich mixture', remediation: 'Replace Part #O2-HT-B1S1. Torque 42 Nm. Clear fuel trim.' },
  { component: 'Suspension FR', severity: 'WARNING', code: 'E-SD-078', message: 'FR shock rebound 15% slower than left — fluid bypass', remediation: 'Inspect for seepage. Replace in pairs Part #SD-GAS-FR/FL.' },
  { component: 'Serpentine Belt', severity: 'CRITICAL', code: 'E-DB-063', message: 'Micro-cracking on 4/6 ribs — failure risk under load', remediation: 'Replace Part #DB-EPDM-6PK2120. Check tensioner pulley.' },
  { component: 'AC Compressor', severity: 'WARNING', code: 'E-AC-029', message: 'Clutch engagement intermittent — pressure cycling', remediation: 'Check R-1234yf charge (550g). Inspect clutch coil (3.2Ω).' },
];

const truckFaults = [
  { component: 'Leaf Spring Rear L', severity: 'CRITICAL', code: 'T-LS-011', message: 'Rear-left leaf spring cracked at eye mount — structural risk under load', remediation: 'Replace leaf spring pack immediately. Part #LS-HD-RL. Do not tow or haul until resolved.' },
  { component: 'Transfer Case', severity: 'WARNING', code: 'T-TC-044', message: 'Transfer case fluid contaminated — metal particles detected on drain plug', remediation: 'Drain and refill with GL-5 75W-90. If particles persist, inspect chain and bearings.' },
  { component: 'Bed Liner', severity: 'INFO', code: 'T-BL-002', message: 'Spray-in bed liner UV degradation at tailgate edge — cosmetic only', remediation: 'Touch up with OEM liner spray Part #BL-UV-BLK. Clean surface first.' },
  { component: 'Diesel Particulate Filter', severity: 'CRITICAL', code: 'T-DPF-067', message: 'DPF soot load at 88% — forced regen required within 200 km', remediation: 'Perform highway regen cycle (30 min at 100+ km/h). If blocked, dealer DPF service required.' },
  { component: 'Trailer Hitch Wiring', severity: 'WARNING', code: 'T-TH-023', message: '7-pin connector pin 4 (brake) intermittent — corrosion detected', remediation: 'Clean connector pins with electrical cleaner. Replace harness if resistance >2Ω. Part #TH-7P-HD.' },
  { component: 'Locking Differential', severity: 'WARNING', code: 'T-LD-039', message: 'Rear locker engagement delayed 1.8s vs 0.5s spec — actuator wearing', remediation: 'Inspect locker actuator motor. Replace if engagement >2.0s. Part #LD-ACT-R.' },
  { component: 'Frame Crossmember #3', severity: 'CRITICAL', code: 'T-FR-015', message: 'Surface rust progressing to scale at crossmember weld — 12% thickness loss', remediation: 'Wire brush, treat with rust converter, and apply rubberized undercoat. Monitor annually.' },
  { component: 'Auxiliary Fuel Tank', severity: 'INFO', code: 'T-AF-008', message: 'Auxiliary tank selector valve response slow — 400ms vs 200ms', remediation: 'Lubricate valve linkage. Replace solenoid if persists. Part #AF-SOL-12V.' },
  { component: 'Power Steering Pump', severity: 'WARNING', code: 'T-PS-051', message: 'PS pump whine at full lock — fluid foaming detected', remediation: 'Flush PS system. Refill with ATF+4. Inspect pump inlet hose for air leak.' },
  { component: 'Tonneau Cover', severity: 'INFO', code: 'T-TC-001', message: 'Tonneau cover rail clamp loose — passenger side rear', remediation: 'Re-torque rail clamps to 8 Nm. Check rubber gasket condition.' },
];

const motorcycleFaults = [
  { component: 'Chain Drive', severity: 'WARNING', code: 'M-CH-033', message: 'Chain slack 42mm vs 25-35mm spec — adjustment needed', remediation: 'Adjust chain tension via rear axle adjusters. Lubricate with O-ring safe chain lube.' },
  { component: 'Fork Seals', severity: 'CRITICAL', code: 'M-FK-019', message: 'Left fork seal leaking — oil film visible on stanchion', remediation: 'Replace both fork seals. Part #FK-SEAL-41MM. Requires fork removal and new oil (10W).' },
  { component: 'Brake Fluid', severity: 'WARNING', code: 'M-BF-007', message: 'Front brake fluid moisture content 3.8% — boiling point reduced', remediation: 'Flush and replace with DOT 4 fluid. Bleed both calipers. Inspect lines for perishing.' },
  { component: 'Spark Plugs', severity: 'INFO', code: 'M-SP-012', message: 'Spark plug gap 0.85mm vs 0.7mm spec — normal wear', remediation: 'Replace plugs at next service. Part #SP-IR-CR9EK. Gap to 0.7mm. Torque 12 Nm.' },
  { component: 'Rear Shock', severity: 'WARNING', code: 'M-RS-041', message: 'Rear shock preload adjuster seized — corrosion at threads', remediation: 'Apply penetrating oil. If seized, replace shock unit Part #RS-GAS-310. Recheck sag.' },
  { component: 'Throttle Cable', severity: 'CRITICAL', code: 'M-TC-055', message: 'Throttle return cable fraying at handlebar guide — 3 of 19 strands broken', remediation: 'Replace BOTH throttle cables immediately. Part #TC-PULL/PUSH-KIT. Lubricate new cables.' },
  { component: 'Valve Clearance', severity: 'WARNING', code: 'M-VC-028', message: 'Exhaust valve #2 clearance 0.32mm vs 0.20mm spec — tappet wear', remediation: 'Adjust valve clearances. May need shim replacement. Check all 4 valves while accessible.' },
  { component: 'Stator Output', severity: 'INFO', code: 'M-EL-009', message: 'Charging voltage 13.6V vs 14.2V spec at 5000rpm — stator aging', remediation: 'Monitor battery voltage. Replace stator if drops below 13.2V. Part #ST-18P-ALT.' },
  { component: 'Tire Wear', severity: 'WARNING', code: 'M-TW-016', message: 'Rear tire center tread at 1.8mm vs 1.6mm legal minimum — replace soon', remediation: 'Replace rear tire within 500 km. Recommended: sport-touring compound 180/55 ZR17.' },
  { component: 'Coolant Hose', severity: 'CRITICAL', code: 'M-CL-022', message: 'Lower radiator hose bulging under pressure — failure imminent', remediation: 'Replace immediately. Part #CL-HOSE-LWR. Drain coolant, replace hose, refill and bleed.' },
];

const faultDBs = { sedan: sedanFaults, truck: truckFaults, motorcycle: motorcycleFaults };

function pickFaults(vehicle) {
  const db = faultDBs[vehicle] || sedanFaults;
  const shuffled = [...db].sort(() => Math.random() - 0.5);
  const count = 2 + Math.floor(Math.random() * 3);
  const picked = shuffled.slice(0, count).map(f => ({ ...f, id: f.code + '-' + Date.now() + '-' + Math.floor(Math.random() * 9999) }));
  if (!picked.some(f => f.severity === 'CRITICAL')) { const c = db.find(f => f.severity === 'CRITICAL'); if (c) picked[0] = { ...c, id: c.code + '-' + Date.now() }; }
  if (!picked.some(f => f.severity === 'WARNING') && picked.length > 1) { const w = db.find(f => f.severity === 'WARNING'); if (w) picked[1] = { ...w, id: w.code + '-' + Date.now() }; }
  return picked;
}

function resetState(vehicle) {
  carState = { vehicle: vehicle || 'sedan', headlights: false, brakelights: false, hoodOpen: false, wheelRPM: 0, xrayMode: false, faults: [], lastUpdated: Date.now() };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname, m = req.method;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (m === 'OPTIONS') { res.writeHead(200); return res.end(); }

  if (p === '/' && m === 'GET') {
    try { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')); }
    catch(e) { res.writeHead(500); return res.end('index.html not found'); }
  }
  if (p === '/api/events' && m === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' });
    res.write(`data: ${JSON.stringify(carState)}\n\n`);
    sseClients.push(res);
    req.on('close', () => { sseClients = sseClients.filter(c => c !== res); });
    return;
  }
  if (p === '/api/state' && m === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(carState)); }

  // Vehicle switch
  if (p === '/api/vehicle' && m === 'PUT') {
    const body = await parseBody(req);
    const v = ['sedan','truck','motorcycle'].includes(body.vehicle) ? body.vehicle : 'sedan';
    resetState(v);
    broadcast(carState);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(carState));
  }

  if (p === '/api/headlights' && m === 'PUT') { const b = await parseBody(req); carState.headlights = !!b.on; carState.lastUpdated = Date.now(); broadcast(carState); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ headlights: carState.headlights })); }
  if (p === '/api/brakelights' && m === 'PUT') { const b = await parseBody(req); carState.brakelights = !!b.on; carState.lastUpdated = Date.now(); broadcast(carState); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ brakelights: carState.brakelights })); }
  if (p === '/api/hood' && m === 'PUT') { const b = await parseBody(req); carState.hoodOpen = !!b.open; carState.lastUpdated = Date.now(); broadcast(carState); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ hoodOpen: carState.hoodOpen })); }
  if (p === '/api/wheels' && m === 'PUT') { const b = await parseBody(req); carState.wheelRPM = Math.max(0, Math.min(300, Number(b.rpm)||0)); carState.lastUpdated = Date.now(); broadcast(carState); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ wheelRPM: carState.wheelRPM })); }
  if (p === '/api/xray' && m === 'PUT') { const b = await parseBody(req); carState.xrayMode = !!b.on; carState.lastUpdated = Date.now(); broadcast(carState); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ xrayMode: carState.xrayMode })); }

  if (p === '/api/diagnose' && m === 'POST') {
    const faults = pickFaults(carState.vehicle);
    carState.faults = faults;
    carState.lastUpdated = Date.now();
    broadcast(carState);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ faults }));
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n  ╔══════════════════════════════════════════╗`);
  console.log(`  ║  JARVIS Vehicle Hologram System v4.0     ║`);
  console.log(`  ║  Server: http://localhost:${PORT}            ║`);
  console.log(`  ║  Vehicles: sedan, truck, motorcycle       ║`);
  console.log(`  ╚══════════════════════════════════════════╝\n`);
});
