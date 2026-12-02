# Just Aurora

An independent community launcher for organising local Fortnite PC builds and selecting a season.

## Included seasons

- Chapter 5 · Season 1 — build 28.00
- Chapter 2 · Season 2 — build 12.00
- Chapter 1 · Season 4 — build 4.00
- Chapter 2 · Season 1 — build 11.00
- Chapter 3 · Season 1 — build 19.00

## Features

- Separate local build-folder setting for every season.
- Local executable validation before attempting to launch.
- FortForge's public PC build catalogue for the selected chapter and season.
- FortForge download pages open in the user's browser; this launcher does not host or bundle game files.
- Windows installer built with Electron Builder.

## Development

Requires Node.js 20 or newer.

```bash
npm install
npm start
```

Build the Windows installer:

```bash
npm run dist
```

Or use GitHub Actions → **Build Windows launcher** → **Run workflow**. The workflow uploads the Windows installer as a build artifact. Push a `v*` tag to also publish it as a GitHub Release.

## First launch

1. Open **Seasons** and choose the season you want.
2. Use **Open download** to visit the matching build entry on FortForge.
3. After downloading and extracting the build yourself, use **Link local folder** and select the folder containing `FortniteGame` and `Engine`.
4. Set a display name in Settings.
5. Select Play.

A local build being detected does not guarantee that it can connect to a compatible community backend. Backend compatibility, accounts and matchmaking are separate services.

## Fan-project notice

Just Aurora is an independent fan project. It is not affiliated with, endorsed by, sponsored by, or approved by Epic Games. Fortnite and related marks belong to Epic Games, Inc. Game files are not included.
