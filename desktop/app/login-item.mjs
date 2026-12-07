import path from 'node:path';

export const WINDOWS_BACKGROUND_ARGUMENT = '--background';

export function windowsLoginItemOptions(executablePath, enabled) {
  const applicationFolder = path.dirname(executablePath);
  const executableName = path.basename(executablePath);
  const squirrelLauncher = path.resolve(applicationFolder, '..', executableName);
  return {
    openAtLogin: enabled,
    enabled,
    path: squirrelLauncher,
    args: [WINDOWS_BACKGROUND_ARGUMENT],
  };
}

