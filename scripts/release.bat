@echo off
if defined PRIME_RELEASE_HOME goto release_main
setlocal EnableExtensions DisableDelayedExpansion
set "PRIME_RELEASE_HOME=%~dp0"
set "PRIME_SCRIPT_DIR=%TEMP%\prime-scripts"
if not exist "%PRIME_SCRIPT_DIR%" mkdir "%PRIME_SCRIPT_DIR%" >nul 2>&1
forfiles /p "%PRIME_SCRIPT_DIR%" /m *.bat /d -1 /c "cmd /c del /q @path" >nul 2>&1
set "PRIME_RELEASE_COPY=%PRIME_SCRIPT_DIR%\release-%RANDOM%%RANDOM%.bat"
type "%~f0" > "%PRIME_RELEASE_COPY%" || ( echo ERROR: could not copy %~nx0 to %PRIME_SCRIPT_DIR% & exit /b 1 )
(
    call "%PRIME_RELEASE_COPY%" %*
    call exit /b %%errorlevel%%
)
:release_main
setlocal EnableExtensions EnableDelayedExpansion
rem ============================================================================
rem  Prime release tool
rem
rem  One entry point for the whole shipping loop: build for this machine and
rem  try it, build every Windows and Linux target, work out the next version
rem  from the last published release, and put a release on GitHub.
rem
rem  Commands
rem    sync      pull the newest sources from origin into this tree
rem    build     build for this machine only (throttled, quick)
rem    run       build for this machine and launch it so you can try it
rem    all       build every Windows and Linux target
rem    check     show the last release, the version that would be used, and
rem               the working tree state. Changes nothing.
rem    release   pick platforms in a sub-menu, auto-commit, build, tag,
rem               publish to GitHub, and verify the assets
rem    draft     same as release but leaves a draft for review
rem    clean     delete the output directory
rem    help      this text
rem
rem  With no argument a menu is shown.
rem
rem  Options
rem    --ratio <f>      fraction of the machine to build with (default 0.5)
rem    --jobs <n>       exact job count, overrides --ratio
rem    --out <dir>      output directory (default dist)
rem    --version <x.y.z>  use this version instead of last release + 1
rem    --notes <file>   release notes file (default: auto summary)
rem    --test           run the test suite before packaging (slow)
rem    --dry-run        print what would happen, touch nothing remote
rem    --skip-build     use whatever is already in the output directory:
rem                     "release" packages it, "run" launches it with no
rem                     compile - and so no Go toolchain needed
rem    --no-desktop     ship the CLI only, without the Prime Desktop packages
rem    --yes            skip the confirmation prompt
rem    --no-auto-commit do not commit the tree before the release build
rem    --no-verify      skip the post-publish asset check
rem    --targets <tok>... which platforms to build and ship. A platform name
rem                     (windows, linux, all) or exact arches
rem                     (windows/amd64, linux/arm64). Skips the pick menu.
rem                     With no --targets, a pick menu is shown before the
rem                     release starts.
rem
rem  Example
rem    scripts\release.bat
rem    scripts\release.bat sync
rem    scripts\release.bat run --ratio 0.25
rem    scripts\release.bat run --skip-build
rem    scripts\release.bat all --no-test
rem    scripts\release.bat release --dry-run
rem ============================================================================

set "CMD="
set "RATIO=0.5"
set "JOBS="
set "OUT=dist"
set "VERSION="
set "NOTES="
set "RUN_TEST=0"
set "DRY_RUN=0"
set "SKIP_BUILD=0"
set "ASSUME_YES=0"
set "STRICT_SYNC=0"
rem Commit the working tree before the release build. Default on; a generic
rem message so the same script is safe for whoever runs it. --no-auto-commit
rem turns it off. Skipped when the tree is already clean or in --dry-run.
set "AUTO_COMMIT=1"
rem Check that the published release carries every selected asset, and say so
rem plainly if one is missing. --no-verify turns it off.
set "VERIFY=1"
set "DESKTOP=1"
set "DESKTOP_RELEASE=0"
rem The targets the release ships. Always a list of os/arch tokens, e.g.
rem "windows/amd64 windows/arm64 linux/amd64 linux/arm64". Platform names are
rem expanded to their arches in the parser, so the build, package and verify
rem steps all work off one representation. Default ships the four-asset set.
set "TARGETS=windows/amd64 windows/arm64 linux/amd64 linux/arm64"
rem 1 when --targets came from the command line: the interactive pick menu
rem stays out of the way when the caller already decided.
set "TARGETS_SET=0"

set "ROOT=%PRIME_RELEASE_HOME%.."
pushd "%ROOT%" >nul 2>&1 || ( echo Cannot enter %ROOT% & exit /b 1 )

rem ---- argument parsing -------------------------------------------------------
rem Each option jumps to a label so %%~1 is re-expanded after the shift: inside
rem a parenthesised block it is frozen at parse time, which silently shifts the
rem following argument into the wrong variable.
:parse
if "%~1"=="" goto parsed
if /I "%~1"=="sync"    ( set "CMD=sync"    & shift & goto parse )
if /I "%~1"=="build"    ( set "CMD=build"    & shift & goto parse )
if /I "%~1"=="run"      ( set "CMD=run"      & shift & goto parse )
if /I "%~1"=="all"      ( set "CMD=all"      & shift & goto parse )
if /I "%~1"=="check"    ( set "CMD=check"    & shift & goto parse )
if /I "%~1"=="release"  ( set "CMD=release"  & shift & goto parse )
if /I "%~1"=="draft"    ( set "CMD=draft"    & shift & goto parse )
if /I "%~1"=="clean"    ( set "CMD=clean"    & shift & goto parse )
if /I "%~1"=="menu"     ( set "CMD=menu"     & shift & goto parse )
if /I "%~1"=="help"     goto usage
if /I "%~1"=="-h"       goto usage
if /I "%~1"=="--help"   goto usage
if /I "%~1"=="--ratio"  goto opt_ratio
if /I "%~1"=="--jobs"   goto opt_jobs
if /I "%~1"=="--out"    goto opt_out
if /I "%~1"=="--version" goto opt_version
if /I "%~1"=="--notes"  goto opt_notes
if /I "%~1"=="--test"   ( set "RUN_TEST=1"  & shift & goto parse )
if /I "%~1"=="--upload-local" ( shift & goto parse )
if /I "%~1"=="--yes"    ( set "ASSUME_YES=1" & shift & goto parse )
if /I "%~1"=="--strict-sync" ( set "STRICT_SYNC=1" & shift & goto parse )
if /I "%~1"=="--dry-run" ( set "DRY_RUN=1" & shift & goto parse )
if /I "%~1"=="--skip-build" ( set "SKIP_BUILD=1" & shift & goto parse )
if /I "%~1"=="--no-auto-commit" ( set "AUTO_COMMIT=0" & shift & goto parse )
if /I "%~1"=="--no-verify" ( set "VERIFY=0" & shift & goto parse )
if /I "%~1"=="--no-desktop" ( set "DESKTOP=0" & shift & goto parse )
if /I "%~1"=="--targets" goto opt_targets
echo Unknown option: %~1
goto usage_error

:opt_ratio
shift
if "%~1"=="" ( echo --ratio needs a fraction & goto usage_error )
set "RATIO=%~1"
shift
goto parse

:opt_jobs
shift
if "%~1"=="" ( echo --jobs needs a number & goto usage_error )
set "JOBS=%~1"
shift
goto parse

:opt_out
shift
if "%~1"=="" ( echo --out needs a directory & goto usage_error )
set "OUT=%~1"
shift
goto parse

:opt_version
shift
if "%~1"=="" ( echo --version needs x.y.z & goto usage_error )
set "VERSION=%~1"
shift
goto parse

:opt_targets
rem A token list follows: "release --targets linux" ships the whole Linux
rem set, "release --targets linux/arm64 windows/amd64" ships exactly two
rem arches. A platform name expands to its arches so the build, package and
rem verify steps share one representation. The list stops at the next flag,
rem so "release --targets linux --dry-run" parses as two options.
rem
rem The one shift here drops "--targets" itself; the loop processes %1
rem before shifting it away, so the first value is not lost. %~1 cannot
rem carry a substring spec itself ("%~1:~0,1" is not valid), so the current
rem argument is copied into a plain variable before the first-character test.
set "TARGETS="
shift
:targets_loop
set "ARG=%~1"
if "!ARG!"=="" goto targets_done
if "!ARG:~0,1!"=="-" goto targets_done
rem Platform names expand to their full arch sets.
if /I "!ARG!"=="windows" ( set "TARGETS=!TARGETS! windows/amd64 windows/arm64" & shift & goto targets_loop )
if /I "!ARG!"=="linux"   ( set "TARGETS=!TARGETS! linux/amd64 linux/arm64"   & shift & goto targets_loop )
if /I "!ARG!"=="all"     ( set "TARGETS=windows/amd64 windows/arm64 linux/amd64 linux/arm64" & shift & goto targets_loop )
rem A single os/arch token is validated against the four the release ships,
rem then taken through unchanged.
if /I "!ARG!"=="windows/amd64"  ( set "TARGETS=!TARGETS! windows/amd64"  & shift & goto targets_loop )
if /I "!ARG!"=="windows/arm64"  ( set "TARGETS=!TARGETS! windows/arm64"  & shift & goto targets_loop )
if /I "!ARG!"=="linux/amd64"    ( set "TARGETS=!TARGETS! linux/amd64"    & shift & goto targets_loop )
if /I "!ARG!"=="linux/arm64"    ( set "TARGETS=!TARGETS! linux/arm64"    & shift & goto targets_loop )
echo Unsupported --targets value: !ARG! ^(use windows, linux, all, or os/arch^)
goto usage_error
:targets_done
if not defined TARGETS ( echo --targets needs at least one platform & goto usage_error )
set "TARGETS_SET=1"
goto parse

