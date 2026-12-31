// iZ://WarZ backend — Cloudflare Worker + D1
// Multiplayer spoils-drop game. Server decides: drop time, 24h owner lockout, claim radius.
const CLAIM_RADIUS_M = 25;
const LOCKOUT_MS = 24 * 60 * 60 * 1000;
const STARTER_SHARDS = 27;
const FREE_COSTUMES = ["field-rig", "worm-hood", "farm-camo", "farm-cloak", "signal-scarf"];
const PREMIUM_COSTUMES = ["neon-visor-x", "golden-worm-armor", "delta-aura", "chrome-reaper"];
const STRIPE_CHECKOUT = "https://buy.stripe.com/fZu14ncWr3Rhadg8p2eME0c";
const MAX_HP = 100, DEATH_HP = 50;
const HEAL25_COST = 5, HEAL25_AMOUNT = 25, FULL_HEAL_COST = 15;
const BOOST_COST = 10, BOOST_POWER_STEP = 5, BOOST_FIGHTS_STEP = 3;
const BOOST_POWER_CAP = 15, BOOST_FIGHTS_CAP = 9;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS players (
     id TEXT PRIMARY KEY, callsign TEXT UNIQUE NOT NULL, token_hash TEXT NOT NULL,
     shards INTEGER NOT NULL DEFAULT 27, avatar TEXT NOT NULL DEFAULT 'worm-operative',
     costume TEXT NOT NULL DEFAULT 'worm-hood', last_grant INTEGER NOT NULL DEFAULT 0,
     hp INTEGER NOT NULL DEFAULT 100, boost_power INTEGER NOT NULL DEFAULT 0,
     boost_fights INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS caches (
     id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
     shards INTEGER NOT NULL, dropped_at INTEGER NOT NULL,
     claimed_by TEXT, claimed_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS idx_caches_open ON caches(claimed_by, dropped_at)`,
  `CREATE TABLE IF NOT EXISTS costumes (
     player_id TEXT NOT NULL, costume TEXT NOT NULL, source TEXT NOT NULL,
     granted_at INTEGER NOT NULL, PRIMARY KEY(player_id, costume))`,
  `CREATE TABLE IF NOT EXISTS rate (
     k TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS stripe_events (
     id TEXT PRIMARY KEY, processed_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS bot_players (
     player_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS bot_caches (
     cache_id TEXT PRIMARY KEY, for_player_id TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS solo_state (
     player_id TEXT PRIMARY KEY, last_spawn_at INTEGER NOT NULL DEFAULT 0,
     last_fight_at INTEGER NOT NULL DEFAULT 0, fight_day TEXT NOT NULL DEFAULT '',
     wins_today INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS presence (
     player_id TEXT PRIMARY KEY, lat REAL NOT NULL, lng REAL NOT NULL,
     updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS invites (
     id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'pending',
     created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, responded_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS idx_invites_pair ON invites(from_id, to_id, status)`,
  `CREATE TABLE IF NOT EXISTS messages (
     id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, sender_id TEXT NOT NULL,
     body TEXT NOT NULL, created_at INTEGER NOT NULL, read_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS blocks (
     blocker_id TEXT NOT NULL, blocked_id TEXT NOT NULL, created_at INTEGER NOT NULL,
     PRIMARY KEY(blocker_id, blocked_id))`,
  `CREATE TABLE IF NOT EXISTS reports (
     id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL, reported_id TEXT NOT NULL,
     reason TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS solo_progress (
     player_id TEXT PRIMARY KEY, day TEXT NOT NULL DEFAULT '',
     wins INTEGER NOT NULL DEFAULT 0, claims INTEGER NOT NULL DEFAULT 0,
     walk_m INTEGER NOT NULL DEFAULT 0, last_lat REAL, last_lng REAL,
     last_at INTEGER NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0,
     last_quest_day TEXT NOT NULL DEFAULT '', quests_done TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS fights (
     id TEXT PRIMARY KEY, player_id TEXT NOT NULL, rival_callsign TEXT NOT NULL,
     player_hp INTEGER NOT NULL, rival_hp INTEGER NOT NULL,
     player_max_hp INTEGER NOT NULL, rival_max_hp INTEGER NOT NULL,
     reward INTEGER NOT NULL, boost_power INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'active',
     lat REAL NOT NULL, lng REAL NOT NULL, log TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS enemies (
     id TEXT PRIMARY KEY, for_player_id TEXT NOT NULL, callsign TEXT NOT NULL,
     tier TEXT NOT NULL DEFAULT 'medium', hp INTEGER NOT NULL, max_hp INTEGER NOT NULL,
     reward INTEGER NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
     status TEXT NOT NULL DEFAULT 'active',
     spawned_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_move_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_enemies_player ON enemies(for_player_id, status)`,
];
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  for (const s of SCHEMA) await env.DB.prepare(s).run();
  // Guarded migrations for databases created before HP/boost columns existed.
  const migrations = [
    ["players", "hp", "ALTER TABLE players ADD COLUMN hp INTEGER NOT NULL DEFAULT 100"],
    ["players", "boost_power", "ALTER TABLE players ADD COLUMN boost_power INTEGER NOT NULL DEFAULT 0"],
    ["players", "boost_fights", "ALTER TABLE players ADD COLUMN boost_fights INTEGER NOT NULL DEFAULT 0"],
    ["fights", "boost_power", "ALTER TABLE fights ADD COLUMN boost_power INTEGER NOT NULL DEFAULT 0"],
    ["players", "xp", "ALTER TABLE players ADD COLUMN xp INTEGER NOT NULL DEFAULT 0"],
    ["caches", "rarity", "ALTER TABLE caches ADD COLUMN rarity TEXT NOT NULL DEFAULT 'common'"],
    ["caches", "golden", "ALTER TABLE caches ADD COLUMN golden INTEGER NOT NULL DEFAULT 0"],
    ["fights", "tier", "ALTER TABLE fights ADD COLUMN tier TEXT NOT NULL DEFAULT 'medium'"],
    ["fights", "enemy_id", "ALTER TABLE fights ADD COLUMN enemy_id TEXT"],
    ["players", "photo", "ALTER TABLE players ADD COLUMN photo TEXT"],
    ["players", "avatar_kind", "ALTER TABLE players ADD COLUMN avatar_kind TEXT NOT NULL DEFAULT 'preset'"],
    ["players", "overlay_scale", "ALTER TABLE players ADD COLUMN overlay_scale REAL NOT NULL DEFAULT 1"],
    ["players", "overlay_y", "ALTER TABLE players ADD COLUMN overlay_y REAL NOT NULL DEFAULT 0"],
    ["players", "overlay_x", "ALTER TABLE players ADD COLUMN overlay_x REAL NOT NULL DEFAULT 0"],
    ["players", "photo_baked_costume", "ALTER TABLE players ADD COLUMN photo_baked_costume TEXT"],
  ];
  for (const [table, column, sql] of migrations) {
    const info = await env.DB.prepare("PRAGMA table_info(" + table + ")").all();
    if (!info.results.some(r => r.name === column)) await env.DB.prepare(sql).run();
  }
  schemaReady = true;
}

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const err = (m, s = 400) => json({ error: m }, s);

async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function haversineM(aLat, aLng, bLat, bLng) {
  const R = 6371000, rad = d => d * Math.PI / 180;
  const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearingDeg(aLat, aLng, bLat, bLng) {
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
  const y = Math.sin(rad(bLng - aLng)) * Math.cos(rad(bLat));
  const x = Math.cos(rad(aLat)) * Math.sin(rad(bLat)) - Math.sin(rad(aLat)) * Math.cos(rad(bLat)) * Math.cos(rad(bLng - aLng));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
const COMPASS = ["N","NE","E","SE","S","SW","W","NW"];
const compass = b => COMPASS[Math.round(b / 45) % 8];
function validCoords(lat, lng, acc) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0) && (acc === undefined || (Number.isFinite(acc) && acc >= 0 && acc <= 500));
}
async function rateLimitInfo(env, key, limit, windowMs) {
  const now = Date.now();
  const row = await env.DB.prepare("SELECT window_start,count FROM rate WHERE k=?").bind(key).first();
  if (!row || now - row.window_start > windowMs) {
    await env.DB.prepare("INSERT INTO rate(k,window_start,count) VALUES(?,?,1) ON CONFLICT(k) DO UPDATE SET window_start=?,count=1")
      .bind(key, now, now).run();
    return { ok: true, retryAfter: 0 };
  }
  if (row.count >= limit)
    return { ok: false, retryAfter: Math.max(1, Math.ceil((row.window_start + windowMs - now) / 1000)) };
  await env.DB.prepare("UPDATE rate SET count=count+1 WHERE k=?").bind(key).run();
  return { ok: true, retryAfter: 0 };
}
async function rateLimit(env, key, limit, windowMs) {
  return (await rateLimitInfo(env, key, limit, windowMs)).ok;
}
const rateErr = retryAfter => json({
  error: "Slow down a breath, twin — try again in a few seconds.",
  retry_after_seconds: retryAfter || null,
}, 429);
async function auth(env, req) {
  const h = req.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token || token.length < 20) return null;
  const hash = await sha256hex(token);
  return env.DB.prepare("SELECT * FROM players WHERE token_hash=?").bind(hash).first();
}
async function ownedCostumes(env, playerId) {
  const r = await env.DB.prepare("SELECT costume FROM costumes WHERE player_id=?").bind(playerId).all();
  return [...FREE_COSTUMES, ...r.results.map(x => x.costume)];
}
function levelForXp(xp){ xp=Math.max(0,Number(xp||0)); let lvl=1; while(xp>=50*lvl*lvl) lvl++; return lvl; }
function xpForLevel(lvl){ return 50*(lvl-1)*(lvl-1); }
function publicPlayer(p, owned) {
  const hp = Math.max(0, Math.min(MAX_HP, Number(p.hp ?? MAX_HP)));
  const boostPower = Math.max(0, Math.min(BOOST_POWER_CAP, Number(p.boost_power || 0)));
  const boostFights = Math.max(0, Math.min(BOOST_FIGHTS_CAP, Number(p.boost_fights || 0)));
  return { id: p.id, callsign: p.callsign, shards: p.shards, avatar: p.avatar, costume: p.costume,
    hp, max_hp: MAX_HP, xp: Math.max(0,Number(p.xp||0)), level: levelForXp(p.xp),
    xp_into_level: Math.max(0,Number(p.xp||0))-xpForLevel(levelForXp(p.xp)),
    xp_for_next_level: xpForLevel(levelForXp(p.xp)+1)-xpForLevel(levelForXp(p.xp)),
    boost_power: boostPower, boost_fights: boostFights,
    attack_power: boostPower, owned_costumes: owned,
    avatar_kind: p.avatar_kind || "preset", has_photo: !!p.photo,
    overlay_scale: Math.max(0.5, Math.min(1.8, Number(p.overlay_scale ?? 1))),
    overlay_y: Math.max(-30, Math.min(30, Number(p.overlay_y ?? 0))),
    overlay_x: Math.max(-40, Math.min(40, Number(p.overlay_x ?? 0))),
    photo_baked_costume: p.photo_baked_costume || null };
}
const SPEND_PRICES = { heal25: HEAL25_COST, heal_full: FULL_HEAL_COST, boost: BOOST_COST };

// ---- Solo play: rival bots ----
const BOT_CALLSIGNS = ["Rival-27","FarmGhost99","NightWorm7","SignalBandit","DeltaDrifter","ChromeCoyote","SpoilHunter3","MoonlightMarauder"];
const BOT_CACHE_MAX = 3, BOT_SPAWN_COOLDOWN_MS = 10*60*1000;
const FIGHT_COOLDOWN_MS = 10*60*1000, FIGHT_DAILY_WIN_CAP = 5;
const randInt = (a,b) => a + Math.floor(Math.random()*(b-a+1));
const RIVAL_TIERS = {
  easy:{label:"Easy rival",icon:"🟢",hp:[45,60],reward:[9,15],counter:[4,9],xp:20,
    names:["FarmGhost99","NightWorm7"]},
  medium:{label:"Tough rival",icon:"🟠",hp:[65,85],reward:[16,27],counter:[6,14],xp:30,
    names:["Rival-27","DeltaDrifter","SpoilHunter3"]},
  hard:{label:"Dangerous rival",icon:"🔴",hp:[90,120],reward:[28,45],counter:[9,18],xp:50,
    names:["SignalBandit","ChromeCoyote","MoonlightMarauder"]},
};
function pickRival(){
  const r=Math.random(), tier=r<0.5?"easy":r<0.85?"medium":"hard", t=RIVAL_TIERS[tier];
  return {tier, label:t.label, icon:t.icon, callsign:t.names[randInt(0,t.names.length-1)],
    hp:randInt(t.hp[0],t.hp[1]), reward:randInt(t.reward[0],t.reward[1]), xp:t.xp};
}
const QUESTS=[
  {id:"wins",icon:"⚔️",label:"Win 2 rival fights",goal:2,reward:15},
  {id:"claims",icon:"💰",label:"Claim 2 spoils caches",goal:2,reward:15},
  {id:"walk_m",icon:"🚶",label:"Walk 500m while hunting",goal:500,reward:10,unit:"m"},
];
const dayStr=ms=>new Date(ms).toISOString().slice(0,10);
async function progressRow(env,playerId){
  await env.DB.prepare("INSERT INTO solo_progress(player_id,day) VALUES(?,?) ON CONFLICT DO NOTHING").bind(playerId,dayStr(Date.now())).run();
  let r=await env.DB.prepare("SELECT * FROM solo_progress WHERE player_id=?").bind(playerId).first();
  const today=dayStr(Date.now());
  if(r.day!==today){
    await env.DB.prepare("UPDATE solo_progress SET day=?,wins=0,claims=0,walk_m=0,quests_done='' WHERE player_id=?").bind(today,playerId).run();
    r=await env.DB.prepare("SELECT * FROM solo_progress WHERE player_id=?").bind(playerId).first();
  }
  return r;
}
function questPayload(r){
  const done=String(r.quests_done||"").split(",").filter(Boolean);
  return {streak:Number(r.streak||0), quests:QUESTS.map(q=>({
    id:q.id,icon:q.icon,label:q.label,goal:q.goal,reward:q.reward,
    progress:Math.min(q.goal,Number(r[q.id]||0)),done:done.includes(q.id)}))};
}
async function addXp(env,playerId,amount){
  const before=await env.DB.prepare("SELECT xp FROM players WHERE id=?").bind(playerId).first();
  const oldXp=Number(before&&before.xp||0), oldLvl=levelForXp(oldXp);
  await env.DB.prepare("UPDATE players SET xp=xp+? WHERE id=?").bind(amount,playerId).run();
  const newLvl=levelForXp(oldXp+amount);
  return newLvl>oldLvl?["🎉 LEVEL UP! You reached Level "+newLvl+"!"]:[]; 
}
async function bumpProgress(env,playerId,field,amount){
  const r=await progressRow(env,playerId), today=dayStr(Date.now());
  await env.DB.prepare("UPDATE solo_progress SET "+field+"="+field+"+? WHERE player_id=?").bind(amount,playerId).run();
  const fresh=await progressRow(env,playerId);
  const done=String(fresh.quests_done||"").split(",").filter(Boolean), notes=[];
  let firstToday=fresh.last_quest_day!==today;
  for(const q of QUESTS){
    if(Number(fresh[q.id]||0)>=q.goal&&!done.includes(q.id)){
      done.push(q.id);
      await env.DB.prepare("UPDATE players SET shards=shards+? WHERE id=?").bind(q.reward,playerId).run();
      notes.push(q.icon+" Daily quest done: "+q.label+" — +"+q.reward+" shards!");
      notes.push(...await addXp(env,playerId,10));
      if(firstToday){
        const yesterday=dayStr(Date.now()-86400000);
        const streak=fresh.last_quest_day===yesterday?Number(fresh.streak||0)+1:1;
        const bonus=Math.min(streak,7)*2;
        await env.DB.prepare("UPDATE solo_progress SET streak=?,last_quest_day=? WHERE player_id=?").bind(streak,today,playerId).run();
        await env.DB.prepare("UPDATE players SET shards=shards+? WHERE id=?").bind(bonus,playerId).run();
        notes.push("🔥 "+streak+"-day streak! +"+bonus+" bonus shards.");
        firstToday=false;
      }
    }
  }
  if(done.length)await env.DB.prepare("UPDATE solo_progress SET quests_done=? WHERE player_id=?").bind(done.join(","),playerId).run();
  return notes;
}
async function trackWalk(env,playerId,lat,lng){
  if(!validCoords(lat,lng))return [];
  const r=await progressRow(env,playerId), now=Date.now();
  let notes=[];
  if(r.last_lat!=null&&now-Number(r.last_at||0)>3000){
    const d=haversineM(Number(r.last_lat),Number(r.last_lng),lat,lng);
    if(d>=10&&d<=500)notes=await bumpProgress(env,playerId,"walk_m",Math.round(d));
  }
  await env.DB.prepare("UPDATE solo_progress SET last_lat=?,last_lng=?,last_at=? WHERE player_id=?").bind(lat,lng,now,playerId).run();
  return notes;
}
function offsetPoint(lat,lng,bearingDeg,distM){
  const R=6371000,d=distM/R,b=bearingDeg*Math.PI/180,p1=lat*Math.PI/180,l1=lng*Math.PI/180;
  const p2=Math.asin(Math.sin(p1)*Math.cos(d)+Math.cos(p1)*Math.sin(d)*Math.cos(b));
  const l2=l1+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(p1),Math.cos(d)-Math.sin(p1)*Math.sin(p2));
  return {lat:p2*180/Math.PI, lng:l2*180/Math.PI};
}
async function soloState(env, playerId){
  await env.DB.prepare("INSERT INTO solo_state(player_id) VALUES(?) ON CONFLICT DO NOTHING").bind(playerId).run();
  return env.DB.prepare("SELECT * FROM solo_state WHERE player_id=?").bind(playerId).first();
}
async function ensureBot(env, callsign){
  const existing = await env.DB.prepare("SELECT id FROM players WHERE callsign=? COLLATE NOCASE").bind(callsign).first();
  if (existing) {
    await env.DB.prepare("INSERT INTO bot_players(player_id,created_at) VALUES(?,?) ON CONFLICT DO NOTHING").bind(existing.id,Date.now()).run();
    return existing.id;
  }
  const id = "bot-" + callsign.toLowerCase().replace(/[^a-z0-9]+/g,"-");
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,"0")).join("");
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO players(id,callsign,token_hash,shards,last_grant,created_at) VALUES(?,?,?,?,?,?)")
      .bind(id,callsign,await sha256hex(token),0,now,now),
    env.DB.prepare("INSERT INTO bot_players(player_id,created_at) VALUES(?,?) ON CONFLICT DO NOTHING").bind(id,now),
  ]);
  return id;
}
async function activeBotCachesFor(env, playerId){
  const r = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM bot_caches bc JOIN caches c ON c.id=bc.cache_id
     WHERE bc.for_player_id=? AND c.claimed_by IS NULL`).bind(playerId).first();
  return r ? r.n : 0;
}
async function spawnRivalCaches(env, player, lat, lng){
  const st = await soloState(env, player.id);
  const now = Date.now();
  const active = await activeBotCachesFor(env, player.id);
  if (active >= BOT_CACHE_MAX) return {spawned:0, active, reason:"max"};
  if (now - st.last_spawn_at < BOT_SPAWN_COOLDOWN_MS)
    return {spawned:0, active, reason:"cooldown", retry_in_s:Math.ceil((BOT_SPAWN_COOLDOWN_MS-(now-st.last_spawn_at))/1000)};
  const want = BOT_CACHE_MAX - active;
  const spawned = [];
  for (let i=0;i<want;i++){
    const callsign = BOT_CALLSIGNS[randInt(0,BOT_CALLSIGNS.length-1)];
    const botId = await ensureBot(env, callsign);
    const pt = offsetPoint(lat,lng,Math.random()*360,randInt(50,400));
    const id = crypto.randomUUID(), golden = Math.random()<0.10;
    const shards = golden ? randInt(75,150) : randInt(9,27);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO caches(id,owner_id,lat,lng,shards,dropped_at,rarity,golden) VALUES(?,?,?,?,?,?,?,?)").bind(id,botId,pt.lat,pt.lng,shards,now,golden?"epic":"common",golden?1:0),
      env.DB.prepare("INSERT INTO bot_caches(cache_id,for_player_id,created_at) VALUES(?,?,?)").bind(id,player.id,now),
    ]);
    spawned.push({cache_id:id, owner_callsign:callsign, shards, golden});
  }
  await env.DB.prepare("UPDATE solo_state SET last_spawn_at=? WHERE player_id=?").bind(now,player.id).run();
  return {spawned:spawned.length, active:active+spawned.length, caches:spawned};
}
function publicFight(f, extra){
  return Object.assign({fight_id:f.id, rival_callsign:f.rival_callsign, is_bot:true,
    player_hp:Math.max(0,f.player_hp), rival_hp:Math.max(0,f.rival_hp),
    player_max_hp:f.player_max_hp, rival_max_hp:f.rival_max_hp,
    reward:f.reward, tier:f.tier||"medium",
    tier_label:(RIVAL_TIERS[f.tier]||RIVAL_TIERS.medium).label,
    tier_icon:(RIVAL_TIERS[f.tier]||RIVAL_TIERS.medium).icon,
    boost_power:Number(f.boost_power || 0), attack_power:Number(f.boost_power || 0),
    status:f.status, log:f.log}, extra||{});
}


// ---- Solo enemies: rival bots that spawn near you when no humans are around ----
const ENEMY_TARGET = 3, ENEMY_TTL_MS = 30*60*1000, ENEMY_FIGHT_RANGE_M = 75;
// Nearest rival spawns INSIDE fight range so Locate always gives you someone
// to fight right away; the rest close in from farther out.
const ENEMY_SPAWN_BANDS_M = [[40,70],[90,200],[180,380]], HUMAN_NEAR_M = 1000;
async function humansNearby(env, player, lat, lng){
  const now = Date.now();
  const rows = await env.DB.prepare(
    `SELECT pr.lat, pr.lng FROM presence pr JOIN players p ON p.id=pr.player_id
     LEFT JOIN bot_players b ON b.player_id=p.id
     WHERE pr.updated_at>? AND p.id<>? AND b.player_id IS NULL LIMIT 100`)
    .bind(now-PRESENCE_FRESH_MS, player.id).all();
  return rows.results.filter(r => haversineM(lat,lng,r.lat,r.lng) <= HUMAN_NEAR_M).length;
}
async function gpsJumped(env, player, lat, lng){
  // Anti-spoof sanity: flag movement faster than ~200 km/h from last known spot.
  const r = await env.DB.prepare("SELECT last_lat,last_lng,last_at FROM solo_progress WHERE player_id=?")
    .bind(player.id).first().catch(()=>null);
  if (!r || r.last_lat == null || !r.last_at) return false;
  const d = haversineM(Number(r.last_lat), Number(r.last_lng), lat, lng);
  const dtS = Math.max(1, (Date.now() - Number(r.last_at)) / 1000);
  return d > 1000 && d / dtS > 55;
}
function publicEnemy(e, lat, lng){
  const d = haversineM(lat, lng, e.lat, e.lng);
  return { enemy_id: e.id, callsign: e.callsign, is_bot: true, tier: e.tier,
    tier_label: (RIVAL_TIERS[e.tier]||RIVAL_TIERS.medium).label,
    tier_icon: (RIVAL_TIERS[e.tier]||RIVAL_TIERS.medium).icon,
    hp: e.hp, max_hp: e.max_hp, reward: e.reward,
    lat: e.lat, lng: e.lng, distance_m: Math.round(d),
    direction: compass(bearingDeg(lat, lng, e.lat, e.lng)),
    in_fight_range: d <= ENEMY_FIGHT_RANGE_M, expires_at: e.expires_at };
}
async function enemiesPayload(env, player, lat, lng){
  const now = Date.now();
  await touchPresence(env, player.id, lat, lng).catch(()=>{});
  await env.DB.prepare("UPDATE enemies SET status='expired' WHERE for_player_id=? AND status='active' AND expires_at<?")
    .bind(player.id, now).run();
  const humans = await humansNearby(env, player, lat, lng);
  // Real people nearby: rivals mostly step back so humans get the field, but
  // never leave the player with nobody to fight — one rival always stays.
  const target = humans > 0 ? 1 : ENEMY_TARGET;
  let rows = (await env.DB.prepare(
    "SELECT * FROM enemies WHERE for_player_id=? AND status='active' ORDER BY spawned_at")
    .bind(player.id).all()).results;
  const alive = [];
  for (const e of rows) {
    const d = haversineM(lat, lng, e.lat, e.lng);
    if (d > 1500) {
      await env.DB.prepare("UPDATE enemies SET status='expired' WHERE id=?").bind(e.id).run();
      continue;
    }
    // Enemies creep toward you over time, stopping at standoff distance.
    const mins = Math.max(0, (now - Number(e.last_move_at || e.spawned_at)) / 60000);
    const step = Math.min(60, mins * 45, Math.max(0, d - 55));
    if (step > 2) {
      const pt = offsetPoint(e.lat, e.lng, bearingDeg(e.lat, e.lng, lat, lng), step);
      e.lat = pt.lat; e.lng = pt.lng; e.last_move_at = now;
      await env.DB.prepare("UPDATE enemies SET lat=?,lng=?,last_move_at=? WHERE id=?")
        .bind(e.lat, e.lng, now, e.id).run();
    }
    alive.push(e);
  }
  let spawned = 0;
  while (alive.length < target) {
    let pick = pickRival();
    for (let tries = 0; tries < 8 && alive.some(e => e.callsign === pick.callsign); tries++) pick = pickRival();
    const band = ENEMY_SPAWN_BANDS_M[Math.min(alive.length, ENEMY_SPAWN_BANDS_M.length - 1)];
    const pt = offsetPoint(lat, lng, Math.random()*360, randInt(band[0], band[1]));
    const e = { id: crypto.randomUUID(), for_player_id: player.id, callsign: pick.callsign,
      tier: pick.tier, hp: pick.hp, max_hp: pick.hp, reward: pick.reward,
      lat: pt.lat, lng: pt.lng, status: "active",
      spawned_at: now, expires_at: now + ENEMY_TTL_MS, last_move_at: now };
    await env.DB.prepare(
      `INSERT INTO enemies(id,for_player_id,callsign,tier,hp,max_hp,reward,lat,lng,status,spawned_at,expires_at,last_move_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(e.id,e.for_player_id,e.callsign,e.tier,e.hp,e.max_hp,e.reward,e.lat,e.lng,e.status,e.spawned_at,e.expires_at,e.last_move_at).run();
    alive.push(e); spawned++;
  }
  // Guarantee: at least one rival is always inside fight range after Locate.
  // If every rival is farther out (old far spawns, or you walked away), the
  // nearest one closes in to striking distance instead of leaving you hunting.
  if (alive.length && !alive.some(e => haversineM(lat, lng, e.lat, e.lng) <= ENEMY_FIGHT_RANGE_M)) {
    const nearest = alive.slice().sort((a,b) =>
      haversineM(lat, lng, a.lat, a.lng) - haversineM(lat, lng, b.lat, b.lng))[0];
    const pt = offsetPoint(lat, lng, bearingDeg(lat, lng, nearest.lat, nearest.lng), randInt(50, 65));
    nearest.lat = pt.lat; nearest.lng = pt.lng; nearest.last_move_at = now;
    await env.DB.prepare("UPDATE enemies SET lat=?,lng=?,last_move_at=? WHERE id=?")
      .bind(nearest.lat, nearest.lng, now, nearest.id).run();
  }
  const list = alive.map(e => publicEnemy(e, lat, lng)).sort((a,b)=>a.distance_m-b.distance_m);
  const near = list[0];
  return { enemies: list, humans_nearby: humans, solo: humans === 0, spawned,
    fight_range_m: ENEMY_FIGHT_RANGE_M,
    message: (humans > 0 ? "Real players are near you — hunt their spoils and say hello. One rival stays so you always have a fight. " : "")
      + (near ? "👾 " + near.callsign + " is " + near.distance_m + "m " + near.direction
          + (near.in_fight_range ? " — IN FIGHT RANGE, tap ⚔️ FIGHT below or on the map!"
                                 : " — head " + near.direction + ", fight inside " + ENEMY_FIGHT_RANGE_M + "m.")
        : "Rival enemies are closing in — walk inside " + ENEMY_FIGHT_RANGE_M + "m to fight one.") };
}

// ---- Nearby people: presence, invites, messaging (privacy-first) ----
const PRESENCE_FRESH_MS = 15*60*1000, PEOPLE_RADIUS_M = 5000;
const INVITE_TTL_MS = 60*60*1000, MESSAGE_MAX = 500;
async function touchPresence(env, playerId, lat, lng){
  await env.DB.prepare(
    "INSERT INTO presence(player_id,lat,lng,updated_at) VALUES(?,?,?,?) ON CONFLICT(player_id) DO UPDATE SET lat=?,lng=?,updated_at=?")
    .bind(playerId,lat,lng,Date.now(),lat,lng,Date.now()).run();
}
function distanceBand(d){
  return d < 100 ? "under 100m" : d < 500 ? "100-500m" : d < 1000 ? "500m-1km" : "1-5km";
}
async function isBlockedEither(env, a, b){
  const r = await env.DB.prepare(
    "SELECT 1 AS x FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) LIMIT 1")
    .bind(a,b,b,a).first();
  return !!r;
}
async function acceptedChat(env, a, b){
  return env.DB.prepare(
    `SELECT * FROM invites WHERE status='accepted'
     AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?)) ORDER BY created_at DESC`)
    .bind(a,b,b,a).first();
}
const BANNED_WORDS = ["nigger","nigga","faggot","kike","spic","chink","retard"];
function cleanMessage(text){
  const body = String(text||"").replace(/\s+/g," ").trim().slice(0, MESSAGE_MAX);
  if (!body) return {error:"Type a message first."};
  const low = " " + body.toLowerCase().replace(/[^a-z0-9 ]+/g," ") + " ";
  if (BANNED_WORDS.some(w => low.includes(" "+w+" ") || low.includes(" "+w+"s ")))
    return {error:"That message can't be sent — keep it respectful."};
  return {body};
}
async function peoplePayload(env, player, lat, lng){
  const now = Date.now();
  await env.DB.prepare("UPDATE invites SET status='expired' WHERE status='pending' AND expires_at<?").bind(now).run();
  const rows = await env.DB.prepare(
    `SELECT p.id, p.callsign, p.avatar, pr.lat, pr.lng, pr.updated_at
     FROM presence pr JOIN players p ON p.id=pr.player_id
     LEFT JOIN bot_players b ON b.player_id=p.id
     WHERE pr.updated_at>? AND p.id<>? AND b.player_id IS NULL
     ORDER BY pr.updated_at DESC LIMIT 100`).bind(now-PRESENCE_FRESH_MS, player.id).all();
  const nearby = [];
  for (const r of rows.results) {
    const d = haversineM(lat,lng,r.lat,r.lng);
    if (d > PEOPLE_RADIUS_M) continue;
    if (await isBlockedEither(env, player.id, r.id)) continue;
    const chat = await acceptedChat(env, player.id, r.id);
    const pend = await env.DB.prepare(
      `SELECT id,status,from_id FROM invites WHERE status='pending' AND expires_at>?
       AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?)) ORDER BY created_at DESC`)
      .bind(now,player.id,r.id,r.id,player.id).first();
    nearby.push({player_id:r.id, callsign:r.callsign, avatar:r.avatar,
      distance_band:distanceBand(d), direction:compass(bearingDeg(lat,lng,r.lat,r.lng)),
      seen_min_ago:Math.max(0,Math.round((now-r.updated_at)/60000)),
      chat_id: chat ? chat.id : null,
      invite_status: chat ? "accepted" : pend ? (pend.from_id===player.id ? "invite_sent" : "invite_received") : null,
      invite_id: pend ? pend.id : null});
  }
  nearby.sort((a,b)=>a.seen_min_ago-b.seen_min_ago);
  const inv = await env.DB.prepare(
    `SELECT i.id, i.from_id, i.created_at, i.expires_at, p.callsign, p.avatar
     FROM invites i JOIN players p ON p.id=i.from_id
     WHERE i.to_id=? AND i.status='pending' AND i.expires_at>? ORDER BY i.created_at DESC`)
    .bind(player.id, now).all();
  const chatsR = await env.DB.prepare(
    `SELECT i.id AS chat_id, i.created_at,
       CASE WHEN i.from_id=? THEN i.to_id ELSE i.from_id END AS other_id
     FROM invites i WHERE i.status='accepted' AND (i.from_id=? OR i.to_id=?)
     ORDER BY i.created_at DESC LIMIT 50`).bind(player.id,player.id,player.id).all();
  const chats = [];
  for (const c of chatsR.results) {
    if (await isBlockedEither(env, player.id, c.other_id)) continue;
    const other = await env.DB.prepare("SELECT callsign,avatar FROM players WHERE id=?").bind(c.other_id).first();
    if (!other) continue;
    const unread = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM messages WHERE chat_id=? AND sender_id<>? AND read_at IS NULL")
      .bind(c.chat_id, player.id).first();
    const last = await env.DB.prepare(
      "SELECT body,created_at,sender_id FROM messages WHERE chat_id=? ORDER BY created_at DESC LIMIT 1")
      .bind(c.chat_id).first();
    chats.push({chat_id:c.chat_id, player_id:c.other_id, callsign:other.callsign, avatar:other.avatar,
      unread: unread ? unread.n : 0,
      last_message: last ? last.body.slice(0,80) : null,
      last_at: last ? last.created_at : c.created_at});
  }
  chats.sort((a,b)=>b.last_at-a.last_at);
  return {nearby, invites: inv.results.map(i=>({invite_id:i.id, from_id:i.from_id,
      callsign:i.callsign, avatar:i.avatar, created_at:i.created_at, expires_at:i.expires_at})),
    chats, unread_total: chats.reduce((n,c)=>n+c.unread,0)};
}

async function handleApi(env, req, url) {
  await ensureSchema(env);
  const path = url.pathname;
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const ipKey = "ip:" + (await sha256hex(ip)).slice(0, 16);

  if (path === "/api/health") return json({ ok: true, game: "iZ://WarZ", time: Date.now() });

  if (path === "/api/stripe-webhook" && req.method === "POST") return stripeWebhook(env, req);

  if (path === "/api/register" && req.method === "POST") {
    const regRate = await rateLimitInfo(env, ipKey + ":reg", 10, 3600e3);
    if (!regRate.ok) return rateErr(regRate.retryAfter);
    const body = await req.json().catch(() => ({}));
    const callsign = String(body.callsign || "").trim().slice(0, 24);
    if (!/^[A-Za-z0-9 _.\-]{2,24}$/.test(callsign)) return err("callsign must be 2-24 letters/numbers");
    const existing = await env.DB.prepare("SELECT id FROM players WHERE callsign=? COLLATE NOCASE").bind(callsign).first();
    if (existing) return err("callsign taken — pick another one", 409);
    const id = crypto.randomUUID();
    const token = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, "0")).join("");
    const now = Date.now();
    await env.DB.prepare("INSERT INTO players(id,callsign,token_hash,shards,last_grant,created_at) VALUES(?,?,?,?,?,?)")
      .bind(id, callsign, await sha256hex(token), STARTER_SHARDS, now, now).run();
    const p = await env.DB.prepare("SELECT * FROM players WHERE id=?").bind(id).first();
    return json({ token, player: publicPlayer(p, await ownedCostumes(env, id)) });
  }

  const player = await auth(env, req);
  if (!player) return err("unauthorized — register first", 401);
  // Tiered limits: the client polls people every 5s + enemies every 30s, so the
  // old single 240/hour cap blocked legit play (incl. avatar retakes) within minutes.
  const isAvatarSave = path === "/api/avatar" || path === "/api/avatar-photo";
  const isSensitive = ["/api/fight/start", "/api/fight/action", "/api/enemies/fight",
    "/api/claim", "/api/drop", "/api/spend", "/api/checkout-link", "/api/rival-cache"].includes(path);
  let rate;
  if (isAvatarSave) rate = await rateLimitInfo(env, "av:" + player.id, 120, 3600e3);
  else if (isSensitive) rate = await rateLimitInfo(env, "sens:" + player.id, 600, 3600e3);
  else if (req.method === "GET") rate = await rateLimitInfo(env, "read:" + player.id, 10000, 3600e3);
  else rate = await rateLimitInfo(env, "write:" + player.id, 1200, 3600e3);
  if (!rate.ok) return rateErr(rate.retryAfter);

  if (path === "/api/me" && req.method === "GET") {
    const st = await env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM fights WHERE player_id=? AND status='lost') AS deaths,
        (SELECT COUNT(*) FROM caches WHERE claimed_by=? AND owner_id<>?) AS claims,
        (SELECT COUNT(*) FROM caches WHERE claimed_by=? AND owner_id=?) AS reclaims`)
      .bind(player.id, player.id, player.id, player.id, player.id).first().catch(()=>null);
    return json({ player: publicPlayer(player, await ownedCostumes(env, player.id)),
      photo: player.photo || null,
      stats: st ? { deaths: st.deaths, claims: st.claims, reclaims: st.reclaims }
                : { deaths: 0, claims: 0, reclaims: 0 },
      progress: questPayload(await progressRow(env, player.id)), checkout: STRIPE_CHECKOUT,
      premium_costumes: PREMIUM_COSTUMES, free_costumes: FREE_COSTUMES, spend_prices: SPEND_PRICES });
  }

  if (path === "/api/respawn" && req.method === "POST") {
    const now = Date.now();
    if (player.shards > 0) return err("you still hold shards");
    if (now - player.last_grant < LOCKOUT_MS) return err("respawn grant recharges in " + Math.ceil((LOCKOUT_MS - (now - player.last_grant)) / 3600e3) + "h — hunt a cache instead");
    await env.DB.prepare("UPDATE players SET shards=?, last_grant=? WHERE id=?").bind(STARTER_SHARDS, now, player.id).run();
    return json({ shards: STARTER_SHARDS });
  }

  if (path === "/api/spend" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const item = String(body.item || "");
    if (!Object.prototype.hasOwnProperty.call(SPEND_PRICES, item))
      return err("Pick Heal +25, Full heal, or Boost attack.");
    const cost = SPEND_PRICES[item];
    let upd;
    if (item === "heal25") {
      upd = await env.DB.prepare(
        "UPDATE players SET shards=shards-?, hp=MIN(?, hp+?) WHERE id=? AND shards>=? AND hp<?")
        .bind(cost, MAX_HP, HEAL25_AMOUNT, player.id, cost, MAX_HP).run();
    } else if (item === "heal_full") {
      upd = await env.DB.prepare(
        "UPDATE players SET shards=shards-?, hp=? WHERE id=? AND shards>=? AND hp<?")
        .bind(cost, MAX_HP, player.id, cost, MAX_HP).run();
    } else {
      upd = await env.DB.prepare(
        "UPDATE players SET shards=shards-?, boost_power=MIN(?, boost_power+?), boost_fights=MIN(?, boost_fights+?) WHERE id=? AND shards>=? AND (boost_power<? OR boost_fights<?)")
        .bind(cost, BOOST_POWER_CAP, BOOST_POWER_STEP, BOOST_FIGHTS_CAP, BOOST_FIGHTS_STEP,
          player.id, cost, BOOST_POWER_CAP, BOOST_FIGHTS_CAP).run();
    }
    if (!upd.meta.changes) {
      const fresh = await env.DB.prepare("SELECT * FROM players WHERE id=?").bind(player.id).first();
      if (fresh.shards < cost)
        return err("Not enough shards — that costs " + cost + " shards and you hold " + fresh.shards + ". Win a fight or claim spoils first.");
      if (item !== "boost" && fresh.hp >= MAX_HP)
        return err("Your health is already full (" + MAX_HP + "/" + MAX_HP + " HP) — no shards spent.");
      return err("Attack boost is already maxed (+" + BOOST_POWER_CAP + " power, " + BOOST_FIGHTS_CAP + " fights) — no shards spent.");
    }
    const fresh = await env.DB.prepare("SELECT * FROM players WHERE id=?").bind(player.id).first();
    let fight = null;
    if (item !== "boost") {
      // Healing mid-fight refills the HP you are fighting with, right away.
      await env.DB.prepare("UPDATE fights SET player_hp=?, updated_at=? WHERE player_id=? AND status='active'")
        .bind(fresh.hp, Date.now(), player.id).run();
    }
    const active = await env.DB.prepare("SELECT * FROM fights WHERE player_id=? AND status='active' ORDER BY created_at DESC").bind(player.id).first();
    if (active) fight = publicFight(active);
    const message = item === "heal25"
      ? "❤️ Healed +" + HEAL25_AMOUNT + " HP for " + cost + " shards. Health: " + fresh.hp + "/" + MAX_HP + "."
      : item === "heal_full"
        ? "❤️ Full heal for " + cost + " shards. Health: " + fresh.hp + "/" + MAX_HP + "."
        : "⚔️ Attack boosted +" + fresh.boost_power + " power for your next " + fresh.boost_fights + " fight(s), for " + cost + " shards.";
    return json({ ok:true, item, cost, message, fight,
      player: publicPlayer(fresh, await ownedCostumes(env, player.id)) });
  }

  if (path === "/api/drop" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const lat = Number(body.lat), lng = Number(body.lng), acc = body.accuracy === undefined ? undefined : Number(body.accuracy);
    if (!validCoords(lat, lng, acc)) return err("invalid or too-imprecise location");
    if (player.shards <= 0) return err("no shards to drop");
    const id = crypto.randomUUID(), now = Date.now(), shards = player.shards;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO caches(id,owner_id,lat,lng,shards,dropped_at) VALUES(?,?,?,?,?,?)").bind(id, player.id, lat, lng, shards, now),
      env.DB.prepare("UPDATE players SET shards=0 WHERE id=?").bind(player.id),
    ]);
    return json({ cache_id: id, shards, dropped_at: now, owner_unlock_at: now + LOCKOUT_MS });
  }

  if (path === "/api/nearby" && req.method === "GET") {
    const lat = Number(url.searchParams.get("lat")), lng = Number(url.searchParams.get("lng"));
    if (!validCoords(lat, lng)) return err("invalid location");
    await touchPresence(env, player.id, lat, lng).catch(()=>{});
    const walkNotes = await trackWalk(env, player.id, lat, lng).catch(()=>[]);
    let r = await env.DB.prepare(
      `SELECT c.*, p.callsign AS owner_callsign, (b.player_id IS NOT NULL) AS is_bot
       FROM caches c JOIN players p ON p.id=c.owner_id
       LEFT JOIN bot_players b ON b.player_id=c.owner_id
       WHERE c.claimed_by IS NULL ORDER BY c.dropped_at DESC LIMIT 200`).all();
    // Solo play: if nothing huntable near this player, rival bots drop spoils nearby.
    const huntableNear = r.results.some(c => c.owner_id !== player.id && haversineM(lat,lng,c.lat,c.lng) <= 5000);
    if (!huntableNear) {
      const sp = await spawnRivalCaches(env, player, lat, lng).catch(()=>null);
      if (sp && sp.spawned > 0) {
        r = await env.DB.prepare(
          `SELECT c.*, p.callsign AS owner_callsign, (b.player_id IS NOT NULL) AS is_bot
           FROM caches c JOIN players p ON p.id=c.owner_id
           LEFT JOIN bot_players b ON b.player_id=c.owner_id
           WHERE c.claimed_by IS NULL ORDER BY c.dropped_at DESC LIMIT 200`).all();
      }
    }
    const now = Date.now();
    const out = [];
    for (const c of r.results) {
      const d = haversineM(lat, lng, c.lat, c.lng);
      if (d > 5000) continue;
      const mine = c.owner_id === player.id;
      const locked = mine && now - c.dropped_at < LOCKOUT_MS;
      const item = {
        cache_id: c.id, owner_callsign: c.owner_callsign, shards: c.shards, mine, is_bot: !!c.is_bot,
        golden: !!c.golden, rarity: c.rarity || "common",
        dropped_at: c.dropped_at, owner_locked: locked,
        owner_unlock_at: c.dropped_at + LOCKOUT_MS,
        distance_band: d <= CLAIM_RADIUS_M ? "in claim radius" : d < 100 ? "under 100m" : d < 500 ? "100-500m" : d < 1000 ? "500m-1km" : "1-5km",
        direction: compass(bearingDeg(lat, lng, c.lat, c.lng)),
        in_claim_radius: d <= CLAIM_RADIUS_M,
      };
      if (d <= CLAIM_RADIUS_M) { item.lat = c.lat; item.lng = c.lng; item.distance_m = Math.round(d); }
      out.push(item);
    }
    out.sort((a, b) => (b.in_claim_radius - a.in_claim_radius) || (b.dropped_at - a.dropped_at));
    return json({ caches: out, claim_radius_m: CLAIM_RADIUS_M, rewards: walkNotes,
      progress: questPayload(await progressRow(env, player.id)) });
  }

  if (path === "/api/claim" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const lat = Number(body.lat), lng = Number(body.lng), acc = body.accuracy === undefined ? undefined : Number(body.accuracy);
    if (!validCoords(lat, lng, acc)) return err("invalid or too-imprecise location");
    const c = await env.DB.prepare("SELECT * FROM caches WHERE id=?").bind(String(body.cache_id || "")).first();
    if (!c) return err("cache not found", 404);
    if (c.claimed_by) return err("already claimed", 409);
    const now = Date.now();
    if (c.owner_id === player.id && now - c.dropped_at < LOCKOUT_MS)
      return err("owner lockout: you cannot reclaim your own spoils for 24 hours", 403);
    const d = haversineM(lat, lng, c.lat, c.lng);
    if (d > CLAIM_RADIUS_M) return err("outside claim radius (" + Math.round(d) + "m away, need " + CLAIM_RADIUS_M + "m)", 403);
    const upd = await env.DB.prepare("UPDATE caches SET claimed_by=?, claimed_at=? WHERE id=? AND claimed_by IS NULL")
      .bind(player.id, now, c.id).run();
    if (!upd.meta.changes) return err("already claimed", 409);
    let rarity="common", bonus=0;
    if(c.golden){ rarity="epic"; }
    else if(c.owner_id!==player.id){
      const roll=Math.random();
      if(roll<0.08){rarity="epic";bonus=c.shards;}
      else if(roll<0.30){rarity="rare";bonus=Math.ceil(c.shards/2);}
    }
    const total=c.shards+bonus;
    await env.DB.prepare("UPDATE players SET shards=shards+? WHERE id=?").bind(total, player.id).run();
    const notes=[];
    if(c.golden)notes.push("🌟 GOLDEN CACHE! "+total+" shards — huge find!");
    else if(rarity==="epic")notes.push("🟣 EPIC loot! Bonus +"+bonus+" shards!");
    else if(rarity==="rare")notes.push("🔵 Rare loot! Bonus +"+bonus+" shards!");
    notes.push(...await addXp(env,player.id,c.golden?50:15));
    notes.push(...await bumpProgress(env,player.id,"claims",1));
    notes.push(...await trackWalk(env,player.id,lat,lng));
    const p = await env.DB.prepare("SELECT * FROM players WHERE id=?").bind(player.id).first();
    return json({ claimed: true, shards_won: total, base_shards:c.shards, bonus_shards:bonus,
      rarity, golden:!!c.golden, shards: p.shards, rewards:notes,
      progress: questPayload(await progressRow(env,player.id)),
      player: publicPlayer(p, await ownedCostumes(env,player.id)) });
  }

  if (path === "/api/rival-cache" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const lat = Number(body.lat), lng = Number(body.lng), acc = body.accuracy === undefined ? undefined : Number(body.accuracy);
    if (!validCoords(lat, lng, acc)) return err("invalid or too-imprecise location");
    const sp = await spawnRivalCaches(env, player, lat, lng);
    if (sp.spawned === 0 && sp.reason === "cooldown")
      return err("rival spoils already dropped near you — hunt those first. More rivals in about " + Math.ceil(sp.retry_in_s/60) + " min.", 429);
    if (sp.spawned === 0)
      return json({spawned:0, active:sp.active, message:"🤖 Rival spoils are already out there (" + sp.active + " caches) — check your radar."});
    const gold=(sp.caches||[]).some(c=>c.golden);
    return json({spawned:sp.spawned, active:sp.active,
      message:(gold?"🌟 A GOLDEN cache is out there — worth big shards! ":"")+"🤖 " + sp.spawned + " rival cache(s) dropped 50-400m away. Walk the fuzzy signal down and claim inside 25m."});
  }

  if (path === "/api/fight/start" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const lat = Number(body.lat), lng = Number(body.lng), acc = body.accuracy === undefined ? undefined : Number(body.accuracy);
    if (!validCoords(lat, lng, acc)) return err("invalid or too-imprecise location");
    const active = await env.DB.prepare("SELECT * FROM fights WHERE player_id=? AND status='active' ORDER BY created_at DESC").bind(player.id).first();
    if (active) return json({fight: publicFight(active), resumed:true});
    const st = await soloState(env, player.id);
    const now = Date.now(), today = new Date(now).toISOString().slice(0,10);
    const wins = st.fight_day === today ? st.wins_today : 0;
    if (wins >= FIGHT_DAILY_WIN_CAP) return err("daily rival-win cap reached (" + FIGHT_DAILY_WIN_CAP + ") — hunt caches, rivals return tomorrow", 429);
    if (now - st.last_fight_at < FIGHT_COOLDOWN_MS)
      return err("rival cooldown: next fight in about " + Math.ceil((FIGHT_COOLDOWN_MS-(now-st.last_fight_at))/60000) + " min", 429);
    const pick = pickRival();
    const rival = pick.callsign;
    const rivalHp = pick.hp;
    const startHp = Math.max(1, Math.min(MAX_HP, Number(player.hp ?? MAX_HP)));
    const boostPower = Number(player.boost_fights || 0) > 0
      ? Math.max(0, Math.min(BOOST_POWER_CAP, Number(player.boost_power || 0))) : 0;
    const f = {id:crypto.randomUUID(), player_id:player.id, rival_callsign:rival,
      player_hp:startHp, rival_hp:rivalHp, player_max_hp:MAX_HP, rival_max_hp:rivalHp,
      reward:pick.reward, tier:pick.tier, boost_power:boostPower, status:"active", lat, lng,
      log:pick.icon + " " + pick.label + ": 🤖 " + rival + " steps out of the dark (" + rivalHp + " HP, win " + pick.reward + " shards). Win, or die and drop yours." +
        (boostPower ? " Your +" + boostPower + " attack boost is active for this fight." : "") +
        (startHp < MAX_HP ? " You start at " + startHp + "/" + MAX_HP + " HP — spend shards to heal." : ""),
      created_at:now, updated_at:now};
    const stmts = [
      env.DB.prepare(`INSERT INTO fights(id,player_id,rival_callsign,player_hp,rival_hp,player_max_hp,rival_max_hp,reward,boost_power,status,lat,lng,log,created_at,updated_at,tier)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(f.id,f.player_id,f.rival_callsign,f.player_hp,f.rival_hp,f.player_max_hp,f.rival_max_hp,f.reward,f.boost_power,f.status,f.lat,f.lng,f.log,f.created_at,f.updated_at,f.tier),
      env.DB.prepare("UPDATE solo_state SET last_fight_at=?, fight_day=?, wins_today=? WHERE player_id=?").bind(now,today,wins,player.id),
    ];
    if (boostPower > 0) {
      // One boosted fight is consumed when the fight starts; the snapshot on
      // the fight row keeps the bonus for this fight even if it was the last.
      stmts.push(env.DB.prepare(
        "UPDATE players SET boost_fights=MAX(0,boost_fights-1), boost_power=CASE WHEN boost_fights-1<=0 THEN 0 ELSE boost_power END WHERE id=?")
        .bind(player.id));
    }
    await env.DB.batch(stmts);
    return json({fight: publicFight(f)});
  }

  if (path === "/api/fight/action" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    if (!["attack","heavy","flee"].includes(action)) return err("action must be attack, heavy, or flee");
    const f = await env.DB.prepare("SELECT * FROM fights WHERE id=? AND player_id=?").bind(String(body.fight_id||""), player.id).first();
    if (!f) return err("fight not found", 404);
    if (f.status !== "active") return json({fight: publicFight(f), already_over:true});
    const now = Date.now();
    const lat = Number.isFinite(Number(body.lat)) ? Number(body.lat) : f.lat;
    const lng = Number.isFinite(Number(body.lng)) ? Number(body.lng) : f.lng;
    let log = f.log;
    const finish = async (status, extra) => {
      const persistentHp = status === "lost" ? DEATH_HP : Math.max(0, Math.min(MAX_HP, f.player_hp));
      await env.DB.batch([
        env.DB.prepare("UPDATE fights SET player_hp=?,rival_hp=?,status=?,log=?,updated_at=? WHERE id=?")
          .bind(f.player_hp,f.rival_hp,status,log,now,f.id),
        env.DB.prepare("UPDATE solo_state SET last_fight_at=? WHERE player_id=?").bind(now,player.id),
        env.DB.prepare("UPDATE players SET hp=? WHERE id=?").bind(persistentHp,player.id),
      ]);
      f.status = status; f.log = log;
      const p = await env.DB.prepare("SELECT * FROM players WHERE id=?").bind(player.id).first();
      return json({fight: publicFight(f), shards:p.shards, hp:p.hp, max_hp:MAX_HP,
        player: publicPlayer(p, await ownedCostumes(env, player.id)), ...(extra||{})});
    };
    if (action === "flee") {
      if (f.enemy_id) await env.DB.prepare("UPDATE enemies SET status='fled' WHERE id=?").bind(f.enemy_id).run().catch(()=>{});
      log += "\n🏃 You fled. No shards lost. Rival cooldown started.";
      return finish("fled", {message:"You fled — no penalty beyond the cooldown."});
    }
    const heavy = action === "heavy";
    const hitChance = heavy ? 0.60 : 0.90;
    if (Math.random() < hitChance) {
      const boost = Math.max(0, Number(f.boost_power || 0));
      const dmg = (heavy ? randInt(22,38) : randInt(12,22)) + boost;
      f.rival_hp -= dmg;
      log += "\n" + (heavy ? "💥 Heavy swing" : "⚔️ Attack") + " hits " + f.rival_callsign + " for " + dmg +
        (boost ? " (includes +" + boost + " boost)" : "") + ".";
    } else {
      log += "\n💨 Your " + (heavy ? "heavy swing" : "attack") + " missed.";
      if (heavy) f.player_hp -= 5, log += " You overextended (-5 HP).";
    }
    if (f.rival_hp <= 0) {
      f.rival_hp = 0;
      const st = await soloState(env, player.id);
      const today = new Date(now).toISOString().slice(0,10);
      const wins = (st.fight_day === today ? st.wins_today : 0) + 1;
      await env.DB.batch([
        env.DB.prepare("UPDATE players SET shards=shards+? WHERE id=?").bind(f.reward,player.id),
        env.DB.prepare("UPDATE solo_state SET fight_day=?, wins_today=? WHERE player_id=?").bind(today,wins,player.id),
      ]);
      const notes=[];
      notes.push(...await addXp(env,player.id,(RIVAL_TIERS[f.tier]||RIVAL_TIERS.medium).xp));
      notes.push(...await bumpProgress(env,player.id,"wins",1));
      if (f.enemy_id) {
        await env.DB.prepare("UPDATE enemies SET status='defeated', hp=0 WHERE id=?").bind(f.enemy_id).run().catch(()=>{});
        const botId = await ensureBot(env, f.rival_callsign).catch(()=>null);
        if (botId) {
          const dropId = crypto.randomUUID(), dropShards = randInt(5,15);
          await env.DB.batch([
            env.DB.prepare("INSERT INTO caches(id,owner_id,lat,lng,shards,dropped_at) VALUES(?,?,?,?,?,?)")
              .bind(dropId, botId, f.lat, f.lng, dropShards, now),
            env.DB.prepare("INSERT INTO bot_caches(cache_id,for_player_id,created_at) VALUES(?,?,?)")
              .bind(dropId, player.id, now),
          ]).catch(()=>{});
          log += "\n🎁 " + f.rival_callsign + " dropped a spoils cache right here (" + dropShards + " shards) — claim it inside 25m!";
        }
      }
      log += "\n🏆 " + f.rival_callsign + " is down! You won " + f.reward + " shards." + (notes.length?"\n"+notes.join("\n"):"");
      return finish("won", {message:"🏆 Victory! +" + f.reward + " shards.", shards_won:f.reward, rewards:notes,
        progress: questPayload(await progressRow(env,player.id))});
    }
    const ct=(RIVAL_TIERS[f.tier]||RIVAL_TIERS.medium).counter;
    const counter = randInt(ct[0],ct[1]);
    f.player_hp -= counter;
    log += "\n🤖 " + f.rival_callsign + " hits back for " + counter + ".";
    if (f.player_hp <= 0) {
      f.player_hp = 0;
      const fresh = await env.DB.prepare("SELECT shards FROM players WHERE id=?").bind(player.id).first();
      const dropped = fresh.shards;
      let cacheId = null;
      if (dropped > 0) {
        cacheId = crypto.randomUUID();
        await env.DB.batch([
          env.DB.prepare("INSERT INTO caches(id,owner_id,lat,lng,shards,dropped_at) VALUES(?,?,?,?,?,?)").bind(cacheId,player.id,lat,lng,dropped,now),
          env.DB.prepare("UPDATE players SET shards=0 WHERE id=?").bind(player.id),
        ]);
      }
      log += "\n💀 You died. You wake at " + DEATH_HP + "/" + MAX_HP + " HP. " + (dropped > 0
        ? "Your " + dropped + " shards dropped right here — owner lockout 24h, up for grabs."
        : "You held no shards to drop.");
      return finish("lost", {message:"💀 You died — spoils dropped, 24h owner lockout.", dropped_shards:dropped, cache_id:cacheId});
    }
    await env.DB.batch([
      env.DB.prepare("UPDATE fights SET player_hp=?,rival_hp=?,log=?,updated_at=? WHERE id=?")
        .bind(f.player_hp,f.rival_hp,log,now,f.id),
      env.DB.prepare("UPDATE players SET hp=? WHERE id=?")
        .bind(Math.max(0, Math.min(MAX_HP, f.player_hp)), player.id),
    ]);
    f.log = log;
    const pNow = await env.DB.prepare("SELECT * FROM players WHERE id=?").bind(player.id).first();
    return json({fight: publicFight(f), hp:pNow.hp, max_hp:MAX_HP,
      player: publicPlayer(pNow, await ownedCostumes(env, player.id))});
  }


  if (path === "/api/enemies" && req.method === "GET") {
    const lat = Number(url.searchParams.get("lat")), lng = Number(url.searchParams.get("lng"));
    if (!validCoords(lat, lng)) return err("invalid location");
    if (await gpsJumped(env, player, lat, lng))
      return err("Your location jumped too fast — wait a moment where you are, then refresh.", 400);
    const payload = await enemiesPayload(env, player, lat, lng);
    await trackWalk(env, player.id, lat, lng).catch(()=>[]);
    return json(payload);
  }

  if (path === "/api/enemies/fight" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const lat = Number(body.lat), lng = Number(body.lng), acc = body.accuracy === undefined ? undefined : Number(body.accuracy);
    if (!validCoords(lat, lng, acc)) return err("invalid or too-imprecise location");
    if (await gpsJumped(env, player, lat, lng))
      return err("Your location jumped too fast — wait a moment where you are, then try again.", 400);
    const active = await env.DB.prepare("SELECT * FROM fights WHERE player_id=? AND status='active' ORDER BY created_at DESC").bind(player.id).first();
    if (active) return json({fight: publicFight(active), resumed:true});
    const e = await env.DB.prepare("SELECT * FROM enemies WHERE id=? AND for_player_id=? AND status='active'")
      .bind(String(body.enemy_id || ""), player.id).first();
    if (!e) return err("That enemy is gone — refresh and pick another.", 404);
    const d = haversineM(lat, lng, e.lat, e.lng);
    if (d > ENEMY_FIGHT_RANGE_M)
      return err("Too far to fight — " + Math.round(d) + "m away, get inside " + ENEMY_FIGHT_RANGE_M + "m.", 403);
    const st = await soloState(env, player.id);
    const now = Date.now(), today = new Date(now).toISOString().slice(0,10);
    const wins = st.fight_day === today ? st.wins_today : 0;
    if (wins >= FIGHT_DAILY_WIN_CAP) return err("daily rival-win cap reached (" + FIGHT_DAILY_WIN_CAP + ") — hunt caches, rivals return tomorrow", 429);
    const startHp = Math.max(1, Math.min(MAX_HP, Number(player.hp ?? MAX_HP)));
    const boostPower = Number(player.boost_fights || 0) > 0
      ? Math.max(0, Math.min(BOOST_POWER_CAP, Number(player.boost_power || 0))) : 0;
    const f = {id:crypto.randomUUID(), player_id:player.id, rival_callsign:e.callsign,
      player_hp:startHp, rival_hp:e.hp, player_max_hp:MAX_HP, rival_max_hp:e.max_hp,
      reward:e.reward, tier:e.tier, boost_power:boostPower, status:"active", lat:e.lat, lng:e.lng,
      log:(RIVAL_TIERS[e.tier]||RIVAL_TIERS.medium).icon + " You caught up to " + e.callsign +
        " (" + e.hp + " HP, win " + e.reward + " shards). Win, or die and drop yours." +
        (boostPower ? " Your +" + boostPower + " attack boost is active for this fight." : ""),
      created_at:now, updated_at:now};
    const stmts = [
      env.DB.prepare(`INSERT INTO fights(id,player_id,rival_callsign,player_hp,rival_hp,player_max_hp,rival_max_hp,reward,boost_power,status,lat,lng,log,created_at,updated_at,tier,enemy_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(f.id,f.player_id,f.rival_callsign,f.player_hp,f.rival_hp,f.player_max_hp,f.rival_max_hp,f.reward,f.boost_power,f.status,f.lat,f.lng,f.log,f.created_at,f.updated_at,f.tier,e.id),
      env.DB.prepare("UPDATE solo_state SET last_fight_at=?, fight_day=?, wins_today=? WHERE player_id=?").bind(now,today,wins,player.id),
    ];
    if (boostPower > 0) stmts.push(env.DB.prepare(
      "UPDATE players SET boost_fights=MAX(0,boost_fights-1), boost_power=CASE WHEN boost_fights-1<=0 THEN 0 ELSE boost_power END WHERE id=?")
      .bind(player.id));
    await env.DB.batch(stmts);
    return json({fight: publicFight(f)});
  }

  if (path === "/api/people" && req.method === "GET") {
    const lat = Number(url.searchParams.get("lat")), lng = Number(url.searchParams.get("lng"));
    if (!validCoords(lat, lng)) return err("invalid location");
    await touchPresence(env, player.id, lat, lng);
    return json(await peoplePayload(env, player, lat, lng));
  }

  if (path === "/api/people/invite" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const targetId = String(body.player_id || "");
    if (!targetId || targetId === player.id) return err("Pick a nearby player to invite.");
    if (!(await rateLimit(env, "inv:" + player.id, 10, 3600e3)))
      return err("Invite limit reached for this hour — slow down a little.", 429);
    const target = await env.DB.prepare(
      `SELECT p.id,p.callsign FROM players p LEFT JOIN bot_players b ON b.player_id=p.id
       WHERE p.id=? AND b.player_id IS NULL`).bind(targetId).first();
    if (!target) return err("That player was not found.", 404);
    if (await isBlockedEither(env, player.id, targetId))
      return err("You can't invite this player.", 403);
    const now = Date.now();
    const mine = await env.DB.prepare("SELECT * FROM presence WHERE player_id=?").bind(player.id).first();
    const theirs = await env.DB.prepare("SELECT * FROM presence WHERE player_id=?").bind(targetId).first();
    if (!mine || !theirs || now-mine.updated_at > PRESENCE_FRESH_MS || now-theirs.updated_at > PRESENCE_FRESH_MS)
      return err("Locate first — invites are for people near you right now.", 403);
    if (haversineM(mine.lat,mine.lng,theirs.lat,theirs.lng) > PEOPLE_RADIUS_M)
      return err("That player is too far away to invite.", 403);
    const chat = await acceptedChat(env, player.id, targetId);
    if (chat) return json({ok:true, status:"accepted", chat_id:chat.id,
      message:"You already chat with " + target.callsign + "."});
    const pend = await env.DB.prepare(
      `SELECT * FROM invites WHERE status='pending' AND expires_at>?
       AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?)) ORDER BY created_at DESC`)
      .bind(now,player.id,targetId,targetId,player.id).first();
    if (pend) return json({ok:true, status:"pending", invite_id:pend.id,
      message: pend.from_id===player.id
        ? "Invite already sent to " + target.callsign + " — waiting for them to accept."
        : target.callsign + " already invited you — accept it in People near you."});
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO invites(id,from_id,to_id,status,created_at,expires_at) VALUES(?,?,?,'pending',?,?)")
      .bind(id, player.id, targetId, now, now+INVITE_TTL_MS).run();
    return json({ok:true, status:"pending", invite_id:id,
      message:"Invite sent to " + target.callsign + ". You can message once they accept."});
  }

  if (path === "/api/people/respond" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    if (!["accept","decline","block"].includes(action)) return err("action must be accept, decline, or block");
    const inv = await env.DB.prepare("SELECT * FROM invites WHERE id=? AND to_id=?")
      .bind(String(body.invite_id||""), player.id).first();
    if (!inv) return err("Invite not found.", 404);
    const now = Date.now();
    if (action === "block") {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?) ON CONFLICT DO NOTHING")
          .bind(player.id, inv.from_id, now),
        env.DB.prepare("UPDATE invites SET status='blocked', responded_at=? WHERE id=?").bind(now, inv.id),
      ]);
      return json({ok:true, status:"blocked", message:"Blocked. They can't invite or message you."});
    }
    if (inv.status !== "pending" || inv.expires_at < now)
      return err("That invite is no longer open.", 409);
    const status = action === "accept" ? "accepted" : "declined";
    const upd = await env.DB.prepare(
      "UPDATE invites SET status=?, responded_at=? WHERE id=? AND status='pending'")
      .bind(status, now, inv.id).run();
    if (!upd.meta.changes) return err("That invite is no longer open.", 409);
    const from = await env.DB.prepare("SELECT callsign FROM players WHERE id=?").bind(inv.from_id).first();
    return json({ok:true, status, chat_id: status==="accepted" ? inv.id : null,
      message: status==="accepted"
        ? "Accepted — you can now message " + (from?from.callsign:"them") + "."
        : "Declined. No message sent."});
  }

  if (path === "/api/people/block" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const targetId = String(body.player_id || "");
    if (!targetId || targetId === player.id) return err("Pick a player to block.");
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?) ON CONFLICT DO NOTHING")
        .bind(player.id, targetId, now),
      env.DB.prepare(
        `UPDATE invites SET status='blocked', responded_at=?
         WHERE status IN ('pending','accepted')
         AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))`)
        .bind(now, player.id, targetId, targetId, player.id),
    ]);
    return json({ok:true, status:"blocked", message:"Blocked. They can't invite or message you."});
  }

  if (path === "/api/people/report" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const targetId = String(body.player_id || "");
    if (!targetId || targetId === player.id) return err("Pick a player to report.");
    if (!(await rateLimit(env, "rep:" + player.id, 10, 3600e3)))
      return err("Report limit reached for this hour.", 429);
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO reports(id,reporter_id,reported_id,reason,created_at) VALUES(?,?,?,?,?)")
        .bind(crypto.randomUUID(), player.id, targetId, String(body.reason||"").slice(0,200), now),
      env.DB.prepare("INSERT INTO blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?) ON CONFLICT DO NOTHING")
        .bind(player.id, targetId, now),
      env.DB.prepare(
        `UPDATE invites SET status='blocked', responded_at=?
         WHERE status IN ('pending','accepted')
         AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))`)
        .bind(now, player.id, targetId, targetId, player.id),
    ]);
    return json({ok:true, message:"Reported and blocked. Thank you — stay safe out there."});
  }

  if (path === "/api/people/messages" && req.method === "GET") {
    const chatId = String(url.searchParams.get("chat_id") || "");
    const chat = await env.DB.prepare(
      `SELECT * FROM invites WHERE id=? AND status='accepted' AND (from_id=? OR to_id=?)`)
      .bind(chatId, player.id, player.id).first();
    if (!chat) return err("Chat not found — messaging needs an accepted invite first.", 403);
    const otherId = chat.from_id === player.id ? chat.to_id : chat.from_id;
    if (await isBlockedEither(env, player.id, otherId)) return err("This chat is blocked.", 403);
    const now = Date.now();
    await env.DB.prepare(
      "UPDATE messages SET read_at=? WHERE chat_id=? AND sender_id<>? AND read_at IS NULL")
      .bind(now, chatId, player.id).run();
    const r = await env.DB.prepare(
      `SELECT m.id,m.sender_id,m.body,m.created_at,p.callsign
       FROM messages m JOIN players p ON p.id=m.sender_id
       WHERE m.chat_id=? ORDER BY m.created_at DESC LIMIT 100`).bind(chatId).all();
    const msgs = r.results.reverse().map(m=>({id:m.id, mine:m.sender_id===player.id,
      callsign:m.callsign, body:m.body, created_at:m.created_at}));
    const other = await env.DB.prepare("SELECT callsign,avatar FROM players WHERE id=?").bind(otherId).first();
    return json({chat_id:chatId, other:{player_id:otherId, callsign:other?other.callsign:"", avatar:other?other.avatar:""},
      messages:msgs});
  }

  if (path === "/api/people/message" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    if (!(await rateLimit(env, "msg:" + player.id, 60, 3600e3)))
      return err("Message limit reached for this hour — slow down a little.", 429);
    let chat = null;
    if (body.chat_id) {
      chat = await env.DB.prepare(
        `SELECT * FROM invites WHERE id=? AND status='accepted' AND (from_id=? OR to_id=?)`)
        .bind(String(body.chat_id), player.id, player.id).first();
    } else if (body.player_id) {
      chat = await acceptedChat(env, player.id, String(body.player_id));
    }
    if (!chat) return err("You can only message after they accept your invite.", 403);
    const otherId = chat.from_id === player.id ? chat.to_id : chat.from_id;
    if (await isBlockedEither(env, player.id, otherId)) return err("This chat is blocked.", 403);
    const cleaned = cleanMessage(body.body);
    if (cleaned.error) return err(cleaned.error);
    const id = crypto.randomUUID(), now = Date.now();
    await env.DB.prepare(
      "INSERT INTO messages(id,chat_id,sender_id,body,created_at) VALUES(?,?,?,?,?)")
      .bind(id, chat.id, player.id, cleaned.body, now).run();
    return json({ok:true, message:{id, mine:true, callsign:player.callsign, body:cleaned.body, created_at:now}});
  }

  if (path === "/api/avatar" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const avatar = String(body.avatar || player.avatar).slice(0, 40);
    const costume = String(body.costume || player.costume).slice(0, 40);
    const owned = await ownedCostumes(env, player.id);
    if (!owned.includes(costume)) return err("costume not owned — premium costumes unlock after payment", 403);
    const kind = body.kind === "photo" && player.photo ? "photo"
      : body.kind === "preset" ? "preset" : (player.avatar_kind || "preset");
    const scale = Number.isFinite(Number(body.overlay_scale))
      ? Math.max(0.5, Math.min(1.8, Number(body.overlay_scale))) : Number(player.overlay_scale ?? 1);
    const oy = Number.isFinite(Number(body.overlay_y))
      ? Math.max(-30, Math.min(30, Number(body.overlay_y))) : Number(player.overlay_y ?? 0);
    const ox = Number.isFinite(Number(body.overlay_x))
      ? Math.max(-40, Math.min(40, Number(body.overlay_x))) : Number(player.overlay_x ?? 0);
    await env.DB.prepare("UPDATE players SET avatar=?, costume=?, avatar_kind=?, overlay_scale=?, overlay_y=?, overlay_x=? WHERE id=?")
      .bind(avatar, costume, kind, scale, oy, ox, player.id).run();
    return json({ avatar, costume, kind, overlay_scale: scale, overlay_y: oy, overlay_x: ox });
  }

  if (path === "/api/avatar-photo" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const photo = String(body.photo || "");
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo))
      return err("That photo could not be read — try a JPG or PNG selfie.");
    if (photo.length > 180000) return err("That photo is too big — the game shrinks selfies automatically, try again.");
    const baked = [...FREE_COSTUMES, ...PREMIUM_COSTUMES].includes(body.baked_costume)
      ? body.baked_costume : null;
    await env.DB.prepare("UPDATE players SET photo=?, avatar_kind='photo', photo_baked_costume=? WHERE id=?")
      .bind(photo, baked, player.id).run();
    return json({ ok: true, has_photo: true, photo_baked_costume: baked });
  }
  if (path === "/api/avatar-photo" && req.method === "DELETE") {
    await env.DB.prepare("UPDATE players SET photo=NULL, avatar_kind='preset', photo_baked_costume=NULL WHERE id=?").bind(player.id).run();
    return json({ ok: true, has_photo: false });
  }

  if (path === "/api/checkout-link" && req.method === "GET") {
    const costume = url.searchParams.get("costume") || "";
    if (!PREMIUM_COSTUMES.includes(costume)) return err("unknown premium costume");
    const ref = encodeURIComponent(player.id + "__" + costume);
    return json({ url: STRIPE_CHECKOUT + "?client_reference_id=" + ref, costume, price_usd: 2.99 });
  }

  return err("not found", 404);
}

