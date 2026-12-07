# Native apps for iOS and Android: assessment and plan

Status: in progress, paused 7 December 2026 until the weekly token allotment resets. Milestones
continue PLAN.md's numbering.

## Where we are (start here when resuming)

**Done**
- This plan and the assessment.
- **M54, Turbo on the website.** Branch `claude/wonderful-dijkstra-bks9un`, draft PR
  Dzuy4BigSea/parks-passport#83 (not merged; merging to `main` deploys). Lint, 367 unit tests and
  128 browser tests pass. Lighthouse mobile 95–100; memory peak 315 MB. The `qa-reviewer` agent's
  findings are fixed.

**Waiting on Dzuy**
1. Review and merge PR #83 when ready, then watch the site for a day (Turbo changes how every
   page loads).
2. Decide the **domain**: keep `parkspassport.dzuynguyen.com`, or move to a permanent one *before*
   the first app build.
3. Create **developer accounts**: Apple ($99/yr) and Google Play ($25), ideally as an
   organization (Big Sea; Apple needs a D-U-N-S number).
4. Choose the **bundle IDs and app name** (e.g. `co.bigsea.parkspassport`); check the name is free
   in both stores.
5. OK the **staging site** on aster, and add a DNS record for `staging.parkspassport.dzuynguyen.com`.
6. Confirm the **tab bar** (Home · Parks · Stamp · Passport · Pals) and **push at launch** (recommended).

**Next milestones, in order** (one fresh session each; see "Build plan" below)

| # | Milestone | Size (M54 = 1) | Needs from Dzuy |
|---|---|---|---|
| M55 | Report, block, Terms, deletion page | 1–1.5 | — |
| M56 | App-aware server (UA, `/app/config.json`, path configuration, association files, sign-in code, tile setting) | ~0.7 | — (domain via `BASE_URL`) |
| M57 | Push notifications, server side | ~0.7 | — |
| — | Staging site on aster | ~0.3 | Items 5 above |
| M58 | iOS app (Hotwire Native, built in GitHub Actions on macOS) | 1.5–2.5 | Items 2–4, App Store Connect API key as a GitHub secret |
| M59 | Android app | 1.5–2 | Items 2–4, Play upload key |
| M60 | Store listings, TestFlight and Play testing, review | 0.3–0.5 | Screenshots, review demo account, testers |
| — | Fixes from beta testers and review | ~1 | — |

M55 and M56 are queued as suggested tasks with self-contained prompts. M55 blocks store
submission; M56 is the smallest.

**Keeping token use down**
- Start a fresh session for each milestone; don't continue a long one.
- While working, run only the affected unit and e2e specs; run the full `npm test` once at the end.
- Note the weekly usage % before and after the first milestone, then re-plan the rest from that.
- A smaller model suits M56, staging and M60; keep the larger one for M55, M58 and M59.

**Lessons from M54 that every milestone needs**
- The site uses Turbo. A new POST must redirect (303), or answer with a 4xx when the form has
  errors. A form that answers with a 200 page needs `data-turbo="false"`.
- New page JS goes in `onPage()` from `public/js/page.js`. Use `on()` / `onLeave()` for anything
  attached to `window` or `document`.
- In e2e tests, wait for the new page (a URL or text unique to it) before acting. Under Turbo, a
  click doesn't trigger a full page load that Playwright waits for.
- Known: right after a deploy, the first page loads twice, so a badge announced on exactly that
  page shows without its reveal card.

## The short answer

Wrap the website we already have in a thin native shell built with **Hotwire Native** (iOS and
Android). Every screen stays server-rendered by this Fastify app, so product changes, park and
map data, badges, copy, new pages and most new features ship the same way they do today: merge
to `main`. The App Store and Play Store only see a new build when the *native* part changes.

Why this fits Parks Passport in particular:

