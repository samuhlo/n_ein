// Package reviewer is p_reviewer's terminal interface: it paints the view that
// `n-ein-previewer serve --stdio` prepares and sends back the user's decisions.
package reviewer

import "n_ein/internal/difftext"

// =============================================================================
// [DATA] VISTA QUE LLEGA DE TYPESCRIPT
// Espejo de ViewModel (previewer/src/view-model.ts). TS decide el orden, las
// marcas y las etiquetas; aquí solo se pinta. La muestra compartida de
// tests/fixtures obliga a declarar cada campo que TS manda.
// =============================================================================

// Schema es la versión de la vista que esta TUI entiende.
const Schema = 1

type View struct {
	Schema      int          `json:"schema"`
	Lang        string       `json:"lang"`
	Version     string       `json:"version"`
	Session     Session      `json:"session"`
	Run         *Run         `json:"run"`
	Latest      *Latest      `json:"latest"`
	Runs        Runs         `json:"runs"`
	Historical  bool         `json:"historical"`
	ReviewLabel *ReviewLabel `json:"reviewLabel"`
	Chain       *Chain       `json:"chain"`
	Findings    []Finding    `json:"findings"`
	Files       []File       `json:"files"`
	Truncated   bool         `json:"truncated"`
	Picked      int          `json:"picked"`
}

type Session struct {
	ID     string  `json:"id"`
	Repo   string  `json:"repo"`
	Name   string  `json:"name"`
	Branch string  `json:"branch"`
	PRURL  *string `json:"prUrl"`
}

type Spec struct {
	Source   string  `json:"source"`
	Path     string  `json:"path"`
	Modified *string `json:"modified"`
	Note     string  `json:"note"`
}

type TourStep struct {
	Title string   `json:"title"`
	Plain string   `json:"plain"`
	Why   string   `json:"why"`
	Files []string `json:"files"`
}

type Shot struct {
	Name    string `json:"name"`
	Caption string `json:"caption"`
	Command string `json:"command"`
	Source  string `json:"source"`
	Path    string `json:"path"`
	Exists  bool   `json:"exists"`
}

// Fallback dice qué modelo se pidió y por qué no pudo revisar.
type Fallback struct {
	Requested string `json:"requested"`
	Reason    string `json:"reason"`
}

type Run struct {
	ID          string     `json:"id"`
	BaseSHA     string     `json:"baseSha"`
	HeadSHA     string     `json:"headSha"`
	Summary     string     `json:"summary"`
	Model       string     `json:"model"`
	Thinking    string     `json:"thinking"`
	Fallback    *Fallback  `json:"fallback"`
	Spec        *Spec      `json:"spec"`
	Tour        []TourStep `json:"tour"`
	Gaps        []string   `json:"gaps"`
	Skipped     []string   `json:"skipped"`
	Rejected    []string   `json:"rejected"`
	Screenshots []Shot     `json:"screenshots"`
}

type Latest struct {
	ID      string  `json:"id"`
	Status  string  `json:"status"`
	Error   *string `json:"error"`
	Started string  `json:"started"`
}

type Runs struct {
	Count int    `json:"count"`
	Usage string `json:"usage"`
}

type ReviewLabel struct {
	Name     string `json:"name"`
	Revision int    `json:"revision"`
}

type LastReviewed struct {
	Stage    string `json:"stage"`
	Revision int    `json:"revision"`
	HeadSHA  string `json:"headSha"`
}

type Stage struct {
	Name    string  `json:"name"`
	Kind    string  `json:"kind"`
	Status  string  `json:"status"`
	RunID   *string `json:"runId"`
	BaseSHA string  `json:"baseSha"`
	HeadSHA string  `json:"headSha"`
	PRURL   *string `json:"prUrl"`
	Error   *string `json:"error"`
}

type Chain struct {
	Name         string        `json:"name"`
	Revision     int           `json:"revision"`
	Complete     bool          `json:"complete"`
	Busy         bool          `json:"busy"`
	Drift        []string      `json:"drift"`
	LastReviewed *LastReviewed `json:"lastReviewed"`
	Stages       []Stage       `json:"stages"`
}

type Rating struct {
	Verdict string  `json:"verdict"`
	Reason  *string `json:"reason"`
}

// Citation señala con File y Row la fila del diff donde empieza; nil si cae fuera.
type Citation struct {
	Ref   string `json:"ref"`
	Path  string `json:"path"`
	SHA   string `json:"sha"`
	Start int    `json:"start"`
	End   int    `json:"end"`
	Text  string `json:"text"`
	File  *int   `json:"file"`
	Row   *int   `json:"row"`
}

type Baseline struct {
	SHA    string `json:"sha"`
	Label  string `json:"label"`
	Reason string `json:"reason"`
	Output string `json:"output"`
}

type Probe struct {
	Command  string    `json:"command"`
	State    string    `json:"state"`
	Label    string    `json:"label"`
	ExitCode *int      `json:"exitCode"`
	Reason   *string   `json:"reason"`
	File     *string   `json:"file"`
	Source   *string   `json:"source"`
	Output   string    `json:"output"`
	Baseline *Baseline `json:"baseline"`
}

type Event struct {
	RunID       string `json:"runId"`
	Stage       string `json:"stage"`
	Integration bool   `json:"integration"`
	Outcome     string `json:"outcome"`
	Revision    int    `json:"revision"`
	HeadSHA     string `json:"headSha"`
	Note        string `json:"note"`
}

type Finding struct {
	ID           string     `json:"id"`
	Thread       string     `json:"thread"`
	Number       int        `json:"number"`
	Group        string     `json:"group"`
	Status       string     `json:"status"`
	Kind         string     `json:"kind"`
	Severity     string     `json:"severity"`
	Security     bool       `json:"security"`
	Preexisting  bool       `json:"preexisting"`
	Title        string     `json:"title"`
	Plain        string     `json:"plain"`
	Condition    string     `json:"condition"`
	Consequence  string     `json:"consequence"`
	Verification string     `json:"verification"`
	HeadSHA      string     `json:"headSha"`
	Rating       *Rating    `json:"rating"`
	Selected     bool       `json:"selected"`
	CanPick      bool       `json:"canPick"`
	Citations    []Citation `json:"citations"`
	Probe        *Probe     `json:"probe"`
	EvidenceNote *string    `json:"evidenceNote"`
	CheckNote    *string    `json:"checkNote"`
	History      []Event    `json:"history"`
}

// Row es una línea del diff, la misma que pinta la interfaz de sesión.
type Row = difftext.Row

type File struct {
	Path    string `json:"path"`
	Added   int    `json:"added"`
	Removed int    `json:"removed"`
	Marks   int    `json:"marks"`
	Open    bool   `json:"open"`
	Rows    []Row  `json:"rows"`
}

// Found es la sesión de la rama (o cadena) del proyecto; Session nil si no hay revisiones.
type Found struct {
	Session *string `json:"session"`
	Name    string  `json:"name"`
	Repo    string  `json:"repo"`
}
