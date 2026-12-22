package shell

import (
	"context"
	"fmt"
	"path/filepath"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/SpherePrime/CLI/internal/csync"
)

const (
	// MaxBackgroundJobs is the maximum number of concurrent background jobs allowed
	MaxBackgroundJobs = 50
	// CompletedJobRetentionMinutes is how long to keep completed jobs before auto-cleanup (8 hours)
	CompletedJobRetentionMinutes = 8 * 60
)

// BackgroundShell represents a shell running in the background.
type BackgroundShell struct {
	SessionID     string
	WorkspacePath string
	ID            string
	Command       string
	Description   string
	Shell         *Shell
	WorkingDir    string
	ctx           context.Context
	cancel        context.CancelFunc
	stdout        *syncBuffer
	stderr        *syncBuffer
	done          chan struct{}
	exitErr       error
	completedAt   atomic.Int64 // Unix timestamp when job completed (0 if still running)
	resultSeen    atomic.Bool
}

// BackgroundShellManager manages background shell instances.
type BackgroundShellManager struct {
	mu     sync.Mutex
	shells *csync.Map[string, *BackgroundShell]
}

var (
	backgroundManager     *BackgroundShellManager
	backgroundManagerOnce sync.Once
	idCounter             atomic.Uint64
)

// newBackgroundShellManager creates a new BackgroundShellManager instance.
func newBackgroundShellManager() *BackgroundShellManager {
	return &BackgroundShellManager{
		shells: csync.NewMap[string, *BackgroundShell](),
	}
}

// GetBackgroundShellManager returns the singleton background shell manager.
func GetBackgroundShellManager() *BackgroundShellManager {
	backgroundManagerOnce.Do(func() {
		backgroundManager = newBackgroundShellManager()
	})
	return backgroundManager
}

// Start creates and starts a new background shell with the given command.
func (m *BackgroundShellManager) Start(ctx context.Context, workingDir string, blockFuncs []BlockFunc, command string, description string, ownership ...BackgroundOwnership) (*BackgroundShell, error) {
	m.mu.Lock()
	running := 0
	for shell := range m.shells.Seq() {
		if !shell.IsDone() {
			running++
		}
	}
	if running >= MaxBackgroundJobs {
		m.mu.Unlock()
		return nil, fmt.Errorf("maximum number of background jobs (%d) reached. Please terminate or wait for some jobs to complete", MaxBackgroundJobs)
	}

	id := fmt.Sprintf("%03X", idCounter.Add(1))

	shell := NewShell(&Options{
		WorkingDir: workingDir,
		BlockFuncs: blockFuncs,
	})

	shellCtx, cancel := context.WithCancel(ctx)

	bgShell := &BackgroundShell{
		ID:          id,
		Command:     command,
		Description: description,
		WorkingDir:  workingDir,
		Shell:       shell,
		ctx:         shellCtx,
		cancel:      cancel,
		stdout:      &syncBuffer{},
		stderr:      &syncBuffer{},
		done:        make(chan struct{}),
	}
	bgShell.WorkspacePath = workingDir
	if len(ownership) > 0 {
		bgShell.SessionID = ownership[0].SessionID
		if ownership[0].WorkspacePath != "" {
			bgShell.WorkspacePath = ownership[0].WorkspacePath
		}
	}

	m.shells.Set(id, bgShell)
	m.mu.Unlock()

	go func() {
		defer close(bgShell.done)
		defer cancel()

		err := shell.ExecStream(shellCtx, command, bgShell.stdout, bgShell.stderr)

		bgShell.exitErr = err
		bgShell.completedAt.Store(time.Now().Unix())
	}()

	return bgShell, nil
}

// Get retrieves a background shell by ID.
func (m *BackgroundShellManager) Get(id string) (*BackgroundShell, bool) {
	return m.shells.Get(id)
}

// Remove removes a background shell from the manager without terminating it.
// This is useful when a shell has already completed and you just want to clean up tracking.
func (m *BackgroundShellManager) Remove(id string) error {
	_, ok := m.shells.Take(id)
	if !ok {
		return fmt.Errorf("background shell not found: %s", id)
	}
	return nil
}

