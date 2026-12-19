# Forge Log

Mobile-first workout and injection logger. Dark athletic UI, large tap targets, bottom tabs, and a PWA manifest so it can be added to a phone home screen.

Logs start empty. The app seeds only editable workout templates, the exercise library, and substance presets.

## Run locally

```bash
npm install
npm run build
npm start
```

The server listens on `0.0.0.0:8080` by default. SQLite data lives in `data/forge-log.db`.

For development with hot reload:

```bash
npm install
npm run dev
```

## Features

- Start Lower A / Upper A / Lower B / Upper B, a blank workout, or Do Again from history
- Tap-first set logging with weight/rep steppers, previous-set reference, rest timer, and local draft auto-save
- Injection logger with presets, Repeat Last, Repeat Day, edit, and delete
- History, exercise stats, template/exercise manager
- Murph tracker with live stopwatch, splits, partitions, vest, PRs, and manual entry
- CSV and JSON export for Workouts, Sets, Injections, and Murph

This app does not include a custom login screen. When published as a private Grok Build app, access is handled by Grok Build sign-in.
