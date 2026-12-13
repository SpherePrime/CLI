package prompt

import (
	"testing"

	"github.com/SpherePrime/CLI/internal/skills"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestDesignSkillLocation(t *testing.T) {
	for _, name := range []string{"prime-designer", "prime-3d"} {
		t.Run(name, func(t *testing.T) {
			skill := &skills.Skill{Name: name, SkillFilePath: "prime://skills/" + name + "/SKILL.md"}
			available := []*skills.Skill{{Name: "jq"}, skill}
			require.Equal(t, skill.SkillFilePath, skillLocation(available, name))
			require.Empty(t, skillLocation(available[:1], name))
			skill.DisableModelInvocation = true
			require.Empty(t, skillLocation(available, name))
		})
	}
}