:opt_notes
shift
if "%~1"=="" ( echo --notes needs a file & goto usage_error )
set "NOTES=%~1"
shift
goto parse

:parsed
if "%STRICT_SYNC%"=="1" set "CMD=sync"

rem build.bat runs the suite unless told otherwise. CI already covers it and the
rem suite takes minutes, so this script defaults to building only.
set "BUILD_TEST_FLAG=--no-test"
if "%RUN_TEST%"=="1" set "BUILD_TEST_FLAG="

rem No argument means the whole thing. The menu is one keystroke away for
rem anything narrower, but the common case should not need a menu at all.
rem
rem This has to enter at the top of do_release and not at the confirmation
rem prompt: the version is resolved and the tag name is built before the prompt
rem is reached, and jumping straight there left the prompt naming an empty tag.
if "%CMD%"=="" (
    set "CMD=release"
    goto do_release
)

if /I "%CMD%"=="help"   goto usage
if /I "%CMD%"=="clean"  goto do_clean
if /I "%CMD%"=="sync"   goto do_sync
if /I "%CMD%"=="build"  goto do_build
if /I "%CMD%"=="run"    goto do_run
if /I "%CMD%"=="all"    goto do_all
if /I "%CMD%"=="check"  goto do_check
if /I "%CMD%"=="release" goto do_release
if /I "%CMD%"=="draft"  goto do_release
if /I "%CMD%"=="menu"   goto menu
goto usage_error

rem ============================================================================
rem  Menu
rem ============================================================================
:menu
echo.
echo  Prime release tool
echo  ------------------------------------------------------------------
echo   s  sync       pull the newest sources from origin
echo   1  build      build for this machine
echo   2  run        build for this machine and launch it
echo   3  all        build every Windows and Linux target
echo   4  check      show the last release and the proposed version
echo   5  release    build, tag, and publish to GitHub
echo   6  draft      build, tag, and leave a draft release
echo   7  clean      delete %OUT%
echo   q  quit
echo  ------------------------------------------------------------------
choice /c 1234567qs /n /m "  Pick: "
if errorlevel 9 ( set "CMD=sync"   & goto do_sync )
if errorlevel 8 goto :eof
if errorlevel 7 ( set "CMD=clean"  & goto do_clean )
if errorlevel 6 ( set "CMD=draft"  & goto do_release )
if errorlevel 5 ( set "CMD=release"& goto do_release )
if errorlevel 4 ( set "CMD=check"  & goto do_check )
if errorlevel 3 ( set "CMD=all"    & goto do_all )
if errorlevel 2 ( set "CMD=run"    & goto do_run )
if errorlevel 1 ( set "CMD=build"  & goto do_build )
goto :eof

rem ============================================================================
rem  Preflight
rem
rem  Missing tools are installed rather than reported. winget is tried first
rem  because it ships with Windows 10 1809 and later; choco is the fallback for
rem  machines without it. Anything neither can provide is explained instead of
rem  guessed at.
rem ============================================================================

rem refresh_path rebuilds PATH from the registry. An installer writes the new
rem location to the environment, but this cmd session was started before that
rem happened, so without this the tool stays invisible for the rest of the run
rem and the next step fails even though the install succeeded.
:refresh_path
set "REG_PATH="
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$parts = @([Environment]::GetEnvironmentVariable('Path','Machine'), [Environment]::GetEnvironmentVariable('Path','User')) | Where-Object { $_ } | ForEach-Object { [Environment]::ExpandEnvironmentVariables($_) }; $parts -join ';'" 2^>nul`) do set "REG_PATH=%%p"
if defined REG_PATH set "PATH=!REG_PATH!;!PATH!"
exit /b 0

:have_winget
where winget >nul 2>&1
exit /b %errorlevel%

:have_choco
where choco >nul 2>&1
exit /b %errorlevel%

rem install_tool <winget-id> <choco-package> <human name>
:install_tool
set "WG_ID=%~1"
set "CHOCO_PKG=%~2"
set "HUMAN=%~3"

echo  !HUMAN! is missing. Installing it ...

call :have_winget
if not errorlevel 1 (
    echo    via winget: !WG_ID!
    winget install --id "!WG_ID!" --exact --silent ^
        --accept-source-agreements --accept-package-agreements
    if not errorlevel 1 goto install_refresh
)

call :have_choco
if not errorlevel 1 (
    echo    via chocolatey: !CHOCO_PKG!
    choco install "!CHOCO_PKG!" -y --no-progress
    if not errorlevel 1 goto install_refresh
)

echo.
echo  ERROR: could not install !HUMAN! automatically.
echo         Install it by hand and re-run this script:
echo           winget install --id !WG_ID! --exact
echo         or download from the official site and open a new terminal.
echo.
exit /b 1

:install_refresh
rem Give the installer a moment to release the file handles before probing.
timeout /t 3 /nobreak >nul
call :refresh_path
exit /b 0

rem ensure_go makes the Go toolchain available, installing it if needed.
:ensure_go
where go >nul 2>&1 && exit /b 0
call :refresh_path
where go >nul 2>&1 && exit /b 0
call :install_tool "GoLang.Go" "golang" "The Go toolchain"
where go >nul 2>&1 || ( echo. & echo ERROR: Go is still not on PATH. & exit /b 1 )
exit /b 0

rem ensure_git makes git available, installing it if needed.
rem
rem Every path here tags, pushes and inspects the repository, so a machine
rem without git produced "not recognized as an internal or external command"
rem from somewhere deep in the flow rather than anything saying which tool was
rem missing. It is checked before the first git call, not before the first
rem failure.
:ensure_git
where git >nul 2>&1 && exit /b 0
call :refresh_path
where git >nul 2>&1 && exit /b 0
call :install_tool "Git.Git" "git" "Git"
where git >nul 2>&1 || ( echo. & echo ERROR: Git is still not on PATH. & exit /b 1 )
exit /b 0

rem ensure_repo checks this is a git working copy with a remote, because
rem everything downstream either tags HEAD or pushes to one.
:ensure_repo
git rev-parse --git-dir >nul 2>&1 || (
    echo.
    echo ERROR: this directory is not a git repository.
    exit /b 1
)
rem git remote exits 0 for an empty list - it lists remotes, and an empty list
rem is a successful listing - so the natural "|| error" form never fired and a
rem repository with no remote at all passed this check and failed much later,
rem when something actually tried to push. The check asks about origin by name
rem because that is the remote every publish step below uses.
git remote get-url origin >nul 2>&1 || (
    echo.
    echo ERROR: this repository has no "origin" remote, so nothing could be
    echo        published. Add one with:
    echo          git remote add origin https://github.com/OWNER/REPO.git
    exit /b 1
)
exit /b 0

rem ensure_gh makes the GitHub CLI available, installing it if needed.
:ensure_gh
where gh >nul 2>&1 && exit /b 0
call :refresh_path
where gh >nul 2>&1 && exit /b 0
call :install_tool "GitHub.cli" "gh" "The GitHub CLI"
where gh >nul 2>&1 || ( echo. & echo ERROR: gh is still not on PATH. & exit /b 1 )
exit /b 0

rem ensure_gh_auth makes sure gh can actually talk to the repository. A token
rem in the environment is honoured first so a machine without a stored login
rem still works unattended.
:ensure_gh_auth
if not "%GITHUB_TOKEN%"=="" exit /b 0
if not "%GH_TOKEN%"=="" exit /b 0
gh auth status >nul 2>&1 && exit /b 0

echo.
echo  GitHub CLI is installed but not signed in.
echo  Signing in now - it opens a browser, approve there, then come back.
echo.
gh auth login --hostname github.com --git-protocol https --web --skip-ssh-key
if errorlevel 1 (
    echo.
    echo ERROR: sign-in did not complete.
    echo         Run "gh auth login" yourself, or set GITHUB_TOKEN in the
    echo         environment, then re-run this script.
    exit /b 1
)
exit /b 0

rem ensure_tar checks the archiver the Linux packages are built with.
rem
rem bsdtar ships with Windows 10 1803 and later, so a miss is rare. It is also
rem not something winget or chocolatey can install: it is an operating system
rem feature, not a package. So this checks, and if it is missing it says which
rem feature to re-enable rather than pretending the script can fix it.
rem
rem There used to be a 7-Zip fallback here for the trimmed-image case. It was
rem removed on purpose: the second implementation of tar.gz creation could not
rem be exercised on the machine that wrote it, and an archive producer that has
rem never run is worse than a clear error - it either fails at the worst moment
rem or produces something subtly different from what was tested.
:ensure_tar
where tar >nul 2>&1 && exit /b 0
call :refresh_path
where tar >nul 2>&1 && exit /b 0
echo.
echo ERROR: tar ^(bsdtar^) was not found. The Linux packages are built with it.
echo        It ships with Windows 10 1803 and later in %%SystemRoot%%\System32\tar.exe.
echo        Ensure %%SystemRoot%%\System32 is on PATH, or repair Windows system files.
exit /b 1

