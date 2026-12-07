package wxcompat

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const sampleConfig = `{
  "featureSwitch": {
    "handleFinder": true,
    "handleFinderLive": false
  },
  "msgAppIdWhiteList": [
    {
      "appId": "wxalite851bf49c303e15d4a6141018f8696aea",
      "minWechatVersion": {
        "Mac": "0xf2640300",
        "Windows": "0xf2540300"
      }
    }
  ]
}
`

func writeSample(t *testing.T, root, user, version, content string) string {
	t.Helper()
	dir := filepath.Join(root, "radium", "users", user, "xworker", "liteapp", "local", "packages", "ilinkres_uzhblidb", "engineConfig", version, "dist")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(dir, "engineConfig.json")
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestDiscoverFindsAllUsersAndVersions(t *testing.T) {
	root := t.TempDir()
	a := writeSample(t, root, "u1", "15", sampleConfig)
	b := writeSample(t, root, "u2", "16", sampleConfig)
	got, err := Discover(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0] != a || got[1] != b {
		t.Fatalf("unexpected discovery: %v", got)
	}
	// explicit file path
	if got, _ := Discover(a); len(got) != 1 || got[0] != a {
		t.Fatalf("explicit file: %v", got)
	}
	// single user dir
	if got, _ := Discover(filepath.Join(root, "radium", "users", "u2")); len(got) != 1 || got[0] != b {
		t.Fatalf("user dir: %v", got)
	}
}

func TestDiscoverEmpty(t *testing.T) {
	if _, err := Discover(t.TempDir()); err == nil {
		t.Fatal("expected error for empty dir")
	}
}

func TestApplyPatchesOnlyTheSwitchAndBacksUp(t *testing.T) {
	root := t.TempDir()
	p := writeSample(t, root, "u1", "15", sampleConfig)

	states := Apply([]string{p})
	if len(states) != 1 || states[0].Err != nil || !states[0].Changed || !states[0].Compatible() {
		t.Fatalf("apply: %+v", states)
	}
	data, _ := os.ReadFile(p)
	want := strings.Replace(sampleConfig, `"handleFinder": true`, `"handleFinder": false`, 1)
	if string(data) != want {
		t.Fatalf("file changed beyond the switch:\n%s", data)
	}
	bak, err := os.ReadFile(p + BackupSuffix)
	if err != nil || string(bak) != sampleConfig {
		t.Fatalf("backup missing or wrong: %v", err)
	}

	// idempotent; backup keeps original
	states = Apply([]string{p})
	if states[0].Changed || states[0].Err != nil {
		t.Fatalf("second apply should be no-op: %+v", states[0])
	}
}

func TestApplyKeepsFirstBackupWhenWeChatResetsSwitch(t *testing.T) {
	root := t.TempDir()
	p := writeSample(t, root, "u1", "15", sampleConfig)
	Apply([]string{p})
	// WeChat rewrites the file with an extra key and handleFinder=true
	reset := strings.Replace(sampleConfig, `"handleFinderLive": false`, `"handleFinderLive": false, "newKey": 1`, 1)
	os.WriteFile(p, []byte(reset), 0o644)

	st := Apply([]string{p})[0]
	if !st.Changed || st.Err != nil {
		t.Fatalf("re-apply: %+v", st)
	}
	bak, _ := os.ReadFile(p + BackupSuffix)
	if string(bak) != sampleConfig {
		t.Fatal("original backup was overwritten")
	}
	data, _ := os.ReadFile(p)
	if !strings.Contains(string(data), `"newKey": 1`) {
		t.Fatal("new WeChat setting lost")
	}
}

func TestRestore(t *testing.T) {
	root := t.TempDir()
	p := writeSample(t, root, "u1", "15", sampleConfig)
	Apply([]string{p})

	st := Restore([]string{p})[0]
	if st.Err != nil || !st.Changed || st.HasBackup {
		t.Fatalf("restore: %+v", st)
	}
	data, _ := os.ReadFile(p)
	if string(data) != sampleConfig {
		t.Fatalf("restore mismatch:\n%s", data)
	}
	if fileExists(p + BackupSuffix) {
		t.Fatal("backup should be removed")
	}
	// no backup -> no-op
	if st := Restore([]string{p})[0]; st.Changed || st.Err != nil {
		t.Fatalf("restore without backup: %+v", st)
	}
}

func TestMissingSwitchAndInvalidJSONAreLeftAlone(t *testing.T) {
	root := t.TempDir()
	noKey := writeSample(t, root, "u1", "15", `{"featureSwitch":{"other":true}}`)
	bad := writeSample(t, root, "u2", "15", `{not json`)
	states := Apply([]string{noKey, bad})
	if states[0].Changed || states[0].HandleFinder != nil || states[0].Err != nil {
		t.Fatalf("missing key: %+v", states[0])
	}
	if states[1].Err == nil || states[1].Changed {
		t.Fatalf("invalid json: %+v", states[1])
	}
	if fileExists(noKey+BackupSuffix) || fileExists(bad+BackupSuffix) {
		t.Fatal("no backup expected for untouched files")
	}
}

func TestBOMAndCompactJSON(t *testing.T) {
	root := t.TempDir()
	p := writeSample(t, root, "u1", "15", "\ufeff{\"featureSwitch\":{\"handleFinder\":true}}")
	st := Apply([]string{p})[0]
	if st.Err != nil || !st.Compatible() {
		t.Fatalf("bom: %+v", st)
	}
	data, _ := os.ReadFile(p)
	if string(data) != "\ufeff{\"featureSwitch\":{\"handleFinder\":false}}" {
		t.Fatalf("got %q", data)
	}
}

func TestNormalizeMode(t *testing.T) {
	cases := map[string]string{"": ModeOff, "OFF": ModeOff, " web ": ModeWeb, "on": ModeWeb, "status": ModeStatus, "restore": ModeRestore}
	for in, want := range cases {
		if got, err := NormalizeMode(in); err != nil || got != want {
			t.Errorf("%q -> %q, %v", in, got, err)
		}
	}
	if _, err := NormalizeMode("bogus"); err == nil {
		t.Error("expected error")
	}
}
