/**
 * The section to show once the saved session is restored. A section chosen while it was still loading
 * (Home Screen quick action, Spotlight, a tap) wins over the role's home, but only if this account may open it.
 */
export function surfaceAfterRestore<S extends string>(chosen: S | null, home: S, canOpen: (surface: S) => boolean): S {
  return chosen && canOpen(chosen) ? chosen : home;
}
