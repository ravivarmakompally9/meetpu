# Meetpu · Flood response web app (prototype)

**Live:** https://meetpu.vercel.app (laptop: control room · phone: resident page, or add `#sos` to the link)


A working control-room web app for city flood response. It shows every household, every SOS case and every rescue team on one live map, merges duplicate requests, ranks them by vulnerability and keeps each zone open until everyone is accounted for.

The prototype replays a past flood (Chennai tonight on the Michaung 2023 pattern, Chennai 2015, Kerala 2018, Mumbai 2005). Places, roads and past-flood facts are real; people, messages and counts are simulated.

## Run it

Needs Node 18+ and an internet connection (map tiles, road routing, radar).

```bash
npm install
```

```bash
npm run dev
```

Open http://127.0.0.1:5174. For a static build, run `npm run build` and serve the `dist/` folder.

## For judges: test it yourself

Open the app and pick **Try it yourself** in the switcher at the top (or on the start screen). Nothing is scripted: the map, homes, teams and shelters are Chennai's, but every flood, message and dispatch comes from you. You play each role in turn:

| Step | You are | What you do | What you see |
| --- | --- | --- | --- |
| 1 | Control room | Mark an area flooded and pick the depth | The area turns red, water spreads, homes stay grey (unknown) |
| 2 | Control room | Send "Are you safe?" to every home | Waves go out; homes turn green as replies arrive |
| 3 | Resident | Click where you are and type your own SOS, in your own words | What Meetpu understood (needs, people, depth), the urgency score and every reason |
| 4 | Relative (optional) | Send a second message about the same family from another phone | It merges into the same case, so only one team goes |
| 5 | Control room | Choose a team from Meetpu's suggestions | The boat sets off; the resident gets an SMS with the ETA |
| 6 | Rescue crew | Watch your boat arrive, then confirm how many people are on board | Case marked rescued; the boat takes them to the nearest shelter |
| 7 | Family | Type the resident's number into Check on family | "Rescued · taken to Guindy Govt. School", never the location |
| 8 | Control room | Review | Your case timeline and how many homes are still unaccounted for |

The resident's phone stays visible at the bottom of the panel, so you can see every message they receive. **Simulated:** other homes' replies and team movement (time runs 60x faster). **Real:** your messages and how they are read, matched, ranked and dispatched.

## Screen layout

One layout everywhere, so nothing floats on top of the map:

