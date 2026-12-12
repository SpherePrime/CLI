package account

import (
	"context"
	"os/exec"
	"strings"
	"time"
)

func init() { readMachineID = macMachineID }

func macMachineID() string {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	data, err := exec.CommandContext(ctx, "/usr/sbin/ioreg", "-rd1", "-c", "IOPlatformExpertDevice").Output()
	if err != nil {
		return ""
	}
	for line := range strings.SplitSeq(string(data), "\n") {
		if _, value, ok := strings.Cut(line, `"IOPlatformUUID" = `); ok {
			return strings.Trim(strings.TrimSpace(value), `"`)
		}
	}
	return ""
}