rem resolve_version sets VERSION to the explicit --version if given, otherwise
rem the last release + 1 patch, or desktop\package.json when it is already
rem ahead of the last release (a version prepared by a run that did not publish).
rem
rem A leading v is stripped so callers can pass either form, and only the first
rem character is taken: deleting every v would turn 1.2.3-v2 into 1.2.3-2, a
rem tag nobody asked for that matches nothing else in the scheme.
rem
rem The strip lives outside a parenthesized block on purpose. cmd reads a block
rem in full before it evaluates "if defined", and expanding a substring of a
rem variable that is not set yet is a syntax error - so the guard meant to make
rem it safe does not protect the expansion written in the same block. Without
rem this shape the whole script died with "command syntax is incorrect" on
rem every run that did not pass --version.
:resolve_version
if not defined VERSION goto resolve_version_auto
if /I "%VERSION:~0,1%"=="v" set "VERSION=%VERSION:~1%"
exit /b 0

:resolve_version_auto
set "LATEST_TAG="
for /f "usebackq delims=" %%t in (`gh release list --limit 1 --json tagName --jq ".[0].tagName" 2^>nul`) do (
    if not defined LATEST_TAG set "LATEST_TAG=%%t"
)
rem gh may be missing or unauthenticated; the tags are a good enough fallback
rem for working out a number, and :ensure_gh will complain before publishing.
if not defined LATEST_TAG (
    for /f "usebackq delims=" %%t in (`git tag --sort=-v:refname 2^>nul`) do (
        if not defined LATEST_TAG set "LATEST_TAG=%%t"
    )
)
if not defined LATEST_TAG set "LATEST_TAG=v0.0.0"

rem The addition needs its own parentheses: PowerShell binds -f tighter than +,
rem so -f a, b, c+1 formats with c and then appends "1" to the whole string.
rem That turned v0.4.36 into v0.4.361.
for /f "usebackq delims=" %%v in (`powershell -NoProfile -Command ^
  "$t='!LATEST_TAG!'; $v=[version]'0.0.0'; if($t -match '^v?(\d+\.\d+\.\d+)'){ $v=[version]$Matches[1] }; $n='{0}.{1}.{2}' -f $v.Major, $v.Minor, ($v.Build+1); $p=Join-Path '%PRIME_RELEASE_HOME%..' 'desktop\package.json'; if(Test-Path $p){ $dv=(Get-Content $p -Raw | ConvertFrom-Json).version; if($dv -match '^(\d+\.\d+\.\d+)'){ $d=[version]$Matches[1]; if($d -gt $v){ $n='{0}.{1}.{2}' -f $d.Major, $d.Minor, $d.Build } } }; $n"`) do set "VERSION=%%v"
exit /b 0

:current_sha
set "SHA="
for /f "usebackq delims=" %%s in (`git rev-parse HEAD 2^>nul`) do set "SHA=%%s"
exit /b 0

:print_header
echo.
echo  %~1
echo  ------------------------------------------------------------------
exit /b 0

:print_footer
echo  ------------------------------------------------------------------
echo.
exit /b 0

rem ============================================================================
rem  clean
rem ============================================================================
:do_clean
call :print_header "Clean"
if exist "%OUT%" (
    echo  Removing %OUT% ...
    rd /s /q "%OUT%"
)
if exist "%OUT%" ( echo  ERROR: could not remove %OUT% & exit /b 1 )
echo  Nothing left to remove.
goto :eof

rem ============================================================================
rem  sync
rem
rem  Pull the newest sources from origin, because nothing else here does.
rem
rem  build.bat compiles whatever is in the working tree, and release.bat tags
rem  whatever HEAD happens to point at, so a build made after someone else
rem  pushed was stale by default. The only hint was the dirty-tree line in
rem  "check", which says nothing at all about being behind the remote.
rem
rem  Two rules keep it from ever costing work:
rem    - a dirty tree is never pulled, only reported on;
rem    - the pull is --ff-only, so git either moves HEAD straight forward or
rem      refuses outright. A branch that has diverged is left alone: working
rem      out which side of the split wins is a person's decision, not a build
rem      script's.
rem
rem  A failed fetch is a warning rather than an error. The point of the
rem  command is to end up building the newest sources available, and with no
rem  network the newest sources available are the ones already here - refusing
rem  to build because the internet is down would be worse than saying so.
rem ============================================================================
:do_sync
call :ensure_git || exit /b 1
call :ensure_repo || exit /b 1
call :print_header "Sync sources"

set "DIRTY="
for /f "usebackq tokens=*" %%b in (`git status --porcelain`) do set "DIRTY=1"

echo  Fetching origin ...
call scripts\git-remote.bat fetch --quiet --prune origin
if errorlevel 1 (
    echo.
    if "%STRICT_SYNC%"=="1" (
        echo  ERROR: could not fetch from origin. Release stopped.
        exit /b 1
    )
    echo  WARNING: could not fetch from origin - offline, or no remote.
    echo           Continuing with the sources that are already here.
    goto sync_done
)

call :rel_branch
if not defined BRANCH (
    echo  HEAD is detached, so there is no branch to fast-forward to.
    if "%STRICT_SYNC%"=="1" exit /b 1
    goto sync_done
)

git rev-parse --verify --quiet "origin/%BRANCH%" >nul 2>&1
if errorlevel 1 (
    echo  The remote has no "%BRANCH%" branch - nothing to fast-forward to.
    if "%STRICT_SYNC%"=="1" exit /b 1
    goto sync_done
)

set "BEHIND="
set "AHEAD="
for /f "usebackq delims=" %%n in (`git rev-list --count HEAD..origin/%BRANCH%`) do set "BEHIND=%%n"
for /f "usebackq delims=" %%n in (`git rev-list --count origin/%BRANCH%..HEAD`) do set "AHEAD=%%n"

if "%STRICT_SYNC%"=="1" if not defined AHEAD (
    echo  ERROR: could not compare sources with origin/%BRANCH%.
    exit /b 1
)

if not defined BEHIND (
    if "%STRICT_SYNC%"=="1" (
        echo  ERROR: could not compare sources with origin/%BRANCH%.
        exit /b 1
    )
    echo  WARNING: could not read how far behind origin/%BRANCH% this is.
    echo           Not pulling. Continuing with the sources that are here.
    goto sync_done
)

if "%BEHIND%"=="0" (
    echo  Already up to date with origin/%BRANCH%.
    goto sync_done
)

echo  origin/%BRANCH% is ahead of this tree by %BEHIND% commit^(s^).

if defined DIRTY (
    echo.
    if "%STRICT_SYNC%"=="1" (
        echo  ERROR: commit or stash local changes before syncing the release.
        exit /b 1
    )
    echo  WARNING: the working tree has uncommitted changes - not pulling.
    echo           Building HEAD as it stands, %BEHIND% commit^(s^) behind.
    goto sync_done
)

if not "%AHEAD%"=="0" (
    if "%STRICT_SYNC%"=="1" (
        echo  ERROR: local and remote branches have diverged. Release stopped.
        exit /b 1
    )
    echo  This tree also holds %AHEAD% commit^(s^) the remote does not, so a
    echo  fast-forward is impossible. Leaving it alone - compare them with
    echo    git log --oneline --graph --all
    goto sync_done
)

if "%DRY_RUN%"=="1" (
    echo  Dry run - would fast-forward this tree to origin/%BRANCH%.
    goto sync_done
)

echo  Fast-forwarding to origin/%BRANCH% ...
git merge --ff-only "origin/%BRANCH%"
if errorlevel 1 (
    echo.
    echo  ERROR: the fast-forward was refused. Nothing was changed.
    echo         Look at it with:  git status
    exit /b 1
)
echo  Now at origin/%BRANCH%.

:sync_done
if defined DIRTY set "DIRTY="
call :print_footer
exit /b 0

rem rel_branch leaves BRANCH holding the checked-out branch name, or empty
rem when HEAD is detached. rev-parse --abbrev-ref reports the literal word
rem "HEAD" for a detached checkout, and without dropping it here every git
rem call above would be pointed at an "origin/HEAD" that means something else
rem entirely.
:rel_branch
set "BRANCH="
for /f "usebackq delims=" %%b in (`git rev-parse --abbrev-ref HEAD 2^>nul`) do set "BRANCH=%%b"
if /I "%BRANCH%"=="HEAD" set "BRANCH="
exit /b 0

rem ============================================================================
rem  build
rem ============================================================================
:do_build
call :ensure_go || exit /b 1
call :print_header "Build for this machine"
echo  mode   : native only
echo  output : %OUT%
call :print_footer
call :run_build "" %RATIO% || exit /b 1
goto :eof

rem ============================================================================
rem  run
rem
rem  Builds for this machine and starts the app. With --skip-build it starts
rem  whatever is already in the output directory instead, which is also what
rem  makes a Go toolchain unnecessary for this path.
rem ============================================================================
:do_run
if "%SKIP_BUILD%"=="1" goto do_run_existing
call :ensure_go || exit /b 1
call :print_header "Build and run"
echo  Building the native binary, then launching it.
call :run_build "" %RATIO% || exit /b 1
goto do_run_launch

:do_run_existing
call :print_header "Run the existing build"
echo  mode   : no compile, launching whatever is already in %OUT%

:do_run_launch
echo  Close the app with ctrl+c to come back here.
call :print_footer

if not exist "%OUT%\prime.exe" (
    echo.
    echo ERROR: %OUT%\prime.exe is not in %OUT%.
    echo        Build it first:  scripts\release.bat build
    exit /b 1
)

