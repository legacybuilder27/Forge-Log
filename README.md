# Lincoln Log

Mobile-first workout, Murph, and injection logger. Dark athletic UI, large tap targets, bottom tabs, and a PWA manifest so it can be added to a phone home screen.

Logs start empty. The app seeds only editable workout templates, the exercise library, and substance presets.

## Run locally

```bash
npm install
npm run build
npm start
```

The server listens on `0.0.0.0:8080` by default. When `TURSO_DATABASE_URL` is unset, data is stored in the local SQLite file `data/forge.db`.

For development with hot reload:

```bash
npm install
npm run dev
```

Leave `APP_PIN` unset locally to skip the PIN screen.

## Deploy free on Vercel + Turso

Hobby Vercel hosting and a free Turso database are enough for personal use.

### 1. Create a Turso database

Install the Turso CLI, then:

```bash
turso auth login
turso db create forge-log
turso db show forge-log --url
turso db tokens create forge-log
```

Copy the database URL (`libsql://...`) and the auth token.

### 2. Push this repo to GitHub

```bash
git remote add origin https://github.com/legacybuilder27/Forge-Log.git
git push -u origin main
```

### 3. Import the project in Vercel

1. Open [https://vercel.com/new](https://vercel.com/new).
2. Import `legacybuilder27/Forge-Log`.
3. If Vercel asks for a framework preset, choose Vite or Other. Keep the build command `npm run build` and output directory `dist`.
4. Add these environment variables:

| Name | Value |
| --- | --- |
| `TURSO_DATABASE_URL` | the `libsql://...` URL from Turso |
| `TURSO_AUTH_TOKEN` | the Turso auth token |
| `APP_PIN` | a PIN you will type on your phone, for example `2468` |
| `SESSION_SECRET` | optional long random string; if omitted, a secret is derived from `APP_PIN` |

5. Deploy.

On the first request, Lincoln Log creates the tables and default templates in the empty Turso database. Open the Vercel URL, enter `APP_PIN`, and add the site to your phone home screen.

`APP_PIN` keeps a signed HttpOnly session cookie for 30 days. Use **Lock** in the app to require the PIN again.

## Features

- Start Lower A / Upper A / Lower B / Upper B, a blank workout, or Do Again from history
- Tap-first set logging with weight/rep steppers, previous-set reference, rest timer, and local draft auto-save
- Murph tracker with live stopwatch, splits, partitions, vest, PRs, and manual entry
- Injection logger with presets, Repeat Last, Repeat Day, edit, and delete
- History, exercise stats, template/exercise manager
- CSV and JSON export for Workouts, Sets, Injections, and Murph
