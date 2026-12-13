# Austen Backup

This backup keeps privileged work fixed and inspectable. Git, Google Drive
staging, and cloud verification run as Austen. The SYSTEM task can only invoke
the protected scripts under `C:\ProgramData\AustenBackup`; it does not execute
anything from the user profile or repository.

## Schedule

- 1:30 AM daily: stage personal folders, provider manifests, and Git working
  state on `D:` as Austen, then start the fixed SYSTEM task.
- On demand after staging: copy fixed sources to the protected `F:` archive as
  SYSTEM.

Google Drive for desktop backs up all of `D:` to Google, so everything staged
there is the off-site copy. Each night's Git bundle is a full history of about
7 GB. Before writing a new one, the prep step deletes staged bundles on `D:`
that already sit on `F:` with the same length and write time, keeping the
newest. It refuses to start the bundle without room for it. Google keeps a
deleted file in Drive's trash for 30 days. On `F:`, the main backup keeps the newest seven bundles plus the newest of each
month and deletes the other bundle files (patches and untracked-file copies stay),
only after that night's copy is confirmed (log line `ARCHIVED BUNDLE REMOVED`).
- 4:00 AM Sunday: verify hashes, manifests, agent state, Git recovery data, and
  Google Drive metadata as Austen.

The `C:` profile copy comes from a temporary VSS snapshot so `NTUSER.DAT` and
its transaction logs are consistent and readable. The snapshot is deleted when
VShadow exits. Reparse points and offline cloud files are never followed.
`D:\PICTURES2\iCloud Photos` and `C:\Users\Austen\CrossDevice` are represented
by manifests because their contents are provider-backed placeholders.
`C:\Users\Austen\.composer-secrets` is left out of the copy: it holds
credentials locked to Austen alone, so SYSTEM cannot read it, and secrets do
not belong in the plain-file archive. Its access-denied error failed every run
from 2026-12-03 to 2026-12-11. A new folder with the same kind of lock will
fail the run the same way; add it to the profile exclusions rather than
loosening its permissions.
`D:\Downloads` is left out of the `D:` copy at Austen's request: it reached
454 GB on `F:` and filled the archive on 2026-12-12. Only
`D:\Downloads\_organized\Preserved Media` is still copied, on its own.

## E:

All of `E:` is copied, except downloaded packages and caches
(`node_modules`, `.pnpm-store`, `.venv`, `venv`, `__pycache__`,
`site-packages`, `.svelte-kit`, `.next`, `.turbo`, `.cache` (downloaded
model and tool caches, 35 GB on 2026-12-12)), build output beside its project
file (`target` beside `Cargo.toml`; `Binaries`, `Intermediate` and
`DerivedDataCache` beside a `.uproject` or `.uplugin`) and the recycle bin.
Folders with those build names anywhere else are copied: Unreal content
folders called `Target`, and packaged games' `Binaries` (about 11 GB on
2026-12-13). The log line `BUILD OUTPUT LEFT OUT` counts the skipped build
folders. `E:\tka-platform` and
`E:\launchers` keep their own copies as before.

