import fs from 'node:fs';
import path from 'node:path';

/**
 * Filesystem snapshot and atomic rollback manager for .eprj3 directories.
 */
export class SnapshotManager {
  private readonly snapshotsRoot: string;
  private readonly snapshots = new Map<string, string>();

  constructor(snapshotsRoot: string) {
    this.snapshotsRoot = path.resolve(snapshotsRoot);
    fs.mkdirSync(this.snapshotsRoot, { recursive: true });
  }

  createSnapshot(snapshotId: string, sourceDir: string): string {
    const dest = path.join(this.snapshotsRoot, snapshotId);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(sourceDir, dest, { recursive: true });
    this.snapshots.set(snapshotId, dest);
    return dest;
  }

  restoreSnapshot(snapshotId: string, targetDir: string): void {
    const snapDir = this.snapshots.get(snapshotId) ?? path.join(this.snapshotsRoot, snapshotId);
    if (!fs.existsSync(snapDir)) {
      throw new Error(`Snapshot not found: ${snapshotId} (${snapDir})`);
    }
    const absTarget = path.resolve(targetDir);
    fs.rmSync(absTarget, { recursive: true, force: true });
    fs.cpSync(snapDir, absTarget, { recursive: true });
  }

  listSnapshots(): string[] {
    return Array.from(this.snapshots.keys());
  }

  cleanup(): void {
    fs.rmSync(this.snapshotsRoot, { recursive: true, force: true });
    this.snapshots.clear();
  }
}
