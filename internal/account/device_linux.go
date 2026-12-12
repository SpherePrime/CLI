package account

import "os"

func init() { readMachineID = linuxMachineID }

func linuxMachineID() string {
	data, err := os.ReadFile("/etc/machine-id")
	if os.IsNotExist(err) {
		data, err = os.ReadFile("/var/lib/dbus/machine-id")
	}
	if err != nil {
		return ""
	}
	return string(data)
}
