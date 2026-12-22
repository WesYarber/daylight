# Daylight

A self-hosted family wall calendar, smart home controller, and ambient art display built for wall-mounted tablets (iPads, Galaxy tablets), phones, and desktop browsers.

![Daylight week view](docs/screenshots/calendar.png)

## Screenshots

| Today dashboard | Smart Home |
|---|---|
| ![Today dashboard](docs/screenshots/today.png) | ![Smart Home controls](docs/screenshots/home.png) |
| **Smart Home (Midnight theme)** | **Cameras** |
| ![Smart Home in the Midnight theme](docs/screenshots/home-dark.png) | ![Camera grid](docs/screenshots/cameras.png) |

<p align="center"><img src="docs/screenshots/phone-home.png" alt="Phone companion view" width="300"></p>

<sub>Screenshots use the built-in demo family and stand-in devices. Camera images are blurred.</sub>

## Features

- **Family Calendar** — Week, Schedule, Day, and Month views with member color-coding, Apple iCloud CalDAV sync, iCal feed subscriptions, and natural-language **Magic Import**.
- **Customizable Today Dashboard** — Free-flow drag-and-resize bento layout with Today's Schedule, Weather & Hourly, Live Doppler Radar, Chores, Family Notes, Countdowns, Cameras, Smart Home Controls, and Thermostat widgets.
- **Smart Home (Home Assistant)** — Apple Home-inspired circular thermostat dial, rich lighting controls (brightness, Kelvin color temperature, RGB color, scenes/presets), robot vacuum card with live floor map & nested routines, EV charger / vehicle telemetry, garage door safety confirmation, and live add/hide/rename/resize customization.
- **Per-Display Profiles** — Every tablet or browser gets its own home tab, idle behavior, screensaver album, overnight/away blackout rules, and optional custom Smart Home & Today layouts.
- **Art & Photo Screensaver** — Includes curated public-domain paintings plus photo albums, Ken Burns crossfade transitions, Art-Only mode, and presence-based away blackout (with instant wake on door/garage triggers).
- **Cameras & Doorbell Popups** — Live WebRTC / HLS / MJPEG feeds via Scrypted or `go2rtc`, with automatic fullscreen doorbell ring & motion popups.
- **Household Life** — Chores with star rewards, Grocery & custom Lists, Meal Planner, Recipes (with 1-click add-to-grocery), and Family Whiteboard Notes.
- **One-Time Device Pairing Security** — Optional household passcode & 6-digit approval codes with 5-year revocable `HttpOnly` sessions so wall displays stay signed in without repeated logins.
- **8 Built-In Themes + Solar Rhythm** — Includes **Solar Rhythm**, which smoothly shifts the entire interface from sunrise through sunset to obsidian night based on local daylight hours.

<sub>Note: some features, such as chores and star rewards, haven't been tested as heavily because I don't use them day to day. If something seems off, please open an issue.</sub>

## Quick Start (Docker)

```bash
cp .env.example .env
docker compose up -d
```

Open `http://localhost:3001` (or your server's LAN IP) in a browser, then configure your household name, location, calendars, Home Assistant connection, and optional security under **Settings**.

### Optional: Self-Hosted Camera Relay (`go2rtc`)

If you want to relay RTSP camera feeds through `go2rtc`:

```bash
cp go2rtc/go2rtc.yaml.example go2rtc/go2rtc.yaml
# Edit go2rtc/go2rtc.yaml with your camera RTSP URLs
docker compose --profile cameras up -d
```

## Local Development

Requires Node.js 22+ (uses built-in `node:sqlite`).

```bash
npm run install:all
npm run dev
```

- Frontend dev server: `http://localhost:5173`
- API server: `http://localhost:3001`
- Run tests: `npm test`
- Production build: `npm run build`

## Data & Persistence

All household data is stored locally in `./data`:
- `data/daylight.db` — SQLite database (events, tasks, lists, meals, recipes, notes, devices, settings)
- `data/uploads/` — Uploaded family photos
- `data/screensavers/` — Built-in art gallery images

## License

MIT
