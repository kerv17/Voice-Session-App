export interface AppConfig {
  /** Real vault root, e.g. "D:\Documents\Alchamax" — always read from directly for campaign
   * discovery and (in dry-run mode) as the source copied from, regardless of write mode. */
  vaultRootPath: string
  /** 'dryrun' (default): writes land in a fresh per-session copy of just the selected
   * campaign's folder, never touching the real vault. 'live': writes go straight into
   * vaultRootPath. Must be opted into explicitly via Settings. */
  writeMode: 'dryrun' | 'live'
  /** Mechanics/CLI reference data is always read-only, so it's kept independent of write mode
   * and of vaultRootPath — defaults to "<vaultRootPath>/Mechanics/CLI" but can point elsewhere
   * (e.g. the real vault's reference data while vaultRootPath itself is a test fixture). */
  cliRootPath: string
}
