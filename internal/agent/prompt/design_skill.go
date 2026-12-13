package prompt

import "github.com/SpherePrime/CLI/internal/skills"

func skillLocation(available []*skills.Skill, name string) string {
	for _, skill := range available {
		if skill.Name == name && !skill.DisableModelInvocation {
			return skill.SkillFilePath
		}
	}
	return ""
}
