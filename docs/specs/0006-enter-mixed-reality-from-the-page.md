# 0006: Entering mixed reality from the page

- Status: Draft
- Related: spec 0001 (shared space), spec 0005 (microphone before mixed reality)

## Goal

Users can enter mixed reality from Moxia itself, not only from the browser's own button, so
Moxia also works when it is opened from a home-screen shortcut, where the browser shows no
address bar and therefore no button of its own.

## Behavior

1. After a user picks a room, the room's page shows a 「MRに入る」 button next to
   「ルーム一覧へ」. Pressing it enters mixed reality, exactly as the browser's own button
   does (the same session, features and shared space).
2. In a normal browser tab, the browser's own button keeps working; either way enters the
   same session.
3. After leaving mixed reality, the user is back on the room's page and can press the
   button again to re-enter, without reloading.
4. The button is shown only where the browser can open an immersive mixed-reality session;
   elsewhere the page says that mixed reality is not available here.
5. The app has a web app manifest (name, start page, standalone display), so a home-screen
   shortcut opens Moxia's start page, without the address bar.

## Acceptance criteria

- [ ] On a Quest headset, Moxia opened from a home-screen shortcut (no address bar) enters
      mixed reality with the page's button, and the shared space works as in a browser tab
      (two headsets aligned, spec 0001).
- [ ] In a browser tab, both the browser's button and the page's button enter mixed reality.
- [ ] After exiting mixed reality, pressing the button again re-enters without a reload.
- [ ] Where immersive mixed reality is not supported, there is no button and the page says
      so.
- [ ] The microphone is still asked for on the page before mixed reality (spec 0005).
- [ ] In the desktop emulator, the page's button enters mixed reality (end-to-end test).

## Out of scope

- App icons and branding for the shortcut.
- Packaging as an installable store app (Trusted Web Activity, Horizon Store).
- Offline use or caching of the app (no service worker): every launch loads the current
  build.
- Entering mixed reality automatically when the app is launched.
