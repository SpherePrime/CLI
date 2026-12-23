package skills

import (
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestRetiredSkillsNotBundled(t *testing.T) {
	for _, name := range []string{"prime-designer", "prime-3d"} {
		_, err := fs.Stat(builtinFS, "builtin/"+name)
		require.ErrorIs(t, err, fs.ErrNotExist)
		_, err = MaterializeBuiltin(name, t.TempDir())
		require.Error(t, err)
	}
}

func TestRetiredSkillCacheCleanup(t *testing.T) {
	data := t.TempDir()
	cache := filepath.Join(data, "builtin-skills")
	for _, name := range []string{"prime-designer", "prime-3d", "prime-gamedev", "browser"} {
		dir := filepath.Join(cache, name)
		require.NoError(t, os.MkdirAll(dir, 0o755))
		require.NoError(t, os.WriteFile(filepath.Join(dir, materializedStampFile), []byte("previous"), 0o644))
	}
	CleanupRetiredBuiltins(data)
	for _, name := range []string{"prime-designer", "prime-3d"} {
		dir := filepath.Join(cache, name)
		require.NoDirExists(t, dir)
		require.NoError(t, os.Mkdir(dir, 0o755))
		require.NoError(t, os.WriteFile(filepath.Join(dir, SkillFileName), []byte("personal"), 0o644))
		CleanupRetiredBuiltins(data)
		require.FileExists(t, filepath.Join(dir, SkillFileName))
	}
	for _, name := range []string{"prime-gamedev", "browser"} {
		require.FileExists(t, filepath.Join(cache, name, materializedStampFile))
	}
}