echo.
echo  prime reports:
"%OUT%\prime.exe" --version
echo.
echo  Starting %OUT%\prime.exe ...
echo  Close it to come back here.
echo.
rem Deliberately no arguments of its own.
rem
rem %* used to be forwarded here, and it could not have worked: %* is the whole
rem command line and shift does not change it, so it still held the "run" that
rem selected this branch - which is prime's own subcommand for a non-interactive
rem prompt, and sits waiting on stdin rather than opening the app. With a ratio
rem option on the command line it did not even get that far: prime answered
rem "Unknown flag: --ratio". Flags for prime itself are passed through the
rem root launcher, Prime.bat: "Prime.bat build -- --continue".
"%OUT%\prime.exe"
goto :eof

rem ============================================================================
rem  all
rem ============================================================================
:do_all
call :ensure_go || exit /b 1
call :print_header "Build every Windows and Linux target"
echo  output : %OUT%
echo  This is several full compiles of a large program.
call :print_footer
for %%T in (!TARGETS!) do call :build_one "--target %%T" || ( echo Build failed & exit /b 1 )
goto :eof

rem ---------------------------------------------------------------------------
rem  build_one <build.bat-extra-args>
rem
rem  A throttled build.bat run for one target, e.g. "--target linux/amd64".
rem  The throttle comes from build.bat so it stays in one place.
rem ---------------------------------------------------------------------------
:build_one
call :run_build "%~1" %RATIO%
exit /b %errorlevel%

rem ---------------------------------------------------------------------------
rem  run_build <build.bat-extra-args> <ratio>
rem
rem  Delegates the actual compiling to build.bat so the throttle lives in one
rem  place. Returns non-zero when anything failed to compile.
rem ---------------------------------------------------------------------------
:run_build
set "EXTRA=%~1"
set "RATIO_ARG=%~2"

rem VERSION is only set for the release path. A release binary that reports a
rem commit hash instead of its tag is worse than useless: prime --version would
rem lie and any update check keyed off it would misbehave.
set "VER_ARG="
if defined VERSION set "VER_ARG=--version %VERSION%"

if defined JOBS (
    call scripts\build.bat !EXTRA! --jobs %JOBS% --out "%OUT%" !VER_ARG! %BUILD_TEST_FLAG%
) else (
    call scripts\build.bat !EXTRA! --ratio %RATIO_ARG% --out "%OUT%" !VER_ARG! %BUILD_TEST_FLAG%
)
exit /b %errorlevel%

rem ============================================================================
rem  check
rem ============================================================================
:do_check
call :print_header "Check"
echo  repository : %ROOT%
call :ensure_git || exit /b 1
rem Reported before anything reads the repository. Without this the fields
rem below were filled from commands that had all failed: git status printed
rem "fatal: not a git repository" straight to the console, the tree was then
rem called clean because the command had produced no output, and version
rem resolution fell back to v0.0.0 and offered v0.0.1 as the next release.
rem A check that answers questions nobody can use is worse than one that
rem refuses to answer.
call :ensure_repo || exit /b 1
call :current_sha
echo  HEAD       : !SHA!
for /f "usebackq tokens=*" %%b in (`git status --porcelain`) do set "DIRTY=1"
if defined DIRTY (
    echo  tree       : DIRTY - uncommitted changes will NOT be in a release
) else (
    echo  tree       : clean
)
if defined DIRTY set "DIRTY="

echo  output dir : %OUT%

rem check reports, so a missing gh is information rather than a failure: try to
rem install it, but carry on and say what could not be read.
call :ensure_gh
if errorlevel 1 (
    echo  gh         : unavailable, release information cannot be read
    goto :check_finish
)

rem Each field is fetched with its own call. A single jq expression joining
rem them would contain a pipe, and cmd reads that as a command separator even
rem inside a for /f backtick.
set "LAST_TAG="
for /f "usebackq delims=" %%t in (`gh release list --limit 1 --json tagName --jq ".[0].tagName" 2^>nul`) do set "LAST_TAG=%%t"

if not defined LAST_TAG (
    echo  last release: none found
    goto :check_version
)

set "LAST_DRAFT=n/a"
set "LAST_PRE=n/a"
set "LAST_WHEN=n/a"
for /f "usebackq delims=" %%d in (`gh release view "!LAST_TAG!" --json isDraft --jq ".isDraft" 2^>nul`) do set "LAST_DRAFT=%%d"
for /f "usebackq delims=" %%d in (`gh release view "!LAST_TAG!" --json isPrerelease --jq ".isPrerelease" 2^>nul`) do set "LAST_PRE=%%d"
for /f "usebackq delims=" %%d in (`gh release view "!LAST_TAG!" --json publishedAt --jq ".publishedAt" 2^>nul`) do set "LAST_WHEN=%%d"
echo  last release: !LAST_TAG! ^(draft=!LAST_DRAFT! prerelease=!LAST_PRE! published=!LAST_WHEN!^)
set "LATEST_TAG=!LAST_TAG!"

:check_version
call :resolve_version
echo  next version: v%VERSION%
if defined LAST_TAG (
    call scripts\git-remote.bat ls-remote --exit-code --tags origin "refs/tags/v%VERSION%" >nul
    if errorlevel 3 exit /b 1
    if errorlevel 2 (
        echo  tag v%VERSION% : free
    ) else (
        echo  tag v%VERSION% : ALREADY EXISTS - pick another with --version
    )
)

:check_finish
call :print_footer
goto :eof

rem ============================================================================
rem  release / draft
rem ============================================================================
:do_release
call :ensure_git || exit /b 1
call :ensure_repo || exit /b 1
call :ensure_go  || exit /b 1
call :ensure_gh  || exit /b 1
call :ensure_tar || exit /b 1
call :ensure_gh_auth || exit /b 1

call :current_sha
if not defined SHA ( echo ERROR: not a git repository with a HEAD & exit /b 1 )

set "DIRTY="
for /f "usebackq tokens=*" %%b in (`git status --porcelain`) do set "DIRTY=1"
if defined DIRTY (
  echo.
  echo NOTE: the working tree has uncommitted changes.
  if "!DRY_RUN!"=="1" (
      echo       A dry run never commits: nothing below will change the tree.
  ) else (
      echo       They will be auto-committed after confirmation unless
      echo       --no-auto-commit was given.
  )
  echo.
)

call :pick_targets || exit /b 1

call :resolve_version
set "TAG=v%VERSION%"
call :desktop_plan || exit /b 1

rem A tag that already exists on the remote is not automatically fatal. Pushing
rem the tag is the first irreversible step, so a failure after it - a dropped
rem upload, a rate limit - would otherwise leave the script unable to finish
rem the job. If the tag points at the commit being released, carry on and let
rem the release be created or topped up.
set "TAG_EXISTS=0"
set "TAG_SHA="
set "TAG_QUERY_OK="
for /f "usebackq tokens=1,2" %%t in (`call scripts\git-remote.bat ls-remote --tags origin "refs/tags/%TAG%*" ^&^& echo QUERY_OK`) do (
    if "%%t"=="QUERY_OK" set "TAG_QUERY_OK=1"
    if "%%u"=="refs/tags/%TAG%" if not defined TAG_SHA set "TAG_SHA=%%t"
    if "%%u"=="refs/tags/%TAG%^{}" set "TAG_SHA=%%t"
)
if not defined TAG_QUERY_OK (
    echo ERROR: could not check tag %TAG% on origin. Release stopped.
    exit /b 1
)
if defined TAG_SHA (
    set "TAG_EXISTS=1"
    rem Short SHAs are what git prints locally but the remote sends full ones.
    if /I "!TAG_SHA!"=="!SHA!" (
        echo.
        echo  Tag %TAG% is already pushed for this commit.
        echo  Continuing: the release will be created or topped up.
        echo.
    ) else (
        echo.
        echo ERROR: tag %TAG% exists on the remote and points at !TAG_SHA!,
        echo        not at this commit !SHA!.
        echo        Pass --version x.y.z to choose another version.
        exit /b 1
    )
)

call :print_header "Release %TAG%"
echo  HEAD        : !SHA!
echo  from commit : !SHA!
echo  output      : %OUT%
echo  mode        : %CMD%
if "%TAG_EXISTS%"=="1" echo  tag        : already on the remote, will not be re-pushed
if "%DESKTOP_RELEASE%"=="1" (
    echo  desktop     : Windows setup and updater built here, Linux by the Release workflow
) else (
    echo  desktop     : skipped
)
if "%DRY_RUN%"=="1" echo  DRY RUN - nothing will be pushed
call :print_footer

rem One keystroke to start is the point, but a tag that has been pushed cannot
rem be taken back without deleting it on the remote, so the irreversible step
rem gets one yes or no. --yes skips it for unattended runs.
:confirm_release
if "!DRY_RUN!"=="1" goto confirmed
if "!ASSUME_YES!"=="1" goto confirmed
echo  This will build the selected targets, tag !TAG!, and publish a release.
if "!AUTO_COMMIT!"=="1" if "!TAG_EXISTS!"=="0" echo  Uncommitted changes are auto-committed before the build.
echo.
choice /c Yn /n /t 20 /d N /m "  Publish? [Y/n] (20s) "
if errorlevel 2 (
    echo.
    echo  Cancelled. Nothing was built, tagged, or published.
    goto :eof
)
:confirmed

if "!DESKTOP_RELEASE!"=="1" if "!DRY_RUN!"=="0" (
    echo  Setting the desktop version to !VERSION! ...
    pushd "%ROOT%\desktop"
    node scripts\set-native-version.mjs "!TAG!"
    set "SET_VERSION_EXIT=!errorlevel!"
    popd
    if not "!SET_VERSION_EXIT!"=="0" ( echo ERROR: could not set the desktop version & exit /b 1 )
)
set "DIRTY="
for /f "usebackq tokens=*" %%b in (`git status --porcelain`) do set "DIRTY=1"

