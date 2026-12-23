// Run from the checkout with: go test -v examples/replay_test.go
package replay

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"os/exec"
	"reflect"
	"strings"
	"testing"
)

// encoding/json decodes each base64 string into its own []byte.
func emitted(t *testing.T, plan string) [][]byte {
	t.Helper()
	out, err := exec.Command("node", "../bin/cli.js", "emit", "--fixture", "delta", "--case", plan).Output()
	if err != nil {
		t.Fatal(err)
	}
	var record struct {
		Case   string
		Chunks [][]byte
	}
	if err := json.Unmarshal(out, &record); err != nil {
		t.Fatal(err)
	}
	if record.Case != plan || len(record.Chunks) == 0 {
		t.Fatalf("unexpected replay for %s", plan)
	}
	return record.Chunks
}

// A single Read can return fewer bytes, but never crosses an emitted cut.
func reader(chunks [][]byte) io.Reader {
	parts := make([]io.Reader, len(chunks))
	for i, chunk := range chunks {
		parts[i] = bytes.NewReader(chunk)
	}
	return io.MultiReader(parts...)
}

// Only the data fields of the synthetic delta fixture. Replace this with
// your reader to test the same boundaries in your application.
func readData(r io.Reader) ([]string, error) {
	var events, lines []string
	scan := bufio.NewScanner(r)
	for scan.Scan() {
		line := scan.Text()
		if value, ok := strings.CutPrefix(line, "data:"); ok {
			lines = append(lines, strings.TrimPrefix(value, " "))
		} else if line == "" && len(lines) > 0 {
			events = append(events, strings.Join(lines, "\n"))
			lines = nil
		}
	}
	return events, scan.Err()
}

func TestDelta(t *testing.T) {
	all := []string{`{"text":"ação 🧩 读"}`, "{\"text\":\n\"fim\"}", "[DONE]"}
	for _, tc := range []struct {
		plan string
		want int
	}{
		{"prefix:122@split:52", 1}, // complete JSON, missing the blank line
		{"prefix:124@split:52", 2}, // same JSON, blank line present
		{"split:52", 3},
		{"byte", 3},
	} {
		t.Run(tc.plan, func(t *testing.T) {
			got, err := readData(reader(emitted(t, tc.plan)))
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, all[:tc.want]) {
				t.Fatalf("got %q, want %q", got, all[:tc.want])
			}
		})
	}
}

func TestReadBoundary(t *testing.T) {
	r := reader(emitted(t, "split:52"))
	buf := make([]byte, 4096)
	n, err := r.Read(buf)
	if err != nil || n != 52 || buf[n-1] != 0xc3 {
		t.Fatal("first read must end inside ç")
	}
	n, err = r.Read(buf)
	if err != nil || n == 0 || buf[0] != 0xa7 {
		t.Fatal("second read must start with the rest of ç")
	}
}