Git worktrees are not copied as checkouts. A worktree is a folder under
`E:\worktrees\<repo>\`, under a repository's `.claude\worktrees\`, or a
top-level folder whose `.git` is a file. Its commits live in the main
repository, which is copied with its `.git` folder. Each night the prep step
stages what exists only in the worktree under
`E:\.austen-backup-staging\worktrees\<path>`: branch, HEAD, status, a binary
patch of uncommitted changes (`git apply` restores it on a checkout of that
HEAD), `deleted.txt` naming tracked files deleted since HEAD (the patch leaves
their content out, since HEAD holds it; delete them after applying), and
copies of untracked files. Ignored files in worktrees are not
saved; the weekly report counts them. Staging is best effort: a worktree git
cannot read is logged (`WORKTREE STAGE FAILED`) and the prep still passes.

`E:` has no snapshot, so up to 200 files another program holds locked are
logged by name (`COPY FILE FAILED`) and the copy still passes; more than that
fails the run. Before the copy, a list-only pass measures what it would write,
and the copy does not start if it would leave `F:` with less than 150 GB free
(`$fFreeFloorBytes`; Austen lowered it from 250 GB on 2026-12-12 for the first
E: copy, to be raised once the space comes back).

## Leftovers and the 90-day rule

The copy never deletes, so a file deleted or moved on a live drive stays on
`F:`. Once a week (the run on the night into Sunday) the protected task walks
`F:\Automated Backups\<PC>\C\User\Austen`, `D` and `E` against the live
drives and records in `C:\ProgramData\AustenBackup\State\leftovers.tsv` when
each backup file or folder was first seen with no original. The result goes
to `Manifests\latest-leftover-pass.json` and `Manifests\latest-leftovers.csv`.

`$leftoverMode` in `Invoke-AustenBackup.ps1` decides what happens next:

- `Record` (installed default): track the dates, remove nothing.
- `Remove`: delete a backup copy once its original has been missing on every
  check for 90 days and at least 12 weekly checks, one log line per file
  (`LEFTOVER REMOVED`).

Guards: only those three folders; never the archived Git bundles under
`D\_DOCUMENTS\Computer Backup\<PC>\Development\TKA Working State`, which keep
their own rule; never anything else on `F:` (`F:\Archive` included); a root is
skipped when its live drive is unreachable or more than half its top-level
backup items have no original; a sudden jump of over 50 GB and 25% newly
missing holds the root; over 500 GB due in one pass holds every removal; the
original is checked again at the moment of deletion; a file that comes back
restarts its clock. A skipped or failed pass removes nothing, and a failed
pass fails the Sunday verification.

`Test-AustenBackupLeftovers.ps1` and `Test-AustenBackupWorktreeStage.ps1`
exercise this on scratch folders.

## Weekly report

The Sunday verification appends one line to
`C:\Users\Austen\Documents\PC Maintenance\Logs\weekly-backup-report.log`: how
many GB exist only once. That is `F:\Archive`, the backup leftovers, the
ignored files in E: worktrees (packages and build caches not counted), and
the E: files the copy could not read.

Robocopy performs a list-only comparison after each stable copy. Open database
files can retain stale directory-entry sizes inside an otherwise immutable VSS
snapshot. When Robocopy reports one of those files again after reconciliation,
the backup opens both streams and requires equal handle-level lengths and
SHA-256 hashes. Missing files, different content, and unparseable comparison
records still fail the run. Registry hives and transaction logs are refreshed
from the snapshot on every run, then checked by handle length and SHA-256,
because their contents can change without actionable size or timestamp changes.

## Install or update

Run the installer once through the narrow Windows elevation path:

```powershell
sudo.exe --disable-input powershell.exe -NoProfile -ExecutionPolicy Bypass -File E:\tka-platform\scripts\windows-maintenance\Install-AustenBackupTask.ps1
```

The installer copies the runtime to `C:\ProgramData\AustenBackup`, verifies the
Microsoft signature on VShadow, protects the runtime and backup destination,
registers all three tasks, and grants Austen read-and-execute access to the
fixed SYSTEM task. Austen cannot modify its action or pass arguments to it.

## Run and inspect

`C:\Users\Austen\Documents\PC Maintenance\Scripts\Start-AustenBackup.ps1`
runs the user-context preparation synchronously, then starts the protected task
and waits up to 2.5 hours for its result. A failed or unfinished run, a failed
preparation, or no successful backup in 36 hours shows a Windows notification
that stays on screen until dismissed. The protected task runs as SYSTEM and
cannot reach the desktop, so this is the only alert. Pass `-NoWait` to return
as soon as the task starts.

The C: copy checks its snapshot mount against the newest Claude or Codex
transcript, falling back to `NTUSER.DAT`. It no longer requires a Codex
`.jsonl` file. Codex now stores sessions as `.jsonl.zst`, and that requirement
failed every run from 2026-11-04 to 2026-11-09.

Canonical results are stored under:

- `C:\ProgramData\AustenBackup\Logs`
- `C:\ProgramData\AustenBackup\State`
- `F:\Automated Backups\DESKTOP-TJLLGPG\Manifests`
- `C:\Users\Austen\Documents\PC Maintenance\Logs`

The `F:` archive is read-only to Austen. That prevents a user-context process
from replacing an output directory with a junction before the SYSTEM copy.
Restore reads do not require elevation; changing or deleting archive contents
does.

These scripts do not install SSD firmware, restart Windows, or shut the machine
down.
