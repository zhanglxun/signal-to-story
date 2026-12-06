import { accessSync, constants, statSync } from "node:fs"
import path from "node:path"

/**
 * Checks whether `command` exists and is executable (directly by path, or on `pathEnv`).
 * Never spawns the binary.
 */
export function isExecutableOnPath(command: string, pathEnv: string | undefined = process.env.PATH): boolean {
  const checkFile = (target: string): boolean => {
    try {
      if (!statSync(target).isFile()) return false
      accessSync(target, constants.X_OK)
      return true
    } catch {
      return false
    }
  }
  if (command.includes("/") || command.includes("\\")) {
    return checkFile(command)
  }
  const dirs = (pathEnv ?? "").split(path.delimiter).filter(Boolean)
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").filter(Boolean) : [""]
  for (const dir of dirs) {
    for (const ext of exts) {
      if (checkFile(path.join(dir, `${command}${ext}`))) return true
    }
  }
  return false
}
