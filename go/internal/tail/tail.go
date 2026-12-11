// Package tail guarda el final de lo que escribe un proceso hijo.
package tail

import (
	"bytes"
	"sync"
)

// Buffer guarda solo los últimos Limit bytes escritos: basta el final de la salida de errores
// para explicar una caída, y un proceso que no para de escribir no llena la memoria.
type Buffer struct {
	Limit int
	mu    sync.Mutex
	data  bytes.Buffer
}

func (b *Buffer) Write(chunk []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.data.Write(chunk)
	if extra := b.data.Len() - b.Limit; extra > 0 {
		b.data.Next(extra)
	}
	return len(chunk), nil
}

func (b *Buffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.data.String()
}
