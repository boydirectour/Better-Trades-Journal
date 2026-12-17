# DIRRTRADES

DIRRTRADES is a personal trading journal. The Tauri desktop app supports local-only use; an optional private web deployment adds email sign-in and syncs one user's journal across their signed-in devices.

## Features

- P&L dashboard, Monday-first calendars, weekly totals and trade-time analytics
- Full trade inspection, strategies, rules, psychology and automated mistake reviews
- Add titled note pages to each trade for plans, follow-ups or extra journaling
- Weekly improvement journals with guided prompts and screenshots
- Personal goals with manual progress tracking and a before/during/after trade-rule checklist
- Editable risk guardrails, a mindset reading list, market-idea journal and mistake reminders
- Paste chart screenshots or upload private images/PDFs to market ideas and mistake reviews
- Editable personal X/Twitter, YouTube and Discord links in Settings
- Up to six embedded screenshots per trade or weekly review
- Themes, UI sizing, EST/local-time selection and fullscreen mode
- Compressed `.bettertrades` backup and complete restore
- Optional private cloud sync between desktop and phone with account-scoped access
- Local desktop data stored under Windows Local AppData; images remain embedded rather than loose files
- Reading-list details sync with the journal; uploaded book files remain on the device where they were added

## Development

### Windows prerequisites

Install these once on a new development PC:

1. [Git for Windows](https://git-scm.com/download/win)
2. [Node.js LTS](https://nodejs.org/en/download)
3. [Rust via rustup](https://rustup.rs/)
4. [Visual Studio Build Tools](https://visualstudio.microsoft.com/downloads/) with **Desktop development with C++**, the current MSVC x64/x86 toolset and a Windows 11 SDK selected
5. VS Code is optional but recommended

Verify the toolchain in PowerShell:

```powershell
git --version
node --version
npm --version
rustc --version
cargo --version
```

### Restore the project on a new PC

```powershell
git clone https://github.com/eleven-trades/Better-Trades-Journal.git
cd Better-Trades-Journal
npm install
npm run desktop
```

The GitHub repository protects the source code, not personal journal entries. Use **Settings → Backup journal** inside DIRRTRADES to preserve trades, strategies, weekly reviews and embedded screenshots separately.

### Configure private web access

The web build requires its own Supabase project and a Vercel deployment. Do not publish the app without configuring Supabase authentication and applying the row-level-security migration.

1. Create a Supabase project and run the SQL files in `supabase/migrations` in filename order. Existing projects that already applied the journal-sync migration only need to run `20261216130000_private_learning_attachments.sql`.
2. In Supabase Authentication, enable email/password sign-in. Set the site's URL and allowed redirect URLs to your future Vercel URL.
3. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from Supabase's project settings.
4. Build and install the cloud-enabled Windows app with `npm run package:windows`. This same-device update keeps your existing local journal; sign in and choose **Import this device** when prompted.
5. In Vercel, import this repository as a Vite project. Set the same two `VITE_` variables in the project's environment settings, then deploy.
6. Open your Vercel URL on your phone and sign in to the same DIRRTRADES account. It will load the journal synced from the desktop.

For local web development, use the same `.env.local` settings and run `npm run dev`. The anon key is meant to be exposed in a browser; never use or publish a Supabase service-role/secret key. Keep `.env.local` private and uncommitted. The database migrations restrict journal rows and private file storage to the signed-in owner. Cloud writes use version checks and merge concurrent edits where possible.

The cloud journal includes embedded screenshot data and the goals, rules, risk settings, reading-list details, market ideas and mistake reminders. Market-idea and mistake-review attachments are stored in a private Supabase bucket and sync across signed-in devices; PNG, JPEG, WebP and PDF files up to 10 MB each are supported. Backups keep attachment metadata but not the uploaded file contents. Reading files remain in that browser/device's private local file database and are not included in cloud sync or `.bettertrades` backups; keep your original files and add them separately on each device. Existing desktop installations remain local-only until rebuilt with the same Supabase public settings.

### Everyday development

```powershell
npm install
npm run desktop
```

Useful commands:

```powershell
npm run build           # Type-check and build the frontend
npm run lint            # Static checks
npm run portable        # Standalone development executable
npm run package:windows # NSIS .exe and MSI installers
```

The portable executable is written to `src-tauri/target/release/bettertrades.exe`. Installers are written below `src-tauri/target/release/bundle/`.

## Project structure

- `src/` — React interface, analytics, authentication and journal workflows
- `supabase/migrations/` — owner-scoped cloud schema and sync procedure
- `src/assets/` — DIRRTRADES visual assets
- `src-tauri/src/` — Rust desktop and backup commands
- `src-tauri/capabilities/` — least-privilege native permissions
- `src-tauri/icons/` — Windows/application bundle icons
- `public/` — static frontend assets

## Git workflow

Before starting a feature:

```powershell
git pull
git switch -c feature/short-description
```

After testing it:

```powershell
git add .
git commit -m "Describe the completed change"
git push -u origin feature/short-description
```

Never commit `.bettertrades` backups, AppData, private trade screenshots, broker credentials, API keys, `node_modules`, `dist`, or `src-tauri/target`.

## MT5 local-sync test

The local connector is included at `connectors/mt5/BETTERTRADES_Sync.mq5`. It exports closed deals only; it does not use the network, place trades, or read/store your broker password.

1. Install and sign in to the official MetaTrader 5 desktop application.
2. In MT5 choose **File → Open Data Folder**.
3. Open `MQL5/Experts`, create a `BETTERTRADES` folder, and copy `BETTERTRADES_Sync.mq5` into it.
4. Open MetaEditor, compile the file, then return to MT5.
5. Refresh Expert Advisors in Navigator and drag **BETTERTRADES_Sync** onto any chart.
6. Keep MT5 open and allow the EA to run. It refreshes the local export every 10 seconds.
7. In BETTERTRADES open **Settings → MetaTrader 5 local sync → Check for trades**. Review the preview, then import.

The shared export is `%APPDATA%\MetaQuotes\Terminal\Common\Files\BETTERTRADES\closed_trades.csv`. Imports are deduplicated using the MT5 deal ID. Imported trades begin with zero planned risk because MT5 history does not reliably contain the trader's original intended risk; edit each imported trade to add risk, strategy rules, psychology, notes, and screenshots.

## Data and privacy

The desktop application can be used without an account or cloud connection; its operational journal data uses `%LOCALAPPDATA%\bettertrades\data`. Optional web/desktop cloud sync requires sign-in and stores a per-user journal snapshot in Supabase behind row-level security. Backups are gzip-compressed into one `.bettertrades` file containing settings, trades, strategies, notes, weekly reviews and embedded photos. Compression prevents loose photo files but is not encryption; someone with application-level tooling and access to the backup could theoretically decode it.

Version 1.0.9.
