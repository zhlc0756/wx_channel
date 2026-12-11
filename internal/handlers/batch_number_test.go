package handlers

import (
	"testing"

	"wx_channel/internal/config"
)

// 批量下载的编号规则：列表最新在前，最旧的一条为 1，序号越大代表视频越新。
func TestBatchSequenceCountsDownFromNewest(t *testing.T) {
	cfg := config.Get()
	orig := cfg.DownloadBatchNumber
	cfg.DownloadBatchNumber = true
	t.Cleanup(func() { cfg.DownloadBatchNumber = orig })

	h := &BatchHandler{tasks: make([]BatchTask, 5)}
	want := []int{5, 4, 3, 2, 1}
	for idx, expected := range want {
		seq, total := h.batchSequence(idx)
		if seq != expected || total != 5 {
			t.Fatalf("idx=%d seq=%d total=%d, want seq=%d total=5", idx, seq, total, expected)
		}
	}

	// 越界索引不应产生编号
	if seq, _ := h.batchSequence(9); seq != 0 {
		t.Fatalf("out of range seq = %d, want 0", seq)
	}
}

func TestBatchSequenceDisabledByConfig(t *testing.T) {
	cfg := config.Get()
	orig := cfg.DownloadBatchNumber
	cfg.DownloadBatchNumber = false
	t.Cleanup(func() { cfg.DownloadBatchNumber = orig })

	h := &BatchHandler{tasks: make([]BatchTask, 3)}
	if seq, total := h.batchSequence(0); seq != 0 || total != 0 {
		t.Fatalf("disabled numbering should return 0,0 got %d,%d", seq, total)
	}
}
