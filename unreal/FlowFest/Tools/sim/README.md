# Installed games: Start menu entry, always the newest checked build

Owner: the Flow Fest Sim desk (`E:/tka-flowfest`). Flowfest Sim was first; any Unreal game in
`unreal/` can use the same pieces by adding itself to `games.json`.

How it works, per game:

1. `update.ps1 -Game <id>` (d1; pm2 `flowfest-sim-update` runs it for every game every 10 minutes,
   no window). It fingerprints local `main`'s `unreal/<project>` and `unreal/Shared` trees plus the
   game's content store. After 10 quiet minutes it sends the source and only the changed content
   files to d2 and starts `d2-build.ps1`.
2. `d2-build.ps1` (d2, under the shared Unreal lock `E:\Unreal59Test\gpu.lock`) packages with the
   project's own `Tools/package.ps1` (`packageArgs`), writes `<project>/BuildInfo.txt` (the game can
   show it), runs the project's `Tools/launch.ps1 -PackageRoot ... <smokeArgs> -LogPath` off screen,
   and lists every file's hash.
3. The next pass copies the build home, checks every hash, and swaps `<root>\Current` (a junction)
   only while nothing runs from `<root>`. A failed build leaves the installed one alone and is not
   retried until something changes. The installed build and the one before it are kept.
4. `install.ps1 -Game <id>` makes the Start menu shortcut (name, icon) once. Run it in Austen's own
   terminal (`run_in_terminal`): the Claude app keeps a private copy of `%APPDATA%`. Saves go to
   `<root>\Player` through `-userdir`, outside every build.

Adding a game: add an entry to `games.json` (`name` as typed in the Start menu, `project` folder
under `unreal/`, its own `root` and `d2Root`, `content` store, `packageArgs`, `smokeArgs`,
`rigCatalog` if its package needs `runtime-rigs.json`, `icon` script taking an output .ico path),
merge, then run `install.ps1 -Game <id>` once. `d2-shots.ps1` takes clean pictures and frame rates
of Flow Fest's places from a package.
