// The single type source for cross-process failures (ADR-0001): an error **code plus parameters**,
// containing no natural language at all.
// The wording is produced in the renderer in the current language, see the i18n dictionaries' `errors`
// section.
//
// It is one of the shared pieces ADR-0001 keeps in `src/shared/`, and both ends import only from here.
//
// ── Why the payload is encoded into the message ──
// When Electron sends an Error thrown by the main process back across IPC, **its custom properties are
// all lost**
// (measured: `Object.getOwnPropertyNames(err)` leaves only `stack` / `message`),
// and the message is wrapped in a prefix:
//   `Error invoking remote method 'agentshed:get-project-detail': Error: <the original>`
// So `e.code = …` never reaches the other side; the code and parameters can only be serialised into the
// message,
// and decoding extracts them from **the wrapped** string by the marker.

/** The error code enum. A new failure path must be registered here with every language's wording —
 * missing one fails typecheck */
export const ERR = {
  /** The call arguments do not meet the contract (a programming error; params.channel is required,
   * params.field optional) */
  badArgs: 'bad-args',
  /** The session path is not allow-listed: open the project detail page or refresh globally first */
  sessionNotWhitelisted: 'session-not-whitelisted',
  /** The scan engine is not ready yet */
  engineNotReady: 'engine-not-ready',
  /** The turn index is out of range (params.i and params.total) */
  turnOutOfRange: 'turn-out-of-range',
  /** The turn's body is over the turn limit and was not read (params.bytes, its length; params.limit) */
  turnTooLong: 'turn-too-long',
  /** The memory file path is not allow-listed */
  memoryFileNotWhitelisted: 'memory-file-not-whitelisted',
  /** A listed memory file can no longer be read (moved, deleted, or a system error) */
  memoryFileUnreadable: 'memory-file-unreadable',
  /** The plugin package root is not in the scan's registration set */
  pluginRootNotRegistered: 'plugin-root-not-registered',
  /** The project detail page has not been opened yet */
  projectNotOpened: 'project-not-opened',
  /** The directory is not one the snapshot lists as a project */
  projectNotListed: 'project-not-listed',
  /** A listed project's directory is no longer there, is not a directory, or cannot be looked at */
  projectDirUnreadable: 'project-dir-unreadable',
  /** The system refused to open a listed project's directory */
  projectDirNotOpened: 'project-dir-not-opened',
  /** The skill package is unavailable or not under an allowed root */
  skillPackageUnavailable: 'skill-package-unavailable',
  /** The skill file path is not allow-listed */
  skillFileNotWhitelisted: 'skill-file-not-whitelisted',
  /** The skill file cannot be read */
  skillFileUnreadable: 'skill-file-unreadable',
  /** The session is not in the index; refresh globally first */
  sessionNotIndexed: 'session-not-indexed',
  /** The session file can no longer be read (moved, deleted, or a system error) */
  sessionFileUnreadable: 'session-file-unreadable',
  /** The session file reads, and its first line gives no metadata, so the index cannot be rebuilt */
  sessionMetaUnreadable: 'session-meta-unreadable',
  /** An Antigravity conversation its reader cannot read in the supported format, a database that cannot be opened
   * included: that read does not tell the two apart */
  sessionParseFailed: 'session-parse-failed',
  /** Preference storage is not ready */
  prefsStoreNotReady: 'prefs-store-not-ready',
  /** A preference could not be written (a read-only or full disk, a blocked settings directory); the choice stays in memory */
  prefsWriteFailed: 'prefs-write-failed',
  /** The preference value does not meet the contract (params.field: theme / language / mode) */
  invalidPref: 'invalid-pref',
  /** Contract validation of a cross-process payload: a field is missing (params.what is the payload's
   * name, params.path the field path) */
  contractMissing: 'contract-missing',
  /**
   * Contract validation: the field type does not match.
   * params.expect is **type notation** (`string|null` / `array` / `object`), language-independent and
   * **not translated** —
   * handled the same way as unit symbols like KB / MB / ms: it is notation, not natural language.
   */
  contractType: 'contract-type',
  /** Contract validation: an enum field received a value outside its domain (params.value is what was
   * actually received) */
  contractEnum: 'contract-enum',
  /** The IPC caller is untrusted (params.sender) */
  untrustedSender: 'untrusted-sender',
  /** A link protocol inside rendered content is not supported */
  linkProtocolUnsupported: 'link-protocol-unsupported',
  /** A link target inside rendered content is outside the readable range */
  linkOutOfScope: 'link-out-of-scope',
  /** The skill name is invalid */
  skillBadName: 'skill-bad-name',
  /** The target is a stale project (its directory does not exist) */
  skillStaleTarget: 'skill-stale-target',
  /** The target is not one of the app's projects, so nothing was installed or deleted */
  skillTargetNotProject: 'skill-target-not-project',
  /** The install or uninstall would change a global library — its landing is one or inside one, or its copy is one, inside
   * one or holds one — so nothing was installed or deleted (skill-install R4) */
  skillTargetGlobalLibrary: 'skill-target-global-library',
  /** The global library has no such skill (params.name) */
  skillMissingSource: 'skill-missing-source',
  /** The project-level copy does not exist */
  skillCopyMissing: 'skill-copy-missing',
  /** The target already has a project-level skill of the same name; blocked rather than overwritten */
  skillConflict: 'skill-conflict',
  /** The copy failed and was cleaned up */
  skillCopyFailed: 'skill-copy-failed',
  /** A symlink in the skill leads nowhere, so nothing was installed (params.link is its path inside the skill) */
  skillLinkLeadsNowhere: 'skill-link-leads-nowhere',
  /** A symlink in the skill leads back into it, so nothing was installed (params.link is its path inside the skill) */
  skillLinkLeadsBack: 'skill-link-leads-back',
  /** The delete failed, perhaps part way: a directory's contents go before it (params.path is the copy) */
  skillDeleteFailed: 'skill-delete-failed',

  // ── Failures on data fields (ticket 07): not thrown errors, but probe and parse results sent down
  // with the snapshot ──
  /** The agent registry's projects key is missing or not an object */
  registryProjectsInvalid: 'registry-projects-invalid',
  /** The registry exists and its file cannot be read: a permission or IO error (params.path is the file) */
  registryUnreadable: 'registry-unreadable',
  /** The registry was read and its contents are corrupt (params.path is the file) */
  registryParseFailed: 'registry-parse-failed',
  /** The subagent definition file cannot be read (a permission or IO error) */
  subagentUnreadable: 'subagent-unreadable',
  /** The subagent's toml failed to parse */
  subagentTomlFailed: 'subagent-toml-failed',
  /** The subagent has no valid name field (Codex does not load this file) */
  subagentMissingName: 'subagent-missing-name'
} as const

