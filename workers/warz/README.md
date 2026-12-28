# iZ://WarZ — real backend (Cloudflare)

Live: https://warz.izzianity27.org
Built 2026-12-20 at Izzie's direction ("Build the backend on Cloudflare, twin").

## Architecture
- **Worker** `iz-warz` (source: `worker.js` in this folder) on custom domain `warz.izzianity27.org`.
  Serves the playable page + JSON API. Give Direct worker/routes untouched.
- **D1** database `iz-warz-db` (binding `DB`): players, caches, costumes, rate, stripe_events.
  Schema auto-creates on first request (see `SCHEMA` in worker.js).
- **Identity v1:** callsign + random device token (only SHA-256 hash stored server-side;
  token kept in phone localStorage). No passwords. Facebook Login (Meta app started
  2026-12-19) is the planned upgrade — add as an alternate identity linked to player id.
- **Game rules (server-decided):** register = 27 starter shards. DIE drops all shards as a
  cache at GPS point with server timestamp. Owner locked out 24h. Nearby list is fuzzy
  (distance band + compass direction; exact coords only inside 25m claim radius).
  Claim checks distance ≤25m server-side, first claim wins (atomic update).
  Respawn grant 27 shards max once/24h when at 0. Rate limits per IP/player.
  GPS accuracy >500m rejected.
- **Costumes:** 3 free, 4 premium ($2.99). Checkout link endpoint appends
  `client_reference_id=<playerId>__<costume>` to the live Stripe payment link
  https://buy.stripe.com/fZu14ncWr3Rhadg8p2eME0c
- **Stripe entitlement (real):** dedicated live webhook endpoint
  `we_1UocTEDUMjMd3WeqYW7R0hRj` → `POST /api/stripe-webhook`, events
  `checkout.session.completed`. Signature HMAC-verified in worker; signing secret stored
  only as Worker secret `STRIPE_WEBHOOK_SECRET` (never in files/chat). Grants costume only
  when `payment_status=paid`, `amount_total=299`, valid costume + player. Idempotent via
  `stripe_events`. Unsigned/bad requests rejected 400 (verified). The older Give Direct
  webhook is separate and untouched.

## API
- `GET /api/health`
- `POST /api/register {callsign}` → `{token, player}`
- `GET /api/me` (Bearer) · `POST /api/drop {lat,lng,accuracy}` · `POST /api/respawn`
- `GET /api/nearby?lat&lng` · `POST /api/claim {cache_id,lat,lng,accuracy}`
- `POST /api/avatar {avatar,costume}` (costume must be owned/free)
- `GET /api/checkout-link?costume=<premium>` → Stripe URL with client_reference_id
- `POST /api/stripe-webhook` (Stripe only)

## Verified 2026-12-20 (curl E2E, two test players)
Register owner+hunter → drop 27 → hunter sees fuzzy/in-radius → owner claim 403 lockout →
hunter far claim 403 radius → hunter claim 200 (+27, total 54) → re-claim 409 →
checkout-link carries client_reference_id → equip unowned premium 403 →
unsigned webhook 400. `covenant.izzianity27.org/give` still 200. Test players/caches from
verification remain in DB (callsigns TestOwner*/TestHunter*/DebugOne27).

## Remaining / manual
1. Real-money end-to-end: buy a costume ($2.99) once and confirm unlock appears —
   webhook is live+verified for signature rejection, but no real purchase has flowed yet.
2. Facebook Login / account recovery (device token loss = new callsign today).
3. Camera AR selfie is live-preview only in v1 page (no saved photo avatar server-side).
4. Map tiles/radar polish, glasses (Wearables DAT) front end, anti-spoof hardening
   (dwell time, velocity checks) before public push.
5. Safety copy is in-page: eyes up, no trespass, no driving.

## Redeploy
Upload `worker.js` as Worker `iz-warz` with D1 binding `DB` → `iz-warz-db`,
compatibility_date 2026-12-01. Worker secret persists across deploys; do not delete it.
No billing changes were made; Cloudflare free tier.

## Frontend v2 (2026-12-20)
3-step join flow (avatar → callsign/Join FREE → Locate & play), Leaflet + OpenStreetMap
map centered on precise GPS with avatar marker, accuracy circle, 25m claim ring; fuzzy
❓ area circles for far caches (bearing/band estimate, exact coords only in claim radius
per API), exact 💰 marker + CLAIM in radius, radar list synced, DIE drops at current
location. Verified live: page JS node --check, register/drop/owner-lockout 403/hunter
claim, unsigned webhook 400, covenant /give 200.

