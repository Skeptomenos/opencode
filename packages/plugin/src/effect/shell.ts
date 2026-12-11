import type { Hooks } from "./registration.js"

export interface ShellCreateBefore {
  command: string
  cwd: string
  timeout: number
  shell: string
  env: Record<string, string | undefined>
}

export interface PtyCreateBefore {
  command: string
  args: Array<string>
  cwd: string
  env: Record<string, string | undefined>
}

export interface ShellHooks {
  readonly "create.before": ShellCreateBefore
  readonly "pty.create.before": PtyCreateBefore
}

export interface ShellDomain {
  readonly hook: Hooks<ShellHooks>
}
