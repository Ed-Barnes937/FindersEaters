# PWA installability check

How to check that the web app installs on Android Chrome and iPhone Safari, and the result of the last run (#33). Everything here runs locally against the production build; no deployed infrastructure is involved.

## What makes it installable

- **Manifest**: `apps/web/manifest.ts`, served as `/manifest.webmanifest` and linked by vite-plugin-pwa. `id` and `start_url` are `/`, `display` is `standalone`, the background and theme colours are the light `--color-bg` token, and the icons are a 192 and a 512 for `any` and a 512 `maskable`.
- **Page head**: `apps/web/index.html` links an SVG favicon with a 32 px `favicon.ico` fallback, a 180 px opaque `apple-touch-icon` and `apple-mobile-web-app-title`. `vite.config.ts` adds a `theme-color` per colour scheme from the tokens.
- **Service worker**: `apps/web/src/sw/sw.ts`, registered by the page in the production build.

## Icons

The icons are drawn from the tokens (decision D4) by `apps/web/app-icons.ts`: a paper-coloured plate (`--color-bg`) with an accent rim, on the accent colour (`--color-accent`), light scheme, one design for light and dark home screens. The mark is deliberately plain and has no letters: it holds the place of the owner's visual identity and is replaced by changing `app-icons.ts`.

After a token change, regenerate and commit what it writes:

```sh
cd apps/web && pnpm icons
```

It writes `public/icons/icon.svg` (rounded, also the favicon), `public/icons/icon-maskable.svg` (edge to edge), and renders from them in Playwright's headless Chromium: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon-180.png` and `public/favicon.ico` (32 px). With the same Chromium version (the one pinned by `@playwright/test`) the output is the same on every run; another Chromium version may anti-alias the edges slightly differently, so a rerun after a Playwright upgrade can change the bitmaps without a token change. `apps/web/app-icons.test.ts` fails when the icons are stale against the tokens or the maskable mark leaves the safe zone.

## Automated checks

- `pnpm --filter @finders-eaters/web test`: `src/manifest.test.ts` (required manifest fields, colours equal to the tokens, a 192 and a 512 `any` icon and a maskable one, every icon in the manifest and the head exists at its declared size and type, the maskable and apple-touch icons are opaque) and `app-icons.test.ts`.
- `pnpm --filter @finders-eaters/web e2e`: `e2e/installability.spec.ts` against the production server. It asks Chromium's installability check over the DevTools protocol (`Page.getAppManifest`, `Page.getAppId`, `Page.getInstallabilityErrors`, the check behind the install prompt and the DevTools Application panel) once the service worker controls the page, and fetches every icon to check its content type.

That check must run in full Chromium in new headless mode with a profile (`launchPersistentContext` with `channel: 'chromium'`). The headless shell, Playwright's default, returns an empty error list for any page, even one without a manifest. An incognito context, which is Playwright's usual one, always reports `in-incognito`.

## Lighthouse run, 2026-12-22

Lighthouse removed the PWA category and its `installable-manifest` audit in version 12, so the installability result below comes from the DevTools protocol check above. Lighthouse was still run once for the rest.

Commands, from `apps/web` after `pnpm build`, with the server started the way the end-to-end run starts it (`playwright.config.ts` `serverEnv`, a throwaway database):

```sh
node ../server/src/cli.ts release && node ../server/src/main.ts   # port 4173
npx -y lighthouse@13.9.1 http://localhost:4173/ --chrome-flags="--headless=new" \
  --form-factor=mobile --output=json --output-path=./lh.json
```

- **Lighthouse 13.9.1** (HeadlessChrome 159, mobile form factor; the page redirected to `/sign-in?redirect=%2Frecipes`): Performance 100, Accessibility 100, Best Practices 100, SEO 82. There is no PWA category and no installability audit. The SEO misses are no meta description and `/robots.txt` not valid (the server answers it with the app shell); both are outside #33 and left for a later ticket. `meta-viewport` passes.
- **Chromium installability check** (Playwright's Chromium 156.0.8078.4, new headless, persistent profile, 390 px mobile viewport): the manifest at `/manifest.webmanifest` parses with no errors; the app id is `http://localhost:4173/` (recommended id `/`); the service worker controls the page after one reload; `Page.getInstallabilityErrors` returns an empty list. As a control, the same check reports `no-manifest` for `/health` and `manifest-missing-suitable-icon` for a manifest with no icons.

## On a real device (owner checklist)

These need real phones and the deployed HTTPS origin, so they are the owner's:

- [ ] **Android Chrome**: the install prompt or "Install app" menu item appears; the installed icon is the maskable one under the launcher's mask with the plate whole; the splash screen is the paper background with the icon; the app opens standalone, without browser chrome, on `/`.
- [ ] **iPhone Safari**: Share, Add to Home Screen proposes the name "Finders Eaters" and shows the 180 px icon with no black or white corners; the home screen icon reads on light and dark wallpapers and in iOS's dark and tinted icon modes; the app opens standalone, and the status bar and safe areas look right.
- [ ] **Desktop Chrome** (optional): the install icon in the address bar, and the favicon in the tab on a light and a dark browser theme.
- [ ] Name and short name: "Finders Eaters" is 14 characters; check it is not cut short under the home screen icon on both phones.
