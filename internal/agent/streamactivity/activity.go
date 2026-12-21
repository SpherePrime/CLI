package streamactivity

import "context"

type key struct{}

func WithCallback(ctx context.Context, touch func()) context.Context {
	return context.WithValue(ctx, key{}, touch)
}

func Callback(ctx context.Context) func() {
	touch, _ := ctx.Value(key{}).(func())
	return touch
}