if "!DESKTOP_RELEASE!"=="1" if "!AUTO_COMMIT!"=="0" if "!DRY_RUN!"=="0" if defined DIRTY (
    echo.
    echo ERROR: --no-auto-commit cannot be used when the working tree is dirty after
    echo        setting the desktop version to !VERSION!.
    echo        Commit the version changes first, or drop --no-auto-commit.
    exit /b 1
)

if "!TAG_EXISTS!"=="1" if "!DRY_RUN!"=="0" if defined DIRTY (
    echo.
    echo ERROR: tag !TAG! already exists on origin at !TAG_SHA!, so local changes
    echo        cannot be auto-committed without moving HEAD past the tag.
    echo        Clean the working tree to retry !TAG!, or pass --version x.y.z.
    exit /b 1
)

rem The tree is committed only after the user confirmed the publish: a
rem cancelled release leaves the working tree exactly as it was found.
rem Every change is staged, new files included; .gitignore still applies.
rem The generic author is a fallback for machines without a git identity -
rem machines with one keep their own.
if defined DIRTY if "!AUTO_COMMIT!"=="1" if "!DRY_RUN!"=="0" if "!TAG_EXISTS!"=="0" (
    echo  Committing local changes ...
    git add -A
    git config user.name >nul 2>&1
    if errorlevel 1 (
        git -c user.name="Prime Release" -c user.email="release@prime.local" ^
            commit -m "Auto commit: prepare release"
    ) else (
        git commit -m "Auto commit: prepare release"
    )
    if errorlevel 1 (
        echo.
        echo ERROR: could not commit the local changes. Resolve them and re-run.
        exit /b 1
    )
    call :current_sha
    echo  Committed !SHA!. The release is built from this commit.
    echo.
)
if defined DIRTY set "DIRTY="

if "!AUTO_COMMIT!"=="1" if "!DRY_RUN!"=="0" if "!TAG_EXISTS!"=="0" (
    call :merge_worktrees || exit /b 1
    call :sync_desktop_version || exit /b 1
    call :push_branch || exit /b 1
    call :current_sha
)

if "%SKIP_BUILD%"=="0" (
    call :ensure_go || exit /b 1
    echo  Building the selected targets: !TARGETS!
    echo.
    for %%T in (!TARGETS!) do call :build_one "--target %%T" || ( echo Build failed & exit /b 1 )
) else (
    echo  Skipping the build, packaging whatever is in %OUT%.
    echo.
)

call :package || exit /b 1

if "!DESKTOP_RELEASE!"=="1" if "!DRY_RUN!"=="0" call :build_desktop || exit /b 1

rem Notes are written before the dry-run exit so that --dry-run actually shows
rem what would be published. A dry run that hides the release notes is only
rem checking half of what it claims to check.
if not defined NOTES (
    set "NOTES=%OUT%\release-notes.md"
    call :write_notes
)

if "%DRY_RUN%"=="1" (
    echo.
    echo  Release notes that would be published ^(from %NOTES%^):
    echo  ------------------------------------------------------------------
    type "%NOTES%"
    call :print_footer
    echo  Dry run complete. Nothing was tagged or uploaded.
    echo  Run without --dry-run to publish.
    goto :eof
)

call :publish || exit /b 1

rem The publish step itself says what happened; the asset check then proves
rem the release page actually carries what was selected, and names anything
rem that is absent.
if "!VERIFY!"=="1" call :verify_assets
goto :eof

rem ---------------------------------------------------------------------------
rem  push_branch - the committed and merged branch goes to origin before the
rem  build, so GitHub has every change even if the build or publish fails.
rem ---------------------------------------------------------------------------
:push_branch
call :rel_branch
if not defined BRANCH ( echo ERROR: HEAD is detached, nothing to push & exit /b 1 )
echo  Pushing !BRANCH! to origin ...
call scripts\git-remote.bat push origin "HEAD:refs/heads/!BRANCH!"
if errorlevel 1 ( echo ERROR: could not push !BRANCH!. Sync with origin and re-run. & exit /b 1 )
echo.
exit /b 0

rem ---------------------------------------------------------------------------
rem  merge_worktrees - every agent worktree under .claude\worktrees is
rem  committed and its branch merged into main, so the release ships all
rem  finished work. A conflict undoes that merge and stops the release.
rem ---------------------------------------------------------------------------
:merge_worktrees
call :rel_branch
if /I not "!BRANCH!"=="main" (
    echo  Worktree merge skipped: the release branch is !BRANCH!, not main.
    exit /b 0
)
if not exist "%ROOT%\.claude\worktrees" exit /b 0
for /d %%w in ("%ROOT%\.claude\worktrees\*") do (
    call :merge_worktree "%%~fw" || exit /b 1
)
exit /b 0

:merge_worktree
set "WT=%~1"
set "WT_BRANCH="
for /f "usebackq delims=" %%b in (`git -C "%WT%" rev-parse --abbrev-ref HEAD 2^>nul`) do set "WT_BRANCH=%%b"
if not defined WT_BRANCH exit /b 0
if /I "!WT_BRANCH!"=="HEAD" exit /b 0
if /I "!WT_BRANCH!"=="main" exit /b 0
set "WT_DIRTY="
for /f "usebackq tokens=*" %%s in (`git -C "%WT%" status --porcelain`) do set "WT_DIRTY=1"
if defined WT_DIRTY (
    echo  Committing changes in !WT_BRANCH! ...
    git -C "%WT%" add -A
    git -C "%WT%" commit -q -m "Auto commit: prepare release"
    if errorlevel 1 (
        echo ERROR: could not commit the worktree of !WT_BRANCH!.
        exit /b 1
    )
)
set "WT_AHEAD=0"
for /f "usebackq tokens=*" %%c in (`git rev-list --count "HEAD..!WT_BRANCH!"`) do set "WT_AHEAD=%%c"
if "!WT_AHEAD!"=="0" exit /b 0
echo  Merging !WT_BRANCH! ^(!WT_AHEAD! commits^) into main ...
git merge --no-edit "!WT_BRANCH!"
if errorlevel 1 call :resolve_merge_conflicts
if errorlevel 1 (
    git merge --abort >nul 2>&1
    echo.
    echo ERROR: !WT_BRANCH! conflicts with main. The merge was undone.
    echo        Resolve it and run the release again.
    exit /b 1
)
exit /b 0

:resolve_merge_conflicts
where node >nul 2>&1 || exit /b 1
node "%ROOT%\desktop\scripts\resolve-merge-conflicts.mjs" || exit /b 1
git -c core.editor=true commit --no-edit -q || exit /b 1
echo  Conflicts resolved, merge committed.
exit /b 0

:sync_desktop_version
if not "!DESKTOP_RELEASE!"=="1" exit /b 0
pushd "%ROOT%\desktop"
node scripts\set-native-version.mjs "!TAG!"
set "SET_VERSION_EXIT=!errorlevel!"
popd
if not "!SET_VERSION_EXIT!"=="0" ( echo ERROR: could not set the desktop version & exit /b 1 )
set "VERSION_DIRTY="
for /f "usebackq tokens=*" %%s in (`git status --porcelain`) do set "VERSION_DIRTY=1"
if not defined VERSION_DIRTY exit /b 0
git add -A
git commit -q -m "Set desktop version to !VERSION!"
if errorlevel 1 ( echo ERROR: could not commit the desktop version & exit /b 1 )
echo  Desktop version set to !VERSION! after the merges.
exit /b 0