export type ErrorCode = (typeof ERR)[keyof typeof ERR]

const ALL_CODES: readonly string[] = Object.values(ERR)

export function isErrorCode(v: unknown): v is ErrorCode {
  return typeof v === 'string' && ALL_CODES.includes(v)
}

/**
 * Error parameters. The values may only be **language-independent** things: identifiers (channel names,
 * field names), paths and numbers.
 * Never finished wording — that is precisely what this protocol exists to eliminate.
 */
export type ErrorParams = Record<string, string | number>

export interface AppError {
  code: ErrorCode
  params: ErrorParams
}

/**
 * The payload marker. A prefix that will not occur in a natural sentence, used to locate the payload
 * inside the wrapped string when decoding;
 * the payload is always **last**, so everything from the marker to the end of the string is taken.
 */
const MARKER = 'agentshed-error:'

export function encodeAppError(err: AppError): string {
  return MARKER + JSON.stringify({ code: err.code, params: err.params })
}

/** A convenience throw site for the main process: `throw appError(ERR.engineNotReady)` */
export function appError(code: ErrorCode, params: ErrorParams = {}): Error {
  return new Error(encodeAppError({ code, params }))
}

/**
 * Decode a structured error out of anything caught; returns `null` when it will not decode.
 *
 * All three cases returning null **deliberately do not throw** — each should degrade to "display it as
 * an old-style string error":
 *   (1) an old-style error not yet converted during migration (closed only by ticket 06);
 *   (2) bad JSON following the marker;
 *   (3) a code outside the enum (passing an unknown code through would leave the renderer with no
 *       wording and a blank display, so falling back to the original is better).
 */
export function decodeAppError(raw: unknown): AppError | null {
  const text =
    typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : null
  if (text === null) return null
  const at = text.indexOf(MARKER)
  if (at < 0) return null
  try {
    const parsed: unknown = JSON.parse(text.slice(at + MARKER.length))
    if (typeof parsed !== 'object' || parsed === null) return null
    const { code, params } = parsed as { code?: unknown; params?: unknown }
    if (!isErrorCode(code)) return null
    if (params !== undefined && (typeof params !== 'object' || params === null)) return null
    return { code, params: (params as ErrorParams) ?? {} }
  } catch {
    return null
  }
}
