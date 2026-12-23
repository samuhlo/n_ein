package brand

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPaletteMatchesBrandJSON(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "brand.json"))
	if err != nil {
		t.Fatal(err)
	}
	var brand struct {
		Colors map[string]string `json:"colors"`
	}
	if err := json.Unmarshal(data, &brand); err != nil {
		t.Fatal(err)
	}
	for name, value := range map[string]string{"carbon": Carbon, "concrete": Concrete, "yellow": Yellow} {
		if !strings.EqualFold(brand.Colors[name], value) {
			t.Fatalf("%s: brand.json %s, Go %s", name, brand.Colors[name], value)
		}
	}
}

func TestMarkSettlesOnWordmark(t *testing.T) {
	mono := Painter{}
	if small := mono.Small(IntroSeconds); strings.TrimSpace(small[1]) != "n   _   e   i   n" {
		t.Fatalf("marca pequeña: %q", small[1])
	}
	if strings.Join(mono.Small(0), "") != "" {
		t.Fatal("en t=0 no debería haber palas")
	}
}

func TestColorOnlyWhenPainterAllows(t *testing.T) {
	if strings.Contains(strings.Join(Painter{}.Small(IntroSeconds), ""), "\x1b[") {
		t.Fatal("el monocromo emite ANSI")
	}
	colored := Painter{Color: true}
	if !strings.Contains(colored.Fg(Yellow, "_"), "38;2;255;202;64") {
		t.Fatal("acento sin color de brand")
	}
	if !strings.Contains(strings.Join(colored.Small(IntroSeconds), ""), "48;2;26;26;26") {
		t.Fatal("las palas no pintan su fondo")
	}
}
