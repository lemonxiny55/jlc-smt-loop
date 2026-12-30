import { spawn } from 'node:child_process';
import path from 'node:path';

export interface BrowserLaunchCommand {
  command: string;
  args: string[];
  windowsVerbatimArguments?: boolean;
}

export interface OpenBrowserResult {
  opened: boolean;
  skipped: boolean;
  targetPath: string;
  command: string;
  args: string[];
  error?: string;
}

/**
 * Builds platform-specific default-browser launch commands (with Windows `start` + `explorer.exe` fallback).
 */
export function buildOpenBrowserCommands(
  filePath: string,
  platform: NodeJS.Platform = process.platform
): BrowserLaunchCommand[] {
  const absPath = path.resolve(filePath);

  if (platform === 'win32') {
    const hasCmdMeta = /[&|^%!]/.test(absPath);
    const sanitized = absPath.replace(/"/g, '');
    const startCmd: BrowserLaunchCommand = {
      command: 'cmd.exe',
      args: ['/c', 'start', '""', `"${sanitized}"`],
      windowsVerbatimArguments: true
    };
    const explorerCmd: BrowserLaunchCommand = {
      command: 'explorer.exe',
      args: [absPath]
    };
    // Avoid cmd.exe metacharacter surprises by preferring explorer.exe when path contains shell metachars,
    // otherwise use `cmd /c start "" "<path>"` with `explorer.exe` fallback.
    return hasCmdMeta ? [explorerCmd, startCmd] : [startCmd, explorerCmd];
  }

  if (platform === 'darwin') {
    return [{ command: 'open', args: [absPath] }];
  }

  return [{ command: 'xdg-open', args: [absPath] }];
}

/**
 * Opens an HTML report in the system default browser in detached mode so the CLI exits cleanly.
 * Set `JLC_LOOP_NO_BROWSER=1` (e.g. in CI/tests) to skip actually spawning a GUI browser.
 */
export async function openInDefaultBrowser(
  filePath: string,
  options?: { platform?: NodeJS.Platform; skipLaunch?: boolean }
): Promise<OpenBrowserResult> {
  const absPath = path.resolve(filePath);
  const commands = buildOpenBrowserCommands(absPath, options?.platform ?? process.platform);
  const primary = commands[0];

  const shouldSkip =
    options?.skipLaunch === true ||
    process.env.JLC_LOOP_NO_BROWSER === '1' ||
    process.env.JLC_LOOP_NO_BROWSER === 'true';

  if (shouldSkip) {
    return {
      opened: false,
      skipped: true,
      targetPath: absPath,
      command: primary.command,
      args: primary.args
    };
  }

  let lastError: string | undefined;
  for (const candidate of commands) {
    const attempt = await trySpawnDetached(candidate);
    if (attempt.ok) {
      return {
        opened: true,
        skipped: false,
        targetPath: absPath,
        command: candidate.command,
        args: candidate.args
      };
    }
    lastError = attempt.error;
  }

  return {
    opened: false,
    skipped: false,
    targetPath: absPath,
    command: primary.command,
    args: primary.args,
    error: lastError ?? 'Failed to launch default browser'
  };
}

function trySpawnDetached(spec: BrowserLaunchCommand): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    try {
      const child = spawn(spec.command, spec.args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        windowsVerbatimArguments: spec.windowsVerbatimArguments
      });

      let settled = false;
      child.once('error', (err) => {
        if (!settled) {
          settled = true;
          resolve({ ok: false, error: err.message });
        }
      });

      // If spawn succeeds and emits 'spawn', detach immediately so the CLI exits cleanly
      child.once('spawn', () => {
        if (!settled) {
          settled = true;
          child.unref();
          resolve({ ok: true });
        }
      });
    } catch (err) {
      resolve({ ok: false, error: (err as Error).message });
    }
  });
}