async function stripeWebhook(env, req) {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return err("webhook secret not configured", 503);
  const sig = req.headers.get("stripe-signature") || "";
  const payload = await req.text();
  const parts = Object.fromEntries(sig.split(",").map(s => s.split("=")));
  const t = Number(parts.t), v1 = parts.v1 || "";
  if (!t || !v1 || Math.abs(Date.now() / 1000 - t) > 300) return err("bad signature timestamp", 400);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + payload));
  const expected = [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== v1.length || ![...expected].every((c, i) => c === v1[i])) return err("bad signature", 400);
  const event = JSON.parse(payload);
  const seen = await env.DB.prepare("SELECT id FROM stripe_events WHERE id=?").bind(event.id).first();
  if (seen) return json({ received: true, duplicate: true });
  await env.DB.prepare("INSERT INTO stripe_events(id,processed_at) VALUES(?,?)").bind(event.id, Date.now()).run();
  if (event.type === "checkout.session.completed") {
    const s = event.data.object;
    const ref = String(s.client_reference_id || "");
    const [playerId, costume] = ref.split("__");
    if (s.payment_status === "paid" && s.amount_total === 299 && PREMIUM_COSTUMES.includes(costume) && playerId) {
      const p = await env.DB.prepare("SELECT id FROM players WHERE id=?").bind(playerId).first();
      if (p) await env.DB.prepare(
        "INSERT INTO costumes(player_id,costume,source,granted_at) VALUES(?,?,?,?) ON CONFLICT DO NOTHING")
        .bind(playerId, costume, "stripe:" + event.id, Date.now()).run();
    }
  }
  return json({ received: true });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith("/api/")) return await handleApi(env, req, url);
      return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    } catch (e) {
      return err("server error: " + (e && e.message ? e.message : "unknown"), 500);
    }
  },
};

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#05080f">
<title>iZ://WarZ</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
:root{--bg:#05080f;--panel:#0c1424;--panel2:#0a101d;--line:#1e3357;--line2:#2b4a7d;--ink:#eaf4ff;--mut:#9db8d8;--gold:#ffb300;--gold2:#ffd54d;--cyan:#29e6ff;--grn:#2ee66b;--red:#ff3b4e;--vio:#a855f7}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html{scroll-behavior:smooth}
body{background:radial-gradient(900px 480px at 50% -120px,#12305e55,transparent 65%),radial-gradient(700px 420px at 90% 30%,#3b116055,transparent 60%),linear-gradient(180deg,#05080f,#070d18 40%,#05080f);color:var(--ink);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;margin:0 auto;padding:16px 14px 34px;max-width:720px;line-height:1.45}
h1{font-size:clamp(34px,9vw,52px);letter-spacing:3px;margin:10px 0 2px;font-weight:900;background:linear-gradient(92deg,#fff,var(--cyan) 45%,var(--gold2));-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:0 0 26px #29e6ff22}
h3{margin:2px 0 10px;font-size:19px;letter-spacing:.4px}h4{margin:12px 0 6px}
p{margin:8px 0}small{color:var(--mut)}.warn{color:#ffcf6b}
.card{background:linear-gradient(165deg,#101c31,#0a111f 70%);border:1px solid var(--line);border-radius:18px;padding:16px;margin:14px 0;box-shadow:0 10px 30px #0009,inset 0 1px 0 #ffffff14}
button{background:linear-gradient(180deg,var(--gold2),var(--gold));color:#161000;border:0;border-radius:13px;padding:13px 17px;font-weight:900;margin:4px;cursor:pointer;font-size:15px;box-shadow:0 4px 16px #ffb30033,inset 0 1px 0 #fff8;transition:transform .08s,filter .15s;touch-action:manipulation}
button:active{transform:scale(.97)}button:hover{filter:brightness(1.07)}
button.alt{background:linear-gradient(180deg,#1d2f4f,#14233d);color:var(--ink);border:1px solid var(--line2);box-shadow:0 4px 14px #0007}
button.die{background:linear-gradient(180deg,#ff5a68,var(--red));color:#fff;font-size:17px;padding:15px 19px;box-shadow:0 0 22px #ff3b4e55}
button.fight{background:linear-gradient(180deg,#ff5a68,var(--red));color:#fff;box-shadow:0 0 18px #ff3b4e44}
button:disabled{opacity:.38;box-shadow:none}
input{background:#070d18;color:var(--ink);border:1px solid var(--line2);border-radius:12px;padding:13px;margin:4px;font-size:16px;flex:1;min-width:160px;outline:none}
input:focus{border-color:var(--cyan);box-shadow:0 0 0 3px #29e6ff33}
video{width:100%;border-radius:14px}.row{display:flex;flex-wrap:wrap;align-items:center}
.free{background:linear-gradient(135deg,#0b3520,#0a2418);border:1px solid #22c55e;border-radius:16px;padding:14px;margin:14px 0;font-size:17px;color:#c9ffe0;box-shadow:0 0 24px #22c55e2e}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:11px;margin:11px 0}
.pick{background:linear-gradient(165deg,#0d1830,#081020);border:2px solid var(--line);border-radius:16px;padding:16px 12px;text-align:center;cursor:pointer;color:var(--ink);transition:border-color .15s,transform .08s}
.pick:active{transform:scale(.98)}.pick .ico{font-size:42px;display:block;filter:drop-shadow(0 4px 10px #000)}
.pick.sel{border-color:var(--gold);background:linear-gradient(165deg,#241c08,#171106);box-shadow:0 0 0 2px #ffb30055,0 0 22px #ffb30033}
.tag{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:900;margin-top:7px;letter-spacing:.5px}
.tag.free-tag{background:#16a34a;color:#fff}.tag.prem{background:#3a2b00;color:#ffcf6b;border:1px solid var(--gold)}
.steps{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin:14px 0}
.step{background:var(--panel2);border:2px solid var(--line);border-radius:14px;padding:11px 6px;text-align:center;font-weight:700;font-size:13.5px;color:var(--mut)}
.step b{display:block;font-size:21px}.step.active{border-color:var(--gold);color:#fff;background:#1c1607;box-shadow:0 0 18px #ffb3002e}
.step.done{border-color:#16a34a;color:#b8ffd2}
#map{height:min(62vh,480px);min-height:360px;border-radius:16px;border:2px solid var(--line2);z-index:0;background:#0a1424;box-shadow:0 10px 28px #000a}
.leaflet-container{background:#0a1424;font-family:inherit}
.leaflet-popup-content-wrapper{background:#0d1830;color:var(--ink);border:1px solid var(--line2);border-radius:14px}
.leaflet-popup-tip{background:#0d1830}.leaflet-popup-content{font-size:15px;line-height:1.45}
.leaflet-bar a{background:#0d1830;color:var(--ink);border-color:var(--line)}
.hudbig{font-size:20px;line-height:1.55}.shards{color:var(--gold2);font-weight:900;text-shadow:0 0 12px #ffb30066}
.cache-row{border:1px solid var(--line);border-radius:13px;padding:11px;margin:8px 0;background:linear-gradient(160deg,#0d1830,#081020)}
.pin{font-size:32px;text-align:center;line-height:1;text-shadow:0 2px 8px #000,0 0 14px #ffb30088}
#radar{font-size:15px;line-height:1.55}
.hpbar{background:#060b15;border:1px solid var(--line);border-radius:999px;height:19px;overflow:hidden;margin:4px 0 10px;box-shadow:inset 0 2px 6px #000}
.hpfill{height:100%;background:linear-gradient(90deg,#16a34a,var(--grn));box-shadow:0 0 14px #2ee66b88;transition:width .35s}
.hpfill.rival{background:linear-gradient(90deg,var(--red),var(--gold));box-shadow:0 0 14px #ff3b4e88}
.xpfill{height:100%;background:linear-gradient(90deg,var(--vio),var(--cyan),var(--gold2));box-shadow:0 0 14px #a855f788;transition:width .35s}
#fightLog{background:#060b15;border:1px solid var(--line);border-radius:13px;padding:11px;white-space:pre-line;line-height:1.55;min-height:60px}
.mapWrap{position:relative}
.mapTop{position:absolute;top:9px;right:9px;z-index:1002;display:flex;gap:6px}
.mapTop button{margin:0;padding:11px 13px;font-size:14px;box-shadow:0 4px 14px #000c}
#fightOverlay{position:absolute;left:9px;right:9px;bottom:9px;z-index:1002;background:rgba(6,10,20,.94);backdrop-filter:blur(6px);border:2px solid var(--red);border-radius:17px;padding:12px 13px;box-shadow:0 8px 30px #000d,0 0 26px #ff3b4e33;max-height:62%;overflow-y:auto;-webkit-overflow-scrolling:touch}
#ovCloseBtn{position:sticky;top:0;float:right;z-index:3;margin:0 0 4px 8px;padding:7px 13px;font-size:16px;line-height:1;border-radius:999px;background:var(--red);color:#fff;box-shadow:0 2px 10px #000a}
#fightOverlay h4{margin:2px 0 7px;font-size:18px}
#fightOverlay .hpbar{height:15px;margin:2px 0 7px}
#fightOverlay .row button{flex:1;padding:14px 6px;font-size:16px}
#ovLog{font-size:14.5px;line-height:1.45;min-height:20px;color:#ffcf6b;white-space:pre-line}
.rivalPin{text-align:center;line-height:1.15}.rivalPin .ico{font-size:36px;display:block;text-shadow:0 2px 8px #000,0 0 16px #ff3b4e77}
.rivalPin .badge{display:inline-block;background:linear-gradient(180deg,#ff5a68,var(--red));color:#fff;font-weight:900;font-size:12px;border-radius:999px;padding:2px 9px;white-space:nowrap;box-shadow:0 3px 10px #000a}
@keyframes shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(4px)}}
.shaking{animation:shake .45s ease}
.dmgPop{font-weight:900;font-size:19px;color:var(--red);text-shadow:0 1px 4px #000}
.lockBanner{background:linear-gradient(140deg,#2b1a00,#1c1202);border:2px solid var(--gold);color:#ffe2a8;border-radius:15px;padding:13px;margin:11px 0;font-size:17px;line-height:1.5;box-shadow:0 0 22px #ffb3002e}
.lockBanner.unlocked{background:linear-gradient(140deg,#0b3520,#082417);border-color:#22c55e;color:#c9ffe0}
.countdown{font-variant-numeric:tabular-nums;font-weight:900;color:var(--gold2);white-space:nowrap}
.spendRow{display:flex;flex-wrap:wrap;gap:7px;margin:9px 0}.spendRow button{flex:1;min-width:140px}.spendRow button:disabled{opacity:.55}
#fightOverlay .spendRow button{flex:1;min-width:0;padding:11px 4px;font-size:13px}
.statline{font-size:16px;line-height:1.55}.boostOn{color:var(--grn);font-weight:900}
.lockPin{text-align:center;line-height:1.15}.lockPin .ico{font-size:32px;display:block;text-shadow:0 2px 8px #000,0 0 14px #ffb30077}
.lockPin .badge{display:inline-block;background:#2b1a00;color:var(--gold2);border:1px solid var(--gold);font-weight:900;font-size:12px;border-radius:999px;padding:2px 9px;white-space:nowrap;box-shadow:0 3px 10px #000a}
.badgeNum{display:inline-block;background:var(--red);color:#fff;font-weight:900;font-size:12px;border-radius:999px;padding:1px 8px;margin-left:6px}
.chatBox{background:#070d18;border:1px solid var(--line);border-radius:15px;padding:12px;margin-top:11px}
#chatMsgs{max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding:4px 0}
.msg{max-width:85%;padding:9px 12px;border-radius:16px;line-height:1.45;word-wrap:break-word}
.msg.mine{align-self:flex-end;background:linear-gradient(160deg,#1faa55,#137a3c);color:#fff;border-bottom-right-radius:5px}
.msg.theirs{align-self:flex-start;background:#1d2f4f;color:var(--ink);border-bottom-left-radius:5px}
.msg small{display:block;opacity:.75;font-size:11px}
.questRow{display:flex;justify-content:space-between;gap:8px;border:1px solid var(--line);border-radius:13px;padding:11px;margin:8px 0;background:linear-gradient(160deg,#0d1830,#081020)}
.questRow.done{border-color:#16a34a;color:#b8ffd2;box-shadow:0 0 16px #22c55e26}
#celebrate{background:linear-gradient(140deg,#33200a,#241703);border:2px solid var(--gold);color:#ffe9b8;border-radius:15px;padding:13px;margin:11px 0;font-size:17px;line-height:1.55;box-shadow:0 0 26px #ffb30044;animation:pop .35s ease}
@keyframes pop{from{transform:scale(.96);opacity:.4}to{transform:scale(1);opacity:1}}
.studio{display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start}
.avatarBox{position:relative;width:168px;height:168px;border-radius:16px;overflow:hidden;border:2px solid var(--grn);background:#0a100c;flex:none;box-shadow:0 8px 24px #000a}
.avatarBox img.base,.avatarBox .base{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.avatarBox .overlay{position:absolute;inset:0;pointer-events:none;transform-origin:50% 40%}
.avatarBox svg{width:100%;height:100%;display:block}
.pick .art{width:100%;aspect-ratio:1;border-radius:12px;overflow:hidden;position:relative;background:#0a100c}
.pick .art img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pick .art .overlay{position:absolute;inset:0;pointer-events:none;transform-origin:50% 40%}
.pick .art svg{width:100%;height:100%;display:block}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:8px;border-radius:99px;background:#1d2f4f;padding:0;margin:8px 0;flex:none}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:26px;height:26px;border-radius:50%;background:var(--grn);border:3px solid #04140a;box-shadow:0 2px 10px #000}
#arStage{position:relative;width:min(100%,420px);aspect-ratio:1;margin:12px auto;border-radius:18px;overflow:hidden;border:2px solid var(--grn);background:#000;touch-action:none;cursor:grab;box-shadow:0 10px 28px #000a}
#arStage:active{cursor:grabbing}
#arStage video,#arStage img.arBase{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:0}
#arStage video{transform:scaleX(-1)}
#arOverlay{position:absolute;inset:0;pointer-events:none;transform-origin:50% 40%}
#arOverlay svg{width:100%;height:100%;display:block}
.faceGuide{position:absolute;left:50%;top:44%;width:38%;height:46%;transform:translate(-50%,-50%);border:3px dashed rgba(57,255,136,.95);border-radius:50%;pointer-events:none;box-shadow:0 0 0 999px rgba(0,0,0,.16)}
.eyeLine{position:absolute;left:16%;right:16%;top:45%;border-top:2px dashed rgba(255,211,77,.9);pointer-events:none}
.eyeLine span{position:absolute;right:0;top:-19px;font-size:11px;font-weight:900;color:#ffd34d;text-shadow:0 1px 4px #000}
#arHint{position:absolute;left:8px;right:8px;bottom:8px;text-align:center;background:rgba(0,0,0,.62);color:#eafff1;border-radius:10px;padding:7px 9px;font-size:13.5px;line-height:1.35;pointer-events:none}
#arStage.done .faceGuide,#arStage.done .eyeLine{display:none}
#arStage.done{cursor:default;touch-action:auto}
#arStage.done:active{cursor:default}
.enemy-row{border:1px solid #5b2330;border-radius:13px;padding:11px;margin:8px 0;background:linear-gradient(160deg,#22101c,#120a14)}
.enemy-row.inrange{border-color:var(--red);box-shadow:0 0 16px #ff3b4e33}
.cache-row.tracked{border-color:var(--gold);box-shadow:0 0 16px #ffb30033}
#bottomBar{position:fixed;left:0;right:0;bottom:0;z-index:1200;background:rgba(5,8,15,.96);backdrop-filter:blur(8px);border-top:1px solid var(--line2);padding:9px 10px calc(9px + env(safe-area-inset-bottom))}
#bottomBar .inner{max-width:720px;margin:0 auto;display:flex;gap:7px;align-items:stretch}
#bottomBar button{margin:0}
.modeBtn{flex:0 0 74px}
.modeBtn.on{background:linear-gradient(180deg,var(--gold2),var(--gold));color:#161000}
#dieBtn2{flex:1;font-size:15px}
#locateNowBtn{flex:1.2;font-size:17px;font-weight:900;background:linear-gradient(180deg,#2ee66b,#12a150);color:#04150a;border:2px solid #7dffb0;box-shadow:0 0 18px #2ee66b66;min-height:52px}
#locateNote{max-width:720px;margin:5px auto 0;text-align:center;font-size:11.5px;opacity:.9}
#modeNote{max-width:720px;margin:6px auto 0;text-align:center}
body{padding-bottom:150px}
@media(max-width:480px){.modeBtn{flex:0 0 58px;font-size:13px;padding:13px 4px}#dieBtn2{font-size:13px;padding:13px 4px}#locateNowBtn{font-size:16px;padding:13px 4px}body{padding:12px 10px 150px}.card{padding:14px 12px;border-radius:16px}button{padding:13px 13px}.grid{gap:9px}.step{font-size:12.5px}#map{min-height:340px}}
</style></head><body>
<h1>∆ iZ://WarZ</h1>
<p>Die in the game, your spoils drop where you fell. <b>You can't reclaim them for 24 hours.</b> Your treasure is up for grabs.</p>
<div class="free">🎮 <b>FREE to play.</b> No payment to join, drop, hunt, or claim. Premium costumes are <b>optional</b> extras only.</div>
<p class="warn">⚠️ Eyes up. Never trespass, never play while driving. Only hunt where you're allowed to walk.</p>

<div class="steps">
 <div class="step active" id="step1"><b>1</b>Pick avatar<br><small>FREE</small></div>
 <div class="step" id="step2"><b>2</b>Callsign + Join<br><small>FREE, no password</small></div>
 <div class="step" id="step3"><b>3</b>Locate &amp; play<br><small>map + radar</small></div>
</div>

<div class="card" id="avatarCard"><h3>Step 1 — Avatar Studio (FREE)</h3>
 <div class="studio">
  <div class="avatarBox" id="studioBox"></div>
  <div style="flex:1;min-width:210px">
   <div id="studioName" class="hudbig"></div>
   <p><small id="studioNote">Pick a preset below, or put your own face in the game — your costume rides on top, AR-style.</small></p>
   <label><small>Costume size <b id="fitScaleVal">1.00×</b></small>
    <input type="range" id="fitScale" min="0.5" max="1.8" step="0.01" value="1"></label>
   <label><small>Costume height <b id="fitYVal">0</b></small>
    <input type="range" id="fitY" min="-30" max="30" step="1" value="0"></label>
   <label><small>Costume left / right <b id="fitXVal">0</b></small>
    <input type="range" id="fitX" min="-40" max="40" step="1" value="0"></label>
   <div class="row">
    <button type="button" id="saveFitBtn">Save costume fit</button>
    <button class="alt" type="button" id="usePresetBtn" hidden>Use preset avatar</button>
    <button class="alt" type="button" id="removePhotoBtn" hidden>Remove my selfie</button>
   </div>
  </div>
 </div>
 <h4>Choose your avatar — all FREE</h4>
 <div class="grid" id="avatars"></div>
 <h4>Make your own — camera AR avatar</h4>
 <p><small>Open the camera and your costume shows on your face live, before you take the picture.
 <b>Line your face up in the oval, eyes on the gold line.</b> Drag the costume to move it,
 pinch or use the sliders above to size it. Capture saves it exactly as you see it.
 Your selfie stays in your own game profile — other players never see it. Retake or remove it any time.</small></p>
 <div class="row">
  <button type="button" id="camBtn">📷 Open camera</button>
  <button type="button" id="captureBtn" hidden>📸 Capture my AR avatar</button>
  <button type="button" id="saveUploadBtn" hidden>✅ Save this avatar</button>
  <button class="alt" type="button" id="uploadBtn">Upload a selfie instead</button>
  <button class="alt" type="button" id="closeArBtn" hidden>Close</button>
  <input type="file" id="selfieFile" accept="image/*" hidden>
 </div>
 <div id="arStage" hidden aria-label="AR costume alignment preview. Drag to move the costume, pinch to resize.">
  <video id="vid" muted playsinline hidden></video>
  <img id="arImg" class="arBase" alt="Your selfie with costume overlay" hidden>
  <div id="arOverlay"></div>
  <div class="faceGuide"></div>
  <div class="eyeLine"><span>eyes</span></div>
  <div id="arHint">Line your face up in the oval — eyes on the gold line. Drag the costume to move it, pinch to size it.</div>
 </div>
 <div id="cammsg"><small></small></div>
</div>

<div class="card" id="join"><h3>Step 2 — Enter a callsign &amp; join FREE</h3>
 <div class="row"><input id="callsign" placeholder="Your callsign (e.g. WormKing27)" maxlength="24" autocomplete="off">
 <button type="button" id="joinBtn">▶ Join FREE &amp; play</button></div>
 <small>No password, no payment — your phone remembers you. You start with 27 shards.</small>
 <div id="joinmsg"></div>
</div>

<div class="card" id="hud" hidden>
 <div id="me" class="hudbig"></div>
 <div id="celebrate" hidden></div>
 <div id="statBox"></div>
 <div style="font-weight:900;margin:10px 0 2px">💎 Spend shards — buy health or boost</div>
 <div class="spendRow">
  <button type="button" class="alt" data-spend="heal25">❤️ Heal +25 (5 shards)</button>
  <button type="button" class="alt" data-spend="heal_full">❤️ Full heal (15 shards)</button>
  <button type="button" class="alt" data-spend="boost">⚔️ Boost attack +5 (10 shards)</button>
 </div>
 <div id="spendMsg"><small>Spend shards: heal your health, or boost attack +5 power for your next 3 fights (stacks to +15). Heal buttons light up when you're hurt.</small></div>
 <div id="questBox"></div>
 <div id="lockBanner" class="lockBanner" hidden></div>
 <div class="row">
  <button type="button" id="locateBtn">📍 Locate now</button>
  <button type="button" class="die" id="dieBtn">💀 DIE — DROP SPOILS</button>
 </div>
 <div class="row">
  <button type="button" class="alt" id="respawnBtn">Respawn grant</button>
  <button type="button" class="alt" id="refreshBtn">🔄 Refresh radar</button>
 </div>
 <div id="loc"><small>Privacy first: nothing asks for your location until you tap 📍 Locate now. Then your browser will ask permission — GPS is only used to center the game map and place spoils where you stand. You can say no and still look around.</small></div>
</div>

<div class="card" id="mapCard"><h3>Step 3 — Map &amp; radar</h3>
 <div class="mapWrap" id="mapWrap">
  <div id="map"></div>
  <div class="mapTop">
   <button type="button" id="mapSpoilsBtn">🤖 Spoils</button>
   <button type="button" class="fight" id="mapFightBtn">⚔️ Fight</button>
   <button type="button" class="alt" id="fightToggle" title="Show/hide fight controls on the map">⚔️▾</button>
  </div>
  <div id="fightOverlay" hidden>
   <button type="button" id="ovCloseBtn" title="Close fight panel" aria-label="Close fight panel">✕</button>
   <h4 id="ovTitle">⚔️ Fight</h4>
   <div><small id="ovRivalLabel">Rival</small><div class="hpbar"><div class="hpfill rival" id="ovRivalHpFill"></div></div><small id="ovRivalHpText"></small></div>
   <div><small>You</small><div class="hpbar"><div class="hpfill" id="ovPlayerHpFill"></div></div><small id="ovPlayerHpText"></small></div>
   <div id="ovAttack" class="statline"></div>
   <div class="spendRow">
    <button type="button" class="alt" data-spend="heal25">❤️ Heal +25 (5)</button>
    <button type="button" class="alt" data-spend="heal_full">❤️ Full heal (15)</button>
    <button type="button" class="alt" data-spend="boost">⚔️ Boost +5 (10)</button>
   </div>
   <div id="ovLog"></div>
   <div class="row">
    <button type="button" id="ovAttackBtn">⚔️ Attack</button>
    <button type="button" class="fight" id="ovHeavyBtn">💥 Heavy</button>
    <button type="button" class="alt" id="ovFleeBtn">🏃 Flee</button>
   </div>
  </div>
 </div>
 <p><small>Your avatar marker = you. Blue circle = GPS accuracy. Gold ring = 25m claim radius.
 ❓ dashed circles = fuzzy spoils area (exact spot hidden until you're inside 25m — then the marker sharpens and CLAIM appears).</small></p>
</div>

<div class="card" id="soloCard"><h3>🤖 Solo play — rival bots</h3>
 <p><small>Nobody around? No problem. Rival bots drop spoils near you and will fight you anywhere.
 Hunt their 🤖 caches (same 25m claim rule) or fight one head-on: win shards, or die and drop yours with the 24h lockout. Fleeing is free.
 Rivals come in 🟢 easy, 🟠 tough, and 🔴 dangerous — bigger risk, bigger shards. Watch for a rare 🌟 golden cache worth big shards,
 and every claim can roll 🔵 rare or 🟣 epic bonus loot. Daily quests, streaks, and levels keep solo hunting rewarding.</small></p>
 <div class="row">
  <button type="button" id="rivalCacheBtn">🤖 Find rival spoils</button>
  <button type="button" class="fight" id="fightBtn">⚔️ Fight a rival</button>
 </div>
 <div id="soloMsg"><small>Join + Locate first, then tap one. Rival caches also appear on your radar automatically when it's empty.</small></div>
 <div id="fightPanel" hidden>
  <h4 id="fightTitle"></h4>
  <div><small>You</small><div class="hpbar"><div class="hpfill" id="playerHpFill"></div></div><small id="playerHpText"></small></div>
  <div><small id="rivalHpLabel">Rival</small><div class="hpbar"><div class="hpfill rival" id="rivalHpFill"></div></div><small id="rivalHpText"></small></div>
  <div id="fightAttack" class="statline"></div>
  <div id="fightLog"></div>
  <div class="row">
   <button type="button" id="attackBtn">⚔️ Attack</button>
   <button type="button" class="fight" id="heavyBtn">💥 Heavy (risky)</button>
   <button type="button" class="alt" id="fleeBtn">🏃 Flee</button>
  </div>
  <small>Attack: reliable, medium damage. Heavy: big damage, often misses. Every hit is decided fairly by the game.</small>
 </div>
</div>


<div class="card" id="enemyCard"><h3>👾 Rival enemies near you</h3>
 <p><small>Playing solo? Tap <b>📍 Locate now</b> and rival enemies spawn around you — the nearest
 one lands already inside <b>75m</b> fight range, and the rest creep closer. Fight one — win shards and they drop a spoils cache.
 When real players are nearby, most bots step back and humans get the field — one rival always stays so you have a fight.</small></p>
 <div id="enemyMsg"><small>Join + Locate and enemies will spawn around you.</small></div>
 <div id="enemyList"></div>
</div>

<div class="card" id="peopleCard"><h3>💬 People near you <span id="peopleBadge"></span></h3>
 <p><small>See real players nearby (fuzzy distance only — never their exact spot).
 Send an invite; you can message only after they accept. Either side can decline or block.</small></p>
 <p class="warn"><small>🛡️ Stay safe: never share your exact location, home address, or personal info.
 If you ever meet, meet only in a public place with people around. Eyes up, never while driving.</small></p>
 <div id="peopleMsg"><small>Join + Locate to see people near you.</small></div>
 <div id="inviteList"></div>
 <h4>Nearby players</h4>
 <div id="peopleList"><small>Nobody yet — locate to scan.</small></div>
 <h4>Your chats</h4>
 <div id="chatList"><small>No chats yet. Invite someone nearby to start.</small></div>
 <div class="chatBox" id="chatPanel" hidden>
  <h4 id="chatTitle" style="margin:2px 0 8px"></h4>
  <div id="chatMsgs"></div>
  <div class="row">
   <input id="chatInput" placeholder="Type a message…" maxlength="500" autocomplete="off">
   <button type="button" id="chatSendBtn">Send</button>
  </div>
  <div class="row">
   <button type="button" class="alt" id="chatBlockBtn">🚫 Block</button>
   <button type="button" class="alt" id="chatReportBtn">⚠️ Report + block</button>
   <button type="button" class="alt" id="chatCloseBtn">Close chat</button>
  </div>
 </div>
</div>

<div class="card" id="radarCard"><h3>Radar — nearby spoils</h3>
 <div id="radar">Join, then Locate, to scan for spoils.</div>
</div>


<div class="card"><h3>👕 Costume shop</h3>
 <p><small>Free costumes are yours forever — tap Equip, no payment ever.
 Premium costumes are <b>OPTIONAL</b> extras, $2.99 each. You do <b>not</b> need them to play;
 a premium costume unlocks automatically right after payment. Every costume previews on your avatar.</small></p>
 <div class="grid" id="costumeShop"></div>
 <div id="freeCostumes" hidden></div><div id="shop" hidden></div>
</div>
<p><small>So it iz. ∆8π^27 · izzianity27</small></p>
<div id="bottomBar"><div class="inner">
 <button type="button" id="locateNowBtn">📍 Locate now</button>
 <button type="button" class="alt modeBtn" id="modeOwner">Owner</button>
 <button type="button" class="alt modeBtn" id="modeHunter">Hunter</button>
 <button type="button" class="die" id="dieBtn2">💀 DIE — DROP SPOILS</button>
</div><div id="locateNote">One tap asks your browser for GPS — used only to center the map &amp; place spoils where you stand. Nothing is asked before you tap.</div><div id="modeNote"><small></small></div></div>
<script>
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let token=localStorage.getItem('warz_token')||'', me=null, pos=null, watchId=null, progress=null;
function celebrate(notes){
 if(!notes||!notes.length)return;
 const b=$('celebrate'); b.hidden=false;
 b.innerHTML=notes.map(esc).join('<br>');
 b.scrollIntoView({behavior:'smooth',block:'nearest'});
 setTimeout(()=>{b.hidden=true;},9000);
}
function renderQuests(){
 const q=$('questBox'); if(!q)return;
 if(!progress){q.innerHTML='';return;}
 q.innerHTML='<h4 style="margin:10px 0 4px">🎯 Daily quests'+(progress.streak?' · 🔥 '+progress.streak+'-day streak':'')+'</h4>'+
  progress.quests.map(x=>'<div class="questRow'+(x.done?' done':'')+'"><span>'+x.icon+' '+esc(x.label)+
   '<br><small>'+x.progress+' / '+x.goal+(x.done?' · ✅ done':'')+'</small></span><b>+'+x.reward+' shards</b></div>').join('');
}
let selAvatar=localStorage.getItem('warz_avatar')||'worm-operative';
let selCostume=localStorage.getItem('warz_costume')||'worm-hood';
const AVATARS=[
 {id:'worm-operative',ico:'🪱',name:'Worm Operative',tag:'Unseen worker. Holds the ground together.',skin:'#8d5a3b',gear:'#2e7d4f',suit:'#14301f',accent:'#39ff88',style:'hood'},
 {id:'night-runner',ico:'🌙',name:'Night Runner',tag:'Moves after dark. Signal stays faint.',skin:'#c98e64',gear:'#1d2b53',suit:'#10182e',accent:'#4dc3ff',style:'cap'},
 {id:'farm-ghost',ico:'👻',name:'Farm Ghost',tag:'Thirty acres of home-field advantage.',skin:'#6b4226',gear:'#5a5148',suit:'#2a2721',accent:'#ffb020',style:'mask'},
 {id:'signal-saint',ico:'📡',name:'Signal Saint',tag:'Hotspot up. Nobody walks back alone.',skin:'#e0ac82',gear:'#6d28a8',suit:'#241233',accent:'#e879f9',style:'halo'}];
const COSTUMES=[
 {id:'field-rig',name:'Field Rig',tag:'Standard issue straps and badge.',prem:false},
 {id:'worm-hood',name:'Worm Hood',tag:'The unseen-worker hood, antenna and all.',prem:false},
 {id:'farm-camo',name:'Farm Camo',tag:'Blend into the treeline.',prem:false},
 {id:'neon-visor-x',name:'Neon Visor X',tag:'Glasses-grade glow across the eyes.',prem:true},
 {id:'golden-worm-armor',name:'Golden Worm Armor',tag:'For the worm who held the whole field.',prem:true},
 {id:'delta-aura',name:'Delta Aura ∆',tag:'Change itself, worn as a halo.',prem:true},
 {id:'chrome-reaper',name:'Chrome Reaper',tag:'Die in style. Drop spoils in chrome.',prem:true}];
const FREE_C=COSTUMES.filter(c=>!c.prem).map(c=>[c.id,'👕',c.name]);
const PREM_C=COSTUMES.filter(c=>c.prem).map(c=>[c.id,'✨',c.name]);
const avatarById=id=>AVATARS.find(a=>a.id===id)||AVATARS[0];
const costumeById=id=>COSTUMES.find(c=>c.id===id)||COSTUMES[1];
function presetSVG(a){
 let gear='';
 if(a.style==='hood')gear='<path d="M58 96 Q52 38 100 34 Q148 38 142 96 L130 96 Q134 52 100 48 Q66 52 70 96 Z" fill="'+a.gear+'"/><path d="M100 34 Q104 18 120 16" fill="none" stroke="'+a.accent+'" stroke-width="4" stroke-linecap="round"/><circle cx="122" cy="16" r="5" fill="'+a.accent+'"/>';
 else if(a.style==='cap')gear='<path d="M64 74 Q66 44 100 42 Q134 44 136 74 L64 74 Z" fill="'+a.gear+'"/><rect x="56" y="72" width="88" height="8" rx="4" fill="'+a.gear+'"/><rect x="56" y="78" width="88" height="3" fill="'+a.accent+'"/>';
 else if(a.style==='mask')gear='<path d="M64 70 Q70 40 100 40 Q130 40 136 70 Q118 58 100 58 Q82 58 64 70 Z" fill="#241d16"/><path d="M70 104 Q100 94 130 104 L126 130 Q100 140 74 130 Z" fill="'+a.gear+'"/><path d="M78 112 H122 M80 121 H120" stroke="'+a.accent+'" stroke-opacity="0.6" stroke-width="2"/>';
 else gear='<path d="M64 72 Q68 42 100 42 Q132 42 136 72 Q118 56 100 56 Q82 56 64 72 Z" fill="#2b1a12"/><ellipse cx="100" cy="30" rx="30" ry="8" fill="none" stroke="'+a.accent+'" stroke-width="4"/>';
 return '<svg viewBox="0 0 200 200" role="img" aria-label="'+esc(a.name)+' avatar"><rect width="200" height="200" fill="#0a100c"/>'
 +'<circle cx="100" cy="92" r="72" fill="none" stroke="'+a.accent+'" stroke-opacity="0.35" stroke-width="2" stroke-dasharray="6 8"/>'
 +'<path d="M28 200 L44 150 Q100 128 156 150 L172 200 Z" fill="'+a.suit+'" stroke="'+a.accent+'" stroke-opacity="0.5" stroke-width="2"/>'
 +'<rect x="90" y="116" width="20" height="26" rx="6" fill="'+a.skin+'"/><ellipse cx="100" cy="88" rx="34" ry="40" fill="'+a.skin+'"/>'
 +'<circle cx="66" cy="92" r="6" fill="'+a.skin+'"/><circle cx="134" cy="92" r="6" fill="'+a.skin+'"/>'+gear
 +'<circle cx="86" cy="90" r="4" fill="#14100c"/><circle cx="114" cy="90" r="4" fill="#14100c"/>'
 +(a.style!=='mask'?'<path d="M88 112 Q100 120 112 112" fill="none" stroke="#14100c" stroke-width="3" stroke-linecap="round"/>':'')
 +'<path d="M100 176 L110 192 L90 192 Z" fill="none" stroke="'+a.accent+'" stroke-width="2.5"/></svg>';
}
function overlaySVG(id){
 const o=(inner)=>'<svg viewBox="0 0 200 200" aria-hidden="true">'+inner+'</svg>';
 switch(id){
  case 'worm-hood': return o('<path d="M52 108 Q42 30 100 26 Q158 30 148 108 L132 108 Q138 46 100 42 Q62 46 68 108 Z" fill="#2e7d4f" fill-opacity="0.92"/><path d="M100 26 Q106 8 126 8" fill="none" stroke="#39ff88" stroke-width="5" stroke-linecap="round"/><circle cx="129" cy="8" r="6" fill="#39ff88"/><path d="M60 150 Q100 136 140 150 L146 172 Q100 158 54 172 Z" fill="#1d5233" fill-opacity="0.9"/>');
  case 'farm-camo': return o('<path d="M60 72 Q64 38 100 36 Q136 38 140 72 L60 72 Z" fill="#4a5d23"/><ellipse cx="82" cy="54" rx="14" ry="8" fill="#6b7f3a"/><ellipse cx="118" cy="48" rx="12" ry="7" fill="#33401a"/><rect x="50" y="70" width="100" height="9" rx="4" fill="#3c4c1e"/><path d="M40 200 L52 158 Q76 148 92 156 L84 200 Z" fill="#4a5d23" fill-opacity="0.85"/><path d="M160 200 L148 158 Q124 148 108 156 L116 200 Z" fill="#3c4c1e" fill-opacity="0.85"/>');
  case 'neon-visor-x': return o('<defs><linearGradient id="vg'+Math.floor(Math.random()*1e6)+'" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#39ff88"/><stop offset="0.5" stop-color="#4dc3ff"/><stop offset="1" stop-color="#e879f9"/></linearGradient></defs><path d="M54 82 L146 82 L140 104 Q100 114 60 104 Z" fill="#0b0f14" fill-opacity="0.92" stroke="#4dc3ff" stroke-width="3"/><rect x="62" y="89" width="76" height="6" rx="3" fill="#4dc3ff"/><circle cx="52" cy="92" r="5" fill="#39ff88"/><circle cx="148" cy="92" r="5" fill="#e879f9"/>');
  case 'golden-worm-armor': return o('<path d="M58 84 Q56 34 100 30 Q144 34 142 84 L128 84 Q130 48 100 44 Q70 48 72 84 Z" fill="#c9971c"/><path d="M100 30 Q104 12 124 10" fill="none" stroke="#ffd34d" stroke-width="5" stroke-linecap="round"/><circle cx="127" cy="10" r="6" fill="#ffd34d"/><path d="M30 168 Q44 146 72 142 L76 168 Q50 176 30 168 Z" fill="#c9971c"/><path d="M170 168 Q156 146 128 142 L124 168 Q150 176 170 168 Z" fill="#c9971c"/><path d="M74 156 Q100 146 126 156 L122 196 Q100 204 78 196 Z" fill="#a87c14" fill-opacity="0.95"/><path d="M100 164 L112 184 L88 184 Z" fill="none" stroke="#ffe89a" stroke-width="3"/>');
  case 'delta-aura': return o('<circle cx="100" cy="96" r="84" fill="none" stroke="#39ff88" stroke-opacity="0.55" stroke-width="3" stroke-dasharray="10 7"/><circle cx="100" cy="96" r="72" fill="none" stroke="#e879f9" stroke-opacity="0.4" stroke-width="2"/><path d="M100 8 L122 42 L78 42 Z" fill="none" stroke="#39ff88" stroke-width="4" stroke-linejoin="round"/><circle cx="30" cy="70" r="4" fill="#39ff88"/><circle cx="170" cy="80" r="4" fill="#e879f9"/><path d="M64 186 Q100 172 136 186" fill="none" stroke="#39ff88" stroke-width="4" stroke-linecap="round"/>');
  case 'chrome-reaper': return o('<path d="M50 116 Q38 26 100 22 Q162 26 150 116 L134 116 Q142 44 100 38 Q58 44 66 116 Z" fill="#aebfc7" fill-opacity="0.96"/><path d="M68 108 Q100 96 132 108 L128 138 Q100 150 72 138 Z" fill="#c3d2da"/><path d="M80 116 H120 M82 126 H118 M86 136 H114" stroke="#3d4a52" stroke-width="3" stroke-linecap="round"/><path d="M44 176 Q100 158 156 176 L160 200 L40 200 Z" fill="#5c6e78" fill-opacity="0.9"/>');
  case 'farm-cloak': return o('<path d="M40 200 L56 140 Q100 126 144 140 L160 200 Z" fill="#6b7f3a" fill-opacity="0.9"/><path d="M100 140 L100 200" stroke="#33401a" stroke-width="4"/>');
  case 'signal-scarf': return o('<path d="M62 138 Q100 152 138 138 L142 162 Q100 176 58 162 Z" fill="#6d28a8"/><circle cx="100" cy="150" r="5" fill="#e879f9"/>');
  default: return o('<path d="M52 148 L148 196" stroke="#2e7d4f" stroke-width="10" stroke-opacity="0.85"/><path d="M148 148 L52 196" stroke="#1d5233" stroke-width="10" stroke-opacity="0.85"/><rect x="90" y="162" width="20" height="14" rx="2" fill="#39ff88"/><path d="M100 165 L105 173 L95 173 Z" fill="#04140a"/>');
 }
}
let myPhoto=null, avatarKind='preset', fitScale=1, fitY=0, fitX=0, bakedCostume=null;
// AR stage state: 'idle' | 'camera' | 'upload' | 'saved'. The costume
// overlay is ONLY an alignment aid: it shows during live camera / upload
// alignment, or as a clearly-labeled preview of a different costume than
// the one baked into the saved photo. A saved photo is a static preview —
// clicking/dragging it must never draw or move a second costume on top.
let arMode='idle', arBusy=false;
const arAligning=()=>arMode==='camera'||arMode==='upload';
function avatarArtHTML(costumeId){
 const base=(avatarKind==='photo'&&myPhoto)
  ?'<img class="base" src="'+myPhoto+'" alt="Your selfie avatar">'
  :'<div class="base">'+presetSVG(avatarById(selAvatar))+'</div>';
 const cid=costumeId||selCostume;
 if(avatarKind==='photo'&&myPhoto&&bakedCostume===cid)return base;
 return base+'<div class="overlay" style="transform:translate('+fitX+'%,'+fitY+'%) scale('+fitScale+')">'+overlaySVG(cid)+'</div>';
}
function renderArOverlay(){
 const o=$('arOverlay'); if(!o)return;
 const previewOther=arMode==='saved'&&bakedCostume!==selCostume;
 if(!arAligning()&&!previewOther){o.innerHTML='';o.style.display='none';
  if(arMode==='saved')arHint('✅ Saved exactly like this. Tap Retake photo to do it again.');
  return;}
 o.style.display='';
 o.innerHTML=overlaySVG(selCostume);
 o.style.transform='translate('+fitX+'%,'+fitY+'%) scale('+fitScale+')';
 if(previewOther)arHint('👀 Preview only — this costume is not baked into your saved photo. Tap Retake photo or Upload to align and save it.');
}
function renderStudio(){
 const box=$('studioBox'); if(!box)return;
 box.innerHTML=avatarArtHTML(selCostume);
 $('studioName').innerHTML=(me?esc(me.callsign)+' · ':'')+esc(costumeById(selCostume).name);
 $('studioNote').textContent=avatarKind==='photo'&&myPhoto
  ?(bakedCostume===selCostume
    ?'Your costume is baked into your photo exactly as you aligned it. Retake any time to re-align. Only you see your selfie.'
    :'Your own face, AR-style, costume riding on top. Only you see your selfie.')
  :'Preset operative. Or put your own face in the game with the camera — free.';
 $('fitScale').value=fitScale; $('fitY').value=fitY; $('fitX').value=fitX;
 $('fitScaleVal').textContent=Number(fitScale).toFixed(2)+'×'; $('fitYVal').textContent=fitY; $('fitXVal').textContent=fitX;
 renderArOverlay();
 const fitLocked=arMode==='saved'&&bakedCostume===selCostume;
 ['fitScale','fitY','fitX','saveFitBtn'].forEach(id=>{const el=$(id);if(el)el.disabled=fitLocked;});
 $('usePresetBtn').hidden=!(avatarKind==='photo');
 $('removePhotoBtn').hidden=!myPhoto;
}
const avatarEmoji=a=>avatarById(a).ico;

// ---- Map ----
let map=null, playerMarker=null, accCircle=null, claimRing=null, cacheLayer=null;
function initMap(){
 if(map||typeof L==='undefined')return;
 map=L.map('map').setView([31.908988,-84.062961],16);
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);
 cacheLayer=L.layerGroup().addTo(map);
 setTimeout(()=>map.invalidateSize(),300);
}
function pinIcon(emoji){return L.divIcon({className:'',html:'<div class="pin">'+emoji+'</div>',iconSize:[36,36],iconAnchor:[18,18]});}
function showPlayerOnMap(center){
 initMap(); if(!map||!pos)return;
 const ll=[pos.lat,pos.lng];
 if(!playerMarker){playerMarker=L.marker(ll,{icon:pinIcon(avatarEmoji(selAvatar))}).addTo(map).bindPopup('You are here');}
 else{playerMarker.setLatLng(ll);playerMarker.setIcon(pinIcon(avatarEmoji(selAvatar)));}
 if(accCircle)accCircle.remove();
 accCircle=L.circle(ll,{radius:Math.max(pos.accuracy||10,5),color:'#4da3ff',weight:1,fillOpacity:.12}).addTo(map);
 if(claimRing)claimRing.remove();
 claimRing=L.circle(ll,{radius:25,color:'#ffb300',weight:2,fillOpacity:.05}).addTo(map);
 if(center)map.setView(ll,Math.max(map.getZoom(),17));
}
const DIR_DEG={N:0,NE:45,E:90,SE:135,S:180,SW:225,W:270,NW:315};
const BAND_M={'under 100m':[75,60],'100-500m':[300,220],'500m-1km':[750,280],'1-5km':[2500,1600]};
function destPoint(lat,lng,bearingDeg,distM){
 const R=6371000,d=distM/R,b=bearingDeg*Math.PI/180,p1=lat*Math.PI/180,l1=lng*Math.PI/180;
 const p2=Math.asin(Math.sin(p1)*Math.cos(d)+Math.cos(p1)*Math.sin(d)*Math.cos(b));
 const l2=l1+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(p1),Math.cos(d)-Math.sin(p1)*Math.sin(p2));
 return [p2*180/Math.PI,l2*180/Math.PI];
}
let rivalMarker=null, rivalLatLng=null, prevFight=null, overlayWanted=true;
function rivalIcon(f){
 return L.divIcon({className:'',iconSize:[120,64],iconAnchor:[60,32],
  html:'<div class="rivalPin"><span class="ico">🤖</span><span class="badge">'+esc(f.rival_callsign)+' · '+f.rival_hp+' HP</span></div>'});
}
function placeRivalOnMap(f,fit){
 initMap(); if(!map||!pos)return;
 if(!rivalLatLng||!prevFight||prevFight.fight_id!==f.fight_id){
  rivalLatLng=destPoint(pos.lat,pos.lng,Math.random()*360,40);
 }
 if(!rivalMarker){rivalMarker=L.marker(rivalLatLng,{icon:rivalIcon(f),zIndexOffset:900}).addTo(map);}
 else{rivalMarker.setLatLng(rivalLatLng);rivalMarker.setIcon(rivalIcon(f));}
 rivalMarker.bindPopup('<b>🤖 '+esc(f.rival_callsign)+' (rival)</b><br>'+f.rival_hp+' / '+f.rival_max_hp+' HP<br>Attack with the controls on the map!');
 showPlayerOnMap(false);
 if(fit)map.fitBounds(L.latLngBounds([[pos.lat,pos.lng],rivalLatLng]).pad(0.35));
}
function hitFeedback(marker,dmg,label){
 if(!marker||dmg<=0)return;
 const el=marker.getElement&&marker.getElement();
 if(el){el.classList.remove('shaking');void el.offsetWidth;el.classList.add('shaking');
  setTimeout(()=>el.classList.remove('shaking'),500);}
 marker.bindPopup('<span class="dmgPop">-'+dmg+' HP</span><br>'+esc(label)).openPopup();
 setTimeout(()=>{if(map)map.closePopup();},1400);
}

let lastCaches=[], lockRefreshPending=false;
function fmtCountdown(unlockAt){
 const ms=Math.max(0,Number(unlockAt||0)-Date.now());
 const sec=Math.floor(ms/1000);
 const h=Math.floor(sec/3600), m=Math.floor((sec%3600)/60), ss=sec%60;
 return String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':'+String(ss).padStart(2,'0');
}
function countdownSpan(c){
 return '<span class="countdown" data-unlock-at="'+c.owner_unlock_at+'">'+fmtCountdown(c.owner_unlock_at)+'</span>';
}
function lockPinIcon(c){
 return L.divIcon({className:'',iconSize:[110,58],iconAnchor:[55,29],
  html:'<div class="lockPin"><span class="ico">💀</span><span class="badge">🔒 '+countdownSpan(c)+'</span></div>'});
}
function renderLockBanner(){
 const b=$('lockBanner'); if(!b)return;
 const mine=lastCaches.filter(c=>c.mine);
 const locked=mine.filter(c=>c.owner_locked&&Number(c.owner_unlock_at)>Date.now())
   .sort((a,b2)=>a.owner_unlock_at-b2.owner_unlock_at);
 if(locked.length){
  const c=locked[0];
  b.hidden=false; b.className='lockBanner';
  b.innerHTML='🔒 Your spoils unlock in '+countdownSpan(c)+' — anyone else can claim them meanwhile.'+
   (locked.length>1?'<br><small>Plus '+(locked.length-1)+' more locked cache(s) — soonest shown.</small>':'');
  return;
 }
 const open=mine.filter(c=>!c.owner_locked);
 if(open.length){
  b.hidden=false; b.className='lockBanner unlocked';
  b.innerHTML='🔓 Your spoils are unlocked — get inside 25m and CLAIM them before someone else does!';
  return;
 }
 b.hidden=true; b.innerHTML='';
}
function updateCountdowns(){
 let expired=false;
 document.querySelectorAll('[data-unlock-at]').forEach(el=>{
  const at=Number(el.getAttribute('data-unlock-at'));
  el.textContent=fmtCountdown(at);
  if(at>0&&at<=Date.now())expired=true;
 });
 if(expired&&!lockRefreshPending&&token&&pos){
  lockRefreshPending=true;
  refresh().catch(()=>{}).then(()=>{lockRefreshPending=false;});
 }
}
function renderCaches(caches){
 initMap(); if(!map||!cacheLayer)return;
 cacheLayer.clearLayers();
 caches.forEach(c=>{
  const label=(c.golden?'🌟 GOLDEN CACHE':c.mine?'💀 Your spoils':(c.is_bot?'🤖 '+esc(c.owner_callsign)+' (rival)':'⚔️ '+esc(c.owner_callsign)))+' · '+c.shards+' shards';
  if(c.in_claim_radius&&typeof c.lat==='number'){
   const m=L.marker([c.lat,c.lng],{icon:(c.mine&&c.owner_locked)?lockPinIcon(c):pinIcon(c.golden?'🌟':c.mine?'💀':(c.is_bot?'🤖':'💰'))}).addTo(cacheLayer);
   m.bindPopup('<b>'+label+'</b><br>'+(c.distance_m!=null?c.distance_m+'m away — ':'')+'inside claim radius!'+
     (c.owner_locked?'<br>🔒 Your spoils unlock in '+countdownSpan(c)+' — anyone else can claim them meanwhile.'
       :'<br><button type="button" data-claim="'+c.cache_id+'">⚔️ CLAIM '+c.shards+' shards</button>'));
  }else if(pos){
   const band=BAND_M[c.distance_band]||[300,220];
   const est=destPoint(pos.lat,pos.lng,DIR_DEG[c.direction]||0,band[0]);
   L.circle(est,{radius:band[1],color:'#ffcf6b',weight:2,dashArray:'6 6',fillOpacity:.08}).addTo(cacheLayer);
   L.marker(est,{icon:(c.mine&&c.owner_locked)?lockPinIcon(c):pinIcon(c.golden?'🌟':c.is_bot?'🤖':'❓')}).addTo(cacheLayer)
    .bindPopup('<b>'+label+'</b><br>Fuzzy signal: '+esc(c.distance_band)+' to the '+esc(c.direction)+
     '.<br>Exact spot hidden — walk closer. Inside 25m it sharpens and CLAIM unlocks.'+
     (c.owner_locked?'<br>🔒 Your spoils unlock in '+countdownSpan(c)+' — anyone else can claim them meanwhile.':''));
  }
 });
}

function setSteps(){
 const joined=!!me, located=!!pos;
 $('step1').className='step '+(joined?'done':'active');
 $('step2').className='step '+(joined?'done':'active');
 $('step3').className='step '+(located?'done':(joined?'active':''));
}
function renderPicks(){
 $('avatars').innerHTML=AVATARS.map(a=>'<div class="pick'+(selAvatar===a.id&&avatarKind!=='photo'?' sel':'')+'" data-avatar="'+a.id+'"><div class="art">'+presetSVG(a)+'</div><b>'+esc(a.name)+'</b><br><small>'+esc(a.tag)+'</small><br><span class="tag free-tag">FREE</span>'+(selAvatar===a.id&&avatarKind!=='photo'?'<div>✅ Selected</div>':'')+'</div>').join('');
 const owned=me?me.owned_costumes:FREE_C.map(c=>c[0]);
 $('costumeShop').innerHTML=COSTUMES.map(c=>{
  const isOwned=!c.prem||owned.includes(c.id), eq=selCostume===c.id;
  const btn=!isOwned
   ?'<button type="button" data-buy="'+c.id+'">Buy $2.99 — optional</button>'
   :'<button class="alt" type="button" data-costume="'+c.id+'">'+(eq?'✅ Equipped':'Equip'+(c.prem?'':' FREE'))+'</button>';
  return '<div class="pick'+(eq?' sel':'')+'"><div class="art">'+avatarArtHTML(c.id)+'</div><b>'+esc(c.name)+'</b><br><small>'+esc(c.tag)+'</small><br>'
   +(c.prem?(isOwned?'<span class="tag free-tag">OWNED</span>':'<span class="tag prem">OPTIONAL $2.99</span>'):'<span class="tag free-tag">FREE</span>')
   +'<br>'+btn+'</div>';
 }).join('');
 document.querySelectorAll('[data-avatar]').forEach(el=>el.addEventListener('click',()=>pickAvatar(el.dataset.avatar)));
 document.querySelectorAll('[data-costume]').forEach(el=>el.addEventListener('click',()=>pickCostume(el.dataset.costume)));
 document.querySelectorAll('[data-buy]').forEach(el=>el.addEventListener('click',()=>buy(el.dataset.buy)));
 renderStudio();
 if(pos)showPlayerOnMap(false);
}
async function api(path,opts){
 opts=opts||{};
 const r=await fetch(path,Object.assign({},opts,{headers:Object.assign({'content-type':'application/json'},token?{authorization:'Bearer '+token}:{})}));
 const d=await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||r.status); return d;
}
async function applyPick(){if(!token)return; try{await api('/api/avatar',{method:'POST',body:JSON.stringify({avatar:selAvatar,costume:selCostume,kind:avatarKind,overlay_scale:fitScale,overlay_y:fitY,overlay_x:fitX})});}catch(e){alert(e.message)}}
async function pickAvatar(a){selAvatar=a;avatarKind='preset';localStorage.setItem('warz_avatar',a);renderPicks();await applyPick();if(me)loadMe();}
async function pickCostume(c){selCostume=c;localStorage.setItem('warz_costume',c);renderPicks();await applyPick();if(me)loadMe();}
async function register(){
 const cs=$('callsign').value.trim();
 if(cs.length<2){$('joinmsg').innerHTML='<small class="warn">Type a callsign first (2+ letters/numbers), then tap Join.</small>';$('callsign').focus();return;}
 try{
  const d=await api('/api/register',{method:'POST',body:JSON.stringify({callsign:cs})});
  token=d.token;localStorage.setItem('warz_token',token);
  if(myPhoto&&avatarKind==='photo'){try{await api('/api/avatar-photo',{method:'POST',body:JSON.stringify({photo:myPhoto,baked_costume:bakedCostume})});}catch(e){}}
  await applyPick();await loadMe();
  $('mapCard').scrollIntoView({behavior:'smooth'});
  if(pos){refresh();refreshEnemies();}else promptLocate();
 }catch(e){$('joinmsg').innerHTML='<small class="warn">'+esc(e.message)+'</small>';}
}
function renderStats(){
 if(!me)return;
 const hp=(me.hp==null?100:me.hp), maxHp=me.max_hp||100;
 const boost=me.boost_power||0, bf=me.boost_fights||0;
 const lvl=me.level||1, xpIn=me.xp_into_level||0, xpNext=me.xp_for_next_level||50;
 $('statBox').innerHTML='<div class="statline">⭐ <b>Level '+lvl+'</b> · '+(me.xp||0)+' XP <small>('+xpIn+' / '+xpNext+' to Level '+(lvl+1)+')</small></div>'+
  '<div class="hpbar"><div class="xpfill" style="width:'+Math.min(100,Math.round(100*xpIn/Math.max(1,xpNext)))+'%"></div></div>'+
  '<div class="statline">❤️ Health <b>'+hp+' / '+maxHp+' HP</b>'+
  ' · ⚔️ Attack power <b>'+(boost?'+'+boost:'base')+'</b>'+
  (boost?' <span class="boostOn">boosted for '+bf+' more fight(s)</span>':'')+'</div>'+
  '<div class="hpbar"><div class="hpfill" style="width:'+Math.max(0,Math.round(100*hp/maxHp))+'%"></div></div>';
 document.querySelectorAll('[data-spend]').forEach(b=>{
  const item=b.dataset.spend;
  if(item==='heal25')b.disabled=(hp>=maxHp||me.shards<5);
  else if(item==='heal_full')b.disabled=(hp>=maxHp||me.shards<15);
  else b.disabled=(me.shards<10||(boost>=15&&bf>=9));
 });
}
async function spend(item){
 if(!token){alert('Join FREE first (Step 2).');return;}
 try{
  const d=await api('/api/spend',{method:'POST',body:JSON.stringify({item:item})});
  if(d.player)me=d.player;
  $('spendMsg').innerHTML='<small><b>'+esc(d.message||'Done.')+'</b></small>';
  renderMeLine(); renderStats(); renderPicks();
  if(d.fight)renderFight(d.fight);
 }catch(e){
  $('spendMsg').innerHTML='<small class="warn">'+esc(e.message)+'</small>';
  alert(e.message);
 }
}
function renderMeLine(){
 if(!me)return;
 const st=me.stats||{deaths:0,claims:0,reclaims:0};
 $('me').innerHTML=avatarEmoji(me.avatar)+' <b>'+esc(me.callsign)+'</b> · <span class="shards">'+me.shards+' shards</span>'
  +'<br><small>'+esc(avatarById(me.avatar).name)+' · '+esc(costumeById(me.costume).name)+' — spoils on your body</small>'
  +'<br><small>deaths '+st.deaths+' · claims '+st.claims+' · reclaims '+st.reclaims+'</small>';
}
async function loadMe(){
 if(!token)return;
 const d=await api('/api/me'); me=d.player; progress=d.progress||progress;
 if(d.stats)me.stats=d.stats;
 if(d.photo)myPhoto=d.photo;
 avatarKind=me.avatar_kind||(myPhoto?'photo':'preset');
 fitScale=me.overlay_scale==null?1:me.overlay_scale; fitY=me.overlay_y==null?0:me.overlay_y; fitX=me.overlay_x==null?0:me.overlay_x; bakedCostume=me.photo_baked_costume||null;
 $('join').hidden=true;$('hud').hidden=false;
 selAvatar=me.avatar; selCostume=me.costume;
 renderMeLine(); renderStats(); renderQuests();
 renderPicks(); setSteps();
 if(pos){refresh();refreshEnemies();}
}
async function buy(c){
 if(!token){alert('Join FREE first (Step 2 above) — premium is optional, the game itself costs nothing.');$('join').scrollIntoView({behavior:'smooth'});return;}
 try{const d=await api('/api/checkout-link?costume='+encodeURIComponent(c)); location.href=d.url;}catch(e){alert(e.message)}
}
function onPos(p){
 pos={lat:p.lat,lng:p.lng,accuracy:p.accuracy||10};
 $('loc').innerHTML='<small>'+'📍 GPS'+' '+pos.lat.toFixed(5)+', '+pos.lng.toFixed(5)+' ±'+Math.round(pos.accuracy)+'m — map centered on you. Gold ring = 25m claim radius.</small>';
 showPlayerOnMap(true); setSteps(); refresh(); refreshEnemies();
}
function promptLocate(){
 $('loc').innerHTML='<small>Privacy first: tap <b>📍 Locate now</b> (always in the bottom bar) when you are ready. Your browser will then ask permission — GPS is only used to center the game map and place spoils where you stand. Nothing is asked before that tap.</small>';
 const b=$('locateNowBtn'); if(b){b.focus({preventScroll:true});}
}
function locate(){
 if(!navigator.geolocation){$('loc').innerHTML='<small class="warn">Location is not supported in this browser — try opening the game in Chrome or Safari with location turned on.</small>';return;}
 $('loc').innerHTML='<small>Locating… allow precise location if asked.</small>';const ln=$('locateNote');if(ln)ln.textContent='Locating… tap Allow if your browser asks.';
 navigator.geolocation.getCurrentPosition(
  p=>onPos({lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy}),
  e=>{$('loc').innerHTML='<small class="warn">Location is off or unavailable — please turn on location for this site in your browser settings, then tap Locate now again.</small>';},
  {enableHighAccuracy:true,timeout:15000,maximumAge:0});
 if(watchId===null){
  watchId=navigator.geolocation.watchPosition(
   p=>{pos={lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy};showPlayerOnMap(false);},
   ()=>{},{enableHighAccuracy:true,maximumAge:5000});
 }
}
async function drop(){
 if(!pos){alert('Locate first (Step 3) — your spoils drop where you stand. Tap Locate now when ready; your browser will ask permission first.');promptLocate();return;}
 try{
  const d=await api('/api/drop',{method:'POST',body:JSON.stringify(pos)});
  alert('💀 Spoils dropped: '+d.shards+' shards right here. Your live countdown is ticking in the HUD — you can reclaim them when it hits 00:00:00. Anyone else inside 25m can claim them meanwhile!');
  await loadMe(); await refresh();
 }catch(e){alert(e.message)}
}
async function respawn(){try{await api('/api/respawn',{method:'POST',body:'{}'});await loadMe();}catch(e){alert(e.message)}}
async function claim(id){
 if(!pos)return alert('Locate first');
 try{
  const d=await api('/api/claim',{method:'POST',body:JSON.stringify({cache_id:id,lat:pos.lat,lng:pos.lng,accuracy:pos.accuracy})});
  if(d.player)me=d.player; if(d.progress)progress=d.progress;
  celebrate(d.rewards);
  alert((d.golden?'🌟 GOLDEN CACHE! ':d.rarity==='epic'?'🟣 EPIC loot! ':d.rarity==='rare'?'🔵 Rare loot! ':'⚔️ ')+
   'Claimed '+d.shards_won+' shards'+(d.bonus_shards?' (includes +'+d.bonus_shards+' bonus)':'')+'! You now hold '+d.shards+'.');
  await loadMe(); await refresh();
 }catch(e){alert(e.message)}
}
async function refresh(){
 if(!token){$('radar').textContent='Join (Step 2), then Locate, to scan for spoils.';return;}
 if(!pos){$('radar').textContent='Tap 📍 Locate now to scan around you.';return;}
 try{
  const d=await api('/api/nearby?lat='+pos.lat+'&lng='+pos.lng);
  if(d.progress)progress=d.progress; renderQuests(); celebrate(d.rewards);
  lastCaches=d.caches||[];
  renderCaches(lastCaches);
  renderLockBanner();
  const sorted=lastCaches.slice().sort((a,b)=>{
   if(mode==='owner'&&a.mine!==b.mine)return a.mine?-1:1;
   if(mode==='hunter'&&a.mine!==b.mine)return a.mine?1:-1;
   return (b.in_claim_radius-a.in_claim_radius)||(b.dropped_at-a.dropped_at);});
  $('radar').innerHTML=sorted.length?sorted.map(c=>'<div class="cache-row'+(trackedId===c.cache_id?' tracked':'')+'">'+
   (c.golden?'🌟 <b>GOLDEN CACHE</b>':c.mine?'💀 <b>Your spoils</b>':(c.is_bot?'🤖 <b>'+esc(c.owner_callsign)+' (rival)</b>':'⚔️ <b>'+esc(c.owner_callsign)+'</b>'))+' · '+c.shards+' shards'+lootLine(c)+'<br>'+
   (c.in_claim_radius?'🎯 <b>IN CLAIM RADIUS</b>'+(c.distance_m!=null?' — '+c.distance_m+'m, spoils in reach':''):signalLine(c))+
   (c.owner_locked?' · 🔒 Lockout — you can reclaim in '+countdownSpan(c):(c.mine?' · 🔓 Lockout expired — owner can reclaim':' · Lockout expired — claimable'))+
   '<br><button class="alt" type="button" data-track="'+c.cache_id+'">'+(trackedId===c.cache_id?'📍 Tracking':'Track')+'</button>'+
   (c.in_claim_radius&&!c.owner_locked?' <button type="button" data-claim="'+c.cache_id+'">⚔️ CLAIM — '+c.shards+' SHARDS</button>'
     :' <button type="button" disabled>CLAIM — get inside 25m ('+esc(c.distance_band)+')</button>')+
   '</div>').join('')
   :'No spoils nearby yet — rival enemies below drop caches when beaten, or tap 🤖 Find rival spoils. Solo play always works.';
  document.querySelectorAll('[data-track]').forEach(b=>b.addEventListener('click',()=>trackCache(b.dataset.track)));
  updateCountdowns();
  refreshEnemies();
  refreshPeople(); startPeoplePolling();
 }catch(e){$('radar').textContent=e.message}
}
document.addEventListener('click',e=>{
 const b=e.target.closest?e.target.closest('[data-claim]'):null;
 if(b)claim(b.dataset.claim);
});
let currentFight=null, overlayTimer=null;
function hideFightOverlay(){
 overlayWanted=false;
 $('fightOverlay').hidden=true;
 $('fightToggle').textContent='⚔️▸';
 if(overlayTimer){clearTimeout(overlayTimer);overlayTimer=null;}
}
function scheduleOverlayDismiss(){
 if(overlayTimer)clearTimeout(overlayTimer);
 overlayTimer=setTimeout(hideFightOverlay,4000);
}
function renderFight(f,isStart){
 const prev=(prevFight&&prevFight.fight_id===f.fight_id)?prevFight:null;
 currentFight=f;
 $('fightPanel').hidden=false;
 $('fightTitle').textContent='⚔️ You vs '+(f.tier_icon||'🤖')+' '+f.rival_callsign+' ('+(f.tier_label||'rival')+') — win '+f.reward+' shards';
 $('rivalHpLabel').textContent='🤖 '+f.rival_callsign;
 $('playerHpFill').style.width=Math.max(0,Math.round(100*f.player_hp/f.player_max_hp))+'%';
 $('rivalHpFill').style.width=Math.max(0,Math.round(100*f.rival_hp/f.rival_max_hp))+'%';
 $('playerHpText').textContent=f.player_hp+' / '+f.player_max_hp+' HP';
 $('rivalHpText').textContent=f.rival_hp+' / '+f.rival_max_hp+' HP';
 const atkTxt='⚔️ Attack power: <b>'+((f.boost_power||0)?'+'+f.boost_power+' boost active this fight':'base')+'</b>'+
  (me&&me.boost_power?' · next fights +'+me.boost_power+' for '+me.boost_fights+' fight(s)':'')+
  (me?' · ❤️ '+(me.hp==null?f.player_hp:me.hp)+' HP · '+me.shards+' shards':'');
 $('fightAttack').innerHTML=atkTxt;
 $('fightLog').textContent=f.log||'';
 const over=f.status!=='active';
 ['attackBtn','heavyBtn','fleeBtn','ovAttackBtn','ovHeavyBtn','ovFleeBtn'].forEach(id=>$(id).disabled=over);
 if(over)$('soloMsg').innerHTML='<small><b>Fight over: '+esc(f.status)+'.</b> Next rival after the cooldown — or hunt 🤖 rival spoils meanwhile.</small>';
 // On-map overlay (primary fight UI)
 if(isStart)overlayWanted=true;
 if(!over&&overlayTimer){clearTimeout(overlayTimer);overlayTimer=null;}
 $('fightOverlay').hidden=!overlayWanted;
 $('fightToggle').textContent=overlayWanted?'⚔️▾':'⚔️▸';
 // Fight ended: show the result briefly, then auto-collapse so the map is usable again.
 if(over&&overlayWanted)scheduleOverlayDismiss();
 $('ovTitle').textContent='⚔️ '+(f.tier_icon||'')+' '+(f.tier_label||'Rival')+': '+f.rival_callsign+' — win '+f.reward+' shards'+(over?' · '+f.status:'');
 $('ovRivalLabel').textContent='🤖 '+f.rival_callsign;
 $('ovPlayerHpFill').style.width=Math.max(0,Math.round(100*f.player_hp/f.player_max_hp))+'%';
 $('ovRivalHpFill').style.width=Math.max(0,Math.round(100*f.rival_hp/f.rival_max_hp))+'%';
 $('ovPlayerHpText').textContent=f.player_hp+' / '+f.player_max_hp+' HP';
 $('ovRivalHpText').textContent=f.rival_hp+' / '+f.rival_max_hp+' HP';
 $('ovAttack').innerHTML=atkTxt;
 const lines=(f.log||'').split(String.fromCharCode(10)).filter(Boolean);
 $('ovLog').textContent=lines.slice(-2).join(String.fromCharCode(10));
 placeRivalOnMap(f,!!isStart);
 if(prev){
  const rivalDmg=prev.rival_hp-f.rival_hp, playerDmg=prev.player_hp-f.player_hp;
  if(rivalDmg>0)hitFeedback(rivalMarker,rivalDmg,f.rival_callsign+' took the hit!');
  if(playerDmg>0)setTimeout(()=>hitFeedback(playerMarker,playerDmg,'You took the hit!'),rivalDmg>0?900:0);
 }
 prevFight=f;
 if(isStart)$('mapCard').scrollIntoView({behavior:'smooth',block:'start'});
}
function needPos(){
 if(!token){alert('Join FREE first (Step 2).');$('join').scrollIntoView({behavior:'smooth'});return false;}
 if(!pos){alert('Locate first (Step 3) — tap Locate me when ready; your browser will ask permission first.');promptLocate();return false;}
 return true;
}
async function findRivalSpoils(){
 if(!needPos())return;
 try{
  const d=await api('/api/rival-cache',{method:'POST',body:JSON.stringify(pos)});
  $('soloMsg').innerHTML='<small>'+esc(d.message||'Rival spoils dropped — check radar.')+'</small>';
  await refresh(); $('mapCard').scrollIntoView({behavior:'smooth'});
 }catch(e){$('soloMsg').innerHTML='<small class="warn">'+esc(e.message)+'</small>';await refresh();}
}
async function startFight(){
 if(!needPos())return;
 try{
  const d=await api('/api/fight/start',{method:'POST',body:JSON.stringify(pos)});
  renderFight(d.fight,true);
  loadMe().catch(()=>{});
  $('soloMsg').innerHTML='<small>'+(d.resumed?'Fight resumed — finish it on the map!':'A rival found you — see them on the map. Fight!')+'</small>';
 }catch(e){$('soloMsg').innerHTML='<small class="warn">'+esc(e.message)+'</small>';}
}
async function fightAction(action){
 if(!currentFight)return;
 try{
  const d=await api('/api/fight/action',{method:'POST',body:JSON.stringify({fight_id:currentFight.fight_id,action:action,lat:pos?pos.lat:undefined,lng:pos?pos.lng:undefined})});
  if(d.player)me=d.player; if(d.progress)progress=d.progress;
  renderFight(d.fight); renderMeLine(); renderStats(); renderQuests(); celebrate(d.rewards);
  if(d.message)$('soloMsg').innerHTML='<small><b>'+esc(d.message)+'</b></small>';
  if(d.fight.status!=='active'){await loadMe();await refresh();}
 }catch(e){alert(e.message)}
}

// ---- People near you: invites + messaging ----
let peopleData=null, openChat=null, peopleTimer=null;
function peopleNote(t){const el=$('peopleMsg'); if(el)el.innerHTML='<small>'+esc(t)+'</small>';}
async function refreshPeople(){
 if(!token||!pos)return;
 try{
  const d=await api('/api/people?lat='+pos.lat+'&lng='+pos.lng);
  peopleData=d; renderPeople();
 }catch(e){peopleNote(e.message);}
}
function renderPeople(){
 const d=peopleData; if(!d)return;
 $('peopleBadge').innerHTML=d.unread_total?'<span class="badgeNum">'+d.unread_total+' new</span>':'';
 $('inviteList').innerHTML=(d.invites||[]).map(i=>
  '<div class="cache-row">💌 <b>'+esc(i.callsign)+'</b> invited you to chat. '+
  '<button type="button" data-invite-accept="'+i.invite_id+'">✅ Accept</button>'+
  '<button type="button" class="alt" data-invite-decline="'+i.invite_id+'">Decline</button>'+
  '<button type="button" class="alt" data-invite-block="'+i.invite_id+'">🚫 Block</button></div>').join('');
 $('peopleList').innerHTML=(d.nearby&&d.nearby.length)?d.nearby.map(n=>{
  let btn='';
  if(n.chat_id)btn='<button type="button" data-open-chat="'+n.chat_id+'">💬 Message</button>';
  else if(n.invite_status==='invite_sent')btn='<button type="button" class="alt" disabled>Invite sent…</button>';
  else if(n.invite_status==='invite_received')btn='<small>invited you — accept above</small>';
  else btn='<button type="button" data-invite="'+n.player_id+'">💌 Invite to chat</button>';
  return '<div class="cache-row">'+avatarEmoji(n.avatar)+' <b>'+esc(n.callsign)+'</b> · '+
   esc(n.distance_band)+' '+esc(n.direction)+' · seen '+(n.seen_min_ago===0?'just now':n.seen_min_ago+' min ago')+' '+btn+'</div>';
 }).join(''):'<small>No other players nearby right now. Rival bots still keep solo play alive above.</small>';
 $('chatList').innerHTML=(d.chats&&d.chats.length)?d.chats.map(c=>
  '<div class="cache-row">'+avatarEmoji(c.avatar)+' <b>'+esc(c.callsign)+'</b>'+
  (c.unread?'<span class="badgeNum">'+c.unread+' new</span>':'')+
  (c.last_message?'<br><small>'+esc(c.last_message)+'</small>':'')+
  ' <button type="button" data-open-chat="'+c.chat_id+'">💬 Open</button></div>').join('')
  :'<small>No chats yet. Invite someone nearby to start.</small>';
 document.querySelectorAll('[data-invite]').forEach(b=>b.addEventListener('click',()=>sendInvite(b.dataset.invite)));
 document.querySelectorAll('[data-invite-accept]').forEach(b=>b.addEventListener('click',()=>respondInvite(b.dataset.inviteAccept,'accept')));
 document.querySelectorAll('[data-invite-decline]').forEach(b=>b.addEventListener('click',()=>respondInvite(b.dataset.inviteDecline,'decline')));
 document.querySelectorAll('[data-invite-block]').forEach(b=>b.addEventListener('click',()=>respondInvite(b.dataset.inviteBlock,'block')));
 document.querySelectorAll('[data-open-chat]').forEach(b=>b.addEventListener('click',()=>openChatById(b.dataset.openChat)));
}
async function sendInvite(playerId){
 try{const d=await api('/api/people/invite',{method:'POST',body:JSON.stringify({player_id:playerId})});
  peopleNote(d.message||'Invite sent.'); await refreshPeople();
 }catch(e){peopleNote(e.message);}
}
async function respondInvite(inviteId,action){
 try{const d=await api('/api/people/respond',{method:'POST',body:JSON.stringify({invite_id:inviteId,action:action})});
  peopleNote(d.message||'Done.'); await refreshPeople();
  if(d.chat_id)openChatById(d.chat_id);
 }catch(e){peopleNote(e.message);}
}
async function openChatById(chatId){
 openChat={chat_id:chatId};
 $('chatPanel').hidden=false;
 await loadMessages(true);
 $('chatPanel').scrollIntoView({behavior:'smooth',block:'nearest'});
}
async function loadMessages(scroll){
 if(!openChat)return;
 try{
  const d=await api('/api/people/messages?chat_id='+encodeURIComponent(openChat.chat_id));
  openChat.other=d.other;
  $('chatTitle').textContent='💬 Chat with '+d.other.callsign;
  $('chatMsgs').innerHTML=(d.messages&&d.messages.length)?d.messages.map(m=>
   '<div class="msg '+(m.mine?'mine':'theirs')+'">'+esc(m.body)+
   '<small>'+esc(m.callsign)+' · '+new Date(m.created_at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+'</small></div>').join('')
   :'<small>Say hello — keep it friendly, never share your exact location.</small>';
  if(scroll)$('chatMsgs').scrollTop=$('chatMsgs').scrollHeight;
 }catch(e){peopleNote(e.message);}
}
async function sendChat(){
 if(!openChat)return;
 const inp=$('chatInput'), text=inp.value.trim();
 if(!text)return;
 try{
  await api('/api/people/message',{method:'POST',body:JSON.stringify({chat_id:openChat.chat_id,body:text})});
  inp.value=''; await loadMessages(true); await refreshPeople();
 }catch(e){peopleNote(e.message);}
}
async function blockChat(report){
 if(!openChat||!openChat.other)return;
 try{
  const d=await api(report?'/api/people/report':'/api/people/block',
   {method:'POST',body:JSON.stringify({player_id:openChat.other.player_id,reason:'reported from chat'})});
  peopleNote(d.message||'Blocked.');
  openChat=null; $('chatPanel').hidden=true; await refreshPeople();
 }catch(e){peopleNote(e.message);}
}
function startPeoplePolling(){
 if(peopleTimer)return;
 peopleTimer=setInterval(()=>{refreshPeople(); if(openChat)loadMessages(false);},5000);
}

function stopCamera(){
 const v=$('vid'), stream=v&&v.srcObject;
 if(stream)stream.getTracks().forEach(t=>t.stop());
 if(v)v.srcObject=null;
}
function arHint(text){const h=$('arHint'); if(h)h.textContent=text;}
function showArStage(mode){
 arMode=mode||arMode;
 const stage=$('arStage'); stage.hidden=false; stage.classList.remove('done');
 stage.setAttribute('aria-label','AR costume alignment preview. Drag to move the costume, pinch to resize.');
 $('closeArBtn').hidden=false; renderArOverlay();
 stage.scrollIntoView({behavior:'smooth',block:'center'});
}
function closeAr(){
 arMode='idle'; arPointers.clear(); pinchStart=null;
 stopCamera(); renderArOverlay();
 $('arStage').hidden=true; $('captureBtn').hidden=true;
 $('saveUploadBtn').hidden=true; $('closeArBtn').hidden=true;
 $('camBtn').textContent='📷 Open camera';
}
let camConsent=false;
async function camera(){
 if(arBusy)return;
 if(!camConsent){
  camConsent=true;
  $('cammsg').innerHTML='<small>Privacy first: the camera is <b>not on yet</b>. Tap <b>Yes, open camera</b> and your browser will ask permission. It is only used to line up your costume selfie — no microphone. You can say no and upload a selfie or use a preset avatar instead, free.</small>';
  $('camBtn').textContent='📷 Yes, open camera';
  return;
 }
 const v=$('vid'), msg=$('cammsg');
 if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){
  msg.innerHTML='<small>📷 This browser cannot open the camera here. No problem — tap <b>Upload a selfie instead</b> and line the costume up on your photo. Preset avatars above still work, free.</small>';
  return;
 }
 try{
  msg.innerHTML='<small>Starting camera… allow camera access if asked.</small>';
  stopCamera();
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
  v.srcObject=stream; v.muted=true; v.setAttribute('playsinline','');
  $('arImg').hidden=true; v.hidden=false;
  await v.play();
  showArStage('camera');
  arHint('Line your face up in the oval — eyes on the gold line. Drag the costume to move it, pinch to size it.');
  msg.innerHTML='<small>Camera on 📷 — your <b>'+esc(costumeById(selCostume).name)+'</b> costume is on your face live. Line up in the oval, drag or pinch to fit, then tap Capture. It saves exactly as you see it.</small>';
  $('captureBtn').hidden=false; $('saveUploadBtn').hidden=true;
  $('camBtn').textContent='📷 Restart camera';
 }catch(e){
  // Only an actual camera-open failure lands here. If a saved avatar is
  // already on the stage (Retake that could not reopen), keep showing it
  // static and say the saved avatar is safe — never replace a successful
  // save with a camera-off warning.
  stopCamera();
  if(myPhoto&&avatarKind==='photo'){
   showSavedInStage(myPhoto);
   msg.innerHTML='<small>✅ Your saved avatar is safe. The camera could not reopen for a retake — tap <b>Upload a selfie instead</b>, or allow camera access in your browser settings and tap Retake photo again.</small>';
  }else{
   arMode='idle'; $('arStage').hidden=true; $('captureBtn').hidden=true; $('closeArBtn').hidden=true; renderArOverlay();
   msg.innerHTML='<small>📷 Camera is off or blocked. No problem — tap <b>Upload a selfie instead</b> and line the costume up on your photo, or allow camera access in your browser settings and tap Open camera again. Preset avatars still work, free.</small>';
  }
 }
}
document.querySelectorAll('[data-spend]').forEach(b=>b.addEventListener('click',()=>spend(b.dataset.spend)));
$('joinBtn').addEventListener('click',register);
$('chatSendBtn').addEventListener('click',sendChat);
$('chatInput').addEventListener('keydown',e=>{if(e.key==='Enter')sendChat();});
$('chatBlockBtn').addEventListener('click',()=>blockChat(false));
$('chatReportBtn').addEventListener('click',()=>blockChat(true));
$('chatCloseBtn').addEventListener('click',()=>{openChat=null;$('chatPanel').hidden=true;});
$('callsign').addEventListener('keydown',e=>{if(e.key==='Enter')register();});
$('camBtn').addEventListener('click',camera);
$('locateBtn').addEventListener('click',locate);
$('locateNowBtn').addEventListener('click',locate);
$('dieBtn').addEventListener('click',drop);
$('respawnBtn').addEventListener('click',respawn);
$('refreshBtn').addEventListener('click',refresh);
$('rivalCacheBtn').addEventListener('click',findRivalSpoils);
$('fightBtn').addEventListener('click',startFight);
$('attackBtn').addEventListener('click',()=>fightAction('attack'));
$('heavyBtn').addEventListener('click',()=>fightAction('heavy'));
$('fleeBtn').addEventListener('click',()=>fightAction('flee'));
$('mapSpoilsBtn').addEventListener('click',findRivalSpoils);
$('mapFightBtn').addEventListener('click',startFight);
$('ovAttackBtn').addEventListener('click',()=>fightAction('attack'));
$('ovHeavyBtn').addEventListener('click',()=>fightAction('heavy'));
$('ovFleeBtn').addEventListener('click',()=>fightAction('flee'));
$('ovCloseBtn').addEventListener('click',hideFightOverlay);
$('fightToggle').addEventListener('click',()=>{
 if(overlayWanted&&currentFight){hideFightOverlay();return;}
 overlayWanted=true;
 $('fightToggle').textContent='⚔️▾';
 if(!currentFight){startFight();return;}
 $('fightOverlay').hidden=false;
 // Reopening a finished fight shows the result, then auto-collapses again.
 if(currentFight.status!=='active')scheduleOverlayDismiss();
});

// ---- Owner / Hunter mode (clarity only — lockout rules never change) ----
let mode=localStorage.getItem('warz_mode')==='hunter'?'hunter':'owner';
function setMode(m){
 mode=m; localStorage.setItem('warz_mode',m);
 $('modeOwner').className='alt modeBtn'+(m==='owner'?' on':'');
 $('modeHunter').className='alt modeBtn'+(m==='hunter'?' on':'');
 $('modeNote').innerHTML='<small>'+(m==='hunter'
  ?'Hunter mode: hunt other spoils and rival enemies. Your own 24h lockout still guards your spoils from you.'
  :'Owner mode: your spoils and lockout countdown come first. Anyone else inside 25m can claim them.')+'</small>';
 if(token&&pos)refresh();
}
// ---- Cache tracking + flavor loot ----
let trackedId=null;
const LOOT=['Cracked visor lens','Hotspot battery','Golden worm','Respawn ration','Field medkit','Signal flare','Worm charm','Delta shard'];
function lootLine(c){
 let h=0; const id=String(c.cache_id||'');
 for(let i=0;i<id.length;i++)h=(h*31+id.charCodeAt(i))>>>0;
 const a=LOOT[h%LOOT.length], b=LOOT[(h>>4)%LOOT.length];
 return ' · '+a+(b!==a?' · '+b:'');
}
function signalLine(c){
 const warm=c.distance_band==='under 100m'?'🔥 SIGNAL HOT':c.distance_band==='100-500m'?'SIGNAL WARM':c.distance_band==='500m-1km'?'SIGNAL FAINT':'OUT OF RANGE';
 return warm+' — '+esc(c.distance_band)+' · head '+esc(c.direction);
}
function trackCache(id){
 trackedId=trackedId===id?null:id;
 const c=lastCaches.find(x=>x.cache_id===id);
 initMap();
 if(c&&map&&pos){
  let ll=null;
  if(c.in_claim_radius&&typeof c.lat==='number')ll=[c.lat,c.lng];
  else{const band=BAND_M[c.distance_band]||[300,220]; ll=destPoint(pos.lat,pos.lng,DIR_DEG[c.direction]||0,band[0]);}
  map.setView(ll,Math.max(map.getZoom(),16));
  $('mapCard').scrollIntoView({behavior:'smooth',block:'start'});
 }
 if(token&&pos)refresh();
}
// ---- Rival enemies that spawn near solo players ----
let enemyLayer=null, lastEnemies=[], enemyTimer=null;
function enemyIcon(e){
 return L.divIcon({className:'',iconSize:[130,64],iconAnchor:[65,32],
  html:'<div class="rivalPin"><span class="ico">👾</span><span class="badge">'+esc(e.tier_icon||'')+' '+esc(e.callsign)+' · '+e.distance_m+'m</span></div>'});
}
function renderEnemies(){
 initMap();
 if(map&&typeof L!=='undefined'){
  if(!enemyLayer)enemyLayer=L.layerGroup().addTo(map);
  enemyLayer.clearLayers();
  lastEnemies.forEach(e=>{
   const m=L.marker([e.lat,e.lng],{icon:enemyIcon(e),zIndexOffset:800}).addTo(enemyLayer);
   m.bindPopup('<b>👾 '+esc(e.callsign)+' ('+esc(e.tier_label)+')</b><br>'+e.hp+' HP · win '+e.reward+' shards<br>'+e.distance_m+'m '+esc(e.direction)
    +(e.in_fight_range?'<br><button type="button" data-enemy-fight="'+e.enemy_id+'">⚔️ FIGHT</button>':'<br>Walk inside 75m to fight.'));
  });
 }
 $('enemyList').innerHTML=lastEnemies.length?lastEnemies.map(e=>
  '<div class="enemy-row'+(e.in_fight_range?' inrange':'')+'">👾 <b>'+esc(e.callsign)+'</b> · '+esc(e.tier_icon||'')+' '+esc(e.tier_label)
  +' · '+e.hp+' HP · win '+e.reward+' shards<br>'
  +(e.in_fight_range?'🎯 <b>IN FIGHT RANGE</b> — '+e.distance_m+'m '+esc(e.direction)
    :'Closing in — '+e.distance_m+'m away · head '+esc(e.direction)+' · fight inside 75m')
  +'<br><button class="alt" type="button" data-enemy-track="'+e.enemy_id+'">Track</button>'
  +(e.in_fight_range?' <button type="button" class="fight" data-enemy-fight="'+e.enemy_id+'">⚔️ FIGHT '+esc(e.callsign)+'</button>':'')
  +'</div>').join('')
  :'<small>No rival enemies right now.</small>';
 document.querySelectorAll('[data-enemy-fight]').forEach(b=>b.addEventListener('click',()=>fightEnemy(b.dataset.enemyFight)));
 document.querySelectorAll('[data-enemy-track]').forEach(b=>b.addEventListener('click',()=>{
  const e=lastEnemies.find(x=>x.enemy_id===b.dataset.enemyTrack);
  if(e&&map){map.setView([e.lat,e.lng],Math.max(map.getZoom(),16));$('mapCard').scrollIntoView({behavior:'smooth',block:'start'});}
 }));
}
async function refreshEnemies(retry){
 if(!pos)return;
 if(!token){
  $('enemyMsg').innerHTML='<small>📍 Located! Now <b>Join FREE</b> (Step 2 above — no payment, ever) and rival enemies spawn around you right away, one already in fight range.</small>';
  return;
 }
 try{
  const d=await api('/api/enemies?lat='+pos.lat+'&lng='+pos.lng);
  lastEnemies=d.enemies||[];
  $('enemyMsg').innerHTML='<small>'+esc(d.message||'')+'</small>';
  renderEnemies();
  if(d.spawned>0&&map&&lastEnemies.length){
   const pts=[[pos.lat,pos.lng]].concat(lastEnemies.map(e=>[e.lat,e.lng]));
   map.fitBounds(pts,{padding:[45,45],maxZoom:17});
  }
 }catch(e){
  if(!retry){setTimeout(()=>refreshEnemies(true),1500);return;}
  if(!lastEnemies.length)$('enemyMsg').innerHTML='<small class="warn">Rivals are on their way — tap Locate now again in a moment. ('+esc(e.message)+')</small>';
 }
}
async function fightEnemy(id){
 if(!needPos())return;
 try{
  const d=await api('/api/enemies/fight',{method:'POST',body:JSON.stringify({enemy_id:id,lat:pos.lat,lng:pos.lng,accuracy:pos.accuracy})});
  renderFight(d.fight,true);
  $('soloMsg').innerHTML='<small>'+(d.resumed?'Fight resumed — finish it on the map!':'Enemy engaged — fight on the map!')+'</small>';
 }catch(e){alert(e.message); refreshEnemies();}
}
document.addEventListener('click',e=>{
 const b=e.target.closest?e.target.closest('[data-enemy-fight]'):null;
 if(b&&b.closest('.leaflet-popup'))fightEnemy(b.dataset.enemyFight);
});
// ---- Selfie capture / upload: AR overlay, composited exactly as aligned ----
let pendingUpload=null;
function loadImageEl(src){
 return new Promise((resolve,reject)=>{
  const img=new Image();
  img.onload=()=>resolve(img); img.onerror=reject; img.src=src;
 });
}
// Draws the square crop the player sees, then the costume with the exact
// same move/size transform as the live overlay (origin 50% / 40%).
async function compositeAvatar(source,sw,sh,mirror){
 const S=512, cv=document.createElement('canvas'); cv.width=S; cv.height=S;
 const ctx=cv.getContext('2d');
 if(!ctx)throw new Error('canvas unavailable');
 if(!sw||!sh)throw new Error('picture not ready');
 const side=Math.min(sw,sh), sx=(sw-side)/2, sy=(sh-side)/2;
 if(mirror){ctx.save();ctx.translate(S,0);ctx.scale(-1,1);
  ctx.drawImage(source,sx,sy,side,side,0,0,S,S);ctx.restore();}
 else ctx.drawImage(source,sx,sy,side,side,0,0,S,S);
 // Costume on top. Standalone SVG images MUST carry xmlns or Android
 // Chrome refuses to load them (inline HTML SVG works without it) — that
 // was the capture failure. If compositing still fails, keep the photo:
 // capture never dead-ends, studio draws the costume over it instead.
 let baked=true;
 try{
  let svg=overlaySVG(selCostume);
  svg=svg.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" ');
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
  try{
   const img=await loadImageEl(url);
   if(img.decode){try{await img.decode();}catch(e){}}
   const ox=S*0.5, oy=S*0.4;
   ctx.save();
   ctx.translate(ox,oy);
   ctx.translate(fitX/100*S,fitY/100*S);
   ctx.scale(fitScale,fitScale);
   ctx.translate(-ox,-oy);
   ctx.drawImage(img,0,0,S,S);
   ctx.restore();
  }finally{URL.revokeObjectURL(url);}
 }catch(e){baked=false;}
 let out=cv.toDataURL('image/jpeg',0.85);
 if(out.length>175000)out=cv.toDataURL('image/jpeg',0.68);
 if(out.length>175000){
  const small=document.createElement('canvas'); small.width=384; small.height=384;
  small.getContext('2d').drawImage(cv,0,0,384,384);
  out=small.toDataURL('image/jpeg',0.72);
 }
 return {dataUrl:out,baked:baked};
}
async function savePhoto(dataUrl,baked){
 myPhoto=dataUrl; avatarKind='photo'; bakedCostume=baked||null; renderPicks();
 if(token){
  try{await api('/api/avatar-photo',{method:'POST',body:JSON.stringify({photo:dataUrl,baked_costume:bakedCostume})}); await applyPick();}
  catch(e){alert(e.message);}
 }
 $('cammsg').innerHTML='<small>✅ Avatar saved'+(baked?' exactly as aligned — costume baked in':' — costume rides on top in the studio')+'. Only you see your selfie. Not right? Tap <b>Retake photo</b> and line it up again.</small>';
}
function showSavedInStage(dataUrl){
 arMode='saved'; arPointers.clear(); pinchStart=null;
 stopCamera();
 const stage=$('arStage'), img=$('arImg');
 $('vid').hidden=true; img.src=dataUrl; img.hidden=false;
 stage.hidden=false; stage.classList.add('done');
 stage.setAttribute('aria-label','Your saved avatar. Tap Retake photo or Upload a selfie to change it.');
 renderStudio(); // re-renders overlay through the gate: none when baked==equipped
 arHint(bakedCostume===selCostume
  ?'✅ Saved exactly like this. Tap Retake photo to do it again.'
  :'✅ Saved. The costume on top is a preview only — Retake or Upload to bake it in.');
 $('captureBtn').hidden=true; $('saveUploadBtn').hidden=true; $('closeArBtn').hidden=false;
 $('camBtn').textContent='📷 Retake photo';
}
async function captureSelfie(){
 if(arBusy||arMode!=='camera')return;
 const v=$('vid');
 if(!v.videoWidth){alert('Camera is not ready yet — give it a second.');return;}
 arBusy=true; $('captureBtn').disabled=true; $('camBtn').disabled=true;
 try{
  if(v.readyState<2){await new Promise(r=>{v.addEventListener('loadeddata',r,{once:true});setTimeout(r,1500);});}
  const shot=await compositeAvatar(v,v.videoWidth,v.videoHeight,true);
  const dataUrl=shot.dataUrl;
  await savePhoto(dataUrl,shot.baked?selCostume:null);
  showSavedInStage(dataUrl);
 }catch(e){alert('That capture did not work ('+String(e&&e.message||e).slice(0,60)+') — try again, or upload a selfie instead.');}
 finally{arBusy=false; $('captureBtn').disabled=false; $('camBtn').disabled=false;}
}
function uploadSelfie(file){
 if(!file)return;
 const url=URL.createObjectURL(file), img=new Image();
 img.onload=()=>{
  pendingUpload={img:img,url:url};
  stopCamera(); $('vid').hidden=true;
  const stageImg=$('arImg'); stageImg.src=url; stageImg.hidden=false;
  showArStage('upload');
  arHint('Line your face up in the oval — eyes on the gold line. Drag the costume to move it, pinch to size it, then tap Save this avatar.');
  $('cammsg').innerHTML='<small>Your <b>'+esc(costumeById(selCostume).name)+'</b> costume is on your photo. Drag it into place, pinch or use the sliders to size it, then tap <b>Save this avatar</b>. It saves exactly as you see it.</small>';
  $('captureBtn').hidden=true; $('saveUploadBtn').hidden=false;
 };
 img.onerror=()=>{alert('That photo could not be read here (some phone formats need converting). Try a JPG or PNG, or use the camera.');URL.revokeObjectURL(url);};
 img.src=url;
}
async function saveUploadSelfie(){
 if(arBusy||arMode!=='upload'||!pendingUpload)return;
 arBusy=true; $('saveUploadBtn').disabled=true; $('camBtn').disabled=true;
 try{
  const img=pendingUpload.img;
  const shot=await compositeAvatar(img,img.naturalWidth,img.naturalHeight,false);
  const dataUrl=shot.dataUrl;
  await savePhoto(dataUrl,shot.baked?selCostume:null);
  URL.revokeObjectURL(pendingUpload.url); pendingUpload=null;
  showSavedInStage(dataUrl);
 }catch(e){alert('That photo could not be saved ('+String(e&&e.message||e).slice(0,60)+') — try a JPG or PNG, or use the camera.');}
 finally{arBusy=false; $('saveUploadBtn').disabled=false; $('camBtn').disabled=false;}
}
// Drag to move the costume, pinch to resize — touch and mouse.
const arPointers=new Map(); let pinchStart=null;
function clampFit(){
 fitX=Math.max(-40,Math.min(40,fitX));
 fitY=Math.max(-30,Math.min(30,fitY));
 fitScale=Math.max(0.5,Math.min(1.8,fitScale));
}
function arPointerDown(e){
 if(!arAligning())return; // saved preview is static — no drag, no overlay
 const stage=$('arStage');
 try{stage.setPointerCapture(e.pointerId);}catch(err){}
 arPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(arPointers.size===2){
  const pts=[...arPointers.values()];
  pinchStart={d:Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y),scale:fitScale};
 }
 e.preventDefault();
}
function arPointerMove(e){
 if(!arAligning()||!arPointers.has(e.pointerId))return;
 const prev=arPointers.get(e.pointerId);
 arPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
 const rect=$('arStage').getBoundingClientRect();
 if(arPointers.size===1){
  fitX+=(e.clientX-prev.x)/rect.width*100;
  fitY+=(e.clientY-prev.y)/rect.height*100;
 }else if(arPointers.size===2&&pinchStart&&pinchStart.d>0){
  const pts=[...arPointers.values()];
  const d=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
  fitScale=pinchStart.scale*d/pinchStart.d;
 }
 clampFit(); renderStudio();
 e.preventDefault();
}
function arPointerUp(e){
 arPointers.delete(e.pointerId);
 if(arPointers.size<2)pinchStart=null;
}
// ---- Wire studio + mode + bottom bar ----
$('fitScale').addEventListener('input',e=>{if(arMode==='saved'&&bakedCostume===selCostume)return;fitScale=Number(e.target.value);renderStudio();});
$('fitY').addEventListener('input',e=>{if(arMode==='saved'&&bakedCostume===selCostume)return;fitY=Number(e.target.value);renderStudio();});
$('fitX').addEventListener('input',e=>{if(arMode==='saved'&&bakedCostume===selCostume)return;fitX=Number(e.target.value);renderStudio();});
$('saveFitBtn').addEventListener('click',async()=>{await applyPick();renderPicks();
 $('cammsg').innerHTML='<small>✅ Costume fit saved.</small>';});
$('usePresetBtn').addEventListener('click',async()=>{avatarKind='preset';renderPicks();await applyPick();});
$('removePhotoBtn').addEventListener('click',async()=>{
 myPhoto=null; avatarKind='preset'; bakedCostume=null;
 if(arMode==='saved'){arMode='idle';$('arStage').hidden=true;$('closeArBtn').hidden=true;$('camBtn').textContent='📷 Open camera';}
 if(token){try{await api('/api/avatar-photo',{method:'DELETE'});}catch(e){}}
 renderPicks(); $('cammsg').innerHTML='<small>Selfie removed. Preset avatar is on.</small>';});
$('captureBtn').addEventListener('click',captureSelfie);
$('saveUploadBtn').addEventListener('click',saveUploadSelfie);
$('closeArBtn').addEventListener('click',closeAr);
$('arStage').addEventListener('pointerdown',arPointerDown);
$('arStage').addEventListener('pointermove',arPointerMove);
$('arStage').addEventListener('pointerup',arPointerUp);
$('arStage').addEventListener('pointercancel',arPointerUp);
$('uploadBtn').addEventListener('click',()=>$('selfieFile').click());
$('selfieFile').addEventListener('change',e=>uploadSelfie(e.target.files&&e.target.files[0]));
$('modeOwner').addEventListener('click',()=>setMode('owner'));
$('modeHunter').addEventListener('click',()=>setMode('hunter'));
$('dieBtn2').addEventListener('click',drop);
setMode(mode);
enemyTimer=setInterval(()=>{if(token&&pos)refreshEnemies();},15000);
initMap(); renderPicks(); setSteps();
setInterval(updateCountdowns,1000);
loadMe().then(()=>{if(me&&!pos)promptLocate();}).catch(()=>{});
</script><script src="https://pollux.izzianity27.org/widget.js" defer data-position="above-bar" data-site="iZ://WarZ" data-about="iZ://WarZ is the free geolocation spoils-drop game. GPS is only asked after you tap Locate me and allow it; playing is free and costumes are optional."></script></body></html>`;
