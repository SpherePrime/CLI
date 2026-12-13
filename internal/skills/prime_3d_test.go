package skills

import (
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestPrime3DBuiltin(t *testing.T) {
	t.Parallel()
	var modeler *Skill
	for _, skill := range DiscoverBuiltin() {
		if skill.Name == "prime-3d" {
			modeler = skill
		}
	}
	require.NotNil(t, modeler)
	require.Equal(t, "prime://skills/prime-3d/SKILL.md", modeler.SkillFilePath)
	require.Less(t, len(modeler.Instructions), 2400)
	xml := ToPromptXML([]*Skill{modeler})
	require.Contains(t, xml, "prime-3d")
	require.NotContains(t, xml, "guides/")
	guides, err := fs.Glob(builtinFS, "builtin/prime-3d/guides/*.md")
	require.NoError(t, err)
	require.NotEmpty(t, guides)
	require.Equal(t, len(guides), strings.Count(modeler.Instructions, "guides/"))
	root := t.TempDir()
	dir := filepath.Join(root, "prime-3d")
	require.NoError(t, os.MkdirAll(filepath.Join(dir, "guides"), 0o755))
	for _, file := range []string{materializedStampFile, "SKILL.md", "guides/blender.md"} {
		require.NoError(t, os.WriteFile(filepath.Join(dir, file), []byte("previous"), 0o644))
	}
	_, err = MaterializeBuiltin("prime-3d", root)
	require.NoError(t, err)
	for _, path := range append(guides, "builtin/prime-3d/SKILL.md", "builtin/prime-3d/scripts/vessel.py") {
		relative := strings.TrimPrefix(path, "builtin/prime-3d/")
		if strings.HasPrefix(relative, "guides/") {
			require.Contains(t, modeler.Instructions, relative)
		}
		want, err := builtinFS.ReadFile(path)
		require.NoError(t, err)
		got, err := os.ReadFile(filepath.Join(dir, relative))
		require.NoError(t, err)
		require.Equal(t, want, got)
	}
}
