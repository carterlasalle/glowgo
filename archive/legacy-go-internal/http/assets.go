package http

import (
	"embed"
	"io/fs"
	"net/http"
	"strconv"
	"strings"
)

//go:embed static
var staticFS embed.FS

// staticFS stripped: FileServer needs a fs.FS rooted at static/
var staticRoot fs.FS

func init() {
	sub, err := fs.Sub(staticFS, "static")
	if err == nil {
		staticRoot = sub
	}
}

var _ = http.Dir("")

func sscanf(s string, v *int64) error {
	n, err := strconv.ParseInt(strings.TrimSpace(s), 10, 64)
	if err != nil {
		return err
	}
	*v = n
	return nil
}

func parseFloatF(v string) (float64, bool) {
	f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
	if err != nil {
		return 0, false
	}
	return f, true
}

func parseIntF(v string) (int, bool) {
	n, err := strconv.Atoi(strings.TrimSpace(v))
	if err != nil {
		return 0, false
	}
	return n, true
}