## Solo play / rival bots (2026-12-20)
- Bot players (Rival-27, FarmGhost99, NightWorm7, SignalBandit, DeltaDrifter,
  ChromeCoyote, SpoilHunter3, MoonlightMarauder) marked in `bot_players`;
  labeled 🤖 (rival) on map/radar (`is_bot` in /api/nearby).
- `POST /api/rival-cache {lat,lng,accuracy}`: fills up to 3 active bot caches
  50-400m away (9-27 shards each), 10-min spawn cooldown per player.
  /api/nearby also auto-spawns when nothing huntable is within 5km.
  Same 25m server claim rule; bot owner lockout never blocks the hunter.
- `POST /api/fight/start {lat,lng,accuracy}` + `POST /api/fight/action
  {fight_id, action: attack|heavy|flee, lat,lng}`: server-rolled turn combat,
  player 100 HP vs rival 60-95 HP. Win 9-27 shards; lose = die and drop all
  held shards as a cache at your location with 24h owner lockout; flee = no
  penalty. 10-min fight cooldown, max 5 rival wins/day. State in `fights` +
  `solo_state` tables (CREATE IF NOT EXISTS, existing data preserved).
- Frontend: Solo play card with Find rival spoils / Fight a rival, HP bars,
  fight log, Attack/Heavy/Flee buttons.
- Verified live 2026-12-20: page JS node --check, register -> spawn 3 bot
  caches -> nearby shows 🤖 bots -> fight to completion (lost path: shards
  dropped, 0 held) -> heavy+flee path -> cooldown 429 -> drop/owner-lockout
  403/hunter claim 200 -> unsigned webhook 400 -> covenant /give 200.

## On-map fight UI (2026-12-20)
Fight experience moved onto the Leaflet map: rival 🤖 marker ~40m from player
with callsign+HP badge (client-side visual placement; server still decides
combat), map fits player+rival on fight start, bottom overlay panel ON the
map (rival name, HP bars, last log lines, Attack/Heavy/Flee), top-right map
controls (🤖 Spoils / ⚔️ Fight / ⚔️ toggle show-hide overlay), hit feedback
(marker shake + "-N HP" popup). Solo card below kept as backup/info.
Verified live: extracted page JS node --check passes, overlay elements
present, register -> fight start vs MoonlightMarauder -> attack (rival
70->48, player 100->93) -> flee, unsigned webhook 400, covenant /give 200,
D1 + STRIPE_WEBHOOK_SECRET bindings intact after deploy.

