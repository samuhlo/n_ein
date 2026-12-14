package tail

import "testing"

func TestBufferKeepsOnlyTheEnd(t *testing.T) {
	b := &Buffer{Limit: 8}
	for _, chunk := range []string{"principio ", "medio ", "final"} {
		if n, err := b.Write([]byte(chunk)); n != len(chunk) || err != nil {
			t.Fatalf("Write(%q) = %d, %v", chunk, n, err)
		}
	}
	if got := b.String(); got != "io final" {
		t.Fatalf("final guardado: %q", got)
	}
}
