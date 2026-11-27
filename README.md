# Queens

[Play Queens](https://queens.chrisawad.com/)

Place seven queens on a 7 × 7 board, one per row, column, and colored region. Queens need a gap between them, even diagonally. See [the game rules](GAME_RULES.md) for a worked example.

## Play locally

Run this command from the project folder, then open [the Queens preview](http://localhost:8085/).

```sh
docker compose up --build -d app
```

Tap or click a square to cycle through X, queen, and empty. Drag across empty squares to mark them with Xs, then use Undo to take back the whole stroke. With a keyboard, Tab to the board, move with the arrow keys, and mark a square with Enter or Space. The game saves the board, undo history, and elapsed playing time on this device. In phone landscape, the board opens on the right. Choose **Settings → Landscape board position** to switch sides. Settings also contains the sound and confetti controls.

Queens offers installation on each visit until the browser detects an installed copy. Once the first visit finishes caching, you can play and generate new boards offline. Use **Share** to send the game link. When a new version is ready, you can update immediately or finish your puzzle and apply the update later from **Settings**.

Choose **Install app** when your browser offers it, including from the Games Dashboard. If the browser installer is unavailable, Queens shows installation steps for your platform and the game link you can copy. Choose **Not now** to play. You can reopen the same dialog from **Settings → Install Queens**. It returns automatically on a new visit, including after a reload or a return with the browser’s Back button.

## Board generation

The generator picks a seeded placement with a different column in each row and a gap between queens in adjacent rows. Each queen starts a different region. Regions grow into edge-adjacent squares, favoring compact shapes. A solver checks whether each addition opens a second solution and verifies the completed puzzle. The introductory seed has a single-square region. New Board chooses a fresh seed.

## Build and verify

Docker builds with Node 22 Alpine and pnpm 10.34.9, runs the generator and session tests, and serves the production site through nginx. With the preview running, run the browser suite against it using Playwright Core and Chromium.

```sh
docker compose --profile test build browser-test
docker compose --profile test run --rm browser-test
```

The GitHub Pages workflow runs on pushes to `main` and can also run manually. Select **GitHub Actions** as the repository’s Pages build source. The workflow uses the Pages base path when building assets, the manifest, and the offline service worker.

<details>
<summary>Castle artwork and generation prompt</summary>

The built-in ImageGen tool created the [court illustration](src/assets/moonlit-court.webp) from the following prompt.

> Use case: illustration-story. Make a wide edge-to-edge landscape illustration for a royal logic puzzle game, landscape ratio 2.5:1. A charming small ivory castle with multiple elegant tapered towers, lilac and deep violet conical roofs, coral pennants and tiny amber windows sits slightly right of center on a rolling plum hillside. A curved pale gold crescent moon in the upper left, sparse golden four-point stars, layered blue-purple hills on the horizon, and rich inky foreground shrubs frame the scene. Hand-crafted screenprinted gouache storybook illustration, clean graphic silhouettes with subtle paper grain, refined flat asymmetrical composition, restrained colors, whimsical and mature, ample clear night sky around castle. Full bleed to every edge. No text, border, UI, chess pieces, photographic textures or gradients to white.

</details>