// Kill terminates a background shell by ID. The cancel is issued but the
// caller does not block on the OS process exiting: on Windows the process
// group can hold pipes via grandchildren, so waiting on done can deadlock
// the agent tool call. The shell is removed from the map immediately; the
// background goroutine that closes done is still allowed to finish on its
// own.
func (m *BackgroundShellManager) Kill(id string) error {
	shell, ok := m.shells.Take(id)
	if !ok {
		return fmt.Errorf("background shell not found: %s", id)
	}

	shell.cancel()
	return nil
}

// BackgroundShellInfo contains information about a background shell.
type BackgroundShellInfo struct {
	ID          string
	Command     string
	Description string
}

// List returns all background shell IDs.
func (m *BackgroundShellManager) List() []string {
	ids := make([]string, 0, m.shells.Len())
	for id := range m.shells.Seq2() {
		ids = append(ids, id)
	}
	return ids
}

func (m *BackgroundShellManager) StopSession(sessionID string) {
	for _, job := range m.RunningForSession(sessionID) {
		job.MarkResultSeen()
		job.cancel()
	}
}

func (m *BackgroundShellManager) RunningForSession(sessionID string) []*BackgroundShell {
	if sessionID == "" {
		return nil
	}
	var running []*BackgroundShell
	for s := range m.shells.Seq() {
		if s.SessionID == sessionID && !s.IsDone() {
			running = append(running, s)
		}
	}
	return running
}

// Cleanup removes completed jobs that have been finished for more than the retention period
func (m *BackgroundShellManager) Cleanup() int {
	now := time.Now().Unix()
	retentionSeconds := int64(CompletedJobRetentionMinutes * 60)

	var toRemove []string
	for shell := range m.shells.Seq() {
		completedAt := shell.completedAt.Load()
		if completedAt > 0 && now-completedAt > retentionSeconds {
			toRemove = append(toRemove, shell.ID)
		}
	}

	for _, id := range toRemove {
		m.Remove(id)
	}

	return len(toRemove)
}

// KillAll terminates all background shells. The provided context bounds how
// long the function waits for each shell to exit.
func (m *BackgroundShellManager) KillAll(ctx context.Context) {
	shells := slices.Collect(m.shells.Seq())
	m.shells.Reset(map[string]*BackgroundShell{})

	var wg sync.WaitGroup
	for _, shell := range shells {
		wg.Go(func() {
			shell.cancel()
			select {
			case <-shell.done:
			case <-ctx.Done():
			}
		})
	}
	wg.Wait()
}

func (m *BackgroundShellManager) KillByWorkspace(ctx context.Context, workspacePath string) {
	if workspacePath == "" {
		return
	}
	target := filepath.Clean(workspacePath)
	var matching []*BackgroundShell
	for id, s := range m.shells.Seq2() {
		if s.WorkspacePath != "" && filepath.Clean(s.WorkspacePath) == target {
			if taken, ok := m.shells.Take(id); ok {
				matching = append(matching, taken)
			}
		}
	}

	var wg sync.WaitGroup
	for _, s := range matching {
		wg.Go(func() {
			s.cancel()
			select {
			case <-s.done:
			case <-ctx.Done():
			}
		})
	}
	wg.Wait()
}

// GetOutput returns the current output of a background shell.
func (bs *BackgroundShell) GetOutput() (stdout string, stderr string, done bool, err error) {
	select {
	case <-bs.done:
		return bs.stdout.String(), bs.stderr.String(), true, bs.exitErr
	default:
		return bs.stdout.String(), bs.stderr.String(), false, nil
	}
}

// MarkResultSeen records that the agent has already read the job's final
// output, so no wake-up is needed for it.
func (bs *BackgroundShell) MarkResultSeen() {
	bs.resultSeen.Store(true)
}

// ResultSeen reports whether the agent has already read the job's final output.
func (bs *BackgroundShell) ResultSeen() bool {
	return bs.resultSeen.Load()
}

// IsDone checks if the background shell has finished execution.
func (bs *BackgroundShell) IsDone() bool {
	select {
	case <-bs.done:
		return true
	default:
		return false
	}
}

// Wait blocks until the background shell completes.
func (bs *BackgroundShell) Wait() {
	<-bs.done
}

// Done returns a channel that is closed when the background shell exits.
func (bs *BackgroundShell) Done() <-chan struct{} {
	return bs.done
}

func (bs *BackgroundShell) WaitContext(ctx context.Context) bool {
	select {
	case <-bs.done:
		return true
	case <-ctx.Done():
		return false
	}
}