| Place | What is there |
| --- | --- |
| Top bar | Brand · **one switcher: Control room / Try it yourself / Guided demo / Prototype: Velachery** · search · clock · start screen (?) |
| Left | The case list (hidden in demos and the go-live view, where it isn't needed) |
| Centre | The map, never covered by panels. Only the legend and layer switch (bottom left), zoom (bottom right) and at most two alerts (top right) sit on it |
| Right | Exactly one panel at a time: **Situation now** (three numbers, what needs action, what just happened), or the case you opened, the citizen view, what's missing, the guided demo, the hands-on steps, or the go-live forecast |
| Bottom | The timeline bar (demo replay, your test, or the 72-hour forecast) |

Built for laptop and desktop screens from 1100 px wide; narrower windows get a notice to widen the window.

## Prototype: Velachery (the real workflow)

Pick **Prototype: Velachery** at the top. This is not a scripted demo: it is the workflow a ward would run, on one pilot area (GCC Zone 13, about 17 km²).

| Step | What you do | What it uses |
| --- | --- | --- |
| **1 People** | Put homes on the map: pin the home, phone number, people at home, who needs help to leave (bedridden, dialysis, oxygen, pregnant, wheelchair, baby, elderly alone), language, and consent. Or import a ward list as CSV (`phone, latitude, longitude, people, needs`). Coverage by neighbourhood shows how many homes are still missing. | Your entries, saved in this browser. Bad numbers, places outside the area and duplicates are rejected with a reason. "Add 60 sample homes" fills it quickly for trying the next steps. |
| **2 Predict** | Choose the rain: live 3-day forecast, the real Michaung 2023 storm, or your own test storm. Play the 72 hours. | Rain and tide (Open-Meteo), real ground height (Copernicus 90 m). Shows which streets flood, when, how deep, **which registered homes get water**, who to move first, which shelters stay dry, where boats should wait. |
| **3 Warn** | See the alert level for that hour, the exact message, and the registered homes whose block takes water in the next 24 hours. Send it. | Warned homes get a blue ring on the map and a line in the send log. Messages are logged, not delivered, until an SMS sender ID and WhatsApp number are connected. |
| Prepare | What must be in place to go live, with honest status, and a six-week plan. | |
| Measure | Targets to judge it by (warning lead time, homes accounted for, SOS response times). | |

**Rain input**, switchable at the top of the panel:
- **Live forecast:** real hourly rain and sea level for the next 72 hours (Open-Meteo), refreshed every hour. If no heavy rain is coming, the map stays dry.
- **Michaung 2023:** the real hourly rain and sea level for 2–5 December 2023 (ERA5 reanalysis), replayed.
- **Test storm:** set your own 24-hour total (40–500 mm).

The **drain capacity** slider shows what desilting the drains would change (for the 220 mm test storm, 5 → 12 mm/h cuts homes with knee-deep water from about 15,200 to 6,300). Click any block for its own forecast.

**How the forecast works** (simple on purpose, so a ward officer can check it): rain on the area plus run-off from higher ground, minus what the storm drains carry each hour (less at high tide), fills the lowest ground first. Ground height is the real Copernicus 90 m surface. Alert thresholds use IMD's rain categories (heavy 64.5 mm, very heavy 115.6 mm in 24 h).

**Limits, stated in the app:** the 90 m surface includes rooftops, so dense blocks such as Vijayanagar and Tansi Nagar are under-predicted. Drain capacity is assumed, and the vulnerable-people register and shelter sites are placeholders. Go-live needs a bare-ground survey, the GCC drain map, 4 water-level sensors, and tuning against 2015 and 2023 flood marks.

## What you can do

| Task | How |
| --- | --- |
| See a rescue end to end | **Watch a rescue** replays one family in Velachery step by step: their WhatsApp, 8 more messages merged into one case, urgency jumping to Critical, the nearest boat sent, the route shrinking as it arrives, the rescue, the drop at a shelter, and what the son sees in Check on family. The map dims everything else and the camera follows. |
| See how we find people | **How we find people** shows the "Are you safe?" check-in going out as waves, replies turning homes green or red, one area staying quiet, Meetpu flagging it as silent, a patrol boat going in, and contact coming back when it arrives. |
| Read the map at a glance | Each open request is a **pin**: number = people there, colour = urgency, pulsing = still waiting, blue ring = team on the way. Its label says what they need and the status ("Waiting 6 min", "B5 coming · 4 min"). A **blue route** is help on the way and shrinks as the team gets closer; a **green route** is people being taken to a shelter. Short labels pop up where something just happened (New SOS, +1 merged, 4 people safe). |
| Understand it in 10 seconds | The summary line at the top says in plain words what is happening: rain, flooded zones, silent zones, open SOS, % accounted for and the 30-minute trend. **What am I looking at?** starts a 7-step guide (it also runs on first visit). Hover any dot, zone, hospital or shelter for an explanation. |
| Follow what just happened | The live feed (top right) lists merges, dispatches, rescues and alerts; click one to fly to it. |
| See the citizen side | **Citizen view** sends an SOS the way a resident would on WhatsApp and shows every reply: reference number, team assigned, team arrived, rescued, and messages from the control room. |
| See the situation | KPI bar with trend sparklines: % of households accounted for, open cases, critical waiting, people rescued, teams active, silent zones. Click a KPI to filter the queue. |
| Work the queue | Left panel. Filter (Critical, Waiting, Medical...), sort, `J`/`K` to move, one-click **Assign** on each card. |
| Open a case | Click a card or a map marker. Drawer shows progress steps, why the score is what it is, team choices with ETA, and every merged message. `A` assigns the suggested team. **Undo** in the toast. Message the caller with one-tap bilingual templates, or close a case with a reason (safe, duplicate, false alarm). |
| Select an area | **Select area** or `S`, then hold and drag around any part of the map. See households by status, vulnerable people, open cases, teams inside. Send a check-in, dispatch a patrol, or download a CSV. |
| Check on a zone | Click a zone on the map or in the Zones tab. Send "Are you safe?" to everyone not yet reached; send a patrol to a silent zone. |
| Watch teams | Vehicles move live along real roads (OSRM routing); boats take short hops over water. Click a vehicle for its task. |
| Change the view | Map / Satellite, and layers: households, flood extent, zones, teams and routes, SOS heat map, live rain radar (RainViewer). |
| Find anything | Search (`/`) by case number, phone, street, zone, team, hospital or shelter. |
| Review | Cases, Teams, Shelters tables; Activity log; Reports (after-action summary, charts of the night, table by zone). |

## Who uses it

| User | What they use |
| --- | --- |
| GCC command centre, zonal control rooms, district EOC (primary) | Everything on this screen |
| Field teams: NDRF/SDRF, Fire & Rescue, police, 108, fishermen, Aapda Mitra | Task, route, status (phone app on the roadmap) |
| NGOs and volunteer groups | Shelters, supply gaps, unregistered areas (no personal data) |
| Hospitals and critical sites | Site alerts and confirmation |
| Residents and families | WhatsApp/SMS chat (see Citizen view), "I'm safe" lookup |
| Officials and media | Summary line, trends, reports |

## Gaps view: "Show what's missing" (`G`)

A map that only shows reports hides the places that cannot report. The Gaps view dims everything that is fine and ranks blind spots by risk, each with one action:

| Gap | Signal | Action |
| --- | --- | --- |
| Silent area | Flooded zone, no replies or messages for 60 min | Send patrol |
| Critical site not acknowledged | Hospital or dialysis centre in a flood zone, no confirmation | Acknowledge / mark handled |
| Vulnerable people not reached | Registered oxygen, dialysis, pregnant, bedridden residents with no reply after the check-in | Call them first / send patrol |
| Feed down | One channel (e.g. 1913 log) silent while others are active | Reconnect feed (queued messages are released) |
| Team not reporting | No position update; map shows last known position | Call on radio |
| No boat nearby | Waiting requests in a zone no free boat can reach within 30 min, or every boat busy | Move a boat closer / request more boats |
| Too quiet | Far fewer requests than flooding this deep normally brings | Send patrol / re-send check-in |
| Not warned | Flooded or watch zone with no check-in sent | Send check-in |
| Stuck case | Critical waiting, long wait, missing location or headcount, no contact | Assign / ask the caller |
| Shelter full | Over 85% occupancy | Open the next shelter |
| Not in registry | Zone where the registry covers under 75% of homes | Send door-to-door team |

Urgency: **Act now** (score 80+), **Soon** (55–79), **Check** (below 55). The summary line always shows the blind-spot count, so a first-time viewer sees that something is missing.

## Usability heuristics (Nielsen's 10) and where they are met

| # | Heuristic | In Meetpu |
| --- | --- | --- |
| 1 | Visibility of system status | Plain-language summary line with a status level; map loading indicator; live feed of events; Live indicator and clock; feed status popover (WhatsApp, SMS, 1913, IMD, radar); progress stepper per case; live ETA countdowns; toasts after every action. |
| 2 | Match with the real world | Real Chennai places, GCC zone names, plain-English messages, water depth in knee/waist/chest bands, 24-hour IST clock, vehicles the city actually uses (boats, tractors, 108 ambulances). |
| 3 | User control and freedom | Undo on every assignment; `Esc` cancels drawing and closes panels; area selection can be cleared; layers toggle freely. |
| 4 | Consistency and standards | Google Maps conventions (search top, layers bottom-left, zoom bottom-right, place-card drawer); one colour meaning everywhere: red critical/needs help, orange high, amber watch, green safe, blue team/rescued, purple silent. |
| 5 | Error prevention | Broadcasts need confirmation with exact count and message preview; already-replied households are skipped; teams that are not the right vehicle are marked "Not ideal"; buttons are disabled when an action is not possible. |
| 6 | Recognition rather than recall | Legend, labelled layers, reasons shown under every score, merged-message reasons ("same phone number"), suggested team on every waiting card. |
| 7 | Flexibility and efficiency | Keyboard shortcuts (`/`, `S`, `J`/`K`, `A`, `Space`, `?`); one-click assign from the queue; bulk actions on a drawn area; CSV export. |
| 8 | Aesthetic and minimalist design | Neutral light UI so status colours stand out; details on demand in the drawer; legend collapsed by default. |
| 9 | Help users recover from errors | Plain-language empty states and warnings ("No team is free right now: the case stays at the top"); search suggests what to type when nothing matches. |
| 10 | Help and documentation | First-visit guided tour ("What am I looking at?" reopens it); hover explanations on the map; `?` opens shortcuts and colour meanings; this README. |

## Architecture

```
src/
  sim/       scenarios (past floods), triage rules, simulation engine (cases, teams, households, check-ins)
  live/      go-live forecast: Velachery ground height + Michaung record (velachery.json), water-balance model (model.ts)
  map/       MapLibre GL map: households, flood extent, zones, routes, markers, area-select tool
  ui/        top bar and mode switcher, case list, situation panel, drawers, tables, dialogs, toasts
  App.tsx    layout, selection, keyboard shortcuts
```

- **Map**: MapLibre GL with the OpenFreeMap Positron basemap (no API key), Esri World Imagery for satellite, RainViewer for live radar.
- **Forecast data**: Open-Meteo forecast, marine and elevation APIs (no key; Copernicus GLO-90 ground height, ERA5 for the 2023 replay).
- **Routing**: OSRM public server for road vehicles; falls back to straight lines if unavailable.
- **Triage**: rule-based and explainable (all messages and screens are in English; the parser still recognises common Tamil words if a real message contains them). The production build puts an LLM in front of these rules and keeps them as the fallback.
- **Simulation**: replaces the live feeds (WhatsApp Business API, SMS gateway, 1913 call log, social listening) in this prototype. The engine is deterministic, so the timeline can be scrubbed.

Credits: weather and elevation data by Open-Meteo.com (CC BY 4.0), Copernicus DEM GLO-90 © ESA; © OpenStreetMap contributors, OpenFreeMap, OpenMapTiles; imagery © Esri, Maxar, Earthstar Geographics; radar © RainViewer; routing © OSRM.

## Quality checks

Every button in every mode was clicked by a script (control room, case details, what's missing, citizen view, list pages, guided demo, try it yourself, all five prototype tabs, timeline). No errors. Every pop-up (legend, layers, data feeds, replay settings, start screen) closes with Esc or a click outside it.