## Plain wording (2026-12-20)
Player-facing jargon removed ("device token", "server-verified by Stripe
webhook") in favor of plain wording ("your phone remembers you", "unlocks
automatically right after payment"). Public Sim walk button + simMove removed;
GPS-denied copy now tells players to enable location. Verified live: page has
none of device token/webhook/Sim walk, script node --check passes,
register/fight/flee smoke OK, covenant /give 200, D1 + secret bindings intact.

## Live lockout countdown (2026-12-20)
Own locked caches show a ticking HH:MM:SS countdown (updates every second from
API `owner_unlock_at`) in the HUD banner ("Your spoils unlock in 23:41:07 —
anyone else can claim them meanwhile"), radar row, map marker badge, and map
popup. At 00:00:00 the page auto-refreshes radar; unlocked own spoils show
claimable/CLAIM inside 25m. Verified live: script node --check, countdown
code present, register->drop->nearby owner_locked with unlock ~24h future,
covenant /give 200, D1 + secret bindings intact.

## Shard spending: heal + attack boost (2026-12-20)
Persistent player HP (max 100, `players.hp`, guarded ALTER migration; damage
persists after fights, death resets to 50 HP, fight starts at current HP).
`POST /api/spend {item}` server-decided/atomic: `heal25` +25 HP for 5 shards
(cap 100, works mid-fight), `heal_full` full heal for 15 shards, `boost`
+5 attack power for next 3 fights for 10 shards (stacks to +15 power / 9
fights; one boosted fight consumed at fight start, snapshot on fight row,
damage log shows "(includes +N boost)"). Insufficient shards / full HP /
maxed boost rejected plainly with no charge. HUD shows HP bar + shards +
attack power with spend buttons; fight overlay has compact spend row + attack
line. Verified live: script node --check, register 27 shards/100 HP, heal at
full rejected, boost 27->17 shards, fight boost_power=5 and damage log
includes boost, HP 89 -> heal25 capped 100 mid-fight (5 shards), stacking
+10/6 fights, insufficient rejected, full heal 87->100 (15 shards),
drop/owner-lockout 403/hunter claim, unsigned webhook 400, covenant /give 200,
D1 + secret bindings intact.

## Nearby-player messaging (2026-12-20)
Privacy-first people layer: presence stored server-side on locate/radar refresh
(`presence` table; exact coords never returned — nearby list is callsign +
avatar + fuzzy distance band + compass, players seen in last 15 min within
5km, bots/self/blocked excluded). `GET /api/people?lat&lng` returns nearby +
pending invites + accepted chats with unread counts. `POST /api/people/invite`
(both must be freshly located within 5km, 10/hr, expires 1h),
`POST /api/people/respond` accept/decline/block, `POST /api/people/block`,
`POST /api/people/report` (stored + blocks). Messages (`messages` table,
500-char cap, 60/hr, basic slur guard) only after invite accepted —
`GET /api/people/messages?chat_id`, `POST /api/people/message`; before-accept
and after-decline/block sends rejected 403. Frontend: "💬 People near you"
card under solo play — nearby list with Invite, pending invites
Accept/Decline/Block, chats with unread badges, chat panel polling every 5s,
block/report buttons, safety copy (never share exact location/address, meet
only in public places, eyes up).
Verified live 2026-12-20: page + extracted script node --check, two players
~111m apart see each other fuzzy (no exact coords in response),
message-before-accept 403, invite -> accept -> messages both ways, unread
badge count, decline -> message 403, block -> re-invite 403,
drop/owner-lockout 403/hunter claim 200, fight start/flee, unsigned webhook
400, covenant /give 200, D1 + STRIPE_WEBHOOK_SECRET bindings intact.

## Fight overlay dismiss fix (2026-12-20)
Overlay no longer sticks over the map after a fight: ✕ close button (sticky, always
visible), auto-collapse 4s after win/lose/flee, ⚔️ toggle reliably shows/hides
(reopening a finished fight re-arms the 4s dismiss), overlay capped at 62% of map
height with internal scroll. Verified live: script node --check, flee + won fight
API smoke, unsigned webhook 400, covenant /give 200, D1 + secret bindings intact.

## Solo fun pack (2026-12-22)
Daily quests (win 2 fights +15, claim 2 caches +15, walk 500m +10; auto-awarded,
streak bonus +2/day capped +14, `solo_progress` table, walk tracked server-side
from locate/radar points, jumps >500m ignored), rival tiers (🟢 easy 45-60HP/
9-15 shards, 🟠 tough 65-85/16-27, 🔴 dangerous 90-120/28-45, weighted
50/35/15, tier-scaled counter damage, `fights.tier`), rare 🌟 golden bot cache
(10% of spawns, 75-150 shards, `caches.golden/rarity`), loot rarity on claim
(70% common, 22% rare +50%, 8% epic +100%; own reclaim no bonus), XP/levels
(`players.xp`; claim 15, golden 50, win 20/30/50 by tier, quest 10; Level N at
50*(N-1)^2 XP) with 🎉 level-up celebration banner + quest card + XP bar in HUD.
All migrations guarded ADD COLUMN / CREATE IF NOT EXISTS; existing players,
shards, lockouts, messaging, Stripe webhook preserved (D1 + secret bindings
verified after deploy).
Verified live 2026-12-22: page 200 with quests/golden/tiers copy, no jargon,
register lvl1, walk quest completed (+10, streak +2), hard rival (113HP, lost,
spoils dropped), easy rival won (+13, XP 35), epic claim (+27 bonus), claim
quest + streak, LEVEL UP to Level 2 at 55 XP, unsigned webhook 400, /give 200.

## Visual polish (2026-12-22)
CSS-only dark tactical neon theme: gradient hero title, glowing cards/buttons,
quest/XP/HP bar glow, blurred fight overlay, dark Leaflet popups, chat bubbles,
mobile-first spacing + theme-color. No mechanics/copy changes; FREE entry,
quests/tiers/golden/levels/messaging/shop preserved. Verified live: page 200,
live script node --check, health ok, unsigned webhook 400, /give 200,
D1 + secret bindings intact.

## 2026-12-27 — prototype merge
Merged the iz-warz-prototype space into the live game: Avatar Studio (preset SVG
avatars, camera/upload selfie AR avatar with costume overlay + fit sliders, selfie
only in owner's profile), costume shop with on-avatar previews (free Field Rig /
Worm Hood / Farm Camo; premium $2.99 Neon Visor X / Golden Worm Armor / Delta Aura /
Chrome Reaper via existing Stripe link/webhook), Owner/Hunter bottom bar, cache
Track + IN CLAIM RADIUS, deaths/claims/reclaims stats. Solo rival ENEMIES spawn
120-450m away when no humans within 1km, creep closer, fightable inside 75m
(GET /api/enemies, POST /api/enemies/fight); beaten enemies drop a spoils cache.
GPS-jump anti-spoof on enemy endpoints. Google AI Studio not used (API-key signup;
no billing enabled anywhere).
