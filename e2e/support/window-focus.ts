// What the cases that drive the window's focus share (lifecycle, operation-timings).
import type { ElectronApplication } from '@playwright/test'

/** The window gaining or losing focus, through the window's own event */
export const windowFocus = (app: ElectronApplication, event: 'focus' | 'blur'): Promise<void> =>
  app.evaluate(({ BrowserWindow }, name) => { BrowserWindow.getAllWindows()[0]?.emit(name) }, event)
