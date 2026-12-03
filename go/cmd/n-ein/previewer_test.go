package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPreviewerEntryOpensReviewedHeadAndProposesTheRest(t *testing.T) {
	session, head, old := "s", "b", "a"
	cases := []struct {
		name   string
		status previewerStatus
		ok     bool
		note   string
		action string
	}{
		{"sin revisor", previewerStatus{}, false, "no disponible", ""},
		{"rama nueva", previewerStatus{Head: head, Reviewable: true}, true, "revisar la rama", "previewer:review"},
		{"solo fallidas", previewerStatus{Head: head, Reviewable: true, Session: &session}, true, "revisar la rama", "previewer:review"},
		{"sin cambios", previewerStatus{Head: head}, true, "sin cambios propios", ""},
		{"head nuevo", previewerStatus{Head: head, Reviewable: true, Session: &session, Reviewed: &old}, true, "volver a revisar", "previewer:review"},
		{"revisada", previewerStatus{Head: head, Reviewable: true, Session: &session, Reviewed: &head, Current: 2}, true, "2 vigentes", "previewer:open"},
		{"limpia", previewerStatus{Head: head, Reviewable: true, Session: &session, Reviewed: &head}, true, "sin hallazgos", "previewer:open"},
	}
	for _, item := range cases {
		got := previewerItem(item.status, item.ok)
		if got.label != "Revisor" || got.key != "r" || got.note != item.note || got.action != item.action {
			t.Fatalf("%s: %#v", item.name, got)
		}
	}
}

func TestPreviewerStatusComesFromThePackageEntry(t *testing.T) {
	root := t.TempDir()
	if _, ok := readPreviewer(root, root); ok {
		t.Fatal("sin bin/n-ein-previewer no hay revisor")
	}
	write(t, filepath.Join(root, "bin", "n-ein-previewer"), "#!/bin/sh\n[ \"$1\" = status ] || exit 64\necho '{\"head\":\"b\",\"reviewable\":true,\"session\":\"s\",\"reviewed\":\"b\",\"current\":1}'\n")
	if err := os.Chmod(filepath.Join(root, "bin", "n-ein-previewer"), 0o755); err != nil {
		t.Fatal(err)
	}
	status, ok := readPreviewer(root, root)
	if !ok || previewerItem(status, ok).note != "1 vigente" {
		t.Fatalf("estado del revisor: %#v %v", status, ok)
	}
}

func TestOpenAcceptsOnlyAChainNameAndOnce(t *testing.T) {
	for _, item := range []struct {
		args  []string
		chain string
		once  bool
		ok    bool
	}{
		{nil, "", false, true}, {[]string{"open"}, "", false, true}, {[]string{"open", "--chain", "serie"}, "serie", false, true},
		{[]string{"--chain", "serie", "--once"}, "serie", true, true}, {[]string{"--once"}, "", true, true},
		{[]string{"open", "--chain"}, "", false, false}, {[]string{"open", "--json"}, "", false, false}, {[]string{"--once", "--once"}, "", false, false},
	} {
		chain, once, err := openArgs(item.args)
		if chain != item.chain || once != item.once || (err == nil) != item.ok {
			t.Fatalf("%v: %q %v %v", item.args, chain, once, err)
		}
	}
}

func TestOptionsAloneOpenTheReviewerAndVerbsGoToTypeScript(t *testing.T) {
	for _, args := range [][]string{nil, {"open"}, {"--chain", "serie"}, {"--once"}} {
		if !opensReviewer(args) {
			t.Fatalf("%v abre el revisor", args)
		}
	}
	for _, args := range [][]string{{"review"}, {"handoff"}, {"chain", "--file", "x"}, {"status"}} {
		if opensReviewer(args) {
			t.Fatalf("%v es un verbo de bin/n-ein-previewer", args)
		}
	}
}
