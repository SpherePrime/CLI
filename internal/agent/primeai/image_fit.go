package primeai

import (
	"bytes"
	"image"
	"image/color"
	"image/draw"
	_ "image/gif"
	"image/jpeg"
	"image/png"
	"strings"

	"github.com/SpherePrime/CLI/vendordeps/disintegration/imaging"
)

const (
	chatImageMaxEdgePixels = 1568
	chatImageMaxRawBytes   = 900_000
)

var (
	chatImageTargetEdges   = []int{1568, 1200, 800}
	chatImageJPEGQualities = []int{85, 76, 66}
)

func fitChatImage(data []byte, mediaType string) ([]byte, string) {
	if len(data) == 0 || strings.EqualFold(strings.TrimSpace(mediaType), "image/gif") {
		return data, mediaType
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return data, mediaType
	}
	if len(data) <= chatImageMaxRawBytes && cfg.Width <= chatImageMaxEdgePixels && cfg.Height <= chatImageMaxEdgePixels {
		return data, mediaType
	}

	decoded, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return data, mediaType
	}
	bounds := decoded.Bounds()
	if bounds.Dx() <= 0 || bounds.Dy() <= 0 {
		return data, mediaType
	}

	isPNG := strings.EqualFold(strings.TrimSpace(mediaType), "image/png")
	var bestFallback []byte
	for idx, edge := range chatImageTargetEdges {
		resized := decoded
		if bounds.Dx() > edge || bounds.Dy() > edge {
			resized = imaging.Fit(decoded, edge, edge, imaging.Lanczos)
		}
		if resized.Bounds().Dx() <= 0 || resized.Bounds().Dy() <= 0 {
			continue
		}

		if idx == 0 && isPNG {
			if encoded, ok := encodeChatPNG(resized); ok && len(encoded) <= chatImageMaxRawBytes {
				return encoded, "image/png"
			}
		}

		flattened := flattenOntoWhite(resized)
		for _, quality := range chatImageJPEGQualities {
			encoded, ok := encodeChatJPEG(flattened, quality)
			if !ok {
				continue
			}
			bestFallback = encoded
			if len(encoded) <= chatImageMaxRawBytes {
				return encoded, "image/jpeg"
			}
		}
	}

	if len(bestFallback) > 0 {
		return bestFallback, "image/jpeg"
	}
	return data, mediaType
}

func encodeChatPNG(img image.Image) ([]byte, bool) {
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil || buf.Len() == 0 {
		return nil, false
	}
	return buf.Bytes(), true
}

func encodeChatJPEG(img image.Image, quality int) ([]byte, bool) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: quality}); err != nil || buf.Len() == 0 {
		return nil, false
	}
	return buf.Bytes(), true
}

func flattenOntoWhite(img image.Image) image.Image {
	if checker, ok := img.(interface{ Opaque() bool }); ok && checker.Opaque() {
		return img
	}
	bounds := img.Bounds()
	canvas := image.NewRGBA(image.Rect(0, 0, bounds.Dx(), bounds.Dy()))
	draw.Draw(canvas, canvas.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.Draw(canvas, canvas.Bounds(), img, bounds.Min, draw.Over)
	return canvas
}
