package tui

// =============================================================================
// [UI] RESALTADO DE CÓDIGO
// Lo justo para que un bloque de código o un fichero se lean de un vistazo:
// comentarios, cadenas, números, palabras clave y tipos, con los colores del
// tema ein de Pi. No es un analizador: va línea a línea y por familias de
// lenguaje (comentario con //, con # o con --). Un lenguaje que no conoce, o
// un bloque sin lenguaje, se deja como está.
// =============================================================================

import (
	"path/filepath"
	"strings"
	"unicode"

	"n_ein/internal/brand"
)

// syntax es lo que distingue a una familia de lenguajes.
type syntax struct {
	line     []string
	open     string
	shut     string
	quotes   string
	keywords map[string]bool
	types    map[string]bool
	// fold compara las palabras clave sin distinguir mayúsculas, como SQL.
	fold bool
}

func wordSet(list string) map[string]bool {
	set := map[string]bool{}
	for _, word := range strings.Fields(list) {
		set[word] = true
	}
	return set
}

var (
	curly = &syntax{
		line: []string{"//"}, open: "/*", shut: "*/", quotes: "\"'`",
		keywords: wordSet(`func function return if else for while do switch case default break continue range go defer
			select chan map var let const type struct interface class enum extends implements import export from package
			new delete try catch finally throw throws async await yield static public private protected readonly abstract
			fn impl trait match pub use mod mut ref self this super in of typeof instanceof as is void null nil undefined
			true false where loop unsafe namespace using template operator sizeof goto fallthrough`),
		types: wordSet(`string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 float32 float64 bool byte rune error
			any number boolean object never unknown symbol bigint char short long double float usize isize i8 i16 i32 i64 u8
			u16 u32 u64 f32 f64 str String Vec Option Result Promise Array Record`),
	}
	hash = &syntax{
		line: []string{"#"}, quotes: "\"'",
		keywords: wordSet(`def class return if elif else for while import from as with try except finally raise lambda yield
			pass None True False and or not in is async await global nonlocal del assert break continue then fi do done
			case esac function local export unset exit set end begin module require true false null yes no`),
		types: wordSet(`int str float bool list dict tuple set bytes object`),
	}
	dashed = &syntax{
		line: []string{"--"}, quotes: "\"'", fold: true,
		keywords: wordSet(`select from where insert into values update set delete join inner left right outer full on as and or
			not null is in like between group by order having limit offset union all distinct create alter drop table index
			view primary key foreign references default constraint unique check begin commit rollback case when then else end
			exists returning with function local return if elseif for while do repeat until nil true false`),
		types: wordSet(`integer int bigint smallint text varchar char boolean bool date timestamp timestamptz numeric decimal real
			json jsonb uuid serial bytea`),
	}
	languages = map[string]*syntax{}
)

func init() {
	for names, family := range map[string]*syntax{
		`go golang ts tsx typescript js jsx javascript mjs cjs java c h cpp cc hpp cs rust rs swift kotlin kt kts
		 css scss less php dart zig json jsonc json5 proto graphql gql scala groovy vue svelte`: curly,
		`py python sh bash zsh fish shell yaml yml toml rb ruby dockerfile makefile mk env ini conf nix r pl perl
		 tf hcl gitignore`: hash,
		`sql psql lua hs haskell`: dashed,
	} {
		for _, name := range strings.Fields(names) {
			languages[name] = family
		}
	}
}

// languageOf busca la familia por la etiqueta de un bloque (```go) o por el nombre de un fichero.
func languageOf(name string) *syntax {
	name = strings.ToLower(strings.TrimSpace(name))
	if family, ok := languages[name]; ok {
		return family
	}
	base := filepath.Base(name)
	if family, ok := languages[base]; ok {
		return family
	}
	return languages[strings.TrimPrefix(filepath.Ext(base), ".")]
}

func identStart(r rune) bool { return r == '_' || unicode.IsLetter(r) }
func identPart(r rune) bool  { return identStart(r) || unicode.IsDigit(r) }

// highlight pinta una línea de código. inBlock dice, y recuerda para la línea siguiente, si se
// está dentro de un comentario de bloque.
func (m Model) highlight(lang *syntax, line string, inBlock *bool) string {
	p := m.p
	if lang == nil || !p.Color {
		return p.Fg(brand.Concrete, line)
	}
	var out strings.Builder
	runes := []rune(line)
	rest := func(at int) string { return string(runes[at:]) }
	for at := 0; at < len(runes); {
		r := runes[at]
		switch {
		case *inBlock:
			end := strings.Index(rest(at), lang.shut)
			if end < 0 {
				out.WriteString(p.Fg(brand.SyntaxComment, rest(at)))
				return out.String()
			}
			size := len([]rune(rest(at)[:end+len(lang.shut)]))
			out.WriteString(p.Fg(brand.SyntaxComment, string(runes[at:at+size])))
			at, *inBlock = at+size, false
		case lang.open != "" && strings.HasPrefix(rest(at), lang.open):
			*inBlock = true
		case lineComment(lang, runes, at):
			out.WriteString(p.Fg(brand.SyntaxComment, rest(at)))
			return out.String()
		case strings.ContainsRune(lang.quotes, r):
			end := at + 1
			for end < len(runes) && runes[end] != r {
				if runes[end] == '\\' {
					end++
				}
				end++
			}
			end = min(end+1, len(runes))
			out.WriteString(p.Fg(brand.Added, string(runes[at:end])))
			at = end
		case unicode.IsDigit(r):
			end := at
			for end < len(runes) && (identPart(runes[end]) || runes[end] == '.') {
				end++
			}
			out.WriteString(p.Fg(brand.YellowDim, string(runes[at:end])))
			at = end
		case identStart(r):
			end := at
			for end < len(runes) && identPart(runes[end]) {
				end++
			}
			word := string(runes[at:end])
			key := word
			if lang.fold {
				key = strings.ToLower(word)
			}
			switch {
			case lang.keywords[key]:
				out.WriteString(p.Fg(brand.Yellow, word))
			case lang.types[key]:
				out.WriteString(p.Fg(brand.SyntaxType, word))
			default:
				out.WriteString(p.Fg(brand.Concrete, word))
			}
			at = end
		case unicode.IsSpace(r):
			out.WriteRune(r)
			at++
		default:
			out.WriteString(p.Fg(brand.SyntaxPunct, string(r)))
			at++
		}
	}
	return out.String()
}

// lineComment dice si en at empieza un comentario hasta el final de la línea. Un `#` pegado a
// otra cosa no lo es: `$#`, un color, el ancla de una URL.
func lineComment(lang *syntax, runes []rune, at int) bool {
	for _, mark := range lang.line {
		if !strings.HasPrefix(string(runes[at:]), mark) {
			continue
		}
		if mark == "#" && at > 0 && !unicode.IsSpace(runes[at-1]) {
			continue
		}
		return true
	}
	return false
}

// diffLine pinta una línea de un diff por su primer signo: lo añadido, lo quitado y el contexto.
func (m Model) diffLine(line string) string {
	p := m.p
	switch {
	case strings.HasPrefix(line, "+++"), strings.HasPrefix(line, "---"):
		return p.Fg(brand.Muted, line)
	case strings.HasPrefix(line, "@@"):
		return p.Fg(brand.Faint, line)
	case strings.HasPrefix(line, "+"):
		return p.Fg(brand.Added, line)
	case strings.HasPrefix(line, "-"):
		return p.Fg(brand.Removed, line)
	}
	return p.Fg(brand.Muted, line)
}
