package account

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"sync"
)

const (
	errDeviceUnavailable = "Не удалось определить этот компьютер. Вход невозможен."
	errDeviceConflict    = "Этот компьютер уже привязан к другому аккаунту. Войдите в привязанный аккаунт."
)

var readMachineID = func() string { return "" }
var currentDevice = sync.OnceValue(func() string { return deviceHash(readMachineID()) })

func deviceHash(raw string) string {
	id := strings.ToLower(strings.TrimSpace(raw))
	if len(id) == 36 && id[8] == '-' && id[13] == '-' && id[18] == '-' && id[23] == '-' {
		id = strings.ReplaceAll(id, "-", "")
	}
	if len(id) != 32 || id == strings.Repeat("0", 32) || id == strings.Repeat("f", 32) {
		return ""
	}
	if _, err := hex.DecodeString(id); err != nil {
		return ""
	}
	sum := sha256.Sum256([]byte("SpherePrime/CLI:device:v1\x00" + id))
	return hex.EncodeToString(sum[:])
}
