package handlers

import (
	"testing"

	"wx_channel/internal/config"
)

func TestBatchQualitySkipReason(t *testing.T) {
	cfg := config.Get()
	orig := cfg.BatchQuality
	t.Cleanup(func() { cfg.BatchQuality = orig })

	h := &BatchHandler{}
	transcoded := &BatchTask{URL: "https://finder.video.qq.com/x?encfilekey=1&X-snsvideoflag=xWR111"}
	original := &BatchTask{URL: "https://finder.video.qq.com/x?encfilekey=1"}

	cfg.BatchQuality = "best"
	if got := h.batchQualitySkipReason(transcoded); got != "" {
		t.Fatalf("best 模式不应跳过，got %q", got)
	}

	cfg.BatchQuality = "original"
	if got := h.batchQualitySkipReason(transcoded); got == "" {
		t.Fatal("original 模式应跳过转码档")
	}
	if got := h.batchQualitySkipReason(original); got != "" {
		t.Fatalf("original 模式不应跳过原画，got %q", got)
	}

	// 大小写与空值都按 best 处理
	cfg.BatchQuality = "  ORIGINAL  "
	if got := h.batchQualitySkipReason(transcoded); got == "" {
		t.Fatal("配置值应大小写不敏感")
	}
	cfg.BatchQuality = ""
	if got := h.batchQualitySkipReason(transcoded); got != "" {
		t.Fatalf("空配置应回退到 best，got %q", got)
	}

	if got := h.batchQualitySkipReason(nil); got != "" {
		t.Fatalf("nil task 应返回空，got %q", got)
	}
}
