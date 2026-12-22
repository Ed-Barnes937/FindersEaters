// On iPhone and iPad the Home Screen app keeps its own cookies, apart from
// Safari's, so signing in inside the browser does not sign the app in
// (docs/spec/auth.md section 3).

export interface NavigatorLike {
  userAgent: string
  maxTouchPoints: number
  /** iOS only: true inside a Home Screen app. */
  standalone?: boolean
}

/** True when this page is open in an iOS browser rather than the installed app. */
export function inIosBrowserNotInstalledApp(
  nav: NavigatorLike,
  displayModeStandalone: () => boolean,
): boolean {
  // iPadOS asks for desktop sites with a Mac user agent; a Mac has no touch.
  const ios =
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
  return ios && nav.standalone !== true && !displayModeStandalone()
}

/** The check for this browser. */
export function showInstalledAppHint(): boolean {
  return inIosBrowserNotInstalledApp(
    navigator,
    () => window.matchMedia('(display-mode: standalone)').matches,
  )
}