- The app is already server-rendered HTML with forms. Hotwire Native is built for exactly that
  kind of app (it's what Basecamp and HEY use), and it doesn't care that the server is Node.
- Forms already answer the way Turbo needs: errors come back as HTTP 422 (54 places) and
  successes redirect. No route has to change shape.
- Every page goes through one `layout()` in `src/views/layout.js`, so hiding the web header and
  footer inside the app (the native tab bar replaces them) is one change, not fifty.
- There's no client-side framework to port, and no JSON API to build first.

### What ships without an app update

| Change | How it reaches users |
|---|---|
| New pages, flows, copy, styles, badges, levels, Gary's outfits | Deploy the web app |
| New cities, parks, closures, map pins, photos | Seed or Admin, as today |
| Which screens open as modals, which links leave the app, pull-to-refresh, tab targets | The **path configuration** JSON the app downloads from our server on launch |
| A new feature that uses an *existing* native bridge (share, haptics, location, push) | Deploy the web app |
| Push notification kinds, wording and links | Deploy the web app |

### What needs a store release (expect two to four a year)

- A new native capability: a new bridge component, a new permission (e.g. background location),
  widgets, Apple Watch, Live Activities.
- Changes to the tab bar's structure, the app icon, the launch screen, or the app's name.
- New deep-link domains (Universal Links and App Links are baked into the build).
- The yearly platform bumps: Apple requires builds from the current Xcode SDK each spring;
  Google Play raises the required target API level each August.

### Forcing an update only when it's truly necessary

1. **The app tells the server what it can do.** Hotwire Native puts its platform and the list of
   bridge components it has in the User-Agent. The server reads it once (`req.native`) and only
   renders a native-powered control when the installed app supports it. Older apps get the plain
   web version of that control, which already exists today. So a new native feature never
   breaks an old app; it just isn't there yet.
2. **One small endpoint decides the rest.** `GET /app/config.json` returns
   `{ ios: { min: "1.0.0", latest: "1.2.0" }, android: { … }, message }`. The app checks it on
   launch and when it comes back to the foreground:
   - below `min`: a full-screen "Please update" with a store button (hard block);
   - below `latest`: a dismissible banner, at most once a week;
   - otherwise nothing.
   We only raise `min` for a security fix or a bridge we can't keep backwards compatible.
   Admin can change these numbers without a deploy (a setting, like the others in Admin).

### Options we didn't pick

- **Capacitor pointed at the live site.** Least work (no web changes), but every tap is a full
  web page load with no native navigation, Capacitor's own docs say a remote `server.url` is
  meant for live reload rather than production, and a plain wrapper is the textbook App Store
  rejection (Guideline 4.2, minimum functionality). A reasonable fallback if Turbo prep (M54)
  turns out much harder than expected.
- **React Native or Expo, with EAS Update for over-the-air changes.** Truly native UI and
  real OTA updates, but it means rewriting ~29,000 lines of server-rendered pages and keeping a
  second copy of every screen in step with the website. Not worth it for this app.
- **Stay a PWA.** Free and already close, but no App Store presence and iOS web push is weak.

## Assessment, area by area

Legend: ✅ ready as is · 🟡 works but needs adjusting for the app · 🔴 must fix before store submission.

### Architecture and web platform

| Area | Status | Notes |
|---|---|---|
| Server rendering, one layout | ✅ | `layout()` gets an `app` flag: no site header, footer or cookie banner inside the app. |
| Form responses (422 / redirect) | ✅ | Already Turbo-compatible. |
| Page scripts (33 files in `public/js`) | 🟡 | Biggest web job. They're ES modules that run their setup when loaded. Under Turbo a module runs **once per app session**, not once per page, so each needs an `init` that runs on every `turbo:load` and cleans up on `turbo:before-cache` (Leaflet maps especially: `home-map`, `park-map`, `passport-map`, `explore`, `pin-picker`). Mechanical, but it touches every script, so the e2e suite is the safety net. |
| Page weight | 🟡 | Turbo adds roughly 25 KB gzipped. Recheck the Lighthouse ≥ 90 budget. Turbo also makes the website itself feel faster. |
| Session cookie | ✅ | Persistent (30 days), `SameSite=Lax`, so it survives the app being closed. Android's cookie store needs a flush when the app goes to the background (shell code). |
| Offline | 🟡 | No service worker. The shell needs its own "You're offline, try again" screen; a blank web view is a review rejection. Offline stamping is out of scope. |
| Hosting | ✅ | SQLite on one 512 MB container is fine for the app's traffic. Push sending fits in the same process. |

### Device features

| Feature | Today | Status | In the app |
|---|---|---|---|
| GPS check-in, nearest park, Sunshine (`checkin.js`, `near-me.js`, `home.js`, `stamp-finder.js`, `sunshine.js`) | `navigator.geolocation` and `navigator.permissions` | 🟡 | iOS web views ask twice (the app, then "this website wants your location") and can ask again later. Android web views need the shell to grant permission. Fix with a **location bridge**: the native shell asks once with the system prompt and answers the page's requests. The "remembered on this device" logic in `localStorage` should defer to the app's real permission state. |
| Photo upload, camera, avatar crop (`upload-check.js`) | `<input type="file">`, up to 10 at once | 🟡 | iOS works and converts HEIC to JPEG. Android needs a file chooser with camera capture and multi-select in the shell. Add the camera purpose string. |
| Share a pal invite (`copy.js`) | `navigator.share` | 🟡 | Works on iOS; **missing in Android web views**, where the Share button currently hides itself. Share bridge. |
| Celebrations (`celebrate.js`, `fx.js`) | `navigator.vibrate` | 🟡 | Never worked on iPhone. A haptics bridge makes stamping and badge reveals feel native on both platforms, cheaply. |
| Tilt effect (`fx.js`) | `deviceorientation` | 🟡 | iOS needs a permission request; probably just leave it off in the app. |
| Notifications center | In-app list only (`src/domain/notifications.js`) | 🟡 | Add **push**: a `devices` table, an `/app/devices` endpoint, and a sender called from `notify()`. APNs (HTTP/2, `node:http2`) and FCM HTTP v1 (`fetch`) both work with Node built-ins, no new dependencies. Per-kind on/off in Account. Push is also our strongest answer to Guideline 4.2. |
| Links that leave the site (City pages, nonprofit `/go/…`, ads, footer, credits) | Plain links | 🟡 | Path configuration sends other domains to an in-app browser (Safari View Controller / Custom Tabs). Directions: `maps.apple.com` on iOS, a `geo:` link on Android. |
| Clipboard copy | `navigator.clipboard` | ✅ | Works in both web views over HTTPS. |

### Sign-in and links from email

| Area | Status | Notes |
|---|---|---|
| Password sign-in | ✅ | Add `webcredentials` to the domain association file so iCloud Keychain and Google Password Manager offer saved passwords inside the app. |
| Magic links, password reset, admin invites, pal invite links, group invites | 🔴 | Tapping an email link today opens the browser, so the user is signed in to Safari, not the app. Serve `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` (explicit Fastify routes) so these paths open the app (**Universal Links / App Links**). Also add a 6-digit code to the sign-in email as a fallback for when the email is read on another device. |
| Bot limits (5 sign-ups and 5 emails an hour per connection) | 🟡 | Phone carriers put many people behind one IP address (CGNAT). Fine at today's size; watch it after launch and key it on more than IP if real people hit it. |

### App Store and Play Store requirements

| Requirement | Status | Notes |
|---|---|---|
| Delete account in the app (Apple 5.1.1(v), Google) | ✅ | Exists (Flow 1). Google also wants a web URL that explains deletion: add a short public page. |
| Privacy policy | ✅ | `/privacy` exists. Update it for push tokens and the app. |
| **User-generated content** (Apple 1.2): report content, block users, terms that forbid abuse, act on reports within 24 hours | 🔴 | Photos, reviews, groups, reactions and display names are user content. Admins can hide photos and reviews, but members can't **report** anything or **block** anyone, and there are **no Terms**. Build: a Report link on photos, reviews, profiles and groups that lands in an Admin › Reports queue (and emails the admins); Block (hides each other everywhere, ends a pal link, stops reactions and group invites); a Terms page agreed to at sign-up. These are web features, so they ship to the website first and help there too. |
| Analytics and tracking | 🟡 | Don't load GTM inside the app (a native-UA check in `layout.js`), so no App Tracking Transparency prompt is needed. Umami is cookieless. Fill in Apple's privacy label, `PrivacyInfo.xcprivacy` and Google's Data safety form to match. |
| Kids edition | 🟡 | It's for adults who bring kids, which is fine. Don't list the app in the Kids category or Google's Designed for Families; say 13+ in the Terms; answer the age-rating questions honestly (user content → probably 12+). |
| Review from outside Florida | ✅ | The honor-system stamp means reviewers in California can still use everything. Give them a demo account with pals, badges and a group already set up. |
| Not an official City app | ✅ | Keep the existing disclaimer in the store listing. Don't use city seals or logos in screenshots. |
| Map tiles | 🟡 | `tile.openstreetmap.org` is a donated service whose usage policy discourages heavy app use. Move to a paid or self-hosted tile source (MapTiler, Stadia, or Protomaps files on our own server) before launch. It's a URL change in the map scripts. |
| Export compliance | ✅ | HTTPS only: declare `ITSAppUsesNonExemptEncryption = NO`. |

## Decide these first (expensive to change later)

1. **Domain.** Universal Links, App Links, push and the store listings all point at
   `parkspassport.dzuynguyen.com`. If the app will ever live at its own domain, move the website
   there *before* the first app build. Adding a domain later needs an app update and a period of
   supporting both.
2. **Developer accounts.** Apple ($99 a year) and Google Play ($25 once), ideally as an
   **organization** (Big Sea; Apple needs a D-U-N-S number). A new *personal* Play account must
   run a closed test with at least 12 testers for 14 days before it can publish; an organization
   account skips that. The account owner also appears as the seller on the listing.
3. **Bundle IDs and app name**, for example `co.bigsea.parkspassport`. Permanent once published.
   Check "Parks Passport" is free in both stores.
4. **Tab bar.** Proposed: Home · Parks · Stamp · Passport · Pals (notifications behind a bell).
   Changing its *structure* later needs a release; its targets don't.
5. **Push at launch or after.** Recommended at launch: it's what the app is for, and it helps
   with Guideline 4.2.

## Build plan

Build machine: Dzuy's PC is Windows, and iOS apps can only be built on a Mac. Every iOS build,
TestFlight upload and store submission runs in GitHub Actions on a macOS runner with fastlane
and an App Store Connect API key (a GitHub secret). Android builds run on Linux in CI and in
cloud sessions.

Repo layout: the shells live in this repo under `native/ios` and `native/android`, so a change
to a bridge and the web code that uses it land in one PR. Add `native/` to `.dockerignore` and to
the deploy's rsync excludes, and give `deploy.yml` a path filter so native-only changes don't
redeploy the website.

### Testing before the stores

Both stores have test channels that real phones install from, separate from the public listing.
Every build goes there first; the same build is later promoted to the store, so what was tested
is exactly what ships.

| | iPhone | Android |
|---|---|---|
| Team testing, no review, minutes after a build | **TestFlight internal**: up to 100 people on the App Store Connect team | **Play internal testing**: up to 100 testers by email, installs from a Play link |
| Wider beta (Founding Members, friends) | **TestFlight external**: up to 10,000 by email or a public link; Apple does a light review of the first build (usually a day) | **Play closed testing**: email lists or Google Groups. Personal accounts need 12+ testers for 14 days here before publishing |
| Builds expire | After 90 days | No |
| Without any store | Not possible for normal phones | Install the APK directly (CI artifact link). Fine for us, not for the public |

TestFlight installs need the free TestFlight app; Play testers tap an opt-in link once.

**Two flavors of each app:**

- **Parks Passport Dev**: its own bundle ID (`….dev`), its own icon with a "DEV" ribbon, so it
  installs next to the real one. Points at a **staging** website by default, with a hidden
  server switcher (production, staging, or a developer's laptop through a tunnel). Push goes
  through Apple's sandbox and a separate Firebase app, so test pushes never reach real users.
  Every merge to the native code uploads a Dev build to TestFlight internal and Play internal.
- **Parks Passport**: production website, production push. Built from a release tag; goes to
  TestFlight / Play testing first, then is promoted to the stores.

**Staging website.** Because the app *is* the website, testing an unreleased web change in the
app needs that change running somewhere other than production. Proposed:
`staging.parkspassport.dzuynguyen.com` on aster as a second container (`parks-passport-staging`,
its own volume and `.env`, `MAIL_TRANSPORT=outbox`, its own 256 MB limit), deployed from a
`staging` branch by a copy of `deploy.yml`. Needs a DNS record (Dzuy) and an nginx block and
certificate (with Dzuy's go-ahead, following CLAUDE.md's first-time setup). Without staging,
the Dev app can still point at production to test the native parts.

Each milestone follows PLAN.md's rules: its checks pass in CI, then `qa-reviewer`, then merge.
M54 to M57 are website changes that ship to the web first and help there too.

### M54: Turbo on the website (S–M)
- Vendor Turbo into the import map. Add a small `onPage(init)` helper and convert all 33 scripts
  to it; Leaflet maps are torn down before Turbo caches a page.
- Check: the full e2e and axe suites pass with Turbo on; a new e2e test goes Home → park →
  stamp → passport → back and confirms each page's scripts ran (maps drawn, buttons wired) and
  that nothing runs twice; Lighthouse mobile ≥ 90.

### M55: Trust and safety (M)
- Report (photos, reviews, profiles, groups) → Admin › Reports, with an email to admins.
  Block a member. Terms page, agreed to at sign-up (existing members agree once, on next visit).
  Public "How to delete your account" page.
- Check: unit tests for blocking in every place one member can see or reach another (photos,
  reviews, feed, leaderboard, pals, groups, reactions, gifts, invites), with blocked members
  getting 404s, as visibility already does; e2e for report → hide.

### M56: App-aware server (S)
- `req.native` from the User-Agent; `layout()` drops the header, footer, cookie banner and GTM in
  the app; `/app/config.json` with the minimum and latest versions in Admin; the path
  configuration JSON; `/.well-known/apple-app-site-association` and `assetlinks.json`;
  6-digit code in the sign-in email; switch map tiles.
- Check: unit tests for the UA parsing, config endpoint, association files and the code sign-in
  (single use, 15 minutes, same rate limits as the link).

### M57: Push notifications, server side (M)
- `devices` table (user, platform, token, app version, last seen), register and unregister
  endpoints, APNs and FCM senders using Node built-ins, a call from `notify()`, per-kind toggles
  in Account, removal of tokens the services reject, deletion with the account.
- Check: unit tests with stubbed APNs and FCM; no coordinates or EXIF in any payload.

### M58: iOS shell (L)
- Hotwire Native iOS: tab bar, path configuration, offline screen, update check, bridge
  components for location, share, haptics and push registration, in-app browser for other
  domains, Universal Links, purpose strings, privacy manifest, icons and launch screen.
- Check: CI builds and uploads to TestFlight; a UI test signs in, stamps by honor system and
  opens a magic link; manual pass on a real iPhone (GPS stamp in a real park, photo from the
  camera, push received).

### M59: Android shell (L)
- Hotwire Native Android, the same feature list, plus the file chooser with camera and
  multi-select, the location permission handoff, cookie flushing, and the `geo:` directions link.
- Check: CI builds a signed bundle to Play's internal testing track; an instrumented test like
  iOS's; manual pass on a real Android phone.

### M60: Store listings and review (S, mostly waiting)
- Screenshots, descriptions, privacy label and Data safety, age ratings, review demo account,
  support URL. TestFlight and Play closed testing with the Founding Members first.
- Check: both apps approved; the website's footer and the welcome flow link to the stores.

## Risks

- **M54 touches every script.** Interactions that only show up after navigating between pages
  (not on a fresh load) are the likely bugs. That's why the e2e test walks between pages.
- **App review is a judgment call.** Native tabs, push, haptics, native location and share make
  this clearly more than a website in a box, but a first rejection with a round of fixes is
  common. Budget a week for it.
- **Two more codebases to keep current.** Even with few releases, the shells need the yearly SDK
  bumps and Hotwire Native upgrades. Keep them thin: no business logic in Swift or Kotlin.