rem ---------------------------------------------------------------------------
rem  desktop_plan - decide whether this release ships Prime Desktop and check
rem  the tools and the updater signing key before anything is built.
rem  build_desktop - the Windows setup, NSIS update package and its signature.
rem ---------------------------------------------------------------------------
:desktop_plan
set "DESKTOP_RELEASE=0"
if not "!DESKTOP!"=="1" exit /b 0
if not "!VERSION!"=="!VERSION:-=!" exit /b 0
where node >nul 2>&1 || ( echo ERROR: Node.js 24 is required for the desktop release. Use --no-desktop to skip it. & exit /b 1 )
where cargo >nul 2>&1 || ( echo ERROR: Rust is required for the desktop release: https://rustup.rs & exit /b 1 )
set "KEY_FILE=%PRIME_UPDATER_KEY_FILE%"
if not defined KEY_FILE set "KEY_FILE=%USERPROFILE%\.tauri\prime-updater.key"
if not defined TAURI_SIGNING_PRIVATE_KEY if not exist "!KEY_FILE!" (
    echo ERROR: the updater signing key was not found.
    echo        Put it in !KEY_FILE!, or set PRIME_UPDATER_KEY_FILE or TAURI_SIGNING_PRIVATE_KEY.
    echo        Use --no-desktop to release the CLI only.
    exit /b 1
)
node "%ROOT%\desktop\scripts\updater-key.mjs" --check || exit /b 1
set "DESKTOP_RELEASE=1"
exit /b 0

:build_desktop
call :print_header "Prime Desktop"
pushd "%ROOT%\desktop"
set "DEPS_STALE=0"
if not exist "node_modules\.package-lock.json" set "DEPS_STALE=1"
if "!DEPS_STALE!"=="0" powershell -NoProfile -Command "if ((Get-Item package-lock.json).LastWriteTime -gt (Get-Item node_modules\.package-lock.json).LastWriteTime) { exit 1 }"
if errorlevel 1 set "DEPS_STALE=1"
if "!DEPS_STALE!"=="1" call npm ci
if errorlevel 1 ( popd & echo ERROR: npm ci failed & exit /b 1 )
node scripts\build-local-release.mjs "%TAG%"
set "DESKTOP_EXIT=!errorlevel!"
popd
if not "!DESKTOP_EXIT!"=="0" ( echo ERROR: the desktop build failed & exit /b 1 )
exit /b 0

rem ---------------------------------------------------------------------------
rem  package - one archive per selected target, then checksums
rem
rem  Archive names follow the goreleaser naming
rem  (prime_<ver>_<OS>_<arch>.<ext>): local uploads and goreleaser assets
rem  are interchangeable, and the install scripts look for exactly this.
rem ---------------------------------------------------------------------------
:package
set "STAGE=%OUT%\stage"
set "PKG=%OUT%\packages"
set "VERSION_BARE=%VERSION%"
if /I "!VERSION_BARE:~0,1!"=="v" set "VERSION_BARE=!VERSION_BARE:~1!"

rem A narrower --targets must not pick up binaries of a platform that was
rem built earlier and is no longer selected: wipe the binary groups that are
rem out of scope before the loops below walk them.
for %%P in (windows linux) do (
    set "IN=0"
    for %%T in (%TARGETS%) do for /f "tokens=1 delims=/" %%Q in ("%%T") do if /I "%%Q"=="%%P" set "IN=1"
    if "!IN!"=="0" del /q "%OUT%\prime-%%P-*" >nul 2>&1
)

rem Binaries the old wide target lists used to build: 32-bit and ARMv7. A
rem release is the slim four-asset set, so leftovers from an earlier wide
rem build must not ride along into the packages.
del /q "%OUT%\prime-windows-386.exe" >nul 2>&1
del /q "%OUT%\prime-linux-386"       >nul 2>&1
del /q "%OUT%\prime-linux-arm"       >nul 2>&1

if exist "%STAGE%" rd /s /q "%STAGE%"
if exist "%PKG%"   rd /s /q "%PKG%"
mkdir "%STAGE%" >nul 2>&1
mkdir "%PKG%"   >nul 2>&1
call :package_extras

set "ASSETS="
set "MISSING="
set "COUNT=0"

for %%T in (!TARGETS!) do (
    call :package_one %%T
    if errorlevel 1 exit /b 1
)

if "!COUNT!"=="0" (
    echo.
    echo ERROR: no binaries found in %OUT%.
    echo        Build first, or drop --skip-build.
    exit /b 1
)

echo.
echo  Checksums ...
rem The checksum file lives next to the archives so it is uploaded by bare
rem name and sits alongside them on the release page.
rem
rem .NET SHA256 is computed through PowerShell because it is present on every
rem machine, even ones where the Get-FileHash cmdlet has been stripped. A
rem certutil fallback covers a box with no PowerShell at all: certutil is an
rem operating system binary, and its one space-free output line is the hash.
del /q "%PKG%\checksums.txt" >nul 2>&1
for %%A in ("%PKG%\*.zip" "%PKG%\*.tar.gz") do (
    set "HASH="
    set "PRIME_SUM_FILE=%%~fA"
    set "PRIME_SUM_NAME=%%~nxA"
    set "PRIME_SUM_OUT=%%~dpAchecksums.txt"
    for /f "usebackq delims=" %%h in (`powershell -NoProfile -Command "$fs=[System.IO.File]::OpenRead($env:PRIME_SUM_FILE);try{$h=([System.Security.Cryptography.SHA256]::Create().ComputeHash($fs)|ForEach-Object{$_.ToString('x2')}) -join ''}finally{$fs.Dispose()};[System.IO.File]::AppendAllText($env:PRIME_SUM_OUT, ($h + '  ' + $env:PRIME_SUM_NAME + [char]10), (New-Object System.Text.UTF8Encoding($false)));$h" 2^>nul`) do set "HASH=%%h"
    if not defined HASH (
        for /f "tokens=*" %%h in ('certutil -hashfile "%%~fA" SHA256 2^>nul ^| findstr /v " "') do set "HASH=%%h"
        if defined HASH >>"%PKG%\checksums.txt" echo !HASH!  %%~nxA
    )
)
set "PRIME_SUM_FILE="
set "PRIME_SUM_NAME="
set "PRIME_SUM_OUT="
set "ASSETS=!ASSETS! %PKG%\checksums.txt"

call :print_footer
echo  packages
rem for /f, not for-in: the PowerShell command has spaces in it and a plain
rem for-in would iterate over each word separately.
for %%A in ("%PKG%\*") do (
    for /f "usebackq delims=" %%S in (`powershell -NoProfile -Command "[string]::Format([cultureinfo]::InvariantCulture,'{0:N1}',((Get-Item -LiteralPath '%%~fA').Length/1MB))"`) do (
        echo    %%~nxA  %%S MB
    )
)
call :print_footer
exit /b 0

rem ---------------------------------------------------------------------------
rem  package_one <os/arch> - archive one target's binary
rem
rem  The archive is named and laid out the way goreleaser does it,
rem  so the install scripts and "prime update" find the assets they expect.
rem  A failure here aborts the whole release: half-packed archives would ship
rem  a release some install script 404s on.
rem ---------------------------------------------------------------------------
:package_one
set "OS_L="
set "ARC_L="
for /f "tokens=1,2 delims=/" %%P in ("%~1") do (
    set "OS_L=%%P"
    set "ARC_L=%%Q"
)
if not defined OS_L (
    echo  ERROR: cannot parse target %~1
    exit /b 1
)

rem goreleaser naming: capitalized OS, x86_64 for amd64, zip on Windows,
rem tar.gz on Linux.
set "OS_UP="
set "ARC_UP=!ARC_L!"
set "EXT=tar.gz"
if /I "!ARC_L!"=="amd64" set "ARC_UP=x86_64"
if /I "!OS_L!"=="windows" (
    set "OS_UP=Windows"
    set "EXT=zip"
) else (
    set "OS_UP=Linux"
)
set "BASE=prime_%VERSION_BARE%_!OS_UP!_!ARC_UP!"
set "NAME=!BASE!.!EXT!"
set "BIN=%OUT%\prime-!OS_L!-!ARC_L!"
if /I "!OS_L!"=="windows" set "BIN=!BIN!.exe"
if not exist "!BIN!" (
    echo  ERROR: !BIN! is not in %OUT%.
    echo         Build the targets first, or drop --skip-build.
    exit /b 1
)

set "WRAP=%STAGE%\!BASE!"
mkdir "!WRAP!" >nul 2>&1
set "PLAIN=prime"
if /I "!OS_L!"=="windows" set "PLAIN=prime.exe"
copy /y "!BIN!" "!WRAP!\!PLAIN!" >nul
call :add_readme "!WRAP!"
if exist "%EXTRAS%\completions\prime.bash" xcopy /e /i /q /y "%EXTRAS%\completions" "!WRAP!\completions" >nul
if exist "%EXTRAS%\manpages\prime.1.gz" xcopy /e /i /q /y "%EXTRAS%\manpages" "!WRAP!\manpages" >nul

if /I "!OS_L!"=="windows" (
    call :make_zip "%STAGE%" "!BASE!" "%PKG%\!NAME!" || exit /b 1
) else (
    tar -czf "%PKG%\!NAME!" -C "%STAGE%" "!BASE!" >nul 2>&1
)
if not exist "%PKG%\!NAME!" (
    echo  ERROR: could not create the archive for !NAME!
    exit /b 1
)
echo "!ASSETS!" | findstr /i /c:"%PKG%\!NAME!" >nul 2>&1 || set "ASSETS=!ASSETS! %PKG%\!NAME!"
set /a COUNT+=1
exit /b 0

rem ---------------------------------------------------------------------------
rem  make_zip <stagedir> <member> <out.zip> - zip one directory of the stage
rem
rem  PowerShell's Compress-Archive is the primary producer because it is the
rem  reference zip layout; but the Archive module is an operating system
rem  feature and stripped images load it not at all, so bsdtar stands by.
rem  create_zip_by_extension is its universal mode: .zip out, zip in.
rem ---------------------------------------------------------------------------
:make_zip
set "STG=%~1"
set "MEMBER=%~2"
set "ZOUT=%~3"
if exist "!ZOUT!" del /q "!ZOUT!" >nul 2>&1
powershell -NoProfile -Command "Compress-Archive -Path '!STG!\!MEMBER!' -DestinationPath '!ZOUT!' -Force" >nul 2>&1
if not exist "!ZOUT!" tar -a -cf "!ZOUT!" -C "!STG!" "!MEMBER!" 2>nul
if not exist "!ZOUT!" exit /b 1
exit /b 0

rem ---------------------------------------------------------------------------
rem  package_extras - shell completions and the manpage that ship inside every
rem  archive, generated with the host binary. A failure leaves them out.
rem ---------------------------------------------------------------------------
:package_extras
set "EXTRAS=%OUT%\extras"
if exist "%EXTRAS%" rd /s /q "%EXTRAS%"
mkdir "%EXTRAS%\completions" >nul 2>&1
mkdir "%EXTRAS%\manpages" >nul 2>&1
set "HOST_BIN=%OUT%\prime-windows-amd64.exe"
if /I "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "HOST_BIN=%OUT%\prime-windows-arm64.exe"
set "PRIME_CMD="!HOST_BIN!""
if not exist "!HOST_BIN!" set "PRIME_CMD=go run ."
for %%S in (bash zsh fish) do (
    !PRIME_CMD! completion %%S > "%EXTRAS%\completions\prime.%%S" 2>nul
    if errorlevel 1 goto package_extras_failed
)
!PRIME_CMD! man > "%EXTRAS%\manpages\prime.1" 2>nul
if errorlevel 1 goto package_extras_failed
powershell -NoProfile -Command "$i=[IO.File]::OpenRead('%EXTRAS%\manpages\prime.1'); $o=[IO.File]::Create('%EXTRAS%\manpages\prime.1.gz'); $g=New-Object IO.Compression.GZipStream($o,[IO.Compression.CompressionMode]::Compress); $i.CopyTo($g); $g.Close(); $i.Close()"
if errorlevel 1 goto package_extras_failed
del /q "%EXTRAS%\manpages\prime.1" >nul 2>&1
exit /b 0

:package_extras_failed
echo  WARNING: could not generate the completions and manpage, archives ship without them.
rd /s /q "%EXTRAS%" >nul 2>&1
exit /b 0

:add_readme
if exist "%ROOT%\README.md" if not exist "%~1\README.md" copy /y "%ROOT%\README.md" "%~1\" >nul
exit /b 0

rem ---------------------------------------------------------------------------
rem  pick_targets - the interactive target sub-menu.
rem
rem  Shown only when the caller did not pin the set on the command line
rem  (TARGETS_SET stays 0). The pick writes back to TARGETS, the same variable
rem  the build, package and verify steps all read, so one representation flows
rem  through every later step. q cancels out of the whole release.
rem ---------------------------------------------------------------------------
:pick_targets
if "!TARGETS_SET!"=="1" goto pick_targets_done
echo.
echo  Which targets ship in this release?
echo  ------------------------------------------------------------------
echo   1  All        Windows + Linux, amd64 + arm64
echo   2  Windows    Windows only (amd64 + arm64)
echo   3  Linux      Linux only (amd64 + arm64)
echo   4  Selective  tick the exact arches
echo   q  Cancel     stop the release, build nothing
echo  ------------------------------------------------------------------
set "PICK="
choice /c 1234q /n /m "  Pick: "
if errorlevel 5 goto pick_cancel
if errorlevel 4 goto pick_selective
if errorlevel 3 set "TARGETS=linux/amd64 linux/arm64" & set "TARGETS_SET=1" & goto pick_targets_done
if errorlevel 2 set "TARGETS=windows/amd64 windows/arm64" & set "TARGETS_SET=1" & goto pick_targets_done
if errorlevel 1 set "TARGETS=windows/amd64 windows/arm64 linux/amd64 linux/arm64" & set "TARGETS_SET=1" & goto pick_targets_done

:pick_selective
set "SEL_WAMD="
set "SEL_WARM="
set "SEL_LAMD="
set "SEL_LARM="
echo.
echo  Tick the arches to ship. An unticked arch ships nothing.
:selective_loop
echo.
echo   [!SEL_WAMD!]  1  windows/amd64
echo   [!SEL_WARM!]  2  windows/arm64
echo   [!SEL_LAMD!]  3  linux/amd64
echo   [!SEL_LARM!]  4  linux/arm64
echo.
rem choice /c 1234d maps: 1 -^> el 1, 2 -^> el 2, 3 -^> el 3, 4 -^> el 4, d -^> el 5.
rem Every toggle jumps to a label on its own: an if inside a parenthesized
rem block freezes its delayed references at parse time, so the toggle would
rem clear the variable it just set.
choice /c 1234d /n /m "  Toggle an arch, d to finish: "
if errorlevel 5 goto selective_finish
if errorlevel 4 goto sel_toggle_larm
if errorlevel 3 goto sel_toggle_lamd
if errorlevel 2 goto sel_toggle_warm
goto sel_toggle_wamd

:sel_toggle_wamd
if "!SEL_WAMD!"=="" ( set "SEL_WAMD=1" ) else ( set "SEL_WAMD=" )
goto selective_loop
:sel_toggle_warm
if "!SEL_WARM!"=="" ( set "SEL_WARM=1" ) else ( set "SEL_WARM=" )
goto selective_loop
:sel_toggle_lamd
if "!SEL_LAMD!"=="" ( set "SEL_LAMD=1" ) else ( set "SEL_LAMD=" )
goto selective_loop
:sel_toggle_larm
if "!SEL_LARM!"=="" ( set "SEL_LARM=1" ) else ( set "SEL_LARM=" )
goto selective_loop

:selective_finish
set "TARGETS="
if defined SEL_WAMD set "TARGETS=!TARGETS! windows/amd64"
if defined SEL_WARM set "TARGETS=!TARGETS! windows/arm64"
if defined SEL_LAMD set "TARGETS=!TARGETS! linux/amd64"
if defined SEL_LARM set "TARGETS=!TARGETS! linux/arm64"
if not defined TARGETS (
    echo.
    echo  No arch ticked - nothing to ship.
    goto pick_cancel
)
set "TARGETS_SET=1"
goto pick_targets_done

:pick_cancel
echo.
echo  Release cancelled. Nothing was built, tagged, or published.
exit /b 1

:pick_targets_done
exit /b 0

rem ---------------------------------------------------------------------------
rem  verify_assets - prove the published release carries every selected asset.
rem
rem  Reads the asset list back and names anything absent, so a build that
rem  quietly skipped an arch does not ship a release whose install script 404s.
rem  A missing asset is reported, not fatal.
rem ---------------------------------------------------------------------------
:verify_assets
set "VERSION_BARE=%VERSION%"
if /I "!VERSION_BARE:~0,1!"=="v" set "VERSION_BARE=!VERSION_BARE:~1!"
rem Every asset is built here and is on the page when :publish returns. The
rem Linux desktop packages come later from the Release workflow and are not
rem waited for.
set "POLL=0"
set "DESKTOP_ASSETS="
if "!DESKTOP_RELEASE!"=="1" set "DESKTOP_ASSETS=1"
echo.
echo  Verifying the assets on %TAG% ...
if "!POLL!"=="0" goto verify_report
:verify_wait
call :verify_fetch
set "MISSING_COUNT=0"
for %%T in (!TARGETS!) do (
    for /f "tokens=1,2 delims=/" %%P in ("%%T") do (
        set "WANT="
        set "FOUND=0"
        call :asset_name %%T
        findstr /i /c:"!WANT!" "%ASSET_LIST%" >nul 2>&1 && set "FOUND=1"
        if not "!FOUND!"=="1" set /a MISSING_COUNT+=1
    )
)
if defined DESKTOP_ASSETS (
    for /f %%C in ('powershell -NoProfile -ExecutionPolicy Bypass -File "%PRIME_RELEASE_HOME%verify-desktop-assets.ps1" -AssetList "%ASSET_LIST%" -Version "!VERSION_BARE!" -WindowsOnly') do set /a MISSING_COUNT+=%%C
)
if "!MISSING_COUNT!"=="0" goto verify_report
if "!POLL!"=="0" goto verify_report
set /a POLL-=1
echo  !MISSING_COUNT! asset^(s^) not on the page yet - the workflow is still building.
echo  Checking again in 30 seconds ^(!POLL! checks left^)...
timeout /t 30 /nobreak >nul
goto verify_wait

:verify_report
call :verify_fetch
if not exist "%ASSET_LIST%" (
    echo  WARNING: could not read the asset list for %TAG%.
    echo          Check it by hand:  gh release view %TAG%
    del /q "%ASSET_LIST%" >nul 2>&1
    exit /b 0
)
echo  ------------------------------------------------------------------
set "MISSING_COUNT=0"
for %%T in (!TARGETS!) do (
    for /f "tokens=1,2 delims=/" %%P in ("%%T") do (
        rem call resets errorlevel, so capture the findstr result into a
        rem flag before the next command can clobber it.
        set "WANT="
        set "FOUND=0"
        call :asset_name %%T
        findstr /i /c:"!WANT!" "%ASSET_LIST%" >nul 2>&1 && set "FOUND=1"
        if "!FOUND!"=="1" (
            echo   [ok]      !WANT!
        ) else (
            echo   [MISSING] !WANT!
            set /a MISSING_COUNT+=1
        )
    )
)
if defined DESKTOP_ASSETS (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%PRIME_RELEASE_HOME%verify-desktop-assets.ps1" -AssetList "%ASSET_LIST%" -Version "!VERSION_BARE!" -WindowsOnly -Report
    for /f %%C in ('powershell -NoProfile -ExecutionPolicy Bypass -File "%PRIME_RELEASE_HOME%verify-desktop-assets.ps1" -AssetList "%ASSET_LIST%" -Version "!VERSION_BARE!" -WindowsOnly') do set /a MISSING_COUNT+=%%C
)
del /q "%ASSET_LIST%" >nul 2>&1
echo  ------------------------------------------------------------------
if "!MISSING_COUNT!"=="0" (
    echo  All selected assets are present on %TAG%.
) else (
    echo  !MISSING_COUNT! asset^(s^) still not on the release page.
    echo  Re-run this script to upload them again, then check:
    echo    gh release view %TAG%
)
exit /b 0

rem ---------------------------------------------------------------------------
rem  asset_name <os/arch> - leave WANT holding the release asset name for that
rem  target. Mirrors the naming the install scripts and "prime update" look
rem  for: capitalized OS, x86_64 for amd64, zip on Windows, tar.gz on Linux.
rem  A subroutine so the inner for block stays flat: setting several
rem  variables off one token and reading them back only works at statement
rem  level with delayed expansion, and the per-arch mapping is reusable.
rem ---------------------------------------------------------------------------
:asset_name
set "OS_UP="
set "ARC_UP="
set "EXT=tar.gz"
set "WANT="
for /f "tokens=1,2 delims=/" %%P in ("%~1") do (
    set "ARC_UP=%%Q"
    if /I "%%P"=="windows" (
        set "OS_UP=Windows"
        set "EXT=zip"
    ) else (
        set "OS_UP=Linux"
    )
)
if /I "!ARC_UP!"=="amd64" set "ARC_UP=x86_64"
set "WANT=prime_!VERSION_BARE!_!OS_UP!_!ARC_UP!.!EXT!"
exit /b 0

rem ---------------------------------------------------------------------------
rem  verify_fetch - read the asset names of the release into %ASSET_LIST%.
rem  An empty or missing file reads as "nothing uploaded yet".
rem ---------------------------------------------------------------------------
:verify_fetch
set "ASSET_LIST=%OUT%\assets.txt"
del /q "%ASSET_LIST%" >nul 2>&1
gh release view "%TAG%" --json assets --jq ".assets[].name" 2>nul > "%ASSET_LIST%"
exit /b 0

rem ---------------------------------------------------------------------------
rem  publish - push the release commit and tag, create the GitHub release from
rem  the archives built here, upload the desktop feed, start the Linux desktop
rem  build. The Release workflow runs only on that dispatch, never on a push.
rem ---------------------------------------------------------------------------
:publish
call :print_header "Publish"

where gh >nul 2>&1 || ( echo gh not found & exit /b 1 )
gh auth status >nul 2>&1 || ( echo ERROR: gh is not authenticated. Run: gh auth login & exit /b 1 )

call :rel_branch
if not defined BRANCH ( echo ERROR: HEAD is detached, nothing to push & exit /b 1 )
echo  Pushing !BRANCH! ...
call scripts\git-remote.bat push origin "HEAD:refs/heads/!BRANCH!"
if errorlevel 1 ( echo ERROR: could not push !BRANCH!. Sync with origin and re-run. & exit /b 1 )

if "%TAG_EXISTS%"=="0" (
    echo  Tagging %TAG% at !SHA! ...
    git tag -a "%TAG%" -m "%TAG%" !SHA!
    if errorlevel 1 ( echo ERROR: could not create the tag & exit /b 1 )
    call scripts\git-remote.bat push origin "refs/tags/%TAG%"
    if errorlevel 1 (
        echo ERROR: could not push the tag. Delete it locally with: git tag -d %TAG%
        exit /b 1
    )
) else (
    call :current_sha
    if /I not "!TAG_SHA!"=="!SHA!" (
        echo ERROR: HEAD !SHA! no longer matches existing remote tag %TAG% at !TAG_SHA!.
        echo        Pass --version x.y.z to release a new tag.
        exit /b 1
    )
    echo  Tag %TAG% is already on the remote.
)

set "GH_ARGS="
if /I "%CMD%"=="draft" set "GH_ARGS=--draft"
gh release view "%TAG%" >nul 2>&1
if errorlevel 1 (
    echo.
    echo  Creating release %TAG% ...
    gh release create "%TAG%" --verify-tag --title "%TAG%" --notes-file "%NOTES%" !GH_ARGS!
) else (
    echo.
    echo  Release %TAG% exists, updating notes ...
    gh release edit "%TAG%" --notes-file "%NOTES%"
)
if errorlevel 1 (
    echo.
    echo ERROR: could not create or update release %TAG%.
    echo        Re-run this script to retry.
    exit /b 1
)

echo.
echo  Uploading local archives to %TAG% ...
for %%A in (!ASSETS!) do (
    call :upload_release_asset "%TAG%" "%%~A"
    if errorlevel 1 (
        echo.
        echo ERROR: could not upload %%~nxA to %TAG%.
        echo        Re-run this script to retry the upload.
        exit /b 1
    )
)

set "LINUX_DISPATCHED=0"
if "!DESKTOP_RELEASE!"=="1" (
    echo.
    echo  Uploading the Windows desktop setup and updater feed ...
    node "%ROOT%\desktop\scripts\publish-native-release.mjs" "%TAG%"
    if errorlevel 1 (
        echo ERROR: could not upload the desktop assets. Re-run to retry.
        exit /b 1
    )
    echo.
    echo  Starting the Linux desktop build on GitHub Actions ...
    gh workflow run Release --ref "!BRANCH!" -f "tag=%TAG%"
    if errorlevel 1 (
        echo  WARNING: could not start the Release workflow.
        echo           Start it by hand:  gh workflow run Release -f tag=%TAG%
    ) else (
        set "LINUX_DISPATCHED=1"
    )
)

call :print_footer
echo  Release: %TAG%
for /f "usebackq delims=" %%u in (`gh release view "%TAG%" --json url --jq .url 2^>nul`) do echo           %%u
echo.
echo  CLI archives and checksums: built here.
if "!DESKTOP_RELEASE!"=="1" echo  Desktop Windows signed setup and latest.json: built here.
if "!LINUX_DISPATCHED!"=="1" echo  Desktop Linux packages: Release workflow, about fifteen minutes. Watch: gh run watch
exit /b 0

:upload_release_asset
set "UP_TAG=%~1"
set "UP_FILE=%~2"
set "UP_NAME=%~nx2"
set "UP_TRY=0"
:upload_release_asset_retry
set /a UP_TRY+=1
echo    Uploading !UP_NAME! ^(attempt !UP_TRY!/3^)...
gh release upload "!UP_TAG!" --clobber "!UP_FILE!"
if not errorlevel 1 exit /b 0
if !UP_TRY! GEQ 3 exit /b 1
echo    Upload failed for !UP_NAME!, clearing partial asset and retrying...
gh release delete-asset "!UP_TAG!" "!UP_NAME!" --yes >nul 2>&1
timeout /t 3 /nobreak >nul 2>&1
goto upload_release_asset_retry

rem ---------------------------------------------------------------------------
rem ---------------------------------------------------------------------------
rem  write_notes - build the release notes from the commits since the last tag.
rem
rem  Delegated to PowerShell on purpose. Doing this in batch means accumulating
rem  subjects into a variable, and batch has no newline escape: "`n" is three
rem  literal characters, so every section came out as one enormous line. Worse,
rem a commit subject containing & | < > > would be parsed as a shell operator by
rem  echo and silently corrupt the file. One PowerShell pass does the grouping,
rem  the escaping and the writing.
rem ---------------------------------------------------------------------------
:write_notes
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\scripts\notes.ps1" ^
    -Repo "%ROOT%" -From "%LATEST_TAG%" -To "!SHA!" -Out "%NOTES%"
if errorlevel 1 (
    echo  WARNING: could not generate release notes, writing a placeholder.
    > "%NOTES%" echo ## Changes
    >>"%NOTES%" echo.
    >>"%NOTES%" echo Commit `!SHA!`.
)

if exist "%ROOT%\RELEASE_NOTES.md" (
    >>"%NOTES%" echo.
    type "%ROOT%\RELEASE_NOTES.md" >> "%NOTES%"
)
exit /b 0
rem ============================================================================
:usage_error
set "USAGE_EXIT=2"
goto usage_body

:usage
set "USAGE_EXIT=0"
:usage_body
echo.
echo Usage: scripts\release.bat [command] [options]
echo.
echo   no command   the whole thing: build everything, tag, publish
echo   menu         pick a single step from a list
echo   sync         pull the newest sources from origin into this tree
echo   build        build for this machine only
echo   run          build for this machine and launch it
echo   all          build every Windows and Linux target
echo   check        show the last release and the proposed version
echo   release      pick targets, build, auto-commit, tag, publish to
echo                GitHub, then verify the assets landed
echo   draft        same as release but leaves a draft for review
echo   clean        delete the output directory
echo.
echo   --ratio ^<f^>        fraction of the machine to build with (default 0.5)
echo   --jobs ^<n^>         exact job count, overrides --ratio
echo   --out ^<dir^>        output directory (default dist)
echo   --version ^<x.y.z^>  use this version instead of last release + 1
echo   --notes ^<file^>     release notes file
echo   --test             run the test suite before packaging (slow)
echo   --yes              skip the confirmation prompt
echo   --dry-run          print what would happen, touch nothing remote
echo   --skip-build       release: package what is already in the output
echo                      directory; run: launch it without compiling, and
echo                      without needing the Go toolchain
echo   --no-auto-commit   do not commit the tree before the release build
echo   --no-verify        skip the post-publish asset check
echo   --targets ^<tok^>... ship a chosen set: a platform name (windows, linux,
echo                      all) or exact arches (windows/amd64, linux/arm64).
echo                      Skips the target pick menu, which is otherwise
echo                      shown before a release starts.
echo   --no-desktop     ship the CLI only, without Prime Desktop
echo.
echo   Everything is built on this machine: CLI archives with completions and
echo   manpages, the signed Prime Desktop Windows setup and
echo   latest.json. Only the Linux desktop packages are built by the Release
echo   workflow, started after the publish. Signing key:
echo   %%USERPROFILE%%\.tauri\prime-updater.key, PRIME_UPDATER_KEY_FILE or
echo   TAURI_SIGNING_PRIVATE_KEY; password: prime-updater.password next to the
echo   key or TAURI_SIGNING_PRIVATE_KEY_PASSWORD.
echo.
popd
endlocal & exit /b %USAGE_EXIT%
