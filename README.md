# Queens

[Play Queens](https://queens.chrisawad.com/)

Place seven queens on a 7 × 7 board, one per row, column, and colored region. Queens need a gap between them, even diagonally. See [the game rules](GAME_RULES.md) for a worked example.

## Play locally

Run this command from the project folder, then open [the Queens preview](http://localhost:8085/).

```sh
docker compose up --build -d app
```

Tap or click a square to cycle through X, queen, and empty. Drag across empty squares to mark them with Xs, then use Undo to take back the whole stroke. With a keyboard, Tab to the board, move with the arrow keys, and mark a square with Enter or Space. The game saves the board, undo history, and elapsed playing time on this device. In landscape, the board opens on the right by default. Choose **Settings → Landscape board position** to switch sides. Settings also contains the sound and confetti controls.

Queens offers installation on each visit until the browser detects an installed copy. Once the first visit finishes caching, you can play and generate new boards offline. Use **Share** to send the game link. When a new version is ready, you can update immediately or finish your puzzle and apply the update later from **Settings**.

Choose **Install app** when your browser offers it, including from the Games Dashboard. If the browser installer is unavailable, Queens shows installation steps for your platform and the game link you can copy. Choose **Not now** to play. You can reopen the same dialog from **Settings → Install Queens**. It returns automatically on a new visit, including after a reload or a return with the browser’s Back button.

## Board generation

The generator picks a seeded placement with a different column in each row and a gap between queens in adjacent rows. Each queen starts a different region. Regions grow into edge-adjacent squares, favoring compact shapes. A solver checks whether each addition opens a second solution and verifies the completed puzzle. The introductory seed has a single-square region. New Board chooses a fresh seed.

## Leaderboard games

Choose **Standard** to play with hints and a pausable clock. Finishing automatically adds the board to the leaderboard queue. An eligible first run without hints can also post an **Opening time**. If this browser needs a public name, you can enter it after the board is promoted. Reloading resumes the run.

You can also use **Settings → Promote board** while playing. An eligible finish then posts your opening time, asking for a public name if needed. The Worker validates the layout and queen positions. The browser tracks first-run eligibility, hint use, and the Standard timer. Only the original publisher can set the opening time, once. Repeated promotions keep the board’s original place in the queue.

Select **Challenge** in the board leaderboard to share that board’s standings using a QR code, your device’s share menu, or **Copy link**. Anyone with the link can view the board’s scores. **History** opens your past boards. Select **Next** on the result or name prompt to start another board.

Select the gold queen in the top bar to open **Leaderboard history** and revisit boards you promoted or leaderboard games you finished using this browser. History shows who promoted each community board, using their public name when available. History starts with the newest activity and can be filtered by board type or whether you have a time. Open a board for its current standings or select **Replay board** to practice in a separate tab without posting a score.

Choose **Leaderboard** to play the oldest eligible board. A new database includes one starter board. Subsequent boards enter the queue in promotion order. The Worker skips your own promotions and boards you have already started. Reloading resumes your current attempt. Choosing New board during a ranked game gives up that attempt.

**Reset** immediately clears your marks and undo history. The clock keeps running, and you can still post an opening time in Standard or a ranked time in Leaderboard. **Hint** still disqualifies that game, even if you reset afterward. In a ranked game, you can cancel the hint before giving up your time.

Your first ranked game asks for a public nickname. A gold crown marks the ranked timer, which keeps running when you switch tabs or open a dialog. If you confirm a hint, the crown disappears and you can keep playing without posting a time. For eligible games, the final move submits the board version, seed, colored regions, seven queen positions and elapsed time. The Worker reconstructs the puzzle and measures the ranked time from its start timestamp to receipt of the valid solution. A delayed connection can increase that time. The standings show 25 entries per page and include your position on every page. Equal millisecond times share a rank.

Check **Always play leaderboard games first** in the chooser or **Play leaderboard first** in Settings to start future boards in Leaderboard automatically. Queens asks for a public name the first time it needs one. If you’ve caught up with the queue, Queens starts a Standard board and checks again when you start a new one. Standard games also work offline.

The browser stores a random 256-bit credential in IndexedDB. The Worker looks up its SHA-256 digest and associates attempts with an internal player ID. Public results contain nicknames, times and ranks. Each browser profile has a separate identity. Clearing site data starts a new identity.

### Shared leaderboard package

Queens uses [@chrisawad/leaderboard](src/leaderboard/README.md) in both the game and its Worker. The package guide explains how another game can pin the source, supply its own puzzle rules, and keep its scores separate. The default suite tests the shared API without a second checkout.

To verify compatibility with Glow Trail, set `GLOW_TRAIL_DIR` to its checkout and run `pnpm run test:glow-trail`. This optional test uses the real Glow Trail engine and an in-memory database. It exercises fixed and generated puzzles, invalid paths, rankings and paginated history.

### Local Worker and database

The Docker preview runs the Cloudflare Worker with `cf dev` and applies SQL migrations to a local D1 simulation. The Compose `scores` volume keeps the local rankings between restarts. The game calls the Worker through the preview’s same-origin `/api/leaderboard/` route.

The GitHub Pages build accepts the repository variable `QUEENS_LEADERBOARD_API` for the deployed Worker’s HTTPS base URL. The Worker configuration accepts `QUEENS_D1_ID` for the D1 binding and `QUEENS_GAME_ORIGINS` for a comma-separated list of permitted game origins.

## Build and verify

Docker builds the client with Node 22 Alpine and pnpm 10.34.9. The build checks puzzle generation, session and game transitions, API responses, and leaderboard queries. It also enforces gzip budgets of 85 KiB for startup JavaScript, 100 KiB for all JavaScript and 10 KiB for CSS, including lazy chunks cached for offline play. With the preview running, use the following commands to check lint, browser behavior, and accessibility.

```sh
docker compose --profile test build browser-test
docker compose --profile test run --rm browser-test pnpm lint
docker compose --profile test run --rm browser-test
docker compose --profile test run --rm browser-test pnpm test:accessibility
```

Pull requests run the same checks against a disposable local database. The GitHub Pages workflow deploys after verification on pushes to `main` and can also run manually. Select **GitHub Actions** as the repository’s Pages build source. The workflow uses the Pages base path when building assets, the manifest, and the offline service worker.

The ranked browser suite uses two Chromium profiles and a fresh local database. To keep its scores separate from the preview, run the following in PowerShell from the project root. The final command removes this test project's containers and volume.

```powershell
$env:QUEENS_PORT = '18085'
docker compose -p queens-ranked-verification up --build -d app
docker compose -p queens-ranked-verification --profile test run --build --rm browser-test pnpm test:ranked-browser
docker compose -p queens-ranked-verification down --volumes
Remove-Item Env:QUEENS_PORT
```

<details>
<summary>Castle artwork and generation prompt</summary>

The built-in ImageGen tool created the [court illustration](src/assets/moonlit-court.webp) from the following prompt.

> Use case: illustration-story. Make a wide edge-to-edge landscape illustration for a royal logic puzzle game, landscape ratio 2.5:1. A charming small ivory castle with multiple elegant tapered towers, lilac and deep violet conical roofs, coral pennants and tiny amber windows sits slightly right of center on a rolling plum hillside. A curved pale gold crescent moon in the upper left, sparse golden four-point stars, layered blue-purple hills on the horizon, and rich inky foreground shrubs frame the scene. Hand-crafted screenprinted gouache storybook illustration, clean graphic silhouettes with subtle paper grain, refined flat asymmetrical composition, restrained colors, whimsical and mature, ample clear night sky around castle. Full bleed to every edge. No text, border, UI, chess pieces, photographic textures or gradients to white.

</details>
