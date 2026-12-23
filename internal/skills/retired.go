package skills

import (
	"log/slog"
	"os"
	"path/filepath"
)

func CleanupRetiredBuiltins(dataDir string) {
	root := filepath.Join(dataDir, "builtin-skills")
	info, err := os.Lstat(root)
	if err != nil || !info.IsDir() {
		return
	}
	for _, name := range []string{"prime-designer", "prime-3d"} {
		dir := filepath.Join(root, name)
		info, err := os.Lstat(dir)
		if err != nil || !info.IsDir() || !isMaterializedBuiltin(dir) {
			continue
		}
		if err := os.RemoveAll(dir); err != nil {
			slog.Warn("Failed to clean retired builtin skill", "path", dir, "error", err)
		}
	}
}
